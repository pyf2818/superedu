/** 应用装配：知识库 → 内核 → 路由。依赖方向始终由外向内，内核不认识 HTTP */
import { join } from 'node:path';
import { bindKnowledgeSource, collectCompetition, createRuntime, type Runtime } from '../../../agent-runtime/src/index.ts';
import { createRouter, type Router } from './http/router.ts';
import { seedState } from './kb/seed.ts';
import { createKnowledgeService, type KnowledgeService } from './kb/service.ts';
import { createKbStore } from './kb/store.ts';
import { registerAgentMindRoutes } from './routes/agent-minds.ts';
import { registerExpertRoutes } from './routes/experts.ts';
import { registerArtifactRoutes } from './routes/artifacts.ts';

import { registerDocRoutes } from './routes/docs.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerAuthDemoRoutes } from './routes/auth-demo.ts';
import { registerOidcRoutes } from './routes/auth-oidc.ts';
import { registerKbRoutes } from './routes/kb.ts';
import { registerKbManageRoutes } from './routes/kb-manage.ts';
import { CurriculumStore } from './curriculum/store.ts';
import { registerCurriculumRoutes } from './routes/curriculum.ts';
import { registerCompetitionRoutes } from './routes/competition.ts';
import { registerCompetitionWatchRoutes } from './routes/competition-watch.ts';
import { startWatch } from './competition/watch.ts';
import { llmExtractor } from '../../../agent-runtime/src/tools/competition/extract-llm.ts';
import { registerCockpitRoutes } from './routes/cockpit.ts';
import { registerChannelRoutes } from './routes/channel.ts';
import { registerChannelRunRoutes } from './routes/channel-runs.ts';
import { registerChannelComputerRoutes } from './routes/channel-computer.ts';
import { registerChannelComputerPlanRoutes } from './routes/channel-computer-plan.ts';
import { createGuiApprovalBroker } from '../../../agent-runtime/src/index.ts';
import { registerInputRoutes, seedInputFiles } from './routes/inputs.ts';
import { registerLibraryRoutes } from './routes/library.ts';
import { registerGovernanceRoutes } from './routes/governance.ts';
import { registerOrgRoutes } from './routes/org.ts';
import { registerSafetyRoutes } from './routes/safety.ts';
import { createAuditStore } from './audit/store.ts';
import { createOrgStore } from './org/store.ts';
import { createSafetyStore } from './safety/review.ts';
import { registerPracticeRoutes } from './routes/practice.ts';
import { registerStudyRoutes } from './routes/study.ts';
import { initialPracticeState, mergeSeedContent } from './practice/seeds.ts';
import { createPracticeService, type PracticeService } from './practice/service.ts';
import { createPracticeStore } from './practice/store.ts';
import { registerPlazaRoutes } from './routes/plaza.ts';
import { registerPlazaWorkRoutes } from './routes/plaza-work.ts';
import { registerPlazaReportRoutes } from './routes/plaza-reports.ts';
import { applyModeration } from './routes/plaza-store.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerProviderRoutes } from './routes/settings-providers.ts';
import { registerProviderActionRoutes } from './routes/settings-providers-actions.ts';
import { registerSettingsVersionRoutes } from './routes/settings-history.ts';
import { loadSavedModelEnv, loadSavedRouting, savedProfileApplied } from './model-profile.ts';
import { registerMetaRoutes } from './routes/meta.ts';
import { registerTaskRoutes } from './routes/tasks.ts';
import { registerTaskActionRoutes } from './routes/task-actions.ts';
import { registerSessionRoutes } from './routes/sessions.ts';
import { SessionStore } from './session/store.ts';
import { registerConversationRoutes } from './routes/conversations.ts';
import { ConversationStore } from './conversation/store.ts';
import { registerWorkspaceRoutes } from './routes/workspace.ts';
import { createWorkspaceService } from './workspace/service.ts';
import type { WorkspaceService } from './workspace/service.ts';
import { createAuthService, type AuthService } from './auth/service.ts';
import { oidcConfigFromEnv } from './auth/oidc.ts';
import { createAuthStore } from './auth/store.ts';
import { createTrialPool, type TrialPool } from './trial/pool.ts';
import { providersFromEnv } from './model-providers.ts';
import { createScheduleStore, createScheduleIndex, scheduleIndexFile, type ScheduleStore } from './schedule/store.ts';
import { createScheduleRunner, type ScheduleRunner } from './schedule/runner.ts';
import { registerScheduleRoutes } from './routes/schedule.ts';
import { detectIntent } from './intent.ts';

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
  /** 游客试用沙箱池：测试与诊断用（诊断只读，不参与业务判定） */
  trials: TrialPool;
  /** 工作空间绑定（用户在真实磁盘上选的目录） */
  workspaces: WorkspaceService;
  /** 会话前文存储：测试核对「游客登出清前文」用（业务写入只走路由） */
  sessions: SessionStore;
  workspaceRoot: string;
}

