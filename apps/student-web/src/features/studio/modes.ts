/**
 * Studio 的四种工作模式。
 * 关键约定：模式只换「起手式 + 占位符 + 引导语」，绝不跳页——
 * 学生可以在同一条对话流里先答疑、再让它做成动画、最后出题自测。
 */
import type { IconName, StageSuggestion } from '@superedu/ui';

export interface StudioMode {
  key: 'qa' | 'visual' | 'material' | 'quiz' | 'plan';
  label: string;
  icon: IconName;
  tagline: string;
  placeholder: string;
  suggestions: StageSuggestion[];
}

export const STUDIO_MODES: StudioMode[] = [
  {
    key: 'qa',
    label: '启发答疑',
    icon: 'lightbulb',
    tagline: '说清你卡在哪一步：我先结合公开课件定位误区，再换生活例子带你推导一遍。',
    placeholder: '例如：老师讲的 Python 参数传递，为什么列表传进函数会被改掉？',
    suggestions: [
      { label: '定位我的知识卡点', prompt: '引导我学：先问我两个问题定位我卡在哪一步，再针对性讲解', icon: 'lightbulb' },
      { label: '结合教材引用再讲一遍', prompt: '请检索课程公开库并结合引用，换一种通俗讲法再讲一遍', icon: 'book' },
    ],
  },
  {
    key: 'visual',
    label: '交互动画',
    icon: 'play',
    tagline: '抽象概念看不懂？我现场编写可交互的 HTML5 / 3D 演示，可暂停、调参、单步走。',
    placeholder: '例如：用交互动画演示二叉树前序遍历和二分查找的区间收缩',
    suggestions: [
      { label: '二分查找动画', prompt: '请用可交互动画网页演示二分查找每一步如何收缩左右边界', icon: 'play' },
      { label: '链表反转指针动画', prompt: '请制作单文件可交互动画，演示单链表原地反转时的指针变化', icon: 'monitor' },
    ],
  },
  {
    key: 'material',
    label: '资料剖析',
    icon: 'doc',
    tagline: '把课堂讲义、实验指导书或错题笔记交给我，我提炼知识结构与重难点复习清单。',
    placeholder: '例如：检索我上传的资料，按重难点与易错点整理成复习提纲',
    suggestions: [
      { label: '整理成复习提纲', prompt: '检索我上传的资料，按重难点与易错点整理成一份结构化复习提纲', icon: 'clipboard' },
      { label: '提炼知识结构', prompt: '把我上传资料里的概念关系整理成知识结构，并标出我还没掌握的部分', icon: 'grid' },
    ],
  },
  {
    key: 'quiz',
    label: '变式自测',
    icon: 'shield',
    tagline: '听懂不等于会做：出两道同类变式题，做完我按你的答案逐题讲评。',
    placeholder: '例如：围绕今天学的递归出两道变式题检验我',
    suggestions: [
      { label: '出两道变式题', prompt: '围绕刚才讲的内容出 2 道同类变式题，我做完再逐题讲评', icon: 'shield' },
      { label: '按我的错题再练', prompt: '根据我之前的错题出 2 道同类题，检验我是不是真的会了', icon: 'clipboard' },
    ],
  },
  {
    key: 'plan',
    label: '学习规划',
    icon: 'chart',
    tagline: '按你的错题与学习记录排今天的学习顺序：先补哪个知识点、各花多久、每个点配一道自测。',
    placeholder: '例如：按我最近的错题，安排今晚 1 小时先补什么',
    suggestions: [
      { label: '今天先学什么', prompt: '结合我的错题与学习记录，安排今天的学习顺序：先补哪一个知识点、各花多久、每个点配 1 道自测题', icon: 'chart' },
      { label: '复习我的薄弱点', prompt: '根据我的薄弱知识点，给我一份 3 天复习计划，并说明每天的检验方式', icon: 'clipboard' },
    ],
  },
];
