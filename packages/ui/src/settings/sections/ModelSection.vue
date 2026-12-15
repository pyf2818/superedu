<!-- 模型与算力：接入方式与密钥分开保存；密钥只上行，界面永远只见掩码 -->
<template>
  <section>
    <h2 class="set-h2">模型与算力</h2>
    <p class="set-lead">当前生效模型：{{ ctx.status.activeLabel }}。{{ ctx.status.hint }}</p>

    <div class="set-group">
      <SettingsRow title="接入方式" desc="本产品不自带内置模型：填好模型名与接口地址并重启后端服务后，任务才会真正由模型执行。">
        <div class="set-seg">
          <button v-for="item in PROVIDERS" :key="item.value" type="button"
            :class="{ 'is-on': provider === item.value }" :disabled="ctx.busy" @click="provider = item.value">{{ item.label }}</button>
        </div>
      </SettingsRow>
      <SettingsRow title="模型名与地址" desc="本机部署填 http://127.0.0.1:11434/v1 这类地址；云端填服务商给的 baseUrl。" stack>
        <div class="set-grid2">
          <label class="set-lab">模型名<input v-model="model" class="set-field set-field--wide" placeholder="qwen2.5:7b / gpt-4o-mini" /></label>
          <label class="set-lab">接口地址<input v-model="baseUrl" class="set-field set-field--wide" placeholder="https://api.example.com/v1" /></label>
          <label class="set-lab">部署位置
            <select v-model="kind" class="set-field set-field--wide">
              <option value="remote">云端</option>
              <option value="local">本机 / 校内</option>
            </select>
          </label>
        </div>
      </SettingsRow>
      <SettingsRow title="API Key" :desc="ctx.prefs.model.hasKey ? '已保存密钥 ' + (ctx.prefs.model.keyMasked ?? '') + '；重新输入即替换，明文不回传。' : '本机自建模型可留空；云端服务需要填。'">
        <input v-model="apiKey" class="set-field" type="password" autocomplete="off" placeholder="粘贴密钥" style="width: 180px" />
        <AppButton size="sm" :disabled="ctx.busy || !canSaveKey" @click="saveKey">保存密钥</AppButton>
        <AppButton size="sm" variant="outline" :disabled="ctx.busy || !ctx.prefs.model.hasKey" @click="emit('key', { action: 'clear' })">删除</AppButton>
      </SettingsRow>
    </div>

    <div class="set-row__c" style="justify-content: flex-start; margin-top: 12px">
      <AppButton size="sm" :disabled="ctx.busy" @click="saveModel">保存模型配置</AppButton>
      <AppButton size="sm" variant="outline" :disabled="ctx.busy" @click="emit('test')">测试连通性</AppButton>
      <span v-if="ctx.testText" class="set-note">{{ ctx.testText }}</span>
    </div>

    <p class="set-note">保存的配置需重启后端服务后生效；「测试连通性」会真实发起一次 1 token 探针请求，失败会把原因原样带回。</p>

    <h2 class="set-h2">生图模型</h2>
    <p class="set-lead">
      课件插图、示意图由它出图。未开启或未填地址时，agent 会明确提示「未配置生图模型」，不会返回占位图。
      当前状态：{{ ctx.prefs.image.enabled ? '已开启' : '已关闭' }} · {{ ctx.prefs.image.hasKey ? '密钥已保存 ' + (ctx.prefs.image.keyMasked ?? '') : '未保存密钥' }}
    </p>
    <div class="set-group">
      <SettingsRow title="接入方式" desc="OpenAI 兼容（/images/generations）与 SD WebUI 可直接出图；ComfyUI 需工作流，当前如实拒绝">
        <div class="set-seg">
          <button v-for="item in IMAGE_PROVIDERS" :key="item.value" type="button"
            :class="{ 'is-on': imageProvider === item.value }" :disabled="ctx.busy" @click="imageProvider = item.value">{{ item.label }}</button>
        </div>
      </SettingsRow>
      <SettingsRow title="模型与尺寸" desc="尺寸按 WxH 填写（64 的倍数，边长 256–2048），后端会收敛到白名单" stack>
        <div class="set-grid2">
          <label class="set-lab">模型名<input v-model="imageModel" class="set-field set-field--wide" placeholder="gpt-image-1 / sd_xl_base_1.0" /></label>
          <label class="set-lab">接口地址<input v-model="imageBaseUrl" class="set-field set-field--wide" placeholder="https://api.example.com/v1" /></label>
          <label class="set-lab">出图尺寸<input v-model="imageSize" class="set-field set-field--wide" placeholder="1024x1024" /></label>
          <label class="set-lab">启用
            <select v-model="imageEnabled" class="set-field set-field--wide">
              <option :value="false">关闭</option>
              <option :value="true">开启</option>
            </select>
          </label>
        </div>
      </SettingsRow>
      <SettingsRow title="生图 API Key" desc="与对话密钥分开保存：一个模型的 key 不能替另一个签名">
        <input v-model="imageKey" class="set-field" type="password" autocomplete="off" placeholder="粘贴生图密钥" style="width: 180px" />
        <AppButton size="sm" :disabled="ctx.busy || imageKey.trim().length < 8" @click="saveImageKey">保存密钥</AppButton>
        <AppButton size="sm" variant="outline" :disabled="ctx.busy || !ctx.prefs.image.hasKey" @click="emit('image-key', { action: 'clear' })">删除</AppButton>
      </SettingsRow>
    </div>
    <div class="set-row__c" style="justify-content: flex-start; margin-top: 12px">
      <AppButton size="sm" :disabled="ctx.busy" @click="saveImage">保存生图配置</AppButton>
      <AppButton size="sm" variant="outline" :disabled="ctx.busy" @click="emit('image-test')">测试生图连通性</AppButton>
      <span v-if="ctx.imageTestText" class="set-note">{{ ctx.imageTestText }}</span>
    </div>

    <h2 class="set-h2">能力位路由</h2>
    <CapabilityRouting
      :ctx="ctx"
      @save="(patch) => emit('save', patch)"
      @route-test="(capability) => emit('route-test', capability)"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppButton from '../../primitives/AppButton.vue';
