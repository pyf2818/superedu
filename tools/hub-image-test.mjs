/**
 * 赛事图鉴 / 生图模型 / 偏好默认值 自测。
 * 运行：node tools/hub-image-test.mjs
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HUB_EVENTS, getHubEvent, listHub } from '../services/api/src/competition/hub/index.ts';
import { imageSecretKey, loadPrefs, pickImageProvider, pickImageSize } from '../services/api/src/routes/settings-prefs.ts';
import { imageTools } from '../agent-runtime/src/tools/image.ts';

let pass = 0;
const fails = [];
function ok(cond, label) {
  if (cond) pass += 1;
  else fails.push(label);
}

const root = mkdtempSync(join(tmpdir(), 'superedu-hub-'));

// —— 赛事图鉴数据完整性 ——
ok(HUB_EVENTS.length >= 10, '图鉴至少收录 10 项赛事');
const ids = new Set(HUB_EVENTS.map((e) => e.id));
ok(ids.size === HUB_EVENTS.length, '赛事 id 不重复');
for (const event of HUB_EVENTS) {
  ok(Boolean(event.name && event.organizer && event.cycle && event.window), event.id + '：名称/主办/周期/时间窗齐全');
  ok(event.materials.length >= 3, event.id + '：材料清单至少 3 条');
  ok(event.judging.length >= 3, event.id + '：评审维度至少 3 条');
  ok(event.channels.length >= 3, event.id + '：资料渠道至少 3 条');
  ok(event.prep.length >= 3, event.id + '：备赛资料建议至少 3 条');
  ok(event.caution.length >= 10, event.id + '：有合规与风险提示');
  ok(event.sites.every((s) => /^https?:\/\//.test(s.url)), event.id + '：官网地址格式合法');
}

// —— 检索与筛选 ——
const math = listHub({ q: '数学建模' });
ok(math.items.some((e) => e.id === 'cumcm'), '按关键词命中数学建模竞赛');
ok(math.total === math.items.length, 'total 与实际条数一致');
const national = listHub({ level: '国家级' });
ok(national.items.length > 0 && national.items.every((e) => e.level === '国家级'), '按层级筛选只返回国家级');
const track = listHub({ track: '大数据' });
ok(track.items.length > 0, '按赛道关键词筛选有结果');
ok(listHub({ q: '完全不存在的赛事xyz' }).items.length === 0, '无匹配时返回空列表');
const one = getHubEvent('cumcm');
ok(one && one.sites.some((s) => s.url.includes('mcm.edu.cn')), '单条查询返回官方站点');
ok(getHubEvent('nope') === undefined, '不存在的 id 返回 undefined');
ok(listHub({}).note.includes('以组委会当年正式通知为准'), '图鉴带「以官方通知为准」声明');

// —— 生图模型偏好 ——
const prefs = loadPrefs(root, 'teacher');
ok(prefs.image && prefs.image.enabled === false, '生图模型默认关闭');
ok(prefs.image.size === '1024x1024', '生图尺寸默认 1024x1024');
ok(prefs.image.hasKey === false, '默认无生图密钥');
ok(pickImageProvider('dashscope') === 'dashscope', '已知生图接入方式被保留');
ok(pickImageProvider('乱写') === 'openai-images', '未知接入方式回落到 OpenAI 兼容');
ok(pickImageSize('1536x1024') === '1536x1024', '合法尺寸被接受');
ok(pickImageSize('1000x1000') === '1024x1024', '非 64 倍数尺寸被收敛');
ok(pickImageSize('99999x1') === '1024x1024', '离谱尺寸被收敛');
ok(imageSecretKey('u1') === 'u1:image', '生图密钥键位与对话密钥分离');

// —— 生图工具：未配置时如实失败 ——
const tool = imageTools.find((t) => t.name === 'image.generate');
const ctx = {
  taskId: 't1',
  workspace: { root, artifacts: join(root, 'artifacts'), uploads: join(root, 'uploads'), tasks: join(root, 'tasks'), data: join(root, 'data') },
  sandbox: { paths: {}, mode: 'workspace-write', resolveWrite: (r) => join(root, r), resolveRead: (r) => join(root, r) },
  platform: 'teaching',
  user: { id: 'u1', name: '老师', role: 'teacher' },
  kbBaseIds: [],
  sessionApprovals: new Set(), revisionCounts: new Map(),
};
for (const key of Object.keys(process.env)) if (key.startsWith('SUPEREDU_IMAGE_')) delete process.env[key];
const missing = await tool.handler({ prompt: '画一张示意图' }, ctx);
ok(missing.ok === false && String(missing.digest).includes('未配置'), '未配置生图模型时明确失败');

// —— 已配置时按真实接口出图（用 fetch 替身，不联网） ——
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
process.env.SUPEREDU_IMAGE_BASE_URL = 'https://img.example.com/v1';
process.env.SUPEREDU_IMAGE_MODEL = 'test-image';
process.env.SUPEREDU_IMAGE_PROVIDER = 'openai-images';
process.env.SUPEREDU_IMAGE_SIZE = '512x512';
let seen = null;
globalThis.fetch = async (url, init) => {
  seen = { url: String(url), body: JSON.parse(String(init.body)) };
  return new Response(JSON.stringify({ data: [{ b64_json: png }] }), { status: 200, headers: { 'content-type': 'application/json' } });
};
const made = await tool.handler({ prompt: '画一张函数图像示意图' }, ctx);
ok(made.ok === true && made.artifact && made.artifact.type === 'image', '配好后生成图片产物');
ok(seen.url === 'https://img.example.com/v1/images/generations', '请求打到 /images/generations');
ok(seen.body.prompt.includes('函数图像') && seen.body.size === '512x512', '请求体带 prompt 与尺寸');

for (const key of Object.keys(process.env)) if (key.startsWith('SUPEREDU_IMAGE_')) delete process.env[key];
rmSync(root, { recursive: true, force: true });

if (fails.length) {
  console.error('✗ 失败 ' + fails.length + ' 项 / 通过 ' + pass + ' 项');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.warn('✓ 赛事图鉴 / 生图配置自测通过（' + pass + '/' + pass + '）');