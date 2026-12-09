/**
 * 脚手架生成器 13 · 知识库种子数据 + HTTP 基础工具 + 意图路由
 * 种子正文用模板字符串承载，再经 JSON.stringify 注入产物，避免引号错误。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const files = [];
const w = (rel, content) => {
  files.push(rel);
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content.replace(/\r\n/g, '\n'), 'utf8');
};

const A = 'services/api/';

const DOC_AI_MAJOR = `# 人工智能技术应用专业（2024 级）人才培养方案 · 节选

## 一、培养目标
本专业面向区域智能制造与数字服务产业，培养能够从事数据处理、模型训练与推理部署、智能应用开发与运维的高素质技术技能人才。毕业生应能独立完成小规模数据集的清洗与标注、常见机器学习模型的训练与评估、推理服务的容器化部署。

## 二、职业面向与典型岗位
主要岗位：数据标注与治理工程师、机器学习助理工程师、AI 应用开发工程师、智能设备运维技术员。相关证书：人工智能训练师（三级）、华为 HCIA-AI、数据处理职业技能等级证书。

## 三、课程结构与学时分配
三年制共 2800 学时，其中公共基础课 720 学时、专业基础课 560 学时、专业核心课 880 学时、专业拓展课 320 学时、集中实践 320 学时。专业核心课包括 Python 程序设计基础（128 学时）、数据处理与可视化（96 学时）、机器学习基础（112 学时）、深度学习框架应用（112 学时）、AI 应用系统集成（96 学时）。

## 四、教学进程与考核要求
第 1—2 学期完成公共基础与 Python 程序设计基础，第 3 学期进入机器学习基础与数据处理，第 4 学期完成深度学习框架应用，第 5 学期开展 AI 应用系统集成与企业项目实践，第 6 学期顶岗实习与毕业设计。核心课程采用「过程性考核 60% + 终结性考核 40%」，过程性考核须包含不少于 3 次可留痕的实操任务。

## 五、实践教学与实训条件
实训室应具备 GPU 计算节点不少于 4 台、数据集与标注工具、容器化部署环境。建议每个核心课设置 1 个综合性实训项目，企业真实数据须脱敏后使用。`;

const DOC_PYTHON = `# Python 程序设计基础 课程标准（2024 版）

## 课程定位
本课程是专业核心课，128 学时（理论 48 + 实操 80），面向大一第二学期开设。作为机器学习基础、数据处理与可视化课程的先修课，重点建立「程序结构 — 数据结构 — 函数抽象 — 文件与异常」的能力链条。

## 学习目标
知识目标：理解变量、数据类型、流程控制、序列与字典、函数与模块、异常处理、文件读写的基本概念。能力目标：能独立编写 100 行以内的模块化程序，正确使用函数参数与返回值，能读写 CSV 文件并对异常做出处理。素养目标：形成代码规范与调试习惯，能阅读官方文档解决报错。

## 学情分析
授课对象多为中职升学学生，动手意愿强、抽象推演偏弱，对语法细节记忆不牢但对可视化结果敏感。教学中宜采用任务驱动，先给可运行的最小样例，再逐层抽象；难点集中在函数作用域、可变对象引用、异常传播路径。

## 教学重点与难点
重点：流程控制与数据结构的选择、函数的定义与调用、参数传递方式。难点：可变类型作为参数时的引用语义、异常处理中 try/except/else/finally 的执行顺序、模块与包的组织方式。

## 考核方式
过程性考核 60%（课堂任务 20% + 单元实操 25% + 代码规范 15%），终结性考核 40%（上机测试：3 道编程题，含 1 道文件处理题），编程题须通过自动化用例评测。

## 参考教材
《Python 编程基础与应用（第 2 版）》第 1—6 章；配套实训手册第 1—12 个任务。`;

const DOC_PRIVATE = `# 单元教学设计：函数的定义与调用（教师私有草稿）

## 我的课堂节奏
本班 42 人，机房 6 排。前 15 分钟讲「函数是一段可复用的命名代码块」，用「点单—出餐」类比参数与返回值；随后 20 分钟完成三个递进任务：无参函数打印菜单、带参函数计算折扣、带返回值的函数校验输入。最后 10 分钟让学生修改上周代码，把重复三次以上的片段抽成函数。

## 学生常犯错误（往届记录）
第一，忘记写 return，误以为 print 就是返回；第二，形参与实参数量不匹配；第三，在函数内部修改列表导致外部数据被意外改变；第四，缩进层级错误导致函数体为空。`;

const DOC_COMPETITION = `# 全国职业院校技能大赛 · 人工智能应用技术赛项规程要点（摘要）

## 赛项性质与组队
赛项为团体赛，每队 2 名选手、1 名指导教师，比赛时长 6 小时，分为数据预处理与模型训练、模型部署与接口开发、综合应用开发三个模块。

## 模块与分值
模块一（30%）：数据清洗、特征工程与模型训练，要求提交可复现的训练脚本与评估报告。模块二（30%）：将模型封装为 HTTP 接口并容器化部署，要求接口在规定并发下响应稳定。模块三（40%）：面向给定业务场景完成综合应用开发与现场答辩。

## 评分要点
任务完成度 60%、代码规范与工程性 20%、现场答辩 20%。训练报告须包含数据来源、处理步骤、指标对比；部署环节须提供健康检查接口。`;

const BASES = [
  { id: 'kb-ai-major', name: '人工智能技术应用专业 · 教学文件', ownerId: 'u-org-001', visibility: 'public', course: '专业人才培养方案' },
  { id: 'kb-python', name: 'Python 程序设计基础 · 课程资料', ownerId: 'u-teacher-001', visibility: 'public', course: 'Python 程序设计基础' },
  { id: 'kb-competition', name: '技能大赛 · 赛项规程', ownerId: 'u-org-001', visibility: 'public', course: '竞赛指导' },
  { id: 'kb-teacher-private', name: '我的备课草稿（仅本人可见）', ownerId: 'u-teacher-001', visibility: 'private', course: 'Python 程序设计基础' },
];

const DOCS = [
  { id: 'doc-ai-major', baseId: 'kb-ai-major', title: '人工智能技术应用专业人才培养方案（2024 级·节选）' },
  { id: 'doc-python-std', baseId: 'kb-python', title: 'Python 程序设计基础 课程标准（2024 版）' },
  { id: 'doc-private-lesson', baseId: 'kb-teacher-private', title: '单元教学设计：函数的定义与调用（教师私有草稿）' },
  { id: 'doc-competition', baseId: 'kb-competition', title: '全国职业院校技能大赛 · 人工智能应用技术赛项规程要点' },
];

w(A + 'src/kb/seed.ts', [
  '/** 种子知识库：M2 阶段的可检索结构内容（示例数据，正式接入时由教务/教师替换） */',
  "import type { KbState } from './store.ts';",
  '',
  ...[DOC_AI_MAJOR, DOC_PYTHON, DOC_PRIVATE, DOC_COMPETITION].map((text, i) => 'const DOC_' + i + ' = ' + JSON.stringify(text) + ';'),
  '',
  'export function seedState(): KbState {',
  '  const now = Date.now();',
  '  return {',
  '    bases: [',
  ...BASES.map((b) =>
    '      { id: ' + JSON.stringify(b.id) + ', name: ' + JSON.stringify(b.name) + ', ownerId: ' + JSON.stringify(b.ownerId) +
    ', visibility: ' + JSON.stringify(b.visibility) + ', course: ' + JSON.stringify(b.course) + ', createdAt: now },'),
  '    ],',
  '    docs: [',
  ...DOCS.map((d, i) =>
    '      { id: ' + JSON.stringify(d.id) + ', baseId: ' + JSON.stringify(d.baseId) +
    ', title: ' + JSON.stringify(d.title) +
    ", mime: 'text/markdown', size: DOC_" + i + '.length, createdAt: now, text: DOC_' + i + ' },'),
  '    ],',
  '  };',
  '}',
  '',
].join('\n'));

