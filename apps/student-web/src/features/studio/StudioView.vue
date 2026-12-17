<!-- AI 助学 Studio：一条连续对话流承载答疑、动画、资料与自测 -->
<template>
  <AgentChat
    title="AI 助学 Studio"
    subtitle="一条对话流：答疑 · 动画 · 资料 · 自测"
    initial="学"
    :centered="!turns.length"
    :follow="follow"
    :hint="turns.length ? '' : '仅检索全校/已选课程公开库与本人上传资料；遇到作业题会引导思路，不代写成品'"
    :drawer-available="drawerAvailable"
    v-model:drawer-open="drawerOpen"
    drawer-title="动画、产物与依据"
  >
    <template #actions>
      <AppTag v-if="turns.length" :tone="tone">{{ statusLabel }}</AppTag>
      <AppButton v-if="busy" size="sm" variant="ghost" @click="stop">停止</AppButton>
      <AppButton v-else-if="turns.length" size="sm" variant="ghost" @click="reset">新对话</AppButton>
      <AppButton v-if="turns.length" size="sm" variant="ghost" :disabled="savingKb" @click="saveToKb">{{ savedKb ? '已存进我的资料' : '存进我的资料' }}</AppButton>
    </template>

    <!-- 错误条固定在正文顶部：提交失败、断线都在这里露出来，不随欢迎页/对话切换消失 -->
    <AgentErrorBar
      :message="task.state.error || task.state.streamError"
      :reconnectable="Boolean(task.state.streamError)"
      :busy="busy"
      @reconnect="task.reconnect()"
    />

    <!-- 学习上下文条：把学生的真实学习状态摆在 Agent 面前，点一下就带着这些去问 -->
    <section v-if="ctx" class="ctxbar">
      <span class="ctxchip">可检索库 {{ ctx.kbBases }} 个</span>
      <span class="ctxchip">待巩固错题 {{ ctx.wrongCount }}</span>
      <span v-if="ctx.weakPoints.length" class="ctxchip">薄弱点：{{ ctx.weakPoints.map((w) => w.point).join(' / ') }}</span>
      <span v-if="ctx.courses.length" class="ctxchip">可学课程 {{ ctx.courses.length }} 门</span>
      <button type="button" class="ctxbtn" @click="fill(PLAN_PROMPT)">按我的情况安排今天</button>
    </section>
    <p v-else-if="ctxError" class="ctxerr">{{ ctxError }}</p>

    <template v-if="!turns.length">
      <AgentStage name="AI 助学导师" initial="学" :tagline="current.tagline" :suggestions="current.suggestions" @pick="fill" @profile="openMind('student')">
        <template #modes>
          <div class="modes" role="tablist">
            <button
              v-for="m in STUDIO_MODES"
              :key="m.key"
              type="button"
              class="mode"
              :class="{ 'is-on': mode === m.key }"
              @click="mode = m.key"
            >
              <AppIcon :name="m.icon" :size="13" />
              <span>{{ m.label }}</span>
            </button>
          </div>
        </template>
      </AgentStage>

      <section v-if="courses.length" class="courses">
        <p class="courses__head">教师已公开课程（点击直入助学）</p>
        <div class="courses__grid">
          <button v-for="c in courses" :key="c.id" type="button" class="course" @click="enterCourse(c)">
            <strong>{{ c.name }}</strong>
            <small>{{ c.teacherName }} · {{ c.semester }}</small>
          </button>
        </div>
      </section>
    </template>

    <template v-else>
      <AgentThread :busy="task.state.busy" :input="threadInput" cite-opens-panel :actions="threadActions.actions" v-on="threadActions.on" @preview="preview" @download="download" @citation="openCitation" />
      <AgentApprovalCard
        v-if="task.state.approval"
        :approval="task.state.approval"
        @decide="task.decide($event)"
      />
    </template>

    <template #composer>
      <AgentComposer
        agent-id="student"
        @open-builder="openBuilder('student', $event)"
        ref="composer"
        :model="modelLabel"
        workspace="课程公开库 · 个人私有资料"
        :sandbox="sandbox"
        :busy="busy"
        :placeholder="current.placeholder"
        :catalog="capabilities"
        :catalog-error="capabilityError"
        @submit="onSubmit"
        @update:sandbox="sandbox = $event"
      />
    </template>

    <template #drawer>
      <StudioAside
        :artifacts="task.state.artifacts"
        :citations="dedupeCitations(task.state.citations)"
        :preview-url="previewUrl"
        :active-citation="activeCitation"
        :busy="busy"
        @preview="openPreview"
        @close-preview="previewUrl = ''"
        @cite="activeCitation = $event"
        @pick="fill"
      />
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AgentApprovalCard, AgentChat, AgentComposer, AgentErrorBar, AgentStage, AgentThread,
  AppButton, AppIcon, AppTag, dedupeCitations, openBuilder, openMind, useCapabilityCatalog,
} from '@superedu/ui';
import { api, fetchStudyContext, type ArtifactRef, type Citation, type CourseEntity, type StudyContext } from '@superedu/sdk';
import { artifactUrl, fetchCapabilities, uploadMaterial } from '../../app/api-client.ts';
import StudioAside from './StudioAside.vue';
import { STUDIO_MODES, type StudioMode } from './modes.ts';
import { useStudioTurns } from './useStudioTurns.ts';
import { useStudentThreadActions } from '../../shared/thread-actions.ts';
import { pushToast } from '../../shared/toast.ts';

