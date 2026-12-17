<!--
  首页：先说清楚「我是谁」，再把话交给底部输入框。
  四个 Agent 共用同一块舞台，切换只换身份、话术与建议；提交后落到对应工作台并带上这句指令。
-->
<template>
  <AgentChat
    headless
    title="工作台"
    initial="教"
    centered
    :hint="current.routeNote"
  >
    <AgentStage :name="current.name" :initial="current.initial" :tagline="current.tagline" :suggestions="current.suggestions" @pick="fill">
      <template #modes>
        <div class="home__tabs" role="tablist">
          <button
            v-for="item in AGENTS"
            :key="item.key"
            type="button"
            class="tab"
            :class="{ 'tab--on': item.key === current.key }"
            role="tab"
            :aria-selected="item.key === current.key"
            @click="pickAgent(item.key)"
          >
            <AppIcon :name="item.icon" :size="13" />
            <span>{{ item.tab }}</span>
          </button>
        </div>
        <button type="button" class="tab home__mind" :title="'查看「' + current.name + '」的灵魂设定与记忆地图'" @click="openMind(current.key)">
          <AppIcon name="lightbulb" :size="13" />
          <span>档案</span>
        </button>
      </template>
    </AgentStage>

    <template #composer>
      <AgentComposer
        ref="composer"
        :agent-id="current.key"
        @open-builder="openBuilder(current.key, $event)"
        :model="modelLabel"
        :workspace="workspace"
        :sandbox="sandbox"
        :busy="false"
        :placeholder="current.placeholder"
        @submit="onSubmit"
        @update:sandbox="sandbox = $event"
        :catalog="capabilities"
        :catalog-error="capabilityError"
      />
    </template>
  </AgentChat>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  AgentChat, AgentComposer, AgentStage, AppIcon, openBuilder, openMind, type IconName, type StageSuggestion,
  useCapabilityCatalog,
} from '@superedu/ui';
import { fetchHealth, fetchWorkspace, fetchCapabilities } from '../../app/api-client.ts';

interface AgentDef {
  key: 'teaching' | 'office' | 'competition' | 'general';
  tab: string;
  icon: IconName;
  name: string;
  initial: string;
  tagline: string;
  placeholder: string;
  path: string;
  routeNote: string;
  suggestions: StageSuggestion[];
}

const AGENTS: AgentDef[] = [
  {
    key: 'teaching', tab: '教学', icon: 'book', name: '教学 Agent', initial: '教',
    tagline: '备课、课件、练习都在本机工作区里做：先检索知识库取证，再写教案、生成可运行课件。',
    placeholder: '例如：为《Python 程序设计基础》设计一节「函数定义与调用」的教案，并生成配套课件',
    path: '/teaching',
    routeNote: '提交后进入教学工作台，检索范围可以在那里改。',
    suggestions: [
      { label: '按 BOPPPS 设计一节新课教案', prompt: '为《Python 程序设计基础》设计一节「函数定义与调用」的教案，按 BOPPPS 结构写，并标注评价点', icon: 'book' },
      { label: '把这章知识点做成可交互课件', prompt: '把「函数的定义与调用」这一节做成可翻页、可交互的单文件 HTML 课件', icon: 'monitor' },
      { label: '给这节课配一份课堂练习', prompt: '为「函数定义与调用」这一节出一份课堂练习，含基础题与一道变式题，并给出答案要点', icon: 'clipboard' },
      { label: '核对教案与课件是否一致', prompt: '检查教案与课件里目标、活动、评价是否逐项对得上，列出不一致的地方', icon: 'shield' },
    ],
  },
  {
    key: 'office', tab: '办公', icon: 'clipboard', name: '办公 Agent', initial: '办',
    tagline: '表格汇总、两表比对、公文起草：能读源表、能改工作区里的文件，对外提交前一定先问你。',
    placeholder: '例如：按班级汇总技能大赛报名表总分，并核对这份表能不能直接用于报送',
    path: '/office',
    routeNote: '提交后进入办公工作台，源表可以在那里切换。',
    suggestions: [
      { label: '汇总报名表总分并核对能否报送', prompt: '按班级汇总技能大赛报名表的总分，并核对这份表能不能直接用于报送', icon: 'chart' },
      { label: '两表比对，找出只在一张表里的记录', prompt: '把实训成绩汇总表和技能大赛报名表按班级做比对，列出只在其中一张表出现的记录', icon: 'grid' },
      { label: '起草技能大赛报名通知', prompt: '起草一份关于技能大赛报名的通知，说明对象、时间、材料与联系人', icon: 'clipboard' },
      { label: '把汇总结果报送教务处（需确认）', prompt: '把技能大赛报名汇总结果报送教务处，并生成一份报送说明', icon: 'shield' },
    ],
  },
  {
    key: 'competition', tab: '竞赛', icon: 'trophy', name: '竞赛 Agent', initial: '赛',
    tagline: '给我一句目标：我去官方入口铺源采集、抽取带证据的赛程节点，再落成时间轴与规程文件。',
    placeholder: '例如：铺开官方信息源，采集省赛的赛程与报名时间，生成时间轴',
    path: '/competition',
    routeNote: '提交后进入竞赛工作台，采集记录与文件在右侧抽屉。',
    suggestions: [
      { label: '铺开官方信息源并采集赛程', prompt: '铺开官方信息源，采集省赛的赛程与报名时间，生成时间轴', icon: 'globe' },
      { label: '核对报名截止与待确认项', prompt: '核对已采集赛程里的报名时间和截止时间，把有疑问的节点标成待核对', icon: 'shield' },
      { label: '汇总规程要点成一份简报', prompt: '汇总规程要点，产出一份赛事简报文件放在工作区', icon: 'clipboard' },
      { label: '列出已登记源最近采集状态', prompt: '列出当前已登记的赛事信息源，说明每个源最近的采集状态', icon: 'search' },
    ],
  },
  {
    key: 'general', tab: '通用', icon: 'nib', name: '通用 Agent', initial: '通',
    tagline: '什么都聊、什么都干：读文件、改文件、查资料、写说明，先在本机工作区里跑起来。',
    placeholder: '例如：看看工作区里有哪些文件，把最近一次的教案整理成一页说明',
    path: '/teaching',
    routeNote: '通用 Agent 有自己的设定：读写工作区、查资料、写说明都能干。',
    suggestions: [
      { label: '看看工作区里有什么文件', prompt: '列出我工作区里的文件，说明每一类是什么、最近改过哪些', icon: 'folder' },
      { label: '把最近一次产物整理成一页说明', prompt: '把最近一次生成的教案整理成一页说明，写清结构、亮点与待补的地方', icon: 'clipboard' },
      { label: '找出还没做完的事', prompt: '看看工作区里的任务记录，列出没有完成或需要我确认的事项', icon: 'tasks' },
      { label: '把这段要求改写成通知正文', prompt: '把「下周一开始收技能大赛报名材料」改写成一份正式通知正文', icon: 'nib' },
    ],
  },
];