w(A + 'src/http/respond.ts', [
  '/** HTTP 响应工具：统一 JSON/SSE/正文读写与开发期 CORS */',
  "import type { IncomingMessage, ServerResponse } from 'node:http';",
  '',
  'export function corsHeaders(): Record<string, string> {',
  '  return {',
  "    'Access-Control-Allow-Origin': '*',",
  "    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',",
  "    'Access-Control-Allow-Headers': 'Content-Type,Last-Event-ID',",
  '  };',
  '}',
  '',
  'export function sendJson(res: ServerResponse, status: number, data: unknown): void {',
  '  const body = JSON.stringify(data);',
  '  res.writeHead(status, {',
  "    'Content-Type': 'application/json; charset=utf-8',",
  "    'Content-Length': Buffer.byteLength(body),",
  "    'Cache-Control': 'no-store',",
  '    ...corsHeaders(),',
  '  });',
  '  res.end(body);',
  '}',
  '',
  "export function sendText(res: ServerResponse, status: number, text: string, type = 'text/plain; charset=utf-8', extra: Record<string, string> = {}): void {",
  '  res.writeHead(status, {',
  "    'Content-Type': type,",
  "    'Content-Length': Buffer.byteLength(text),",
  '    ...corsHeaders(),',
  '    ...extra,',
  '  });',
  '  res.end(text);',
  '}',
  '',
  'export function sseHead(res: ServerResponse): void {',
  '  res.writeHead(200, {',
  "    'Content-Type': 'text/event-stream; charset=utf-8',",
  "    'Cache-Control': 'no-cache,no-transform',",
  "    Connection: 'keep-alive',",
  "    'X-Accel-Buffering': 'no',",
  '    ...corsHeaders(),',
  '  });',
  '}',
  '',
  'export function sseSend(res: ServerResponse, id: number, payload: unknown): void {',
  "  res.write('id: ' + id + '\\n' + 'data: ' + JSON.stringify(payload) + '\\n\\n');",
  '}',
  '',
  'export function sseComment(res: ServerResponse, text: string): void {',
  "  res.write(': ' + text + '\\n\\n');",
  '}',
  '',
  'export async function readBody(req: IncomingMessage, limit = 8 * 1024 * 1024): Promise<Record<string, unknown>> {',
  '  const chunks: Buffer[] = [];',
  '  let size = 0;',
  '  for await (const chunk of req) {',
  '    const buf = chunk as Buffer;',
  '    size += buf.length;',
  "    if (size > limit) throw new Error('请求体过大');",
  '    chunks.push(buf);',
  '  }',
  '  if (!chunks.length) return {};',
  "  const text = Buffer.concat(chunks).toString('utf8').trim();",
  '  if (!text) return {};',
  '  try {',
  '    return JSON.parse(text) as Record<string, unknown>;',
  '  } catch {',
  "    throw new Error('请求体不是合法 JSON');",
  '  }',
  '}',
  '',
  "export function asString(value: unknown, fallback = ''): string {",
  "  return typeof value === 'string' ? value : fallback;",
  '}',
  '',
  'export function asStringArray(value: unknown): string[] {',
  "  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];",
  '}',
  '',
].join('\n'));

