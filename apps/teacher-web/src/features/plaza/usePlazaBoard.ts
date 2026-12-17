/** 广场贡献榜：只用当前列表的公开数据算分，口径固定写在这里，避免各处各算一套 */
import { computed, type Ref } from 'vue';
import type { PlazaPost } from '@superedu/sdk';

export interface BoardRow {
  id: string;
  name: string;
  posts: number;
  likes: number;
  comments: number;
  favs: number;
  score: number;
}

export const BOARD_RULE = '作品 5 分、赞 3 分、评 2 分、藏 2 分';

export function usePlazaBoard(posts: Ref<PlazaPost[]>, limit = 5) {
  return computed<BoardRow[]>(() => {
    const map = new Map<string, Omit<BoardRow, 'score'>>();
    for (const p of posts.value) {
      const row = map.get(p.author.id) ?? { id: p.author.id, name: p.author.name, posts: 0, likes: 0, comments: 0, favs: 0 };
      row.posts += 1;
      row.likes += p.likeCount;
      row.comments += p.commentCount;
      row.favs += p.favoriteCount;
      map.set(p.author.id, row);
    }
    return [...map.values()]
      .map((r) => ({ ...r, score: r.posts * 5 + r.likes * 3 + r.comments * 2 + r.favs * 2 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  });
}