import SettingsRow from '../SettingsRow.vue';
import CapabilityRouting from './CapabilityRouting.vue';
import type { SettingsContext } from '../types.ts';
import type { ImageProvider, ModelCapability, ModelProvider, SettingsPatch } from '@superedu/sdk';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{
  save: [patch: SettingsPatch];
  key: [payload: { action: 'set' | 'clear'; apiKey?: string }];
  test: [];
  'image-key': [payload: { action: 'set' | 'clear'; apiKey?: string }];
  'image-test': [];
  'route-test': [capability: ModelCapability];
}>();

const PROVIDERS: Array<{ value: ModelProvider; label: string }> = [
  { value: 'openai-compat', label: 'OpenAI 兼容' },
  { value: 'ollama', label: 'Ollama' },
  { value: 'custom', label: '其它自建' },
];

const provider = ref<ModelProvider>(props.ctx.prefs.model.provider);
const model = ref(props.ctx.prefs.model.model);
const baseUrl = ref(props.ctx.prefs.model.baseUrl);
const kind = ref<'remote' | 'local'>(props.ctx.prefs.model.kind);
const apiKey = ref('');

// 保存后服务端会回一份新偏好：用同一份数据把表单对齐，避免界面停在旧值
watch(() => props.ctx.prefs.model, (next) => {
  provider.value = next.provider;
  model.value = next.model;
  baseUrl.value = next.baseUrl;
  kind.value = next.kind;
  apiKey.value = '';
});

const canSaveKey = computed(() => apiKey.value.trim().length >= 8);

function saveModel(): void {
  emit('save', { model: { ...props.ctx.prefs.model, provider: provider.value, model: model.value.trim(), baseUrl: baseUrl.value.trim(), kind: kind.value } });
}

function saveKey(): void {
  emit('key', { action: 'set', apiKey: apiKey.value.trim() });
}

const IMAGE_PROVIDERS: Array<{ value: ImageProvider; label: string }> = [
  { value: 'openai-images', label: 'OpenAI 兼容' },
  { value: 'dashscope', label: '百炼 / DashScope' },
  { value: 'sd-webui', label: 'SD WebUI' },
  { value: 'comfyui', label: 'ComfyUI' },
];

const imageProvider = ref<ImageProvider>(props.ctx.prefs.image.provider);
const imageModel = ref(props.ctx.prefs.image.model);
const imageBaseUrl = ref(props.ctx.prefs.image.baseUrl);
const imageSize = ref(props.ctx.prefs.image.size);
const imageEnabled = ref(props.ctx.prefs.image.enabled);
const imageKey = ref('');

watch(() => props.ctx.prefs.image, (next) => {
  imageProvider.value = next.provider;
  imageModel.value = next.model;
  imageBaseUrl.value = next.baseUrl;
  imageSize.value = next.size;
  imageEnabled.value = next.enabled;
  imageKey.value = '';
});

function saveImage(): void {
  emit('save', {
    image: {
      ...props.ctx.prefs.image,
      enabled: imageEnabled.value,
      provider: imageProvider.value,
      model: imageModel.value.trim(),
      baseUrl: imageBaseUrl.value.trim(),
      size: imageSize.value.trim(),
    },
  });
}

function saveImageKey(): void {
  emit('image-key', { action: 'set', apiKey: imageKey.value.trim() });
}
</script>