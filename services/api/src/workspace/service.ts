/** 工作空间服务：绑定取舍的唯一入口——路由只调用这里，运行时按这里给出的路径起沙箱 */
import { join } from 'node:path';
import { createBindingStore, validateDir, validateBind, type WorkspaceView } from './store.ts';

export interface WorkspaceService {
  /** 当前用户真正生效的目录：绑过且仍然有效才是 bound=true */
  view(userId: string): WorkspaceView;
  /** 绑定时校验并落盘；失败不覆盖原绑定 */
  bind(userId: string, raw: string): { ok: true; view: WorkspaceView } | { ok: false; code: string; message: string };
  unbind(userId: string): WorkspaceView;
  /** 运行时用：只有有效绑定才返回路径，否则 null（调用方回落到默认工作区） */
  boundPath(userId: string): string | null;
}

export function createWorkspaceService(input: { dataDir: string; defaultRoot: string }): WorkspaceService {
  const store = createBindingStore(join(input.dataDir, 'workspace-bindings.json'));

  function view(userId: string): WorkspaceView {
    const record = store.get(userId);
    if (!record) return { path: input.defaultRoot, bound: false, defaultPath: input.defaultRoot, writable: true };
    const checked = validateDir(record.path);
    if (!checked.ok) {
      // 目录被删/被改名/取消权限：绑定立即失效，但记录保留，让用户看到「当初选的是哪个」再自己决定
      return { path: input.defaultRoot, bound: false, defaultPath: input.defaultRoot, writable: true, reason: checked.message + '（已回落到默认工作区）' };
    }
    return { path: checked.path, bound: true, defaultPath: input.defaultRoot, writable: true };
  }

  return {
    view,
    bind(userId, raw) {
      // 新绑定先过策略（主目录子树 / 配置根目录 / 黑名单）；老绑定在 view() 里仍只查存在性，不致静默失效
      const checked = validateBind(raw);
      if (!checked.ok) return { ok: false, code: checked.code, message: checked.message };
      store.set(userId, { path: checked.path, boundAt: Date.now() });
      return { ok: true, view: view(userId) };
    },
    unbind(userId) {
      store.clear(userId);
      return view(userId);
    },
    boundPath(userId) {
      const current = view(userId);
      return current.bound ? current.path : null;
    },
  };
}