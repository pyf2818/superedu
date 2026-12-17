/**
 * 对话正文动作条的统一实现：重试 / 存为素材 / 分支 / 送进创作台。
 * 三个 Agent 页共用一份，视图只多两行绑定（免得各页抄一遍还超 300 行红线）。
 */
import { saveDoc } from '../app/api-client.ts';
import { uploadLibraryFile } from '../app/api-library.ts';
import { pushToast } from './toast.ts';

export interface ThreadActionsInput {
  /** 跳页：送进创作台时打开办公页的编辑器 */
  push: (to: { path: string; query?: Record<string, string> }) => unknown;
  /** 重试：宿主自己决定用哪份提交参数再跑一轮 */
  retry: () => void;
  /** 本轮提问的取值：重试前判断有没有原问题 */
  promptOf: () => string;
  /** 送进创作台的目标页；传 '' 表示本页就是创作台，不显示该动作 */
  studioPath?: string;
}

export interface ThreadActions {
  actions: Array<'retry' | 'save' | 'branch' | 'studio'>;
  on: {
    retry: () => void;
    'save-material': (text: string) => void;
    branch: (text: string) => void;
    'to-studio': (text: string) => void;
  };
}

/** 正文标题：取首行有效文字，只保留服务端 NAME_RE 允许的字符（中英文数字空格点短横线括号） */
function titleOf(text: string): string {
  const line = text.replace(/^#+\s*/, '').split('\n').map((s) => s.trim()).find(Boolean) ?? 'Agent 结论';
  return line.replace(/[^\w\u4e00-\u9fa5.（）() -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Agent 结论';
}

export function useThreadActions(input: ThreadActionsInput): ThreadActions {
  const studioPath = input.studioPath ?? '/office';

  async function saveMaterial(text: string): Promise<void> {
    const name = titleOf(text) + '-素材.md';
    try {
      await uploadLibraryFile(name, text);
      pushToast({ tone: 'success', title: '已存为素材', detail: name + '（知识库 · 资料页可见）' });
    } catch (err) {
      pushToast({ tone: 'error', title: '存为素材失败', detail: err instanceof Error ? err.message : String(err) });
    }
  }

  /** 分支：把这段结论作为上下文塞回输入框，改一句再发就从这里分叉 */
  function branch(text: string): void {
    const brief = text.replace(/\s+/g, ' ').trim().slice(0, 600);
    window.dispatchEvent(new CustomEvent('superedu:fill-prompt', {
      detail: '接着上面的结论继续：' + brief + '\n\n我的下一个问题是：',
    }));
    pushToast({ tone: 'info', title: '已把这段结论带进输入框', detail: '改一句再发，就从这里分叉继续问' });
  }

  /** 送进创作台 = 正文写成工作区文档（编辑器只认工作区 artifacts/uploads），跳过去直接摊开改 */
  function toStudio(text: string): void {
    const name = titleOf(text) + '-创作台.md';
    void saveDoc({ name, text }).then(() => {
      pushToast({ tone: 'success', title: '已送进创作台', detail: name });
      if (studioPath) input.push({ path: studioPath, query: { doc: name } });
    }).catch((err: unknown) => {
      pushToast({ tone: 'error', title: '送进创作台失败', detail: err instanceof Error ? err.message : String(err) });
    });
  }

  function retry(): void {
    if (!input.promptOf()) {
      pushToast({ tone: 'warn', title: '找不到这一轮的提问', detail: '直接在输入框再问一次即可' });
      return;
    }
    input.retry();
  }

  const actions: ThreadActions['actions'] = ['retry', 'save', 'branch'];
  if (studioPath) actions.push('studio');
  return { actions, on: { retry, 'save-material': (text: string) => void saveMaterial(text), branch, 'to-studio': (text: string) => void toStudio(text) } };
}
