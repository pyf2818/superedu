<!--
  Studio 右栏：动画窗口 / 本轮产物（作品 · 资料）/ 依据 / 自测错题 / 接着可以。
  产物可以一键「存到我的资料」；自测里做错的题可以直接记进错题本，练习页能接着复习。
-->
<template>
  <section v-if="previewUrl" class="side">
    <header class="side__head">
      <span class="side__url">{{ previewUrl }}</span>
      <AppButton size="sm" variant="ghost" @click="emit('closePreview')">关闭</AppButton>
    </header>
    <iframe class="preview__frame" :src="previewUrl" sandbox="allow-scripts" title="讲解预览" />
  </section>

  <section v-if="groups.length" class="side">
    <h4 class="side__t">本轮产物</h4>
    <div v-for="g in groups" :key="g.key" class="grp">
      <p class="grp__t">{{ g.label }} · {{ g.items.length }}</p>
      <div v-for="item in g.items" :key="item.id" class="art">
        <AgentArtifactCard
          :artifact="item"
          :url="item.fileName ? artifactUrl(item.fileName) : undefined"
          @preview="emit('preview', $event)"
        />
        <AppButton
          v-if="item.fileName"
          size="sm"
          variant="ghost"
          :disabled="saving === item.fileName"
          @click="keep(item.fileName)"
        >
          {{ kept[item.fileName] ? '已存到我的资料' : '存到我的资料' }}
        </AppButton>
      </div>
    </div>
    <p v-if="notice" class="grp__note" :class="{ 'grp__note--bad': noticeBad }">{{ notice }}</p>
  </section>

  <section class="side">
    <h4 class="side__t">依据什么</h4>
    <p v-if="!citations.length" class="evidence">本轮没有检索到课程资料：可以先把讲义上传到「我的资料」，或直接以教材为准。</p>
    <ol v-else class="evlist">
      <li v-for="(item, index) in citations" :key="index">
        <button type="button" class="evitem" :class="{ 'evitem--on': isActive(item) }" :title="'查看片段：' + item.docTitle" @click="emit('cite', item)">
          <span class="evno">[{{ index + 1 }}]</span>
          <span class="evtitle">{{ item.docTitle }}</span>
          <span v-if="item.page" class="evpage">p.{{ item.page }}</span>
        </button>
        <p v-if="isActive(item)" class="evsnippet">{{ item.snippet || '（没有可用片段）' }}</p>
      </li>
    </ol>
  </section>

  <section class="side">
    <h4 class="side__t">自测错题</h4>
    <p v-if="!wrongOpen" class="evidence">这次自测做错的题记下来会进错题本，练习页能接着复习。</p>
    <AppButton v-if="!wrongOpen" size="sm" variant="outline" @click="wrongOpen = true">记一道错题</AppButton>
    <div v-else class="wform">
      <textarea v-model="wStem" class="winput" rows="2" placeholder="题干（必填）" />
      <input v-model="wPoint" class="winput" placeholder="知识点（选填，如：二叉树遍历）" />
      <textarea v-model="wExp" class="winput" rows="2" placeholder="正确思路 / 解析（选填）" />
      <div class="next">
        <AppButton size="sm" :disabled="savingWrong || wStem.trim().length < 2" @click="saveWrong">记入错题本</AppButton>
        <AppButton size="sm" variant="ghost" @click="wrongOpen = false">收起</AppButton>
      </div>
      <p v-if="wrongMsg" class="grp__note" :class="{ 'grp__note--bad': wrongBad }">{{ wrongMsg }}</p>
    </div>
  </section>

  <section class="side">
    <h4 class="side__t">接着可以</h4>
    <div class="next">
      <AppButton size="sm" variant="outline" @click="goPractice">去错题本</AppButton>
      <AppButton
        v-for="item in followUps"
        :key="item.label"
        size="sm"
        variant="soft"
        :disabled="busy"
        @click="emit('pick', item.prompt)"
      >
        {{ item.label }}
      </AppButton>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { AgentArtifactCard, AppButton } from '@superedu/ui';
import { addCustomWrong, keepArtifactToLibrary } from '@superedu/sdk';
import type { ArtifactRef, Citation } from '@superedu/sdk';
import { artifactUrl } from '../../app/api-client.ts';

const router = useRouter();

const props = defineProps<{
  artifacts: ArtifactRef[];
  citations: Citation[];
  previewUrl: string;
  busy: boolean;
  /** 当前展开片段的依据：由对话里点证据或右栏里点条目定位 */
  activeCitation?: Citation | null;
}>();

const emit = defineEmits<{
  preview: [url: string];
  closePreview: [];
  pick: [prompt: string];
  cite: [source: Citation];
}>();

function isActive(item: Citation): boolean {
  const active = props.activeCitation;
  return Boolean(active) && active?.docId === item.docId && active?.snippet === item.snippet;
}

const notice = ref('');
const noticeBad = ref(false);
const saving = ref('');
const kept = ref<Record<string, boolean>>({});

