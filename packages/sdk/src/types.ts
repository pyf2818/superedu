/** 平台公共领域类型：与后端契约对齐，前后端共享同一份定义 */

export type Platform = 'teaching' | 'office' | 'competition' | 'study' | 'general';
export type UserRole = 'teacher' | 'student' | 'org_admin' | 'auditor';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ReasoningEffort = 'low' | 'medium' | 'high';
export type TaskStatus =
  | 'created' | 'planning' | 'awaiting_plan_approval' | 'running' | 'paused'
  | 'awaiting_approval' | 'needs_revision' | 'completed' | 'failed' | 'cancelled'
  /** 服务重启后从检查点恢复：任务没干完，等着继续 */
  | 'interrupted';

/** 高职/高校教育四级主数据：院系 → 专业（岗课赛证）→ 课程 → 课时单元 */
export interface MajorEntity {
  id: string;
  name: string;
  department: string;
  certificates: string[];
  competitions: string[];
}

export interface CourseEntity {
  id: string;
  majorId: string;
  name: string;
  teacherId: string;
  teacherName: string;
  semester: string;
  kbBaseIds: string[];
}

export interface LessonUnitEntity {
  id: string;
  courseId: string;
  title: string;
  hours: number;
  objectives: string[];
  artifactIds: string[];
  publishedToStudents: boolean;
}
export type SandboxMode = 'read-only' | 'workspace-write' | 'full-access';
/** 动作风险级：L0 只读 / L1 沙箱内写 / L2 跨界（可自动审核）/ L3 高风险（必须人工）/ L4 禁止 */
export type RiskLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4';
export type ArtifactType = 'lesson-plan' | 'courseware' | 'animation' | 'worksheet' | 'exam' | 'doc' | 'sheet' | 'slides' | 'chart' | 'timeline' | 'image';

export interface SessionUser {
  id: string;
  name: string;
  account: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  avatarUrl?: string;
  /** 只读账号（访客/演示）：写操作在服务端统一入口被拒 */
  readOnly?: boolean;
  /** 游客试用会话：可写，数据落在固定游客账号的工作区（与正式账号同库、持久保存） */
  guest?: boolean;
  trialId?: string;
}

export interface NavItem {
  key: string;
  label: string;
  icon: string;
  to: string;
  badge?: string;
}

export interface NavGroup {
  key: string;
  label: string;
  icon?: string;
  items: NavItem[];
  collapsible?: boolean;
}

export interface Citation {
  docId: string;
  docTitle: string;
  page?: number;
  snippet: string;
}

/**
 * 用户在输入框里关联的资料（知识库文件、资料库文件或文件夹里挑出的那几份）。
 * 随任务一起提交，服务端按上限截断后注入上下文——模型读到的是原文，不是文件名。
 */
export interface TaskMaterial {
  /** 显示名：文件名或「文件夹 / 文件名」 */
  name: string;
  /** 正文 */
  text: string;
}

export interface ArtifactRef {
  id: string;
  type: ArtifactType;
  title: string;
  version: number;
  status: 'generating' | 'ready' | 'needs_revision' | 'failed';
  /** 产物在服务端工作区中的文件名，前端据此拼预览地址；单一事实源，避免前端猜路径 */
  fileName?: string;
}
/** 内核能力目录：动作一律来自服务端这一份事实，页面不再各写一份「我能做什么」 */
export interface CapabilityItem {
  name: string;
  group: string;
  label: string;
  /** 一句话说明：这个动作做什么、边界在哪（面板直接显示，不让用户看裸英文名） */
  desc: string;
  risk: RiskLevel;
  reason: string;
  needsApproval: boolean;
  producesArtifact: boolean;
  /** 来源：内置业务能力 / 协议层能力 */
  origin?: 'builtin' | 'protocol';
}

export interface CapabilityGroup {
  group: string;
  label: string;
  items: CapabilityItem[];
}

/** 通道状态说的是「这台机器现在真能不能做」，不是「哪个平台配额里有没有」 */
export interface CapabilityChannel {
  computer: 'connected' | 'not_connected';
  browser: 'connected' | 'not_connected';
  note: string;
}

export interface CapabilityCatalog {
  groups: CapabilityGroup[];
  total: number;
  /** 这份目录属于哪个 Agent：同一内核按任务给不同工具集，前端只传 platform，不新开页面 */
  platform?: 'teaching' | 'office' | 'competition' | 'study' | 'general';
  profile?: { key: string; label: string; task: string; note: string };
  channel: CapabilityChannel;
  levels: Array<{ level: RiskLevel; label: string; confirm: boolean }>;
  note: string;
}