w(A + 'src/http/router.ts', [
  '/** 极小路由：只支持静态段与 :param，够用且无依赖 */',
  "import type { IncomingMessage, ServerResponse } from 'node:http';",
  '',
  'export interface RouteContext {',
  '  req: IncomingMessage;',
  '  res: ServerResponse;',
  '  params: Record<string, string>;',
  '  query: URLSearchParams;',
  '  url: URL;',
  '}',
  '',
  'export type Handler = (ctx: RouteContext) => Promise<void> | void;',
  '',
  'export interface Router {',
  '  get(path: string, handler: Handler): void;',
  '  post(path: string, handler: Handler): void;',
  '  handle(req: IncomingMessage, res: ServerResponse): Promise<boolean>;',
  '  routes(): string[];',
  '}',
  '',
  'export function createRouter(): Router {',
  '  const table: Array<{ method: string; parts: string[]; handler: Handler }> = [];',
  '  const add = (method: string, path: string, handler: Handler): void => {',
  "    table.push({ method, parts: path.split('/').filter(Boolean), handler });",
  '  };',
  '  return {',
  "    get: (path, handler) => add('GET', path, handler),",
  "    post: (path, handler) => add('POST', path, handler),",
  "    routes: () => table.map((r) => r.method + ' /' + r.parts.join('/')),",
  '    async handle(req, res) {',
  "      const url = new URL(req.url ?? '/', 'http://localhost');",
  "      const parts = url.pathname.split('/').filter(Boolean);",
  '      for (const route of table) {',
  "        if (route.method !== (req.method ?? 'GET')) continue;",
  '        if (route.parts.length !== parts.length) continue;',
  '        const params: Record<string, string> = {};',
  '        let matched = true;',
  '        route.parts.forEach((part, i) => {',
  "          const actual = parts[i] ?? '';",
  "          if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(actual);",
  '          else if (part !== actual) matched = false;',
  '        });',
  '        if (!matched) continue;',
  '        await route.handler({ req, res, params, query: url.searchParams, url });',
  '        return true;',
  '      }',
  '      return false;',
  '    },',
  '  };',
  '}',
  '',
].join('\n'));

w(A + 'src/intent.ts', [
  '/** 意图路由：唯一真源在运行时 planner 的 INTENT_RULES，这里只做转发，避免「两套规则表」漂移 */',
  "import type { Platform } from '../../../packages/sdk/src/index.ts';",
  "import { detectIntent as detectInRuntime, knownIntents as listRuntimeIntents } from '../../../agent-runtime/src/core/planner.ts';",
  '',
  'export function detectIntent(platform: Platform, prompt: string): string {',
  '  return detectInRuntime(platform, prompt);',
  '}',
  '',
  'export function knownIntents(platform: Platform): string[] {',
  '  return listRuntimeIntents(platform);',
  '}',
  '',
].join('\n'));

console.log('generator 13 (seed + http) done, files:', files.length);