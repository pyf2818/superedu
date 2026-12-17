<!-- 复核队列：把命中词、理由与判定等级一次摊开，审核人不必猜 -->
<template>
  <AppCard title="人工复核队列" :description="'待处理 ' + pending + ' 项 · 结论只由人给出'">
    <div class="tabs">
      <button
        v-for="tab in TABS"
        :key="tab.value"
        class="tab"
        :class="{ 'tab--on': tab.value === status }"
        @click="emit('filter', tab.value)"
      >
        {{ tab.label }}
      </button>
    </div>
    <div v-for="item in items" :key="item.id" class="item">
      <div class="item__head">
        <AppTag :tone="tagTone(item)">{{ tagLabel(item) }}</AppTag>
        <span class="item__title">{{ item.title || '未命名' }}</span>
        <span class="item__meta">{{ kindLabel(item.kind) }} · {{ item.ownerId }}</span>
      </div>
      <p v-if="item.source === 'report'" class="item__report">
        用户举报 · 举报人 {{ item.reporterId }} · 理由：{{ item.reportReason }} · 对象 {{ item.refId }}
      </p>
      <p class="item__excerpt">{{ item.excerpt }}</p>
      <p class="item__hits">
        <template v-if="item.hits.length">命中：<span v-for="hit in item.hits" :key="hit.word" class="hit">{{ hit.word }}（{{ hit.reason }}）</span></template>
        <template v-else>未命中内容安全词表，按举报理由人工判断</template>
      </p>
      <div class="item__acts">
        <input v-model="notes[item.id]" class="field" placeholder="处理意见（写入审计）" />
        <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('decide', item.id, 'rejected', notes[item.id] ?? '')">{{ rejectLabel(item) }}</AppButton>
        <AppButton size="sm" :disabled="busy" @click="emit('decide', item.id, 'approved', notes[item.id] ?? '')">{{ approveLabel(item) }}</AppButton>
      </div>
    </div>
    <p v-if="!items.length" class="empty">该状态下没有待处理项。</p>
  </AppCard>
</template><script setup lang="ts">
import { reactive } from 'vue';
import { AppButton, AppCard, AppTag } from '@superedu/ui';
import type { ReviewItemView } from '../../../app/api-client.ts';

type ReviewStatus = 'pending' | 'approved' | 'rejected';

defineProps<{ items: ReviewItemView[]; status: ReviewStatus; pending: number; busy: boolean }>();

const emit = defineEmits<{
  decide: [id: string, status: 'approved' | 'rejected', note: string];
  filter: [status: ReviewStatus];
}>();

const TABS: { value: ReviewStatus; label: string }[] = [
  { value: 'pending', label: '待处理' },
  { value: 'approved', label: '已放行' },
  { value: 'rejected', label: '已驳回' },
];

const notes = reactive<Record<string, string>>({});

const KIND_LABELS: Record<ReviewItemView['kind'], string> = {
  'kb-document': '知识库资料',
  'practice-set': '题目集',
  'plaza-post': '广场帖子（用户举报）',
  'plaza-comment': '广场评论（用户举报）',
};

function kindLabel(kind: ReviewItemView['kind']): string {
  return KIND_LABELS[kind] ?? kind;
}

/** 举报入队的项按「用户举报」显示，避免把举报说成「命中词表」 */
function tagLabel(item: ReviewItemView): string {
  if (item.source === 'report') return item.verdict === 'blocked' ? '用户举报 · 另命中拦截词' : '用户举报待复核';
  return item.verdict === 'blocked' ? '命中拦截词' : '命中观察词';
}

function tagTone(item: ReviewItemView): 'danger' | 'warning' {
  return item.verdict === 'blocked' ? 'danger' : 'warning';
}

/** 举报项的动作语义：驳回＝下架内容，放行＝举报不成立 */
function rejectLabel(item: ReviewItemView): string {
  return item.source === 'report' ? '举报成立 · 下架' : '驳回';
}

function approveLabel(item: ReviewItemView): string {
  return item.source === 'report' ? '举报不成立 · 保留' : '放行';
}
</script><style scoped>
.tabs { display: flex; gap: var(--space-1, 4px); margin-bottom: var(--space-3); }
.tab { padding: 4px var(--space-2); font-size: var(--font-size-xs); border: 1px solid var(--color-border);
  border-radius: var(--radius-pill, 999px); background: transparent; color: var(--color-text-secondary); cursor: pointer; }
.tab--on { border-color: var(--color-primary); color: var(--color-primary); }
.item { padding: var(--space-3) 0; border-top: 1px solid var(--color-border); }
.item__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.item__title { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.item__excerpt { margin: var(--space-2) 0 0; font-size: var(--font-size-sm); color: var(--color-text-secondary); }
.item__report { margin: var(--space-1, 4px) 0 0; font-size: var(--font-size-xs); color: var(--color-primary); }
.item__hits { margin: var(--space-1, 4px) 0 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.hit { margin-right: var(--space-2); }
.item__acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-2); }
.field { flex: 1; min-width: 140px; padding: 4px var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-xs); background: var(--color-surface); color: var(--color-text-primary); }
.empty { padding: var(--space-3) 0; font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>