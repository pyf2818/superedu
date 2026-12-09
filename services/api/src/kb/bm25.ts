/** 词法检索（BM25）：零依赖、可解释、可离线；后续可平滑替换为向量检索，接口不变 */
export interface IndexedChunk {
  id: string;
  docId: string;
  docTitle: string;
  baseId: string;
  heading: string;
  text: string;
}

export interface SearchHit { chunk: IndexedChunk; score: number }

const K1 = 1.2;
const B = 0.75;

/** 中文按二元切分 + 西文按词切分，兼顾「不装分词器」与召回质量 */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/[a-z0-9_]+/g)) out.push(m[0]);
  const cjk = lower.replace(/[^\u4e00-\u9fa5]+/g, ' ');
  for (const run of cjk.split(/\s+/)) {
    if (!run) continue;
    if (run.length === 1) out.push(run);
    for (let i = 0; i + 1 < run.length; i += 1) out.push(run.slice(i, i + 2));
  }
  return out;
}

export interface Bm25Index {
  size: number;
  search(query: string, topK: number, allow: (chunk: IndexedChunk) => boolean): SearchHit[];
}

export function buildBm25(chunks: IndexedChunk[]): Bm25Index {
  const df = new Map<string, number>();
  const tfs: Array<Map<string, number>> = [];
  const lens: number[] = [];
  for (const chunk of chunks) {
    const tf = new Map<string, number>();
    for (const term of tokenize(chunk.heading + ' ' + chunk.text)) tf.set(term, (tf.get(term) ?? 0) + 1);
    for (const term of tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
    tfs.push(tf);
    lens.push([...tf.values()].reduce((a, b) => a + b, 0));
  }
  const total = chunks.length;
  const avg = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 1;
  return {
    size: total,
    search(query, topK, allow) {
      const terms = [...new Set(tokenize(query))];
      if (!terms.length || !total) return [];
      const hits: SearchHit[] = [];
      chunks.forEach((chunk, i) => {
        if (!allow(chunk)) return;
        const tf = tfs[i];
        if (!tf) return;
        const len = lens[i] ?? 0;
        let score = 0;
        for (const term of terms) {
          const freq = tf.get(term);
          if (!freq) continue;
          const n = df.get(term) ?? 0;
          const idf = Math.log(1 + (total - n + 0.5) / (n + 0.5));
          score += idf * ((freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (len / avg))));
        }
        if (score > 0) hits.push({ chunk, score });
      });
      return hits.sort((a, b) => b.score - a.score).slice(0, topK);
    },
  };
}
