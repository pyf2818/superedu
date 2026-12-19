/** 预览壳统一出口：各端预览面板共用同一套头部/表格/视口工具 */
export { default as PreviewHead } from './PreviewHead.vue';
export { default as PreviewTable } from './PreviewTable.vue';
export {
  PREVIEW_DEVICES, deviceWidth, extOf, fetchPreviewMeta, fileNameFromUrl, formatBytes, formatStamp,
  isImageExt, isInlineExt, isSameOriginUrl, isTableExt, parseSimpleTable,
} from './preview-meta.ts';
export type { PreviewDevice, PreviewDeviceOption, PreviewMeta, SimpleTable } from './preview-meta.ts';
