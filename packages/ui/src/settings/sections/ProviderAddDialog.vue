<!-- 添加供应商弹窗：只收必要四项，保存时立刻真实拉取模型清单；失败不关窗，让用户改完再试 -->
<template>
  <div v-if="open" class="pv__mask" @click.self="close">
    <div class="pv__dialog" role="dialog" aria-label="添加供应商">
      <header class="pv__dlghead">
        <strong>添加供应商</strong>
        <button type="button" class="pv__x" title="关闭" @click="close"><AppIcon name="close" :size="13" /></button>
      </header>
      <label class="set-lab">名称
        <input v-model="form.name" class="set-field set-field--wide" placeholder="例如 校内 Qwen / OpenAI" />
      </label>
      <label class="set-lab">接口地址
        <input v-model="form.baseUrl" class="set-field set-field--wide" placeholder="https://api.example.com/v1" />
      </label>
      <label class="set-lab">密钥
        <input v-model="form.apiKey" class="set-field set-field--wide" type="password" autocomplete="off" placeholder="本机自建可留空；云端请粘贴密钥" />
      </label>
      <label class="set-lab">类型
        <select v-model="form.kind" class="set-field set-field--wide">
          <option value="openai-compat">OpenAI 兼容（/v1/models）</option>
          <option value="ollama">Ollama（/api/tags）</option>
          <option value="custom">自建网关（同 OpenAI 兼容）</option>
        </select>
      </label>
      <p v-if="error" class="pv__formerr">{{ error }}</p>
      <footer class="pv__dlgfoot">
        <button type="button" class="pv__btn" :disabled="busy" @click="close">取消</button>
        <button type="button" class="pv__btn pv__btn--primary" :disabled="busy || !canSubmit" @click="submit">
          {{ busy ? '正在拉取…' : '保存并拉取模型' }}
        </button>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from '../../primitives/AppIcon.vue';
import { createProvider, type ProviderKind, type ProviderView } from '@superedu/sdk';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  (e: 'close'): void;
  /** 保存成功即回传（拉取是否成功由调用方按 pullError 决定文案） */
  (e: 'created', payload: { item: ProviderView; pullError: string | null }): void;
}>();

const busy = ref(false);
const error = ref('');
const form = ref<{ name: string; baseUrl: string; apiKey: string; kind: ProviderKind }>({
  name: '', baseUrl: '', apiKey: '', kind: 'openai-compat',
});
const canSubmit = computed(() => form.value.name.trim().length > 0 && form.value.baseUrl.trim().length > 0);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    form.value = { name: '', baseUrl: '', apiKey: '', kind: 'openai-compat' };
    error.value = '';
  },
);

function close(): void {
  if (busy.value) return;
  emit('close');
}

async function submit(): Promise<void> {
  if (!canSubmit.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const res = await createProvider({
      name: form.value.name.trim(),
      baseUrl: form.value.baseUrl.trim(),
      apiKey: form.value.apiKey.trim() || undefined,
      kind: form.value.kind,
    });
    emit('created', { item: res.item, pullError: res.pullError });
    // 拉取失败也关窗：供应商已经落地，回到列表点「刷新清单」即可重试，这里留着反而挡住视线
    emit('close');
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}
</script>

<style>
@import '../provider-section.css';
</style>