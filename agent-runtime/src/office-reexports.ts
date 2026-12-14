/** 对外再导出：文档格式相关能力集中在这里，index.ts 只留一行转发，避免装配文件被导出清单撑大 */
export {
  convertText, detectKind, exportableFormats, extractFromBytes, OFFICE_FORMATS,
  type OfficeFormat, type SourceKind,
} from './tools/office/convert.ts';
export { buildDocx, readDocx } from './tools/office/docx.ts';
export { buildXlsx, readXlsx } from './tools/office/xlsx.ts';
export { buildPptx, readPptx, outlineToSlides } from './tools/office/pptx.ts';
export { markdownToHtml } from './tools/office/html.ts';
export { readPdfText } from './tools/office/pdf-text.ts';