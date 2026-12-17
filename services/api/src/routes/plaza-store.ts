/** 广场状态：落工作区 .data/plaza/state.json；只做数据读写与按身份投影，不碰 HTTP */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlazaAuthor, PlazaComment, PlazaMe, PlazaPost, PlazaRole } from '../../../../packages/sdk/src/index.ts';

/** 作品体积上限：防止有人把整个构建产物塞进来（发布与 Fork 共用同一口径） */
export const MAX_WORK_BYTES = 256 * 1024;

/** 交互式作品：HTML 正文 + 溯源信息。正文只在沙箱预览时按需下发，不进列表接口 */
export interface PlazaWork {
  kind: 'html';
  html: string;
  bytes: number;
  /** Fork 溯源：这份作品是从谁的哪条帖子复制来的 */
  forkedFrom?: { postId: string; title: string; authorId: string; authorName: string };
  forkedAt?: number;
}

/** 一次 Fork 的落账记录：谁在什么时候把哪条作品复制进了自己的工作区 */
export interface PlazaFork {
  id: string;
  postId: string;
  postTitle: string;
  authorId: string;
  authorName: string;
  forkerId: string;
  forkerName: string;
  artifactName: string;
  bytes: number;
  at: number;
}

export type StoredPost = PlazaPost & { likedBy?: string[]; work?: PlazaWork };

export type ReportTarget = 'post' | 'comment';
export type ReportStatus = 'pending' | 'upheld' | 'dismissed';

/** 一条举报：与内容安全复核队列里的单号一一对应，裁决结果回写到这里 */
export interface StoredReport {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  postId: string;
  reporterId: string;
  reporterName: string;
  reason: string;
  at: number;
  reviewId: string;
  status: ReportStatus;
  decidedBy?: string;
  decidedAt?: number;
}

export interface PlazaState {
  posts: StoredPost[];
  comments: PlazaComment[];
  users: Record<string, PlazaMe>;
  reports: StoredReport[];
  forks: PlazaFork[];
}

export const IDENTITIES: Record<PlazaRole, PlazaAuthor> = {
  teacher: { id: 'u-teacher-001', name: '陈老师', role: 'teacher', subLabel: '教师 · 信息工程学院' },
  student: { id: 'u-student-001', name: '小林', role: 'student', subLabel: '学生 · 计算机应用技术 2301' },
};
/** 广场里的当前用户：由会话身份投影而来 */
export interface PlazaViewer {
  id: string;
  name: string;
  role: PlazaRole;
  subLabel: string;
}

export const ORG: PlazaAuthor = { id: 'u-org-001', name: '平台小助手', role: 'org', subLabel: '平台公告' };

/** 示例帖作者：除 IDENTITIES 内置的两位外，另造两位身份合理的老师（author 投影即可，不必注册进 IDENTITIES） */
const SEED_TEACHER_2: PlazaAuthor = { id: 'u-teacher-002', name: '王老师', role: 'teacher', subLabel: '教师 · 机电工程学院' };
const SEED_TEACHER_3: PlazaAuthor = { id: 'u-teacher-003', name: '李老师', role: 'teacher', subLabel: '教师 · 信息工程学院' };

/** 示例帖距 now 的小时数：错开时间戳，避免全部堆在同一秒 */
const SEED_HOURS_AGO = [2, 5, 9, 14];

