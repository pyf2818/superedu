/**
 * 脚手架生成器 26 · 共享 UI（用户广场 + 设置中心）（M5）
 * 教师端与学生端复用同一批组件，差异只通过 props 传入，避免两端各写一份逐渐走样。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const abs = join(ROOT, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
};

const U = 'packages/ui/src/';

w(U + 'plaza/index.ts', [
  "export { default as PostComposer } from './PostComposer.vue';",
  "export { default as PostCard } from './PostCard.vue';",
  '',
].join('\n'));

w(U + 'plaza/PostComposer.vue', `<!-- 发布器：标题/正文/标签/可见性；前端做长度提示，但不替代后端校验 -->
<template>
  <AppCard title="发布内容">
    <p class="hint">默认全校可见。请勿上传学生个人信息、未公开赛题与内部材料。</p>
    <input v-model="title" class="field" placeholder="标题，例如 函数参数传递怎么理解" />
    <textarea v-model="body" class="field field--area" rows="4" placeholder="正文：写清课程、进度和已经尝试过的做法"></textarea>
    <div class="row">
      <input v-model="tagText" class="field field--tag" placeholder="标签，用空格分隔" />
      <select v-model="visibility" class="field field--select">
        <option value="public">全校可见</option>
        <option value="course">仅课程内</option>
      </select>
      <AppButton size="sm" :disabled="busy || !canSubmit" @click="submit">发布</AppButton>
    </div>
    <p v-if="message" class="msg">{{ message }}</p>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';

const props = defineProps<{ busy?: boolean }>();
const emit = defineEmits<{
  submit: [payload: { title: string; body: string; tags: string[]; visibility: 'public' | 'course' }];
}>();

const title = ref('');
const body = ref('');
const tagText = ref('');
const visibility = ref<'public' | 'course'>('public');
const message = ref('');

const canSubmit = computed(() => title.value.trim().length >= 4 && body.value.trim().length >= 10);

function submit(): void {
  if (!canSubmit.value) {
    message.value = '标题至少 4 个字、正文至少 10 个字';
    return;
  }
  emit('submit', {
    title: title.value.trim(),
    body: body.value.trim(),
    tags: tagText.value.split(/\\s+/).map((t) => t.trim()).filter(Boolean).slice(0, 6),
    visibility: visibility.value,
  });
  message.value = '';
  title.value = '';
  body.value = '';
  tagText.value = '';
}

defineExpose({ markSent: (text: string) => { message.value = text; } });
void props;
</script>

<style scoped>
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.field { width: 100%; margin-bottom: var(--space-2); padding: var(--space-2);
  border: 1px solid var(--color-border); border-radius: var(--radius-sm);
  background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
.field--area { font-family: inherit; resize: vertical; }
.row { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.field--tag { flex: 1; min-width: 160px; margin-bottom: 0; }
.field--select { width: auto; margin-bottom: 0; }
.msg { margin-top: var(--space-2); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
</style>
`);

console.log('generator 26 (plaza ui part 1) done, files: ' + files.length);w(U + 'plaza/PostCard.vue', `<!-- 帖子卡片：点赞/收藏/关注/评论；评论按需展开，未展开时不假装已有内容 -->
<template>
  <AppCard>
    <div class="head">
      <div class="who">
        <span class="name">{{ post.author.name }}</span>
        <span class="sub">{{ post.author.subLabel ?? '用户' }}</span>
      </div>
      <div class="meta">
        <AppTag tone="neutral">{{ post.visibility === 'public' ? '全校可见' : '课程内' }}</AppTag>
        <span class="time">{{ post.createdAt.slice(0, 16).replace('T', ' ') }}</span>
      </div>
    </div>

    <h3 class="title">{{ post.title }}</h3>
    <p class="body">{{ post.body }}</p>
    <div v-if="post.tags.length" class="tags">
      <AppTag v-for="t in post.tags" :key="t" tone="neutral">{{ t }}</AppTag>
    </div>

    <div class="acts">
      <AppButton size="sm" :variant="post.likedByMe ? 'primary' : 'outline'" :disabled="busy" @click="emit('like')">
        点赞 {{ post.likeCount }}
      </AppButton>
      <AppButton size="sm" :variant="post.favoritedByMe ? 'primary' : 'outline'" :disabled="busy" @click="emit('favorite')">
        {{ post.favoritedByMe ? '已收藏' : '收藏' }}
      </AppButton>
      <AppButton size="sm" variant="ghost" :disabled="busy" @click="emit('toggleComments')">
        评论 {{ post.commentCount }}
      </AppButton>
      <AppButton
        v-if="post.author.role !== 'org'"
        size="sm" variant="ghost" :disabled="busy"
        @click="emit('follow', post.author.id)"
      >
        {{ following ? '已关注' : '关注作者' }}
      </AppButton>
    </div>

    <div v-if="commentsOpen" class="comments">
      <ul v-if="list.length" class="clist">
        <li v-for="c in list" :key="c.id" class="citem">
          <span class="cwho">{{ c.author.name }}<span v-if="c.parentId" class="creply">（回复）</span></span>
          <span class="cbody">{{ c.body }}</span>
          <span class="ctime">{{ c.createdAt.slice(0, 16).replace('T', ' ') }}</span>
          <button class="clink" type="button" @click="replyTo = c.id">回复</button>
        </li>
      </ul>
      <p v-else class="cempty">还没有评论。</p>
      <div class="cbox">
        <input v-model="draft" class="cinput" :placeholder="replyTo ? '回复这条评论…' : '写点具体的建议或问题…'" />
        <AppButton size="sm" :disabled="busy || draft.trim().length < 2" @click="send">发送</AppButton>
        <AppButton v-if="replyTo" size="sm" variant="ghost" @click="replyTo = ''">取消回复</AppButton>
      </div>
    </div>
  </AppCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AppButton from '../primitives/AppButton.vue';
import AppCard from '../primitives/AppCard.vue';
import AppTag from '../primitives/AppTag.vue';
import type { PlazaComment, PlazaPost } from '@superedu/sdk';

const props = defineProps<{
  post: PlazaPost;
  comments?: PlazaComment[];
  commentsOpen?: boolean;
  following?: boolean;
  busy?: boolean;
}>();

const emit = defineEmits<{
  like: [];
  favorite: [];
  follow: [authorId: string];
  toggleComments: [];
  comment: [payload: { body: string; parentId?: string }];
}>();

const draft = ref('');
const replyTo = ref('');

function send(): void {
  const text = draft.value.trim();
  if (text.length < 2) return;
  emit('comment', replyTo.value ? { body: text, parentId: replyTo.value } : { body: text });
  draft.value = '';
  replyTo.value = '';
}

const list = computed(() => props.comments ?? []);
</script>

<style scoped>
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-2); }
.who { display: grid; gap: 2px; }
.name { font-size: var(--font-size-sm); font-weight: 600; }
.sub { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.meta { display: flex; align-items: center; gap: var(--space-2); }
.time { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.title { margin: var(--space-2) 0; font-size: var(--font-size-md); }
.body { margin: 0 0 var(--space-2); font-size: var(--font-size-sm); color: var(--color-text-secondary); white-space: pre-wrap; }
.tags { display: flex; gap: var(--space-1); flex-wrap: wrap; }
.acts { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
.comments { margin-top: var(--space-3); border-top: 1px solid var(--color-border); padding-top: var(--space-2); }
.clist { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-2); }
.citem { display: grid; gap: 2px; font-size: var(--font-size-xs); }
.cwho { color: var(--color-text-secondary); }
.creply { color: var(--color-text-tertiary); }
.cbody { color: var(--color-text); }
.ctime { color: var(--color-text-tertiary); }
.clink { justify-self: start; border: 0; background: transparent; color: var(--color-primary);
  font-size: var(--font-size-xs); cursor: pointer; padding: 0; }
.cempty { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cbox { display: flex; gap: var(--space-2); margin-top: var(--space-2); flex-wrap: wrap; }
.cinput { flex: 1; min-width: 180px; padding: var(--space-2); border: 1px solid var(--color-border);
  border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); font-size: var(--font-size-sm); }
</style>
`);

console.log('generator 26 (plaza ui part 2) done, files: ' + files.length);w(U + 'settings/index.ts', [
  "export { default as SettingsSections } from './SettingsSections.vue';",
  '',
].join('\n'));

w(U + 'settings/SettingsSections.vue', `<!-- 设置中心：外观 / 模型与算力 / 通知 / 隐私与数据。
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
`);

console.log('generator 26 (settings ui) done, files: ' + files.length);