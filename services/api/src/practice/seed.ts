/**
 * 内置题库种子（第一批）：数据结构与算法、Python 程序设计。
 * 说明：题目为教师维护的课程题库内容，source 字段如实标注来源；不在这里生成「AI 编造」的题面。
 * 干扰项可选带 reason：学生选到它就说明踩中了哪类误区，错题本据此归因（没标注时如实留空）。
 */
import type { PracticeOption, PracticeQuestion, PracticeSet, QuestionDifficulty, QuestionType } from './store.ts';

const TEACHER = 'u-teacher-001';

export const seedSets: PracticeSet[] = [
  {
    id: 'ps-ds-stack',
    course: '数据结构与算法',
    title: '第 3 章 · 栈与队列 · 基础自测',
    ownerId: TEACHER,
    source: '课程题库（教师维护）· 第 3 章',
    knowledgePoints: ['栈与队列的基本特性', '循环队列的判空与判满', '后缀表达式与栈的应用', '栈与队列操作的复杂度'],
    createdAt: 0,
  },
  {
    id: 'ps-py-list',
    course: 'Python 程序设计',
    title: '第 5 章 · 列表与函数 · 基础自测',
    ownerId: TEACHER,
    source: '课程题库（教师维护）· 第 5 章',
    knowledgePoints: ['可变对象与引用传递', '列表常用方法是否原地修改', '默认参数求值时机', '切片与浅拷贝'],
    createdAt: 0,
  },
];

export interface DraftOption { id: string; text: string; reason?: string }

export function opt(id: string, text: string, reason?: string): PracticeOption {
  return reason ? { id, text, reason } : { id, text };
}

const TRUE_FALSE: DraftOption[] = [
  { id: 'A', text: '正确' },
  { id: 'B', text: '错误' },
];

export function makeQuestion(
  setId: string,
  order: number,
  type: QuestionType,
  stem: string,
  options: DraftOption[],
  answer: string[],
  explanation: string,
  knowledgePoint: string,
  difficulty: QuestionDifficulty = 'basic',
): PracticeQuestion {
  return { id: setId + '-q' + order, setId, order, type, stem, options, answer, explanation, knowledgePoint, difficulty };
}

const q = makeQuestion;

