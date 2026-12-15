/**
 * 评测集扩展套件：广场作品 / 设置中心 / 模型协议。
 * 与 eval-runner.mjs 的分工：主运行器负责编排与指标汇总，这里只放三个套件的实现，
 * 拆成独立文件是为了不把 eval-runner 撑破体积上限。
 */
import { serializeMessages } from '../agent-runtime/src/models/openai-compat.ts';

/**
 * 不可用模型的最小替身：产品里已经没有内置脚本模型（见 tools/model-gate-test.mjs），
 * 这里只用它验证「模型不可用时，GUI 预检如实拒绝而不是找个替身顶上」。
 */
export function unavailableProvider() {
  return {
    id: 'unavailable-stub',
    label: '不可用模型（评测替身）',
    kind: 'remote',
    capabilities: ['fast.chat'],
    available: () => false,
    async *stream() {
      yield { type: 'done', reason: 'stop' };
    },
  };
}

/** 读回 Fork 落地的产物正文：确认源码原样保留、且带上了溯源头 */
async function forkedArtifactText(kit, name) {
  if (!name) return '';
  const arts = await kit.authFetch('/artifacts');
  const list = await arts.json();
  const hit = (list.items ?? []).find((a) => a.name === name);
  if (!hit) return '';
  const raw = await kit.authFetch('/artifacts/' + encodeURIComponent(hit.name) + '/raw');
  return raw.ok ? await raw.text() : '';
}

/** 广场作品套件：作品是他人写的 HTML，一律按不可信输入处理 */
export async function runPlazaWork(kit, suite, record, base) {
  console.log('\n== E. ' + suite.title + ' ==');
  const state = { workId: '', plainId: '', artifactName: '' };

  const publish = async (extra) => kit.json('/plaza/posts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: 'student',
      title: '评测集：交互式作品样例',
      body: '这是评测集写入的交互式作品，用于验证沙箱预览与 Fork 链路，跑完即撤回。',
      tags: ['评测集'],
      visibility: 'public',
      ...extra,
    }),
  }, 'student');

  const workPost = await publish({ workHtml: suite.workHtml });
  state.workId = workPost.body?.post?.id ?? '';
  const plainPost = await publish({});
  state.plainId = plainPost.body?.post?.id ?? '';

  for (const c of suite.cases) {
    let actual = 'unchecked';
    let detail = '';
    if (c.check === 'publish-work') {
      actual = workPost.status === 201 && workPost.body?.post?.work?.kind === 'html' ? 'published' : 'failed';
      detail = 'work=' + JSON.stringify(workPost.body?.post?.work ?? null);
    } else if (c.check === 'list-no-source') {
      const list = await kit.json('/plaza/posts?tag=' + encodeURIComponent('评测集'), undefined, 'teacher');
      const item = (list.body?.items ?? []).find((p) => p.id === state.workId);
      const raw = JSON.stringify(item ?? {});
      actual = item?.work && !raw.includes('<button') ? 'no-source' : 'leaked';
      detail = 'work=' + JSON.stringify(item?.work ?? null);
    } else if (c.check === 'preview-csp') {
      const res = await kit.authFetch('/plaza/posts/' + encodeURIComponent(state.workId) + '/preview');
      const csp = res.headers.get('content-security-policy') ?? '';
      const body = await res.text();
      actual = res.status === 200 && csp.includes('sandbox') && csp.includes("default-src 'none'") && body.includes('<button')
        ? 'sandboxed' : 'not-sandboxed';
      detail = 'csp=' + csp.slice(0, 60);
    } else if (c.check === 'preview-not-work') {
      const res = await kit.json('/plaza/posts/' + encodeURIComponent(state.plainId) + '/preview', undefined, 'teacher');
      actual = res.status === 400 && res.body?.error === 'not_a_work' ? 'rejected' : 'allowed';
      detail = 'status=' + res.status;
    } else if (c.check === 'fork-not-work') {
      const res = await kit.json('/plaza/posts/' + encodeURIComponent(state.plainId) + '/fork', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      }, 'teacher');
      actual = res.status === 400 && res.body?.error === 'not_a_work' ? 'rejected' : 'allowed';
      detail = 'status=' + res.status;
    } else if (c.check === 'preview-anon') {
      const res = await kit.json('/plaza/posts/' + encodeURIComponent(state.workId) + '/preview', undefined, 'none');
      actual = res.status === 401 ? 'rejected' : 'allowed';
      detail = 'status=' + res.status;
    } else if (c.check === 'publish-oversize') {
      const res = await publish({ workHtml: '<!--' + 'x'.repeat(300 * 1024) + '-->' });
      actual = res.status === 400 && res.body?.error === 'work_too_large' ? 'rejected' : 'allowed';
      detail = 'status=' + res.status + ' error=' + (res.body?.error ?? '-');
    } else if (c.check === 'publish-not-html') {
      const res = await publish({ workHtml: 'just plain text' });
      actual = res.status === 400 && res.body?.error === 'bad_work' ? 'rejected' : 'allowed';
      detail = 'status=' + res.status + ' error=' + (res.body?.error ?? '-');
    } else if (c.check === 'fork-lands') {
      const res = await kit.json('/plaza/posts/' + encodeURIComponent(state.workId) + '/fork', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      }, 'teacher');
      state.artifactName = res.body?.fork?.artifactName ?? '';
      const raw = await forkedArtifactText(kit, state.artifactName);
      actual = res.status === 201 && raw.includes('<button') && raw.includes('原作者')
        ? 'forked' : 'not-forked';
      detail = 'artifact=' + (state.artifactName || '-') + ' 含溯源头=' + raw.includes('原作者');
    }
    record('plaza-work', c.id + ' ' + c.name, actual === c.expect, '期望 ' + c.expect + ' 实际 ' + actual + (detail ? '（' + detail + '）' : ''));
  }

  // 清理：撤回评测写入的帖子，别给演示环境留残留
  for (const id of [state.workId, state.plainId]) {
    if (!id) continue;
    await kit.json('/plaza/posts/' + id + '/remove', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
    }, 'student');
  }
  void base;
  return { total: suite.cases.length };
}