/** 真实教学场景示例帖（非测试残留）：createdAt 由 seed() 相对 now 错开生成；图片用 picsum 固定 seed，公网可访问 */
const SEED_POSTS: Array<Omit<StoredPost, 'createdAt'>> = [
  {
    id: 'post-seed-001',
    title: '把近三年省赛题库导入竞赛 Agent：一次实操的完整记录',
    body: '这学期我带软件技术专业的《数据库应用》，同时负责竞赛训练营。之前题库一直是 Word 和 PDF 混着，学生刷题靠翻文件，训练完也没法快速定位薄弱点。这周把近三年省赛和校赛的 200 多道题导进了竞赛 Agent，说下实操和踩的坑。\n\n第一步是整理。我把题目按「知识点 + 难度」重新归档，每题标好能力点（建表、约束、查询优化、存储过程、事务），导之前先删掉重复题和扫描件，避免 Agent 把模糊图片当成题目。\n\n第二步是导入。用竞赛 Agent 的题库导入，批量上传 JSON 文件，字段对齐后一次成功。这里踩了个坑：一开始直接传原版 Word，Agent 抽出来的题干带大量格式符号，后来统一转成纯文本 JSON 才干净。\n\n第三步是训练和讲评。训练模式按能力点抽题，学生做完能直接看到自己的错题分布。周五讲评时我按错题率排序讲，一节课把 5 个高频错点讲透，比之前按章节从头讲效率高很多。\n\n数据上，这周小测均分比上月同期高了 6 分左右，不过样本只有 40 人，参考意义有限；但训练完的错题分布图对讲评确实好用，推荐同样带竞赛的老师试试。',
    tags: ['竞赛', '教学'],
    visibility: 'public',
    author: IDENTITIES.teacher,
    likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
    images: [
      { id: 'img-1', name: '题库导入截图', url: 'https://picsum.photos/seed/contest-quiz-import/900/560' },
      { id: 'img-2', name: '错题分布讲评', url: 'https://picsum.photos/seed/contest-mistake-board/900/560' },
    ],
  },
  {
    id: 'post-seed-002',
    title: '把实训标准文件公开进知识库后，学生的检索效果比想象中好',
    body: '我是机电工程学院的，这学期带《PLC 编程与应用》实训。以前实训标准、接线图和参数表都锁在教师机里，学生实训时一有问题就举手，我分身乏术。上个月把实训相关的标准文件公开到了知识库，说下效果。\n\n公开前我把文件按「实训项目」分组，每个项目一个文档，里面只放标准、接线图和常见故障表；课件和内部评分细则不公开，避免学生过度依赖。关键词用项目名加编号，比如「PLC-03 电机正反转」。\n\n这周实训时学生明显更少举手了。有个学生卡在接线参数上，直接在知识库搜「接触器 线圈电压」，一下就定位到对应表格。课后我问了一圈，40 人里 33 人说会在实训前先查知识库，比之前只看老师发的 PDF 顺手。\n\n踩过的坑：一开始文件名是中文项目名，学生搜「DC24V」这种参数词搜不到，因为文档里没做同义词。后来在每个文档开头加了一段「检索关键词」小节，把常见的英文缩写、型号都列进去，检索命中率才上来。\n\n做法不复杂，就是「按项目分文档 + 公开标准不公开评分细则 + 文档内加检索关键词」，分享给同样带实训的老师。',
    tags: ['知识库', '备课'],
    visibility: 'public',
    author: SEED_TEACHER_2,
    likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
    images: [
      { id: 'img-1', name: '实训标准公开', url: 'https://picsum.photos/seed/kb-training-standard/900/560' },
      { id: 'img-2', name: '知识库检索', url: 'https://picsum.photos/seed/kb-search-hit/900/560' },
      { id: 'img-3', name: '接线图参数表', url: 'https://picsum.photos/seed/kb-wiring-table/900/560' },
    ],
  },
  {
    id: 'post-seed-003',
    title: '办公 Agent 批量比对两张班级成绩表：把重复劳动交给 Agent',
    body: '这周教务要交期中成绩分析，手头有两张表：一张是教务系统的班级成绩汇总，一张是我自己 Excel 里记的平时分和缺勤。以前我都是手动比对，两个班 90 人，光核名字就费一晚上。这次用办公 Agent 批量比对，半小时搞定，记录一下。\n\n任务描述直接写：「比对两张表的学号、姓名、成绩，列出成绩不一致、缺考、以及平时分异常的同学」。Agent 把两张 CSV 作为附件读进来，自己写脚本做 join，按学号匹配。\n\n比对结果挺有料：发现 3 个学号在两表里对不上（一个是转专业改了学号，两个是 Excel 里多敲了空格），2 个缺考只在教务表有记录，还有 5 人平时分和期中分明显倒挂，需要单独核实。\n\n坑点：Agent 默认把「成绩」当文本读，导致 90 和 90.0 算不一致；我在任务里补了一句「成绩统一转数字再比」，第二次跑就全对了。\n\n产出是一份差异清单 Excel，字段和教务要求的格式一致，直接能交。这种批量比对的活，以后都丢给办公 Agent，我自己只做复核。',
    tags: ['办公', '教学'],
    visibility: 'public',
    author: SEED_TEACHER_3,
    likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
    images: [
      { id: 'img-1', name: '成绩差异清单', url: 'https://picsum.photos/seed/office-score-diff/900/560' },
    ],
  },
  {
    id: 'post-seed-004',
    title: '助学 Agent 答疑做了分组后，大家问问题的胆子大了',
    body: '这学期《Python 程序设计》期中考得一般，我们班想搞课后答疑。一开始直接发群里问，大家都不太好意思，问题集中在几个学霸身上。后来辅导员建议用助学 Agent 的答疑功能，我们试了分组，效果挺明显。\n\n分组是按课程章节分的，5 个人一组，每组有个小组长。答疑时先在小群里问，小组长解决不了的再提到助学 Agent。这样问题不会被晾在公共群里，大家问起来也没压力。\n\n用了几周发现，问题是真的多：循环和函数的参数传递问得最多，还有同学对列表推导式完全没概念。助学 Agent 把高频问题整理成了一个「易错清单」，我们考前专门过了一遍。\n\n我的感受是，分组让答疑从「谁脸皮厚谁受益」变成了「每个人都能问到」。这周小测我们组均分比上周高了 8 分，虽然样本小，但至少大家都愿意开口了。\n\n给其他班同学的建议：答疑别只挂在公共大群，分小组 + 用 Agent 记录高频问题，效率高很多。',
    tags: ['助学', '学生'],
    visibility: 'public',
    author: IDENTITIES.student,
    likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
    images: [
      { id: 'img-1', name: '小组答疑', url: 'https://picsum.photos/seed/tutor-group-discuss/900/560' },
      { id: 'img-2', name: '易错清单', url: 'https://picsum.photos/seed/tutor-mistake-list/900/560' },
    ],
  },
];