export function createApp(opts: AppOptions): App {
  const store = createKbStore(join(opts.dataDir, 'kb.json'), seedState());
  const kb = createKnowledgeService(store);
  bindKnowledgeSource(kb);
  const savedModelEnv = loadSavedModelEnv(opts.workspaceRoot);
  // 模型只从环境/注入来：没有就如实没有，运行时会把「未配模型」原样告知调用方
  const env = opts.env ?? process.env;
  const modelEnv = { ...savedModelEnv, ...env };
  // 能力位路由：设置里单独配了模型的能力位会被装配成专属 provider
  const providers = providersFromEnv(modelEnv, loadSavedRouting(opts.workspaceRoot));
  const runtime = createRuntime({ workspaceRoot: opts.workspaceRoot, env: modelEnv, providers });
  // 认证先行：路由层用它把「谁在调用」定死在会话上，后续所有权限判定都只认这个身份
  const authStore = createAuthStore(join(opts.dataDir, 'auth.json'));
  const auth = createAuthService(authStore);
  const router = createRouter(auth);
  const audit = createAuditStore(opts.dataDir);
  // 早期试用沙箱（.trial）已停用：游客数据改落正式工作区，这里只在启动时清一次历史残留
  const trials = createTrialPool({
    root: join(opts.workspaceRoot, '.trial'),
    env: modelEnv,
    providers,
    onInit: (root) => seedInputFiles(root),
  });
  trials.sweep();
  // 用户自选工作区：绑定有效才起独立运行时；内核状态（断点/事件/记忆）留在默认工作区，用户目录里只出现产物
  const workspaces = createWorkspaceService({ dataDir: opts.dataDir, defaultRoot: opts.workspaceRoot });
  const boundRuntimes = new Map<string, Runtime>();
  const runtimeAtBound = (root: string): Runtime => {
    const key = root.toLowerCase();
    const hit = boundRuntimes.get(key);
    if (hit) return hit;
    const made = createRuntime({ workspaceRoot: root, stateRoot: opts.workspaceRoot, env: modelEnv, providers });
    boundRuntimes.set(key, made);
    return made;
  };
  // 游客不再用临时沙箱：固定游客身份落在 users/<id> 下，与正式账号同库，登出与重启都不清理
  const guestRootOf = (userId?: string): string | null => (userId ? join(opts.workspaceRoot, 'users', userId) : null);
  const runtimeFor = (identity: { userId?: string; guest?: boolean; trialId?: string } | null): Runtime => {
    if (identity?.guest) {
      const dir = guestRootOf(identity.userId);
      if (dir) return runtimeAtBound(dir);
    }
    const bound = identity?.userId ? workspaces.boundPath(identity.userId) : null;
    return bound ? runtimeAtBound(bound) : runtime;
  };
  const rootFor = (identity: { userId?: string; guest?: boolean; trialId?: string } | null): string => {
    if (identity?.guest) {
      const dir = guestRootOf(identity.userId);
      if (dir) return dir;
    }
    const bound = identity?.userId ? workspaces.boundPath(identity.userId) : null;
    return bound ?? opts.workspaceRoot;
  };
  // 资料库专用：未绑定工作区的用户隔离到 users/<id> 子目录，防止所有登录用户共用同一个
  // 共享工作区互相改到别人的条目；旧共享根的数据不搬走，仍由列表按需只读合并进来
  const libraryRootFor = (identity: { userId?: string; guest?: boolean; trialId?: string } | null): string => {
    if (identity?.guest) {
      const dir = guestRootOf(identity.userId);
      if (dir) return dir;
    }
    const bound = identity?.userId ? workspaces.boundPath(identity.userId) : null;
    if (bound) return bound;
    return identity?.userId ? join(opts.workspaceRoot, 'users', identity.userId) : opts.workspaceRoot;
  };
  const practiceStore = createPracticeStore(join(opts.dataDir, 'practice.json'), initialPracticeState());
  // 题库随版本扩容时补齐缺失题目（不动学生已有作答与错题）
  mergeSeedContent(practiceStore);
  const practice = createPracticeService(practiceStore);
  // 内容安全与组织目录：入库前预审、成员目录留痕，两者的裁决与配置都限管理角色
  const safety = createSafetyStore(join(opts.dataDir, 'safety.json'));
  const org = createOrgStore(join(opts.dataDir, 'org.json'));
  const curriculum = new CurriculumStore(join(opts.dataDir, 'curriculum.json'));
  // 会话：连续追问时由服务端持有前文（游客会话只驻内存，不落库）
  const sessions = new SessionStore(join(opts.dataDir, 'sessions.json'));
  // 对话记录：按「账号 + 生效工作区」存服务端，侧栏与恢复都读这一份（不再依赖浏览器本地存储）
  const conversations = new ConversationStore(join(opts.dataDir, 'conversations.json'));
  registerMetaRoutes(router, runtime, kb, rootFor);
  registerAgentMindRoutes(router, runtime, opts.workspaceRoot);
  registerExpertRoutes(router, runtime);
  registerCurriculumRoutes(router, curriculum, audit);
  registerAuthRoutes(router, auth, audit, {
    env, workspaceRoot: opts.workspaceRoot,
    // 游客登出：清掉留在内存里的会话前文（前文不落盘；试用资料与对话记录仍留在游客工作区）
    onLogout: (userId) => { sessions.dropUser(userId); },
  });
  // 演示账号清单（默认关闭）：前端包不带明文口令，需要展示时由这个接口下发
  registerAuthDemoRoutes(router, { env });
  // 统一身份认证（OIDC）：配了 SUPEREDU_OIDC_* 才挂真入口，没配就是 501，不留旁路
  registerOidcRoutes(router, auth, audit, oidcConfigFromEnv(opts.env ?? {}));
  registerKbRoutes(router, kb, safety);
  registerKbManageRoutes(router, kb, audit);
  registerPracticeRoutes(router, practice, practiceStore, opts.workspaceRoot, audit, safety);
  // 助学 Agent 的上下文与产物沉淀：错题/报告/可见库都从既有服务读，不另建数据
  registerStudyRoutes(router, { practice, kb, curriculum, audit, artifactRoot: rootFor, libraryRoot: libraryRootFor });
  registerTaskRoutes(router, runtimeFor, kb, audit);
  registerTaskActionRoutes(router, runtimeFor, audit);
  // 定时任务：任务定义落在各用户工作区（同资料库取根），后台 15 秒一拍扫描触发；
  // 触发时以任务所有者身份走与手动提交完全相同的链路（含审批门），不留任何绕过
  const scheduleStore: ScheduleStore = createScheduleStore();
  const scheduleIndex = createScheduleIndex(scheduleIndexFile(opts.dataDir));
  const scheduleRunner: ScheduleRunner = createScheduleRunner({
    index: scheduleIndex,
    store: scheduleStore,
    submitFor: (job, root) => {
      const owner = { userId: job.ownerId, name: job.ownerName };
      const rtm = runtimeFor(owner);
      const model = rtm.modelState();
      if (!model.ready) {
        return { ok: false, error: '当前没有可用模型，定时任务未执行；请先在设置中配置模型' };
      }
      const kbBaseIds = kb.visibleBases(job.ownerRole, job.ownerId).map((b) => b.id);
      const result = rtm.submit({
        platform: job.platform,
        intent: detectIntent(job.platform, job.prompt),
        prompt: job.prompt,
        kbBaseIds,
        sandbox: 'workspace-write',
        user: { id: job.ownerId, name: job.ownerName, role: job.ownerRole, orgName: job.ownerOrgName },
        background: true,
      });
      const taskId = result.taskId;
      const unsub = rtm.subscribe(taskId, (frame) => {
        if (frame.event.type === 'task.completed') {
          unsub();
          scheduleStore.patchRun(root, job.id, taskId, {
            status: 'completed',
            summary: frame.event.summary || '任务已完成'
          });
        } else if (frame.event.type === 'task.failed') {
          unsub();
          scheduleStore.patchRun(root, job.id, taskId, {
            status: 'failed',
            error: '任务执行失败：' + frame.event.message
          });
        }
      });
      return { ok: true, taskId };
    },
  });
  scheduleRunner.start();
  registerScheduleRoutes(router, libraryRootFor, scheduleStore, scheduleIndex, scheduleRunner, audit);
  registerSessionRoutes(router, runtimeFor, kb, audit, sessions);
  registerConversationRoutes(router, { conversations, sessions, audit, runtimeFor, rootFor });
  registerWorkspaceRoutes(router, workspaces, audit);
  registerArtifactRoutes(router, rootFor);
  // 右侧文件编辑器的读写入口：只碰 artifacts/ 与 uploads/ 里的已有文件
  registerDocRoutes(router, rootFor, audit);
  registerInputRoutes(router, rootFor, audit);
  // 资料库用独立根解析：未绑定用户隔离到 users/<id>，共享旧根仅用于按需只读合并
  registerLibraryRoutes(router, libraryRootFor, rootFor, audit);
  // 赛事定时巡检：复用既有采集链，失败源的 lastError 由 collect 落盘，这里只汇总并审计通知
  // 规则抽取零命中时用模型补救（草稿逐条按原文校验，绝不编造日期）；没配模型就只用规则
  const extractProvider = providers.find((p) => p.available() && p.capabilities.includes('fast.chat'))
    ?? providers.find((p) => p.available());
  const competitionWatch = startWatch({
    root: opts.workspaceRoot,
    collect: (root, collectOpts) => collectCompetition(root, {
      ...collectOpts,
      ...(extractProvider ? { extract: llmExtractor(extractProvider) } : {}),
    }),
    onNotice: (notice) => {
      if (!notice.failedSources.length && !notice.addedNodes) return;
      audit.record({
        actor: { id: 'system', role: 'org_admin', name: '赛事巡检' },
        action: 'competition.watch',
        target: notice.at,
        outcome: notice.failedSources.length ? 'error' : 'ok',
        detail: {
          failedSources: notice.failedSources,
          addedNodes: notice.addedNodes,
          note: notice.failedSources.length ? '解析或抓取失败，需教师打开原文复核；未编造赛程日期' : undefined,
        },
      });
    },
  });
  registerCompetitionRoutes(router, opts.workspaceRoot);
  registerCompetitionWatchRoutes(router, opts.workspaceRoot, competitionWatch);
  registerPlazaRoutes(router, opts.workspaceRoot);
  registerPlazaWorkRoutes(router, opts.workspaceRoot, rootFor);
  registerPlazaReportRoutes(router, opts.workspaceRoot, safety);
  registerSettingsRoutes(router, opts.workspaceRoot, () => runtime.modelState().label, () => savedProfileApplied(opts.workspaceRoot, opts.env ?? {}), audit, runtime, env);
  registerProviderRoutes(router, opts.workspaceRoot, audit);
  registerProviderActionRoutes(router, opts.workspaceRoot, audit);
  registerSettingsVersionRoutes(router, opts.workspaceRoot, audit);
  registerGovernanceRoutes(router, audit, opts.workspaceRoot);
  registerCockpitRoutes(router, runtime, audit, opts.workspaceRoot);
  // 真实浏览器通道（P0-2）：站点白名单、填报计划、执行与证据
  registerChannelRoutes(router, opts.workspaceRoot, audit);
  registerChannelComputerRoutes(router, opts.workspaceRoot, audit);
  registerChannelComputerPlanRoutes(router, opts.workspaceRoot, audit);
  // 动作级审批：GUI 执行到 L3 就挂起，等这里放行；超时可配，默认 120 秒
  const guiApprovals = createGuiApprovalBroker({
    timeoutMs: Number(process.env.SUPEREDU_GUI_APPROVAL_TIMEOUT_MS ?? 120000),
  });
  registerChannelRunRoutes(router, opts.workspaceRoot, audit, (capability) => runtime.pickModel(capability), guiApprovals);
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
  return { router, runtime, kb, practice, auth, trials, workspaces, sessions, workspaceRoot: opts.workspaceRoot };
}