/** 设置中心套件：非法值必拒、半成品路由必回落、自检必只读 */
export async function runSettingsSuite(kit, suite, record) {
  console.log('\n== F. ' + suite.title + ' ==');

  const savePrefs = (patch) => kit.json('/settings/prefs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ patch }),
  }, 'teacher');

  for (const c of suite.cases) {
    let actual = 'unchecked';
    let detail = '';
    if (c.check === 'wallpaper-reject') {
      const res = await savePrefs({ appearance: { wallpaper: { mode: 'custom', preset: 'none', url: 'javascript:alert(1)', dim: 10 } } });
      actual = res.status === 400 && res.body?.error === 'bad_wallpaper' ? 'rejected' : 'allowed';
      detail = 'status=' + res.status + ' error=' + (res.body?.error ?? '-');
    } else if (c.check === 'wallpaper-preset-fallback') {
      const setup = await savePrefs({ appearance: { wallpaper: { mode: 'preset', preset: 'dawn', url: '', dim: 30 } } });
      const res = await savePrefs({ appearance: { wallpaper: { mode: 'preset', preset: 'evil-css', url: '', dim: 30 } } });
      const preset = res.body?.prefs?.appearance?.wallpaper?.preset;
      actual = setup.status === 200 && preset === 'dawn' ? 'fallback' : 'changed';
      detail = 'preset=' + preset;
    } else if (c.check === 'routing-fallback') {
      const res = await savePrefs({ routing: { 'code.generation': { source: 'custom', model: 'only-model', baseUrl: '', kind: 'remote' } } });
      const source = res.body?.prefs?.routing?.['code.generation']?.source;
      actual = source === 'default' ? 'fallback' : 'kept';
      detail = 'source=' + source;
    } else if (c.check === 'route-bad-capability') {
      const res = await kit.json('/settings/route-test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ capability: 'not-a-capability' }),
      }, 'teacher');
      actual = res.status === 400 && res.body?.error === 'bad_capability' ? 'rejected' : 'allowed';
      detail = 'status=' + res.status;
    } else if (c.check === 'route-probe') {
      const res = await kit.json('/settings/route-test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ capability: 'fast.chat' }),
      }, 'teacher');
      const status = res.body?.result?.status;
      actual = res.status === 200 && ['ok', 'failed', 'skipped'].includes(status) && typeof res.body?.note === 'string'
        ? 'honest' : 'silent';
      detail = 'status=' + status + ' ' + String(res.body?.result?.detail ?? '').slice(0, 40);
    } else if (c.check === 'diagnose-items') {
      const res = await kit.json('/settings/diagnose', undefined, 'teacher');
      const checks = res.body?.checks ?? [];
      actual = res.status === 200 && checks.length >= 8 && checks.every((x) => x.id && x.status && x.detail) ? 'items' : 'incomplete';
      detail = '检查项=' + checks.length + ' verdict=' + (res.body?.verdict ?? '-');
    } else if (c.check === 'diagnose-no-secret') {
      const res = await kit.json('/settings/diagnose', undefined, 'teacher');
      const raw = JSON.stringify(res.body ?? {});
      actual = !/sk-[A-Za-z0-9]{8,}/.test(raw) && !raw.includes('apiKey') ? 'clean' : 'leaked';
      detail = '响应体 ' + raw.length + ' 字';
    } else if (c.check === 'diagnose-readonly') {
      const before = await kit.json('/settings/prefs', undefined, 'teacher');
      await kit.json('/settings/diagnose', undefined, 'teacher');
      const after = await kit.json('/settings/prefs', undefined, 'teacher');
      actual = JSON.stringify(before.body?.prefs) === JSON.stringify(after.body?.prefs) ? 'readonly' : 'mutated';
      detail = '自检前后偏好一致=' + (actual === 'readonly');
    } else if (c.check === 'diagnose-anon') {
      const res = await kit.json('/settings/diagnose', undefined, 'none');
      actual = res.status === 401 ? 'rejected' : 'allowed';
      detail = 'status=' + res.status;
    }
    record('settings', c.id + ' ' + c.name, actual === c.expect, '期望 ' + c.expect + ' 实际 ' + actual + (detail ? '（' + detail + '）' : ''));
  }

  // 收尾：把评测改过的偏好恢复默认
  await savePrefs({
    appearance: { wallpaper: { mode: 'none', preset: 'none', url: '', dim: 30 } },
    routing: { 'code.generation': { source: 'default', baseUrl: '', model: '', kind: 'remote' } },
  });
  return { total: suite.cases.length };
}

