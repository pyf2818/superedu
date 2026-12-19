<!-- 专家团面板：内置成员展示 + 自定义专家的查看 / 修改 / 新建 / 删除 -->
<template>
  <div class="mind__body">
    <div class="mind__bar">
      <span>内置专家 · {{ BUILTIN_EXPERTS.length }} 位 · 开专家团后按步骤自动分工</span>
      <button type="button" class="mind__btn" @click="startExpert()">+ 新建专家</button>
    </div>
    <article v-for="b in BUILTIN_EXPERTS" :key="b.id" class="mind__card">
      <div class="mind__cardTop"><strong>{{ b.name }}</strong><em>{{ EXPERT_PLATFORM_NAMES[b.platform] }}</em><em>{{ EXPERT_CAPABILITY_NAMES[b.capability] }}</em></div>
      <p>{{ b.role }}</p>
      <p class="mind__tools">工具：{{ b.tools.join('、') }}</p>
    </article>
    <div class="mind__bar" style="margin-top:4px"><span>我的专家 · {{ customExperts.length }} 位</span></div>
    <article v-for="e in customExperts" :key="e.id" class="mind__card">
      <template v-if="editing === e.id">
        <label class="mind__f"><span>名称</span><input v-model="form.name" class="mind__area" /></label>
        <label class="mind__f"><span>职责</span><textarea v-model="form.role" class="mind__area" rows="2" /></label>
        <label class="mind__f"><span>适用平台</span>
          <select v-model="form.platform" class="mind__area">
            <option v-for="(label, key) in EXPERT_PLATFORM_NAMES" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <label class="mind__f"><span>模型能力</span>
          <select v-model="form.capability" class="mind__area">
            <option v-for="(label, key) in EXPERT_CAPABILITY_NAMES" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <label class="mind__f"><span>工具白名单（逗号分隔）</span><input v-model="form.tools" class="mind__area" /></label>
        <div class="mind__cardFoot">
          <button type="button" class="mind__btn mind__btn--primary" @click="save()">保存</button>
          <button type="button" class="mind__btn" @click="editing = null">取消</button>
        </div>
      </template>
      <template v-else>
        <div class="mind__cardTop"><strong>{{ e.name }}</strong><em>{{ EXPERT_PLATFORM_NAMES[e.platform] || e.platform }}</em><em>{{ EXPERT_CAPABILITY_NAMES[e.capability] || e.capability }}</em></div>
        <p>{{ e.role }}</p>
        <p class="mind__tools">工具：{{ e.tools.join('、') || '（无，仅对话）' }}</p>
        <div class="mind__cardFoot">
          <button type="button" class="mind__btn mind__btn--sm" @click="startExpert(e)">修改</button>
          <button type="button" class="mind__btn mind__btn--sm" @click="remove(e.id)">删除</button>
        </div>
      </template>
    </article>
    <p v-if="error" class="mind__note">{{ error }}</p>
    <p v-if="!customExperts.length && !error" class="mind__note">还没有自定义专家。点「新建专家」加一位，开专家团时同平台步骤会优先派给它。</p>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import {
  BUILTIN_EXPERTS, EXPERT_CAPABILITY_NAMES, EXPERT_PLATFORM_NAMES, customExperts, expertsError as error,
  loadExperts, saveExpertList,
} from './expert-team.ts';
import type { ExpertView } from '@superedu/sdk';

const props = defineProps<{ platform: string }>();
const editing = ref<string | null>(null);
const form = reactive({ name: '', role: '', capability: 'reasoning.long', tools: '', platform: 'general' });

function startExpert(from?: ExpertView): void {
  if (from) {
    editing.value = from.id;
    Object.assign(form, { name: from.name, role: from.role, capability: from.capability, tools: from.tools.join(','), platform: from.platform });
  } else {
    editing.value = 'new';
    Object.assign(form, { name: '', role: '', capability: 'reasoning.long', tools: '', platform: props.platform });
  }
}

async function persist(next: ExpertView[]): Promise<void> {
  if (await saveExpertList(next)) editing.value = null;
}

async function save(): Promise<void> {
  const currentId = editing.value;
  const entry: ExpertView = {
    id: currentId && currentId !== 'new' ? currentId : 'x-' + Date.now(),
    name: form.name.trim() || '自定义专家',
    role: form.role.trim(),
    capability: form.capability as ExpertView['capability'],
    tools: form.tools.split(/[,\n]/).map((t) => t.trim()).filter(Boolean),
    platform: form.platform,
  };
  const next = currentId && currentId !== 'new'
    ? customExperts.value.map((e) => (e.id === entry.id ? entry : e))
    : [...customExperts.value, entry];
  await persist(next);
}

async function remove(id: string): Promise<void> {
  await persist(customExperts.value.filter((e) => e.id !== id));
}

onMounted(() => { if (!customExperts.value.length) void loadExperts(); });
</script>

<style scoped>
.mind__body { flex: 1 1 auto; min-height: 0; overflow: auto; display: grid; gap: 8px; align-content: start; }
.mind__f { display: grid; gap: 4px; font-size: 11px; color: var(--color-text-tertiary); }
.mind__area { width: 100%; padding: 7px 9px; font: inherit; font-size: var(--font-size-xs); line-height: 1.6; color: var(--color-text-primary); background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); resize: vertical; }
.mind__bar { display: flex; align-items: center; justify-content: space-between; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.mind__btn { padding: 5px 10px; font-size: 11px; color: var(--color-text-primary); background: var(--color-surface-hover); border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer; }
.mind__btn--sm { padding: 3px 8px; }
.mind__btn--primary { background: var(--color-primary); border-color: var(--color-primary); color: #fff; }
.mind__card { display: grid; gap: 4px; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); }
.mind__cardTop { display: flex; align-items: center; gap: 6px; font-size: var(--font-size-xs); }
.mind__cardTop em { font-style: normal; font-size: 10px; padding: 1px 5px; border-radius: var(--radius-full); border: 1px solid var(--color-border); color: var(--color-text-tertiary); }
.mind__card p { margin: 0; font-size: 11px; line-height: 1.55; color: var(--color-text-secondary); }
.mind__cardFoot { display: flex; gap: 6px; }
.mind__tools { font-size: 10px; color: var(--color-text-tertiary); }
.mind__note { margin: 0; font-size: 11px; color: var(--color-text-tertiary); }
</style>
