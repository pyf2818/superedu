/** 导航结构的最小形状：应用侧传入自己的导航配置，组件库不依赖业务类型 */
import type { InjectionKey, Ref } from 'vue';
import type { IconName } from '../icons/icon-paths.ts';

/** 侧栏是否折叠：折叠态下伙伴列表只留头像图标，供 PartnerList 自适应（由 AppSidebar 提供） */
export const SIDEBAR_COLLAPSED_KEY: InjectionKey<Ref<boolean>> = Symbol('superedu-sidebar-collapsed');

export interface NavItemShape {
  key: string;
  label: string;
  icon: IconName;
  to: string;
  badge?: string;
  primary?: boolean;
}

export interface NavGroupShape {
  key: string;
  label: string;
  icon?: IconName;
  items: NavItemShape[];
  collapsible?: boolean;
}

export interface SidebarUserShape {
  name: string;
  subLabel: string;
  avatarUrl?: string;
  unread?: number;
  /** 登录账号：用户模块里如实展示，便于确认当前是谁在操作 */
  account?: string;
  /** 身份/角色文案，如「教师」「学生」「平台管理员」 */
  role?: string;
  /** 所属组织，如学校或院系 */
  org?: string;
}
