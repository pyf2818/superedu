/**
 * 工作台外壳的共享件：伙伴列表 / 全局搜索 / 通知气泡。
 * 三端外壳结构一致，差别只在各端喂进来的条目，所以放共享包而不是各应用各写一份。
 */
export { default as PartnerList } from './PartnerList.vue';
export { default as SidebarWorkspace } from './SidebarWorkspace.vue';
export { default as QuickSearchModal } from './QuickSearchModal.vue';
export { default as NotificationPopover } from './NotificationPopover.vue';
export type { PartnerItem } from './PartnerList.vue';
export type { SearchEntry } from './QuickSearchModal.vue';
export type { NoticeEntry } from './NotificationPopover.vue';
