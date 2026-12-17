/**
 * Markdown 渲染统一走 @superedu/ui 那一份实现：对话、编辑器预览用同一套规则，
 * 避免两处转义/白名单不一致导致「同一段文字在两页显示不同」。
 */
export { renderMarkdown, plainText } from '@superedu/ui';