<!-- 通用：打开时落在哪、新任务能不能写、会话列表留多少 —— 都是「每天都要用一次」的默认值 -->
<template>
  <section>
    <h2 class="set-h2">通用</h2>
    <p class="set-lead">这些偏好决定「打开工作台后默认是什么样」，随账号保存，换台电脑登录也是同一套。</p>

    <p class="set-h3">启动</p>
    <div class="set-group">
      <SettingsRow title="启动页" desc="从登录页或刷新后先落到哪一页；不影响对话里跳转。">
        <div class="set-seg">
          <button v-for="item in STARTS" :key="item.value" type="button"
            :class="{ 'is-on': ctx.prefs.workbench.startPage === item.value }"
            :disabled="ctx.busy" @click="patch({ startPage: item.value })">{{ item.label }}</button>
        </div>
      </SettingsRow>
      <SettingsRow title="侧栏默认折叠" desc="把宽度让给对话区；需要时仍可手动展开。">
        <SettingsSwitch :model-value="ctx.prefs.workbench.compactSidebar" label="侧栏默认折叠"
          @update:model-value="(v) => patch({ compactSidebar: v })" />
      </SettingsRow>
    </div>

    <p class="set-h3">任务默认值</p>
    <div class="set-group">
      <SettingsRow title="新任务默认写权限"
        desc="只读表示 Agent 只能在内存里算、不落文件；工作区可写表示能在本机工作区内建文件与产物。">
        <div class="set-seg">
          <button type="button" :class="{ 'is-on': ctx.prefs.workbench.defaultSandbox === 'workspace-write' }"
            :disabled="ctx.busy" @click="patch({ defaultSandbox: 'workspace-write' })">工作区可写</button>
          <button type="button" :class="{ 'is-on': ctx.prefs.workbench.defaultSandbox === 'read-only' }"
            :disabled="ctx.busy" @click="patch({ defaultSandbox: 'read-only' })">只读</button>
        </div>
      </SettingsRow>
      <SettingsRow title="会话列表条数" desc="左侧最近会话保留几条；超出的会话仍可在「任务与空间」里找到。">
        <div class="set-seg">
          <button v-for="size in SIZES" :key="size" type="button"
            :class="{ 'is-on': ctx.prefs.workbench.sessionListSize === size }"
            :disabled="ctx.busy" @click="patch({ sessionListSize: size })">{{ size }} 条</button>
        </div>
      </SettingsRow>
      <SettingsRow title="产物生成后自动打开" desc="关闭后只在对话里提示「产物已生成」，不自动弹预览。">
        <SettingsSwitch :model-value="ctx.prefs.workbench.autoOpenArtifact" label="产物生成后自动打开"
          @update:model-value="(v) => patch({ autoOpenArtifact: v })" />
      </SettingsRow>
    </div>

    <p class="set-note">每次保存都会记一条版本（见「版本与回滚」），改错了可以回退到上一版。</p>
  </section>
</template>

<script setup lang="ts">
import SettingsRow from '../SettingsRow.vue';
import SettingsSwitch from '../SettingsSwitch.vue';
import type { SettingsContext } from '../types.ts';
import type { SettingsPatch, StartPage, WorkbenchPref } from '@superedu/sdk';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{ save: [patch: SettingsPatch] }>();

const STARTS: Array<{ value: StartPage; label: string }> = [
  { value: 'home', label: '新建任务' },
  { value: 'teaching', label: '教学对话' },
  { value: 'office', label: '办公对话' },
  { value: 'competition', label: '竞赛对话' },
];
const SIZES = [5, 10, 20];

function patch(part: Partial<WorkbenchPref>): void {
  emit('save', { workbench: { ...props.ctx.prefs.workbench, ...part } });
}
</script>