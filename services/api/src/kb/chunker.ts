/** 切块：按标题分段 + 段内滑窗，保证「片段可独立引用」且带所属章节 */
export interface RawChunk { heading: string; text: string }

const HEADING = /^#{1,6}\s+(.+)$/gm;

export function chunkText(text: string, window = 480, overlap = 80): RawChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const marks: Array<{ index: number; heading: string }> = [];
  for (const m of normalized.matchAll(HEADING)) {
    marks.push({ index: m.index ?? 0, heading: (m[1] ?? '').trim() });
  }
  const sections: Array<{ heading: string; body: string }> = [];
  if (marks.length === 0) {
    sections.push({ heading: '正文', body: normalized });
  } else {
    if ((marks[0]?.index ?? 0) > 0) sections.push({ heading: '概述', body: normalized.slice(0, marks[0]?.index ?? 0) });
    marks.forEach((mark, i) => {
      const end = i + 1 < marks.length ? (marks[i + 1]?.index ?? normalized.length) : normalized.length;
      const body = normalized.slice(mark.index, end).replace(HEADING, (line) => line + '\n');
      sections.push({ heading: mark.heading, body: body.trim() });
    });
  }
  const out: RawChunk[] = [];
  for (const section of sections) {
    const paras = section.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    let buffer = '';
    for (const para of paras) {
      if (buffer.length + para.length <= window) {
        buffer = buffer ? buffer + '\n' + para : para;
        continue;
      }
      if (buffer) out.push({ heading: section.heading, text: buffer });
      if (para.length <= window) {
        buffer = para;
      } else {
        for (let start = 0; start < para.length; start += window - overlap) {
          out.push({ heading: section.heading, text: para.slice(start, start + window) });
        }
        buffer = '';
      }
    }
    if (buffer) out.push({ heading: section.heading, text: buffer });
  }
  return out;
}
