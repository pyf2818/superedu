/** Agent 交互组件的共享类型：只放跨组件复用的结构，避免每个 SFC 各写一份 */
import type { IconName } from '../icons/icon-paths.ts';

export interface StageSuggestion { label: string; prompt: string; icon?: IconName }
