/** 平台公共领域类型：与后端契约对齐，前后端共享同一份定义 */

export type Platform = 'teaching' | 'office' | 'competition' | 'study';
export type UserRole = 'teacher' | 'student' | 'org_admin' | 'auditor';
export type ThemeMode = 'system' | 'light' | 'dark';
export type TaskStatus =
  | 'created' | 'planning' | 'awaiting_plan_approval' | 'running' | 'paused'
  | 'awaiting_approval' | 'needs_revision' | 'completed' | 'failed' | 'cancelled';
export type SandboxMode = 'read-only' | 'workspace-write' | 'full-access';
/** 动作风险级：L0 只读 / L1 沙箱内写 / L2 跨界（可自动审核）/ L3 高风险（必须人工）/ L4 禁止 */
export type RiskLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'L4';
export type ArtifactType = 'lesson-plan' | 'courseware' | 'animation' | 'worksheet' | 'exam' | 'doc' | 'sheet' | 'slides' | 'chart' | 'timeline';

export interface SessionUser {
  id: string;
  name: string;
  account: string;
  role: UserRole;
  orgId: string;
  orgName: string;
  avatarUrl?: string;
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

export interface ArtifactRef {
  id: string;
  type: ArtifactType;
  title: string;
  version: number;
  status: 'generating' | 'ready' | 'needs_revision' | 'failed';
  /** 产物在服务端工作区中的文件名，前端据此拼预览地址；单一事实源，避免前端猜路径 */
  fileName?: string;
}