const route = useRoute();
const router = useRouter();
const { turns, task, ask, reset: resetTurns, input } = useStudioTurns();
const { catalog: capabilities, error: capabilityError } = useCapabilityCatalog(() => fetchCapabilities('study'));

// 正文动作条：重试 / 存进我的资料 / 分支（学生端没有办公编辑器，不给「送进创作台」）
const threadActions = useStudentThreadActions({
  run: (prompt) => void ask({ platform: 'study', kbBaseIds: [], sandbox: sandbox.value }, prompt),
  promptOf: () => turns.value[turns.value.length - 1]?.prompt ?? '',
  notice: (title, detail) => pushToast({ tone: 'info', title, detail }),
});

const mode = ref<StudioMode['key']>(route.query.mode === 'plan' ? 'plan' : 'qa');
const ctx = ref<StudyContext | null>(null);
const ctxError = ref('');
const PLAN_PROMPT = '结合我的错题与学习记录，安排今天的学习顺序：先补哪一个知识点、各花多久、每个点配 1 道自测题';
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const composer = ref<InstanceType<typeof AgentComposer> | null>(null);
const previewUrl = ref(''), drawerOpen = ref(false);
const activeCitation = ref<Citation | null>(null);
const courses = ref<CourseEntity[]>([]), modelLabel = ref('讲解模型');
const savingKb = ref(false), savedKb = ref(false);

/** 把这场对话（每轮提问 + 回答/小结）存成一篇知识库文档，之后「我的资料」里能检索、能查看 */
async function saveToKb(): Promise<void> {
  if (!turns.value.length || savingKb.value) return;
  savingKb.value = true;
  try {
    const answer = task.state.output || task.state.summary || '';
    const blocks = turns.value.map((turn, i) => '## 第 ' + (i + 1) + ' 轮\n\n**我：** ' + turn.prompt + '\n\n**助学：** ' + answer);
    const text = '# 学习对话记录\n\n' + blocks.join('\n\n');
    const first = turns.value[0]?.prompt ?? '学习对话';
    await uploadMaterial({ title: '学习对话 · ' + first.slice(0, 20), text, mime: 'text/markdown' });
    savedKb.value = true;
  } finally {
    savingKb.value = false;
  }
}

const current = computed<StudioMode>(() => STUDIO_MODES.find((m) => m.key === mode.value) ?? STUDIO_MODES[0]!);
/** 整个对话（可能含多轮）投影成一份：共享渲染器按轮次切片 */
const threadInput = computed(() => input());
const busy = computed(() => task.active.value);
const follow = computed(() => task.state.events.length + task.state.output.length + turns.value.length);
const drawerAvailable = computed(() => Boolean(previewUrl.value) || task.state.artifacts.length > 0 || task.state.citations.length > 0);

const statusLabel = computed(() => {
  const status = task.state.status;
  const map: Record<string, string> = {
    created: '待提问', running: '讲解中', awaiting_approval: '等待确认', paused: '已暂停',
    completed: '已结束', failed: '失败', cancelled: '已停止',
  };
  return map[status] ?? status;
});
const tone = computed<'neutral' | 'primary' | 'success' | 'warning' | 'danger'>(() => {
  const status = task.state.status;
  if (status === 'failed') return 'danger';
  if (status === 'running') return 'primary';
  if (status === 'awaiting_approval') return 'warning';
  if (status === 'completed') return 'success';
  return 'neutral';
});

// 动画产物一出现就挂进右栏：学生点播放即可，不用再去翻产物列表
watch(() => task.state.artifacts.length, () => {
  const list = task.state.artifacts;
  const picked = list.find((item) => item.type === 'animation' && item.fileName) ?? list.find((item) => item.fileName);
  if (picked?.fileName) openPreview(artifactUrl(picked.fileName));
});

function fill(prompt: string): void {
  composer.value?.fill(prompt);
}