function stateFile(root: string): string {
  const dir = join(root, '.data', 'plaza');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'state.json');
}

/** 首次使用写入平台公告与几条示例帖：都是可复用的真实教学场景，不是伪造的用户内容 */
function hoursAgo(ms: number): string {
  return new Date(Date.now() - ms).toISOString();
}

/** 示例帖时间戳相对 now 错开，避免全部堆在同一秒 */
function seedPosts(): StoredPost[] {
  return SEED_POSTS.map((p, i) => ({ ...p, createdAt: hoursAgo((SEED_HOURS_AGO[i] ?? 1) * 3600000) }));
}

function seed(): PlazaState {
  const now = new Date().toISOString();
  return {
    posts: [
      {
        id: 'post-notice-001',
        title: '广场使用说明：先看来源，再谈结论',
        body: '这里是教师与学生的公开交流区。发布内容默认对全校可见；涉及学生个人信息、未公开赛题与内部材料请勿上传。\n\n提问建议写清课程、进度与已经尝试过的做法，便于他人给出可执行建议。平台小助手只发布公告，不参与讨论。',
        tags: ['公告', '使用说明'],
        visibility: 'public',
        author: ORG,
        createdAt: now,
        likeCount: 0, likedBy: [], favoriteCount: 0, favoritedByMe: false, commentCount: 0, likedByMe: false,
      },
      ...seedPosts(),
    ],
    comments: [],
    reports: [],
    forks: [],
    users: {
      [IDENTITIES.teacher.id]: { id: IDENTITIES.teacher.id, name: IDENTITIES.teacher.name, role: 'teacher', following: [ORG.id], favorites: [] },
      [IDENTITIES.student.id]: { id: IDENTITIES.student.id, name: IDENTITIES.student.name, role: 'student', following: [ORG.id], favorites: [] },
    },
  };
}

