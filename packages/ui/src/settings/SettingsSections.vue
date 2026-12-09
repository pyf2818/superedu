<!-- 设置中心：外观 / 模型与算力 / 通知 / 隐私与数据。
     模型密钥只上行：界面永远只显示掩码，明文不落前端状态。 -->
<template>
  <div class="stack">
    <AppCard title="外观">
      <div class="row">
        <AppButton v-for="m in themeModes" :key="m" size="sm"
          :variant="themeMode === m ? 'primary' : 'outline'" @click="emit('theme', m)">
          {{ themeLabel(m) }}
        </AppButton>
      </div>
      <p class="hint">当前生效：{{ themeMode }} → {{ resolved }}。选择会同时写入本地存储与账户偏好。</p>
    </AppCard>

    <AppCard title="模型与算力">
      <p class="hint">当前生效模型：{{ status.activeLabel }}</p>
      <p class="hint" :class="{ warn: status.savedProfile && !status.applied }">{{ status.hint }}</p>
      <div class="grid2">
        <label class="lab">接入方式
          <select v-model="provider" class="field">
            <option value="offline-script">离线脚本模型（默认，仅验证流程）</option>
            <option value="openai-compat">OpenAI 兼容接口（云端）</option>
            <option value="ollama">Ollama 本机部署</option>
            <option value="custom">其它自建服务</option>
          </select>
        </label>
        <label class="lab">模型名
          <input v-model="model" class="field" placeholder="例如 qwen2.5:7b / gpt-4o-mini" />
        </label>
        <label class="lab">接口地址
          <input v-model="baseUrl" class="field" placeholder="例如 https://api.example.com/v1 或 http://127.0.0.1:11434/v1" />
        </label>
        <label class="lab">部署位置
          <select v-model="kind" class="field">
            <option value="remote">云端</option>
            <option value="local">本机/校内</option>
          </select>
        </label>
      </div>
      <div class="row">
        <input v-model="apiKey" class="field field--key" type="password" autocomplete="off"
          :placeholder="prefs.model.hasKey ? '已保存密钥 ' + (prefs.model.keyMasked ?? '') + '（重新输入即替换）' : '粘贴 API Key（本机模型可留空）'" />
        <AppButton size="sm" :disabled="busy || !canSaveKey" @click="saveKey">保存密钥</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy || !prefs.model.hasKey" @click="emit('key', { action: 'clear' })">删除密钥</AppButton>
      </div>
      <div class="row">
        <AppButton size="sm" @click="saveModel">保存模型配置</AppButton>
        <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('test')">测试连通性</AppButton>
        <span v-if="testText" class="hint">{{ testText }}</span>
      </div>
      <p class="hint">保存的配置需重启后端服务后生效；测试连通性会真实发起一次 1 token 探针请求。</p>
    </AppCard>

    <AppCard title="通知偏好">
      <label v-for="key in notifyKeys" :key="key" class="check">
        <input type="checkbox" :checked="prefs.notifications[key]" @change="toggle('notifications', key, $event)" />
        <span>{{ notifyLabels[key] }}</span>
      </label>
    </AppCard>

    <AppCard title="隐私与数据">
      <label v-for="key in privacyKeys" :key="key" class="check">
        <input type="checkbox" :checked="prefs.privacy[key]" @change="toggle('privacy', key, $event)" />
        <span>{{ privacyLabels[key] }}</span>
      </label>
      <p class="hint">知识库与广场的可见性由服务端在检索阶段过滤；关闭后仅影响你自己发布与订阅的行为。</p>
    </AppCard>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';
import { themeModes, type ThemeMode } from '../theme/useTheme.ts';
import type { ModelPref, ModelStatus, NotificationPref, PrivacyPref, SettingsPatch, UserPrefs } from '@superedu/sdk';

const props = defineProps<{
  prefs: UserPrefs;
  status: ModelStatus;
  themeMode: ThemeMode;
  resolved: 'light' | 'dark';
  busy?: boolean;
  testText?: string;
}>();

const emit = defineEmits<{
  theme: [mode: ThemeMode];
  save: [patch: SettingsPatch];
  key: [payload: { action: 'set' | 'clear'; apiKey?: string }];
  test: [];
}>();

const provider = ref<ModelPref['provider']>(props.prefs.model.provider);
const model = ref(props.prefs.model.model);
const baseUrl = ref(props.prefs.model.baseUrl);
const kind = ref(props.prefs.model.kind);
const apiKey = ref('');

const notifyLabels: Record<keyof NotificationPref, string> = {
  taskDone: '任务完成时提醒',
  approvalNeeded: '需要人工确认时提醒',
  plazaReply: '广场有人回复我',
  competitionDeadline: '赛事报名截止前提醒',
};
const privacyLabels: Record<keyof PrivacyPref, string> = {
  plazaPublishPublic: '我发布的内容默认全校可见',
  kbPublicRead: '允许学生检索我公开的知识库',
  sendDiagnostics: '发送匿名诊断信息帮助改进',
};
const notifyKeys = Object.keys(notifyLabels) as Array<keyof NotificationPref>;
const privacyKeys = Object.keys(privacyLabels) as Array<keyof PrivacyPref>;

const canSaveKey = computed(() => apiKey.value.trim().length >= 8);

function themeLabel(m: ThemeMode): string {
  return m === 'light' ? '浅色' : m === 'dark' ? '深色' : '跟随系统';
}

function saveModel(): void {
  emit('save', {
    model: {
      provider: provider.value,
      model: model.value.trim(),
      baseUrl: baseUrl.value.trim(),
      kind: kind.value,
      hasKey: props.prefs.model.hasKey,
    },
  });
}

function saveKey(): void {
  emit('key', { action: 'set', apiKey: apiKey.value.trim() });
  apiKey.value = '';
}

function toggle(group: 'notifications' | 'privacy', key: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  if (group === 'notifications') {
    emit('save', { notifications: { ...props.prefs.notifications, [key]: checked } });
    return;
  }
  emit('save', { privacy: { ...props.prefs.privacy, [key]: checked } });
}
</script>

<style scoped>
.stack { display: grid; gap: var(--space-3); }
.row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-2); }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-2); }
.lab { display: grid; gap: 4px; font-size: var(--font-size-xs); color: var(--color-text-secondary); }
.field { padding: var(--space-2); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
.field--key { flex: 1; min-width: 220px; }
.check { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-sm); margin-top: var(--space-2); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-top: var(--space-2); }
.warn { color: var(--color-warning); }
</style>
