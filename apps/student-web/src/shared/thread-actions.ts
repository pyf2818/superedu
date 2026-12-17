/**
 * 学生端对话正文动作条：重试 / 存为资料 / 分支。
 * 学生端没有办公编辑器，所以不给「送进创作台」；素材落到本人知识库（我的资料）。
 */
import { uploadMaterial } from '../app/api-client.ts';

function titleOf(text: string): string {
  const line = text.replace(/^#+\s*/, '').split('\n').map((s) => s.trim()).find(Boolean) ?? '学习结论';
  return line.replace(/[^\w\u4e00-\u9fa5.（）() -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24) || '学习结论';
}

export function useStudentThreadActions(input: {
  /** 按原提问再跑一轮 */
  run: (prompt: string) => void;
  promptOf: () => string;
  notice: (title: string, detail?: string) => void;
}): { actions: Array<'retry' | 'save' | 'branch'>; on: {
  retry: () => void;
  'save-material': (text: string) => void;
  branch: (text: string) => void;
} } {
  async function saveMaterial(text: string): Promise<void> {
    const title = '学习素材 · ' + titleOf(text);
    try {
      await uploadMaterial({ title, text, mime: 'text/markdown' });
      input.notice('已存进我的资料', title);
    } catch (err) {
      input.notice('保存失败', err instanceof Error ? err.message : String(err));
    }
  }

  function branch(text: string): void {
    const brief = text.replace(/\s+/g, ' ').trim().slice(0, 600);
    window.dispatchEvent(new CustomEvent('superedu:fill-prompt', {
      detail: '接着上面的结论继续：' + brief + '\n\n我的下一个问题是：',
    }));
    input.notice('已把结论带进输入框', '改一句再发，就从这里接着问');
  }

  function retry(): void {
    const prompt = input.promptOf();
    if (!prompt) {
      input.notice('找不到这一轮的提问', '直接在输入框再问一次即可');
      return;
    }
    input.run(prompt);
  }

  return { actions: ['retry', 'save', 'branch'], on: { retry, 'save-material': saveMaterial, branch } };
}
