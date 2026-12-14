/** 导航结构的最小形状：应用侧传入自己的导航配置，组件库不依赖业务类型 */
import type { IconName } from '../icons/icon-paths.ts';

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
}
