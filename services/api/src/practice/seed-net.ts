/** 内置题库种子（第一批续）：计算机网络技术 · TCP 与 HTTP */
import { makeQuestion as q, opt, type DraftOption } from './seed.ts';
import type { PracticeQuestion, PracticeSet } from './store.ts';

const TEACHER = 'u-teacher-001';
const SET = 'ps-net-tcp';

const TRUE_FALSE: DraftOption[] = [
  { id: 'A', text: '正确' },
  { id: 'B', text: '错误' },
];

export const netSet: PracticeSet = {
  id: SET,
  course: '计算机网络技术',
  title: '第 4 章 · TCP 与 HTTP · 基础自测',
  ownerId: TEACHER,
  source: '课程题库（教师维护）· 第 4 章',
  knowledgePoints: ['TCP 三次握手与可靠传输', '快速重传与拥塞控制', '子网划分与可用主机数', 'HTTP 连接与状态管理'],
  createdAt: 0,
};

export const netQuestions: PracticeQuestion[] = [
  q(SET, 1, 'single', 'TCP 三次握手过程中，客户端发出的第一个报文段：', [
    opt('A', 'SYN 置 1，且不携带应用层数据'),
    opt('B', 'ACK 置 1，确认号填服务端的初始序号', '第一次握手时客户端还没收到服务端序号，无法填写确认号'),
    opt('C', 'FIN 置 1，用于释放连接', 'FIN 属于连接释放阶段，与建立连接的三次握手无关'),
    opt('D', '只置 ACK，不占序号', 'TCP 报文段只要携带数据或 SYN/FIN 就消耗序号，不存在「不占序号」的写法'),
  ], ['A'], '第一个报文段是 SYN 报文：SYN=1、序号为客户端初始序号，按协议不携带数据；确认号在第二次握手中才出现。', 'TCP 三次握手与可靠传输'),
  q(SET, 2, 'single', '发送方连续收到 3 个对同一报文段的重复确认（重复 ACK）时，通常的处置是：', [
    opt('A', '立即重传被认为丢失的那个报文段'),
    opt('B', '等待重传计时器超时后再重传', '那是超时重传；重复 ACK 的价值就在于不必等到超时'),
    opt('C', '直接关闭连接', '重复 ACK 是正常的拥塞信号，不会导致连接关闭'),
    opt('D', '把拥塞窗口翻倍', '此时应进入快速恢复并减小窗口，翻倍会导致更严重拥塞'),
  ], ['A'], '3 个重复 ACK 触发快速重传，省去等待超时的时间；随后进入快速恢复阶段。', '快速重传与拥塞控制', 'medium'),
  q(SET, 3, 'single', '子网掩码 255.255.255.192 的网段中，可分配给主机的地址数量是：', [
    opt('A', '62'),
    opt('B', '64', '64 是地址总数，其中网络地址与广播地址各占一个，不能分配给主机'),
    opt('C', '30', '那是 /27（掩码 224）的结果'),
    opt('D', '126', '那是 /25（掩码 128）的结果'),
  ], ['A'], '/26 共 64 个地址，去掉全 0 的网络地址与全 1 的广播地址，可用主机地址为 62 个。', '子网划分与可用主机数'),
  q(SET, 4, 'multiple', '关于 HTTP/1.1 的说法，正确的有：', [
    opt('A', '默认使用持久连接，可通过 Connection: keep-alive 显式声明'),
    opt('B', 'Cookie 用于在无状态的 HTTP 之上维持会话状态'),
    opt('C', '同一个连接上可以按顺序发送多个请求（管线化）'),
    opt('D', '原生支持在一条连接上多路复用并行的请求-响应流', '多路复用是 HTTP/2 的能力，HTTP/1.1 只能靠开多条连接或管线化，且存在队头阻塞'),
  ], ['A', 'B', 'C'], 'HTTP/1.1 引入持久连接、Cookie 与管线化；真正的多路复用与二进制分帧是 HTTP/2 才有的。', 'HTTP 连接与状态管理', 'medium'),
  q(SET, 5, 'judge', 'UDP 不保证报文按发送顺序到达，也不保证一定到达。', TRUE_FALSE, ['A'], 'UDP 是无连接、不保证可靠与有序的传输层协议，可靠性要靠应用层自己实现。', '传输层协议特性'),
  q(SET, 6, 'judge', '主动关闭连接的一端会进入 TIME_WAIT 状态并等待 2MSL，用于确保对端能收到最后的 ACK。', TRUE_FALSE, ['A'], '等待 2MSL 有两个作用：让最后的 ACK 有机会重传，同时让本次连接的旧报文在网络中消逝。', 'TCP 连接释放'),
];