async function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort?: 'low' | 'medium' | 'high' }): Promise<void> {
  const ok = await ask({ platform: 'study', kbBaseIds: [], sandbox: payload.sandbox, reasoningEffort: payload.reasoningEffort }, payload.prompt);
  // 提交成功后才收走草稿；失败保留原文，错误条露出原因
  if (ok) composer.value?.clear();
}

function enterCourse(course: CourseEntity): void {
  void ask(
    { platform: 'study', kbBaseIds: [], sandbox: sandbox.value },
    '请围绕课程《' + course.name + '》的公开资料，带我梳理核心知识点并出 1 道自测题',
  );
}

function preview(artifact: ArtifactRef): void {
  if (artifact.fileName) openPreview(artifactUrl(artifact.fileName));
}
function openPreview(url: string): void {
  previewUrl.value = url;
  drawerOpen.value = true;
}
/** 点对话里的证据：摊开右栏并定位到这一条（展示片段），不是复制 */
function openCitation(source: Citation): void {
  activeCitation.value = source;
  drawerOpen.value = true;
}
function download(artifact: ArtifactRef): void {
  if (artifact.fileName) window.open(artifactUrl(artifact.fileName), '_blank', 'noopener');
}

function stop(): void {
  void task.cancel();
}
function reset(): void {
  resetTurns();
  previewUrl.value = '';
  drawerOpen.value = false;
}

// 点工作伙伴带 ?new=1 过来：原地开新会话（不接续上一段），同路径换 query 也要生效
watch(() => route.query.new, (flag) => {
  if (flag !== '1') return;
  resetTurns();
  // 伙伴项自带模式（如「学习规划」→ /?mode=plan）：同路径跳转不会重挂组件，这里补一次模式切换
  if (route.query.mode === 'plan' || route.query.mode === 'qa') mode.value = route.query.mode;
  const rest = Object.fromEntries(Object.entries(route.query).filter(([k]) => k !== 'new'));
  void router.replace({ path: route.path, query: rest });
}, { immediate: true });

onMounted(async () => {
  try {
    const health = await api.get<{ modelState?: { ready: boolean; label: string } }>('/health');
    modelLabel.value = health.modelState?.ready ? health.modelState.label : '未配置模型';
    const data = await api.get<{ courses: CourseEntity[] }>('/curriculum');
    courses.value = data.courses.slice(0, 6);
  } catch { /* 后端没起就留空态，不要弹一屏报错 */ }
  try {
    ctx.value = await fetchStudyContext();
  } catch (err) {
    ctxError.value = '学习上下文读取失败：' + (err instanceof Error ? err.message : String(err));
  }
});

// 从首页/课堂带问题进来：学生已经表达过意图了，直接开讲
const initial = typeof route.query.prompt === 'string' ? route.query.prompt : '';
if (initial) void ask({ platform: 'study', kbBaseIds: [], sandbox: sandbox.value }, initial);

</script>

<style scoped>
.modes { display: inline-flex; gap: 6px; padding: 4px; border-radius: var(--radius-full); border: 1px solid var(--color-border); background: var(--color-surface); }
.mode {
  display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 12px;
  border: 0; border-radius: var(--radius-full); background: transparent; color: var(--color-text-secondary);
  font-size: var(--font-size-xs); cursor: pointer;
}
.mode.is-on { background: var(--color-primary-soft); color: var(--color-primary); font-weight: var(--font-weight-medium); }
.courses { width: 100%; max-width: 760px; margin: var(--space-4) auto 0; }
.courses__head { margin: 0 0 8px; font-size: var(--font-size-xs); color: var(--color-text-tertiary); text-align: center; }
.courses__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; }
.course {
  display: grid; gap: 3px; padding: 10px 12px; border-radius: var(--radius-md);
  border: 1px solid var(--color-glass-border); background: var(--color-glass-surface); text-align: left; cursor: pointer;
}
.course:hover { border-color: var(--color-primary); }
.course strong { font-size: var(--font-size-xs); color: var(--color-text-primary); }
.course small { font-size: 11px; color: var(--color-text-tertiary); }
@keyframes pulse { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
/* 学习上下文条：一行小胶囊，放得下就一行，窄屏自动换行 */
.ctxbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 var(--space-3); }
.ctxchip {
  padding: 2px 8px; border-radius: var(--radius-full); font-size: 11px;
  color: var(--color-text-secondary); background: var(--color-surface); border: 1px solid var(--color-border);
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ctxbtn {
  padding: 2px 10px; border-radius: var(--radius-full); font-size: 11px; cursor: pointer;
  color: var(--color-primary); background: var(--color-primary-soft); border: 1px solid transparent;
}
.ctxbtn:hover { border-color: var(--color-primary); }
.ctxerr { margin: 0 0 var(--space-3); font-size: 11px; color: var(--color-text-tertiary); }
</style>