const router = useRouter();
const key = ref<AgentDef['key']>('teaching');
const workspace = ref('');
const modelLabel = ref('');
const sandbox = ref<'read-only' | 'workspace-write'>('workspace-write');
const composer = ref<{ fill: (text: string) => void } | null>(null);

/** 新建任务页也是三个 Agent 的入口：能力目录跟着选中的 Agent 走，不另开页面 */
const { catalog: capabilities, error: capabilityError, reload: reloadCapabilities } =
  useCapabilityCatalog(() => fetchCapabilities(key.value));
watch(key, () => { reloadCapabilities(); });

const FALLBACK: AgentDef = AGENTS[0] as AgentDef;
const current = computed<AgentDef>(() => AGENTS.find((item) => item.key === key.value) ?? FALLBACK);

function pickAgent(next: AgentDef['key']): void {
  key.value = next;
}
function fill(text: string): void {
  composer.value?.fill(text);
}
function onSubmit(payload: { prompt: string; sandbox: 'read-only' | 'workspace-write'; reasoningEffort?: 'low' | 'medium' | 'high' }): void {
  sandbox.value = payload.sandbox;
  void router.push({
    path: current.value.path,
    query: { prompt: payload.prompt, sandbox: payload.sandbox, effort: payload.reasoningEffort ?? 'medium', agent: current.value.key },
  });
}

onMounted(async () => {
  try {
    const info = await fetchWorkspace();
    workspace.value = info.workspace;
  } catch {
    workspace.value = '';
  }
  try {
    const health = await fetchHealth();
    modelLabel.value = health.model;
  } catch {
    modelLabel.value = '';
  }
});
</script>

<style scoped>
.home {
  display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center;
  gap: var(--space-4); width: 100%; max-width: 760px; min-width: 0;
}
.home > * { width: 100%; min-width: 0; }
.home__tabs { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
.tab {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px;
  border: 1px solid var(--color-border); border-radius: var(--radius-full);
  background: transparent; color: var(--color-text-tertiary);
  font-size: var(--font-size-xs); cursor: pointer;
}
.tab:hover { color: var(--color-text-secondary); border-color: var(--color-border-strong); }
.tab--on { color: var(--color-text-primary); border-color: var(--color-accent); background: var(--color-accent-soft); }
.home :deep(.stage) { width: 100%; }
</style>
