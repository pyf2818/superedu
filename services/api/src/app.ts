/** 应用装配：知识库 → 内核 → 路由。依赖方向始终由外向内，内核不认识 HTTP */
import { join } from 'node:path';
import { bindKnowledgeSource, createRuntime, type Runtime } from '../../../agent-runtime/src/index.ts';
import { createRouter, type Router } from './http/router.ts';
import { seedState } from './kb/seed.ts';
import { createKnowledgeService, type KnowledgeService } from './kb/service.ts';
import { createKbStore } from './kb/store.ts';
import { registerArtifactRoutes } from './routes/artifacts.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerKbRoutes } from './routes/kb.ts';
import { registerKbManageRoutes } from './routes/kb-manage.ts';
import { registerCompetitionRoutes } from './routes/competition.ts';
import { registerCockpitRoutes } from './routes/cockpit.ts';
import { registerChannelRoutes } from './routes/channel.ts';
import { registerChannelRunRoutes } from './routes/channel-runs.ts';
import { registerInputRoutes, seedInputFiles } from './routes/inputs.ts';
import { registerGovernanceRoutes } from './routes/governance.ts';
import { registerOrgRoutes } from './routes/org.ts';
import { registerSafetyRoutes } from './routes/safety.ts';
import { createAuditStore } from './audit/store.ts';
import { createOrgStore } from './org/store.ts';
import { createSafetyStore } from './safety/review.ts';
import { registerPracticeRoutes } from './routes/practice.ts';
import { initialPracticeState, mergeSeedContent } from './practice/seeds.ts';
import { createPracticeService, type PracticeService } from './practice/service.ts';
import { createPracticeStore } from './practice/store.ts';
import { registerPlazaRoutes } from './routes/plaza.ts';
import { registerPlazaReportRoutes } from './routes/plaza-reports.ts';
import { applyModeration } from './routes/plaza-store.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerSettingsVersionRoutes } from './routes/settings-history.ts';
import { loadSavedModelEnv, savedProfileApplied } from './model-profile.ts';
import { registerMetaRoutes } from './routes/meta.ts';
import { registerTaskRoutes } from './routes/tasks.ts';
import { createAuthService, type AuthService } from './auth/service.ts';
import { createAuthStore } from './auth/store.ts';

export interface AppOptions {
  workspaceRoot: string;
  dataDir: string;
  env?: Record<string, string | undefined>;
}

export interface App {
  router: Router;
  runtime: Runtime;
  kb: KnowledgeService;
  practice: PracticeService;
  auth: AuthService;
  workspaceRoot: string;
}

export function createApp(opts: AppOptions): App {
  const store = createKbStore(join(opts.dataDir, 'kb.json'), seedState());
  const kb = createKnowledgeService(store);
  bindKnowledgeSource(kb);
  const savedModelEnv = loadSavedModelEnv(opts.workspaceRoot);
  const runtime = createRuntime({ workspaceRoot: opts.workspaceRoot, env: { ...savedModelEnv, ...opts.env } });
  // 认证先行：路由层用它把「谁在调用」定死在会话上，后续所有权限判定都只认这个身份
  const authStore = createAuthStore(join(opts.dataDir, 'auth.json'));
  const auth = createAuthService(authStore);
  const router = createRouter(auth);
  const audit = createAuditStore(opts.dataDir);
  const practiceStore = createPracticeStore(join(opts.dataDir, 'practice.json'), initialPracticeState());
  // 题库随版本扩容时补齐缺失题目（不动学生已有作答与错题）
  mergeSeedContent(practiceStore);
  const practice = createPracticeService(practiceStore);
  // 内容安全与组织目录：入库前预审、成员目录留痕，两者的裁决与配置都限管理角色
  const safety = createSafetyStore(join(opts.dataDir, 'safety.json'));
  const org = createOrgStore(join(opts.dataDir, 'org.json'));
  registerMetaRoutes(router, runtime, kb);
  registerAuthRoutes(router, auth, audit);
  registerKbRoutes(router, kb, safety);
  registerKbManageRoutes(router, kb, audit);
  registerPracticeRoutes(router, practice, practiceStore, opts.workspaceRoot, audit, safety);
  registerTaskRoutes(router, runtime, kb, audit);
  registerArtifactRoutes(router, opts.workspaceRoot);
  registerInputRoutes(router, opts.workspaceRoot, audit);
  registerCompetitionRoutes(router, opts.workspaceRoot);
  registerPlazaRoutes(router, opts.workspaceRoot);
  registerPlazaReportRoutes(router, opts.workspaceRoot, safety);
  registerSettingsRoutes(router, opts.workspaceRoot, () => runtime.modelLabel(), () => savedProfileApplied(opts.workspaceRoot, opts.env ?? {}), audit);
  registerSettingsVersionRoutes(router, opts.workspaceRoot, audit);
  registerGovernanceRoutes(router, audit, opts.workspaceRoot);
  registerCockpitRoutes(router, runtime, audit, opts.workspaceRoot);
  // 真实浏览器通道（P0-2）：站点白名单、填报计划、执行与证据
  registerChannelRoutes(router, opts.workspaceRoot, audit);
  registerChannelRunRoutes(router, opts.workspaceRoot, audit);
  registerSafetyRoutes(router, safety, audit, {
    // 复核结论回写广场：rejected＝举报成立、内容下架；approved＝举报不成立、内容保留
    onDecided: (item, status, actorId) => {
      if (item.kind !== 'plaza-post' && item.kind !== 'plaza-comment') return;
      if (!item.refId) return;
      applyModeration(opts.workspaceRoot, item.kind === 'plaza-post' ? 'post' : 'comment', item.refId, status === 'rejected', actorId);
    },
  });
  registerOrgRoutes(router, org, audit, { onMemberDisabled: (memberId) => { auth.revokeAll(memberId); } });
  seedInputFiles(opts.workspaceRoot);
  return { router, runtime, kb, practice, auth, workspaceRoot: opts.workspaceRoot };
}