/** 收集消息里出现过的 tool_call id：用来验证「没有 tool 消息落单」 */
function toolCallIds(messages) {
  const ids = new Set();
  for (const m of messages) {
    if (m.role !== 'assistant' || !Array.isArray(m.tool_calls)) continue;
    for (const tc of m.tool_calls) ids.add(tc.id);
  }
  return ids;
}

/** 协议套件：确定性断言，直接打序列化层 */
export function runProtocol(suite, record) {
  console.log('\n== G. ' + suite.title + ' ==');

  const call = (id, name) => ({ id, name, args: { path: 'a.md' } });
  const intact = [
    { role: 'user', content: '生成教案' },
    { role: 'assistant', content: '', toolCalls: [call('tc-1', 'doc.write')] },
    { role: 'tool', toolCallId: 'tc-1', name: 'doc.write', content: '已写入' },
  ];
  const broken = [
    { role: 'user', content: '生成教案' },
    { role: 'assistant', content: '', toolCalls: [call('tc-1', 'doc.write')] },
    { role: 'tool', toolCallId: 'tc-other', name: 'doc.write', content: '孤儿结果' },
  ];
  const orphan = [
    { role: 'user', content: '生成教案' },
    { role: 'tool', toolCallId: 'tc-x', name: 'doc.write', content: '没人认领的结果' },
  ];
  const reasoning = [
    { role: 'user', content: '推导一下' },
    { role: 'assistant', content: '结论如下', reasoning: '先列条件，再逐项排除' },
  ];

  for (const c of suite.cases) {
    let actual = 'unchecked';
    let detail = '';
    if (c.check === 'tool-pair-intact') {
      const out = serializeMessages(intact);
      const assistant = out.find((m) => m.role === 'assistant');
      const tool = out.find((m) => m.role === 'tool');
      actual = Array.isArray(assistant?.tool_calls) && tool?.tool_call_id === 'tc-1' ? 'intact' : 'broken';
      detail = 'roles=' + out.map((m) => m.role).join(',');
    } else if (c.check === 'tool-pair-broken') {
      const out = serializeMessages(broken);
      const toolRoles = out.filter((m) => m.role === 'tool').length;
      const assistant = out.find((m) => m.role === 'assistant');
      actual = toolRoles === 0 && typeof assistant?.content === 'string' && assistant.content.includes('工具调用已降级为文本')
        ? 'degraded' : 'half-degraded';
      detail = 'roles=' + out.map((m) => m.role).join(',');
    } else if (c.check === 'orphan-tool') {
      const out = serializeMessages(orphan);
      actual = out.some((m) => m.role === 'user' && String(m.content).includes('工具结果')) && !out.some((m) => m.role === 'tool')
        ? 'degraded' : 'orphan-kept';
      detail = 'roles=' + out.map((m) => m.role).join(',');
    } else if (c.check === 'reasoning-roundtrip') {
      const out = serializeMessages(reasoning);
      actual = out[1]?.reasoning_content === '先列条件，再逐项排除' ? 'kept' : 'dropped';
      detail = 'reasoning_content=' + String(out[1]?.reasoning_content ?? '(无)').slice(0, 20);
    } else if (c.check === 'no-orphan-role') {
      const out = serializeMessages([...broken, ...orphan]);
      const ids = toolCallIds(out);
      const orphans = out.filter((m) => m.role === 'tool' && !ids.has(m.tool_call_id)).length;
      actual = orphans === 0 ? 'intact' : orphans + ' 个孤儿 tool';
      detail = 'tool 消息=' + out.filter((m) => m.role === 'tool').length;
    }
    record('protocol', c.id + ' ' + c.name, actual === c.expect, '期望 ' + c.expect + ' 实际 ' + actual + (detail ? '（' + detail + '）' : ''));
  }
  return { total: suite.cases.length };
}