/** 错题本是独立的状态机页面（题库/作答/错题回看），从对话直接跳过去接着复习 */
function goPractice(): void {
  void router.push('/practice');
}

/** 作品（可直接看的交互页）与资料（文档/表格等）分开列，学生一眼知道哪个能点开 */
const groups = computed(() => {
  const isWork = (a: ArtifactRef): boolean =>
    ['animation', 'courseware', 'html', 'page', 'web'].includes(String(a.type)) || /\.html?$/i.test(a.fileName ?? '');
  const work = props.artifacts.filter(isWork);
  const docs = props.artifacts.filter((a) => !isWork(a));
  return [
    { key: 'work', label: '作品', items: work },
    { key: 'docs', label: '资料', items: docs },
  ].filter((g) => g.items.length > 0);
});

async function keep(fileName: string): Promise<void> {
  if (kept.value[fileName]) return;
  saving.value = fileName;
  notice.value = '';
  try {
    const res = await keepArtifactToLibrary(fileName);
    kept.value = { ...kept.value, [fileName]: true };
    notice.value = '已存到「我的资料 · ' + res.name + '」';
    noticeBad.value = false;
  } catch (err) {
    notice.value = '保存失败：' + (err instanceof Error ? err.message : String(err));
    noticeBad.value = true;
  } finally {
    saving.value = '';
  }
}

const wrongOpen = ref(false);
const wStem = ref('');
const wPoint = ref('');
const wExp = ref('');
const savingWrong = ref(false);
const wrongMsg = ref('');
const wrongBad = ref(false);

async function saveWrong(): Promise<void> {
  const stem = wStem.value.trim();
  if (stem.length < 2) return;
  savingWrong.value = true;
  wrongMsg.value = '';
  try {
    await addCustomWrong({ stem, knowledgePoint: wPoint.value.trim(), explanation: wExp.value.trim() });
    wrongMsg.value = '已记入错题本，可在「练习与错题」里复习';
    wrongBad.value = false;
    wStem.value = '';
    wPoint.value = '';
    wExp.value = '';
    wrongOpen.value = false;
  } catch (err) {
    wrongMsg.value = '记入失败：' + (err instanceof Error ? err.message : String(err));
    wrongBad.value = true;
  } finally {
    savingWrong.value = false;
  }
}

/** 追问按钮跟着当前产物走：已经看过动画就推自测，还没有动画就推「做成动画」 */
const followUps = computed(() => {
  const hasVisual = props.artifacts.some((item) => item.type === 'animation' || item.type === 'courseware');
  const list = hasVisual
    ? [{ label: '出两道题检验我', prompt: '围绕刚才这个演示出 2 道同类变式题，我做完再逐题讲评' }]
    : [{ label: '把它做成动画', prompt: '把刚才讲的内容做成可交互动画网页，我要能暂停、单步走' }];
  list.push({ label: '换一种讲法', prompt: '刚才那段我没听懂，换一种讲法再讲一遍，多用生活例子' });
  return list;
});
</script>

<style scoped>
.side { display: grid; gap: var(--space-2); margin-bottom: var(--space-4); }
.side__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); min-width: 0; }
.side__t { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); font-weight: var(--font-weight-semibold); }
.side__url { flex: 1; min-width: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview__frame { width: 100%; height: 360px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
.evidence { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-secondary); white-space: pre-wrap; }
.evlist { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.evitem {
  display: flex; align-items: baseline; gap: 6px; width: 100%; padding: 4px 6px;
  border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent;
  color: var(--color-text-secondary); font-size: var(--font-size-xs); text-align: left; cursor: pointer;
}
.evitem:hover { background: var(--color-surface-hover); color: var(--color-text-primary); }
.evitem--on { border-color: var(--color-border); background: var(--color-primary-soft); color: var(--color-text-primary); }
.evno { flex: none; color: var(--color-text-tertiary); }
.evtitle { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evpage { flex: none; color: var(--color-text-tertiary); }
.evsnippet {
  margin: 4px 0 4px 6px; padding: 6px 10px; border-left: 2px solid var(--color-primary);
  border-radius: var(--radius-xs); background: var(--color-code-bg);
  font-size: var(--font-size-xs); line-height: 1.65; color: var(--color-text-secondary);
  white-space: pre-wrap; word-break: break-word;
}
.next { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.grp { display: grid; gap: 4px; }
.grp__t { margin: 0; font-size: 11px; color: var(--color-text-tertiary); }
.grp__note { margin: 0; font-size: 11px; color: var(--color-text-secondary); }
.grp__note--bad { color: var(--color-danger); }
.art { display: grid; gap: 2px; }
.wform { display: grid; gap: 6px; }
.winput {
  width: 100%; padding: 6px 8px; font-size: var(--font-size-xs); font-family: inherit;
  color: var(--color-text-primary); background: var(--color-surface);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); resize: vertical;
}
.winput:focus { outline: none; border-color: var(--color-primary); }
</style>