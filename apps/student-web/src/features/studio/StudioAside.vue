<!--
  Studio 右栏：动画窗口 / 产物 / 引用依据 / 接着可以。
  「接着可以」是连续对话的推进器：点一下把话填进底部输入框，学生还能改两个字再发。
-->
<template>
  <section v-if="previewUrl" class="side">
    <header class="side__head">
      <span class="side__url">{{ previewUrl }}</span>
      <AppButton size="sm" variant="ghost" @click="emit('closePreview')">关闭</AppButton>
    </header>
    <iframe class="preview__frame" :src="previewUrl" sandbox="allow-scripts" title="讲解预览" />
  </section>

  <section v-if="artifacts.length" class="side">
    <h4 class="side__t">产物</h4>
    <AgentArtifactCard
      v-for="item in artifacts"
      :key="item.id"
      :artifact="item"
      :url="item.fileName ? artifactUrl(item.fileName) : undefined"
      @preview="emit('preview', $event)"
    />
  </section>

  <section class="side">
    <h4 class="side__t">依据什么</h4>
    <p class="evidence">{{ citationText }}</p>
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
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { AgentArtifactCard, AppButton } from '@superedu/ui';
import type { ArtifactRef, Citation } from '@superedu/sdk';
import { artifactUrl } from '../../app/api-client.ts';

const router = useRouter();

const props = defineProps<{
  artifacts: ArtifactRef[];
  citations: Citation[];
  previewUrl: string;
  busy: boolean;
}>();

const emit = defineEmits<{
  preview: [url: string];
  closePreview: [];
  pick: [prompt: string];
}>();

/** 错题本是独立的状态机页面（题库/作答/错题回看），从对话直接跳过去接着复习 */
function goPractice(): void {
  void router.push('/practice');
}

const citationText = computed(() => {
  if (!props.citations.length) return '本轮没有检索到课程资料：可以先把讲义上传到「我的资料」，或直接以教材为准。';
  return props.citations.map((item, index) => '[' + (index + 1) + '] ' + item.docTitle).join('\n');
});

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
.next { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
