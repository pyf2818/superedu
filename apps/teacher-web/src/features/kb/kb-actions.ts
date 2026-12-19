/** 知识库底层写动作：新建文件、批量上传（含整文件夹）、回收站三态，纯函数不含响应式状态 */
import {
  createLibraryDoc, fileToBase64, purgeLibraryItem, restoreLibraryItem, trashLibraryItem,
  uploadLibraryFileBinary, type LibraryItem,
} from '../../app/api-library.ts';

export const ACCEPT = '.md,.markdown,.txt,.csv,.tsv,.json,.html,.htm,.xml,.yaml,.yml,.docx,.xlsx,.pptx,.pdf,.png,.jpg,.jpeg,.gif,.webp,.zip';
export const ACCEPT_TEXT = 'md / txt / csv / json / html / docx / xlsx / pptx / pdf / 图片 / zip';
const ALLOWED = new Set(ACCEPT.split(','));

export interface UploadOutcome { ok: number; skipped: number; problems: string[] }

function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

/** 批量上传：逐个二进制直传；不支持的后缀直接跳过并计数，不把注定被拒的请求发给后端 */
export async function uploadFiles(picked: File[], onProgress: (text: string) => void): Promise<UploadOutcome> {
  const files = picked.filter((f) => ALLOWED.has(extOf(f.name)));
  const skipped = picked.length - files.length;
  const problems: string[] = [];
  let ok = 0;
  for (const [i, file] of files.entries()) {
    onProgress('正在上传 ' + (i + 1) + '/' + files.length + '：' + file.name);
    try {
      const base64 = await fileToBase64(file);
      const res = await uploadLibraryFileBinary(file.name, base64);
      ok += 1;
      if (res.extract.status === 'unsupported') problems.push(file.name + '：' + res.extract.note);
    } catch (err) {
      problems.push(file.name + '：' + (err instanceof Error ? err.message : String(err)));
    }
  }
  return { ok, skipped, problems };
}

/** 批量上传结果文案：问题只列前 3 条，避免几十个失败把提示撑爆 */
export function uploadSummary(out: UploadOutcome): { text: string; bad: boolean } {
  const skipped = out.skipped ? '，跳过不支持的 ' + out.skipped + ' 个' : '';
  if (!out.problems.length) return { text: '已保存 ' + out.ok + ' 个文件' + skipped, bad: false };
  const detail = out.problems.slice(0, 3).join('；') + (out.problems.length > 3 ? ' 等 ' + out.problems.length + ' 个' : '');
  return { text: '已保存 ' + out.ok + ' 个' + skipped + '，' + out.problems.length + ' 个有问题：' + detail, bad: true };
}

/** 新建文件：不带后缀默认 .md；.csv/.tsv 建表格，其余走文档（后端只放行 .md/.txt，非法后缀由后端报错） */
export async function createKbFile(rawName: string): Promise<LibraryItem> {
  let name = rawName.trim();
  if (!name) throw new Error('需要文件名');
  if (!/\.[a-z0-9]+$/i.test(name)) name += '.md';
  const ext = extOf(name);
  const kind = ext === '.csv' || ext === '.tsv' ? 'sheet' : 'doc';
  return (await createLibraryDoc(kind, name)).item;
}

export async function trashKbItem(item: LibraryItem): Promise<void> { await trashLibraryItem(item.id); }
export async function restoreKbItem(item: LibraryItem): Promise<void> { await restoreLibraryItem(item.id); }
export async function purgeKbItem(item: LibraryItem): Promise<void> { await purgeLibraryItem(item.id); }
