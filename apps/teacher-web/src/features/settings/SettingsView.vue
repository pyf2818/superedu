<!-- 设置中心：设置中心。主题本地即时生效并同步到账户偏好；密钥只上行 -->
<template>
  <AppPage :title="'设置中心'" :subtitle="'外观、模型与算力、通知与隐私；影响教师端全部工作台'">
    <p v-if="message" class="hint">{{ message }}</p>
    <SettingsSections v-if="prefs" :prefs="prefs" :status="status" :theme-mode="mode" :resolved="resolved"
      :busy="busy" :test-text="testText" @theme="applyTheme" @save="save" @key="key" @test="test" />
    <p v-else class="hint">正在读取设置…</p>
    <PrefsHistory :versions="versions" :busy="busy" @rollback="rollback" />
    <AppCard title="账号信息">
      <p class="hint">当前角色：{{ prefs?.role === 'teacher' ? '教师' : '学生' }}（演示身份，接入统一认证后由登录态提供）</p>
      <p class="hint">最近保存：{{ prefs?.updatedAt?.slice(0, 16).replace('T', ' ') ?? '-' }}</p>
    </AppCard>
  </AppPage>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { AppCard, AppPage, PrefsHistory, SettingsSections, useTheme } from '@superedu/ui';
import {
  fetchPrefs, fetchPrefsVersions, rollbackPrefs, savePrefs, setModelKey, testModel,
  type ModelStatus, type PrefsVersionView, type SettingsPatch, type UserPrefs,
} from '@superedu/sdk';

const { mode, resolved, setMode } = useTheme();
const prefs = ref<UserPrefs | null>(null);
const versions = ref<PrefsVersionView[]>([]);
const status = ref<ModelStatus>({ activeLabel: '-', applied: true, savedProfile: false, hint: '' });
const busy = ref(false);
const message = ref('');
const testText = ref('');

async function load(): Promise<void> {
  const data = await fetchPrefs();
  prefs.value = data.prefs;
  status.value = data.status;
  await loadVersions();
}

async function loadVersions(): Promise<void> {
  try {
    const data = await fetchPrefsVersions();
    versions.value = data.versions;
  } catch {
    versions.value = [];
  }
}

/** 回滚：只恢复偏好；服务端会记为一条新版本，便于继续往前/往后回滚 */
async function rollback(version: number): Promise<void> {
  busy.value = true;
  try {
    const data = await rollbackPrefs(version);
    prefs.value = data.prefs;
    status.value = data.status;
    setMode(data.prefs.theme);
    await loadVersions();
    message.value = '已回滚到 v' + data.from.version + '（' + data.from.at.slice(0, 16).replace('T', ' ') + '）；密钥不参与回滚';
  } catch (err) {
    message.value = '回滚失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { load().catch((err: Error) => { message.value = '读取设置失败：' + err.message; }); });

async function applyTheme(next: 'system' | 'light' | 'dark'): Promise<void> {
  setMode(next);
  await save({ theme: next });
}

async function save(patch: SettingsPatch): Promise<void> {
  busy.value = true;
  try {
    const data = await savePrefs(patch);
    prefs.value = data.prefs;
    status.value = data.status;
    message.value = '已保存';
  } catch (err) {
    message.value = '保存失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function key(payload: { action: 'set' | 'clear'; apiKey?: string }): Promise<void> {
  busy.value = true;
  try {
    const data = await setModelKey(payload.action, payload.apiKey);
    if (prefs.value) prefs.value = { ...prefs.value, model: data.model };
    status.value = data.status;
    message.value = payload.action === 'set' ? '密钥已保存（界面只显示掩码）' : '密钥已删除';
  } catch (err) {
    message.value = '密钥操作失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}

async function test(): Promise<void> {
  busy.value = true;
  testText.value = '正在测试…';
  try {
    const data = await testModel();
    testText.value = data.result.status + ' · ' + data.result.detail + (data.result.latencyMs !== undefined ? '（' + data.result.latencyMs + 'ms）' : '');
  } catch (err) {
    testText.value = '测试失败：' + (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: var(--space-2); }
</style>
