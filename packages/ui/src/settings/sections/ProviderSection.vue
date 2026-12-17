<!--
  模型供应商：左侧供应商列表，右侧该供应商拉回来的模型清单。
  设计取舍（照着参考图但只留真有用的部分）：
  - 添加供应商只需「名字 + 接口地址 + 密钥」，保存即真实拉取 /models，拉到几个就是几个；
  - 测试按钮跑真推理探针（1 token），失败把服务商原话贴出来；
  - 开关只控制该模型在清单里是否可用，「设为主模型」写偏好后仍需重启后端生效，界面明说。
-->
<template>
  <section class="pv">
    <div class="pv__head">
      <div>
        <h2 class="set-h2">模型供应商</h2>
        <p class="set-lead">一个供应商 = 一套接口地址 + 一把密钥 + 它自己的模型清单。密钥只上行，界面只看得到掩码。</p>
      </div>
      <p v-if="message" class="pv__msg" :class="{ 'pv__msg--bad': messageBad }">{{ message }}</p>
    </div>

    <div class="pv__grid">
      <!-- 左：供应商列表 -->
      <aside class="pv__rail">
        <p class="pv__railtitle">供应商<span v-if="providers.length"> · {{ providers.length }}</span></p>
        <button
          v-for="item in providers"
          :key="item.id"
          type="button"
          class="pv__item"
          :class="{ 'is-on': item.id === activeId }"
          @click="select(item.id)"
        >
          <i class="pv__dot" :class="'pv__dot--' + dotOf(item)"></i>
          <span class="pv__itemname">{{ item.name }}</span>
          <span class="pv__count">{{ item.models.length }}</span>
        </button>
        <p v-if="!providers.length && !loading" class="pv__railnote">还没有供应商。添加一个，填地址和密钥就能拉到它的模型。</p>
        <button type="button" class="pv__add" :disabled="busy" @click="openAdd">
          <AppIcon name="plus" :size="13" />
          <span>添加供应商</span>
        </button>
      </aside>

      <!-- 右：详情与模型清单 -->
      <div class="pv__pane">
        <p v-if="loading" class="pv__state">正在读取供应商…</p>
        <div v-else-if="!active" class="pv__empty">
          <AppIcon name="grid" :size="28" />
          <strong>先添加一个供应商</strong>
          <span>支持 OpenAI 兼容接口、Ollama、以及自建网关。填好接口地址与密钥，保存时会自动拉取模型清单。</span>
          <button type="button" class="pv__add pv__add--big" @click="openAdd">添加供应商</button>
        </div>

        <template v-else>
          <header class="pv__detail">
            <div class="pv__logo" :style="{ '--pv-tone': toneOf(active) }">{{ active.name.slice(0, 1) }}</div>
            <div class="pv__meta">
              <div class="pv__nameline">
                <strong>{{ active.name }}</strong>
                <span class="pv__tag">{{ kindLabel(active.kind) }}</span>
                <span class="pv__state-tag" :class="'pv__state-tag--' + dotOf(active)">{{ stateLabel(active) }}</span>
              </div>
              <p class="pv__url">{{ active.baseUrl }}<span v-if="active.hasKey"> · 密钥 {{ active.keyMasked }}</span><span v-else> · 未存密钥</span></p>
            </div>
            <div class="pv__acts">
              <button
                type="button"
                class="pv__btn pv__btn--primary"
                :disabled="busy || probing || !active.models.length"
                :title="'逐个模型并发探活，先出结果的先显示'"
                @click="runTestAll"
              >{{ probing ? '测试中…' : '测试全部模型' }}</button>
              <button type="button" class="pv__btn" :disabled="busy" @click="runTest">测试连接</button>
              <button type="button" class="pv__btn" :disabled="busy" @click="refreshList">刷新清单</button>
              <button type="button" class="pv__btn" :disabled="busy" @click="activate">设为主模型</button>
              <button type="button" class="pv__btn pv__btn--danger" :disabled="busy" @click="askRemove">
                {{ confirmingRemove ? '确认删除？' : '删除' }}
              </button>
            </div>
          </header>

          <p v-if="active.status" class="pv__status" :class="'pv__status--' + active.status.state">
            {{ active.status.detail }}<span v-if="active.status.latencyMs"> · {{ active.status.latencyMs }}ms</span>
          </p>

          <div class="pv__toolbar">
            <span class="pv__count2">{{ active.models.length }} 个模型<span v-if="active.models.length"> · 启用 {{ enabledCount }}</span></span>
            <input v-model="keyword" class="set-field pv__search" placeholder="按模型名筛选" />
          </div>

          <ul v-if="filtered.length" class="pv__models">
            <li v-for="model in filtered" :key="model.id" class="pv__model">
              <span class="pv__modelname" :title="model.id">{{ model.label }}</span>
              <span
                v-if="probeOf(model.id)"
                class="pv__probe"
                :class="probeOf(model.id)?.ok ? 'pv__probe--ok' : 'pv__probe--bad'"
                :title="probeOf(model.id)?.message"
              >{{ probeOf(model.id)?.ok ? '可用' : '不可用' }} · {{ probeOf(model.id)?.latencyMs }}ms</span>
              <span v-else-if="probing" class="pv__probe">测试中…</span>
              <span v-else class="pv__ctx">{{ model.contextLength ? formatCtx(model.contextLength) + ' 上下文' : '上下文未标注' }}</span>
              <select
                class="pv__cap"
                :value="model.capability"
                :disabled="busy"
                :title="'用途分类：生图模型按这里选的分类生效，地址与密钥沿用本供应商'"
                @change="onCapabilityChange(model, $event)"
              >
                <option v-for="cap in MODEL_CAPABILITIES" :key="cap" :value="cap">{{ MODEL_CAPABILITY_LABELS[cap] }}</option>
              </select>
              <button
                type="button"
                class="pv__switch"
                :class="{ 'is-on': model.enabled }"
                :disabled="busy"
                :title="model.enabled ? '点击停用' : '点击启用'"
                @click="toggleModel(model)"
              ><i></i></button>
            </li>
          </ul>
          <p v-else-if="active.models.length" class="pv__state">没有匹配「{{ keyword }}」的模型。</p>
          <p v-else class="pv__state">
            这个供应商还没拉到模型。点右上「刷新清单」重试；如果一直为空，多半是接口地址少了 /v1，或者密钥没权限。
          </p>
        </template>
      </div>
    </div>

    <!-- 添加供应商：只收必要四项，保存即拉取 -->
    <ProviderAddDialog :open="adding" @close="adding = false" @created="onCreated" />
    <div class="pv__extra">
      <h3 class="set-h3">生图与能力位</h3>
      <p class="set-lead">
        生图模型就在上面的清单里：把某个模型的用途选成「生图」即可，地址与密钥沿用该供应商，不再单独填一遍。
        这样出图与对话共用一套凭据，也不会出现两处地址不一致。
        <br />当前生图模型：{{ imageModelLabel }}
      </p>
      <div class="set-group">
        <SettingsRow title="生图默认尺寸" desc="按 WxH 填写（64 的倍数，边长 256–2048），后端会收敛到白名单；只影响出图分辨率">
          <input v-model="imageSize" class="set-field" style="width: 140px" placeholder="1024x1024" />
          <button type="button" class="pv__btn pv__btn--primary" :disabled="busy || !imageSize.trim()" @click="saveImageSize">保存尺寸</button>
        </SettingsRow>
      </div>
      <ModelSection :ctx="props.ctx" @save="(patch) => emit('save', patch)" @route-test="(capability) => emit('route-test', capability)" />
    </div>
  </section>
</template><script setup lang="ts">
import AppIcon from '../../primitives/AppIcon.vue';
import SettingsRow from '../SettingsRow.vue';
import ProviderAddDialog from './ProviderAddDialog.vue';
import ModelSection from './ModelSection.vue';
import type { SettingsContext } from '../types.ts';
import { MODEL_CAPABILITIES, MODEL_CAPABILITY_LABELS, type ModelCapability, type SettingsPatch } from '@superedu/sdk';
import { useProviderSection } from '../useProviderSection.ts';

const props = defineProps<{ ctx: SettingsContext }>();
const emit = defineEmits<{
  save: [patch: SettingsPatch];
  'route-test': [capability: ModelCapability];
}>();

const {
  providers, activeId, loading, busy, keyword, message, messageBad, probeOf, probing, adding, confirmingRemove, active,
  enabledCount, filtered, kindLabel, dotOf, stateLabel, toneOf, formatCtx, select, openAdd, onCreated, runTest, runTestAll,
  refreshList, toggleModel, onCapabilityChange, imageModelLabel, imageSize, saveImageSize, activate, askRemove,
} = useProviderSection(props, emit);
</script><style>
@import '../provider-section.css';
</style>