export const seedQuestions: PracticeQuestion[] = [
  // ── 数据结构与算法 ──
  q('ps-ds-stack', 1, 'single', '只允许在同一端插入和删除、遵循「后进先出」的结构是：', [
    opt('A', '队列', '队列是先进先出（FIFO），插入在队尾、删除在队头，进出顺序与栈正好相反'),
    opt('B', '栈'),
    opt('C', '单链表', '链表是存储方式，本身不限定插入删除的顺序规则'),
    opt('D', '二叉排序树', '二叉排序树按节点值有序，与「后进先出」无关'),
  ], ['B'], '栈只在一端（栈顶）插入与删除，因此最后压入的元素最先弹出，即 LIFO。', '栈与队列的基本特性'),
  q('ps-ds-stack', 2, 'judge', '循环队列用数组实现、只保存队头与队尾两个下标的写法时，需要额外手段区分「队空」与「队满」。', TRUE_FALSE, ['A'], '两个下标写法下，队空与队满都可能出现 front == 尾指针的形态，需要牺牲一个存储单元、或用元素个数计数器来区分。', '循环队列的判空与判满'),
  q('ps-ds-stack', 3, 'single', '元素 1、2、3、4 依次入栈（入栈过程中允许出栈），能否得到出栈序列 3、2、4、1？', [
    opt('A', '可以得到'),
    opt('B', '不能得到', '若想先出 3，需要先把 1、2 压入再压 3；出 3 后出 2、出 1 会锁死后面的顺序，忽略了「出栈可以分批进行」'),
  ], ['A'], '操作序列：压 1、压 2、压 3、弹 3、弹 2、压 4、弹 4、弹 1，得到 3、2、4、1。', '栈与队列的基本特性', 'medium'),
  q('ps-ds-stack', 4, 'multiple', '下列操作的时间复杂度为 O(1) 的有（按均摊/常规实现）：', [
    opt('A', '顺序栈的 push（未触发扩容）'),
    opt('B', '顺序栈的 pop'),
    opt('C', '循环队列的 enqueue'),
    opt('D', '单链表按序号查找第 i 个元素', '单链表只能从头结点逐个后移，查找第 i 个元素是 O(n)'),
  ], ['A', 'B', 'C'], '栈顶与队尾直接由下标定位，入栈、出栈、入队都是常数级；链表按序号访问必须顺序遍历。', '栈与队列操作的复杂度'),
  q('ps-ds-stack', 5, 'single', '表达式 a + b * c 的后缀（逆波兰）形式是：', [
    opt('A', 'a b c * +'),
    opt('B', 'a b + c *', 'a b + c * 的运算顺序是 (a+b)*c，和原式的优先级不符'),
    opt('C', 'a b c + *', '该式中 + 先于 * 生效，等价于 a*(b+c)'),
    opt('D', 'a b * c +', '该式中先算 a*b，再与 c 相加，丢掉了 b*c 这一组'),
  ], ['A'], '乘号优先级高于加号：先写 a，再写 b、c 与 *，最后写 +，得到 a b c * +。', '后缀表达式与栈的应用'),

  // ── Python 程序设计 ──
  q('ps-py-list', 1, 'judge', '把列表传进函数、在函数里对它 append，函数返回后调用方的这个列表也会发生变化。', TRUE_FALSE, ['A'], '列表是可变对象，函数收到的是同一个对象的引用，原地修改对调用方可见；要避免可用 copy 或返回新列表。', '可变对象与引用传递'),
  q('ps-py-list', 2, 'single', '下列列表方法中，不会原地修改列表本身的是：', [
    opt('A', 'append', 'append 直接在原列表尾部追加元素，是原地修改'),
    opt('B', 'extend', 'extend 把另一个可迭代对象的元素逐个追加到原列表，是原地修改'),
    opt('C', 'insert', 'insert 在原列表的指定下标处插入元素，是原地修改'),
    opt('D', 'index'),
  ], ['D'], 'index 只查找元素第一次出现的下标并返回，不做任何修改；append / extend / insert 都会改变列表内容。', '列表常用方法是否原地修改'),
  q('ps-py-list', 3, 'multiple', '关于 Python 函数的默认参数，说法正确的有：', [
    opt('A', '默认值在函数定义（执行 def）时求值一次'),
    opt('B', '用可变对象（如 []）作默认值，会在多次调用之间累积状态'),
    opt('C', '默认参数必须写在位置参数之后'),
    opt('D', '每次调用都会重新求值一次默认值', '默认值只在 def 执行时求值一次，这也是可变默认值会「记住」上次结果的原因'),
  ], ['A', 'B', 'C'], '默认值属于函数对象的一部分，定义时求值；因此可变默认值要改用 None 占位再在函数体内新建。语法上默认参数必须跟在位置参数后面。', '默认参数求值时机', 'medium'),
  q('ps-py-list', 4, 'single', '对列表 lst 执行切片 lst[1:3] 的结果是：', [
    opt('A', '返回一个新列表，原列表内容不变'),
    opt('B', '返回原列表的一段视图，修改它会影响原列表', '切片的实现是复制一段元素，返回的是新列表而不是视图，这一点与 NumPy 数组不同'),
    opt('C', '会从原列表中删除下标 1、2 的元素'),
    opt('D', '返回一个元组'),
  ], ['A'], '列表切片返回新的列表对象，元素是浅拷贝出来的，不改变原列表。', '切片与浅拷贝'),
  q('ps-py-list', 5, 'judge', '用 copy.copy 做浅拷贝后，修改副本里的嵌套列表，原对象中的嵌套列表也会跟着变。', TRUE_FALSE, ['A'], '浅拷贝只复制最外层容器，内层元素仍是同一批对象；要完全隔离需要用 copy.deepcopy。', '切片与浅拷贝'),
  q('ps-py-list', 6, 'single', '下面代码依次执行 f(1)、f(2) 后，f(2) 的返回值是：\n\ndef f(x, items=[]):\n    items.append(x)\n    return items', [
    opt('A', '[2]', '忽略了默认参数只在定义时求值一次：items 是同一个列表，上一次 append 的 1 还在里面'),
    opt('B', '[1, 2]'),
    opt('C', '[1]', 'f(2) 会把 2 追加进去，返回值里一定包含 2'),
    opt('D', '抛出 TypeError'),
  ], ['B'], '默认值 [] 在 def 执行时只求值一次，两次调用共用同一个列表，所以第二次返回 [1, 2]。', '默认参数求值时机', 'medium'),
];