export function load(root: string): PlazaState {
  const file = stateFile(root);
  if (!existsSync(file)) {
    const fresh = seed();
    writeFileSync(file, JSON.stringify(fresh, null, 2), 'utf8');
    return fresh;
  }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as PlazaState;
    raw.posts ??= [];
    raw.comments ??= [];
    raw.users ??= {};
    raw.reports ??= [];
    raw.forks ??= [];
    return raw;
  } catch {
    return seed();
  }
}

export function save(root: string, state: PlazaState): void {
  writeFileSync(stateFile(root), JSON.stringify(state, null, 2), 'utf8');
}

export function me(state: PlazaState, viewer: PlazaViewer): PlazaMe {
  state.users[viewer.id] ??= { id: viewer.id, name: viewer.name, role: viewer.role, following: [ORG.id], favorites: [] };
  return state.users[viewer.id] as PlazaMe;
}

/** 按当前身份投影帖子：点赞/收藏属于「我的视角」，不能塞回帖子本身 */
export function project(state: PlazaState, post: StoredPost, viewer: PlazaMe): PlazaPost {
  const { likedBy, work, ...rest } = post;
  const likes = likedBy ?? [];
  return {
    ...rest,
    likeCount: likes.length,
    favoriteCount: Object.values(state.users).filter((u) => u.favorites?.includes(post.id)).length,
    likedByMe: likes.includes(viewer.id),
    favoritedByMe: viewer.favorites.includes(post.id),
    commentCount: state.comments.filter((c) => c.postId === post.id).length,
    // 作品正文不进列表接口：几十 KB 的 HTML 会把整个列表拖垮，正文按需走沙箱预览
    ...(work
      ? {
          work: {
            kind: work.kind,
            bytes: work.bytes,
            ...(work.forkedFrom ? { forkedFrom: work.forkedFrom } : {}),
            ...(work.forkedAt ? { forkedAt: work.forkedAt } : {}),
          },
        }
      : {}),
  };
}

export function find(state: PlazaState, id: string): StoredPost | undefined {
  return state.posts.find((p) => p.id === id);
}
export function findComment(state: PlazaState, id: string): PlazaComment | undefined {
  return state.comments.find((c) => c.id === id);
}

/** 同一举报人对同一对象只允许一条待处理举报，避免刷队列 */
export function pendingReport(state: PlazaState, reporterId: string, targetId: string): StoredReport | undefined {
  return state.reports.find((r) => r.status === 'pending' && r.reporterId === reporterId && r.targetId === targetId);
}

export interface ModerationOutcome { ok: boolean; message: string; removed: boolean }

/**
 * 复核裁决回写广场：驳回（rejected）＝内容下架（帖子连评论一起清，评论只删该条）；
 * 放行（approved）＝举报不成立，对象保留。两条路径都会更新举报单状态，不静默吞掉结论。
 */
export function applyModeration(root: string, targetType: ReportTarget, targetId: string, upheld: boolean, actorId: string): ModerationOutcome {
  const state = load(root);
  const reports = state.reports.filter((r) => r.targetId === targetId && r.status === 'pending');
  for (const report of reports) {
    report.status = upheld ? 'upheld' : 'dismissed';
    report.decidedBy = actorId;
    report.decidedAt = Date.now();
  }
  let removed = false;
  if (upheld) {
    if (targetType === 'post') {
      const post = find(state, targetId);
      if (post) {
        state.posts = state.posts.filter((p) => p.id !== post.id);
        state.comments = state.comments.filter((c) => c.postId !== post.id);
        for (const user of Object.values(state.users)) user.favorites = user.favorites.filter((id) => id !== post.id);
        removed = true;
      }
    } else if (targetType === 'comment') {
      const before = state.comments.length;
      state.comments = state.comments.filter((c) => c.id !== targetId);
      removed = state.comments.length !== before;
    }
  }
  save(root, state);
  return {
    ok: true,
    message: upheld
      ? (removed ? '已按复核结论下架该内容' : '已记录结论，但对象已不存在（可能事先被作者撤回）')
      : '举报不成立，内容保留',
    removed,
  };
}