/**
 * AXTree（G1 的真实可访问性树）：用 CDP `Accessibility.getFullAXTree` 读语义树，
 * 而不是只从 DOM 猜 role。相比纯 DOM 快照，它能看见 aria 关系、原生控件语义与 iframe 内部结构。
 *
 * 与 DOM 快照的关系是「优先 AXTree，拿不到就回退 DOM」：
 *  - AXTree 节点带 backendNodeId，执行时可以直接 DOM.resolveNode 定位，不再依赖脆弱的 CSS 选择器；
 *  - 任何一步失败（CDP 不支持、页面还在导航、跨域 iframe）都回退 DOM，如实标注 source，不假装是 AXTree；
 *  - 口令/验证码类字段的值永不进入快照（与 DOM 快照同一条红线）。
 */
import type { RawNode } from './snapshot.ts';
import { isSensitive } from './snapshot.ts';

export interface AxSession {
  send(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
}

interface AxProperty { name?: string; value?: { value?: unknown } }
interface AxRawNode {
  nodeId?: string;
  parentId?: string;
  role?: { value?: string };
  name?: { value?: unknown };
  ignored?: boolean;
  backendDOMNodeId?: number;
  childIds?: string[];
  properties?: AxProperty[];
}

const INTERACTIVE_ROLES = new Set([
  'button', 'link', 'textbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton',
  'searchbox', 'menuitem', 'option', 'tab', 'switch', 'heading', 'table', 'row', 'cell',
  'text', 'label', 'form', 'image', 'generic',
]);

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).replace(/\s+/g, ' ').trim();
}

/** 从 AX 属性里恢复真实控件类型：input 的 type 藏在 properties 里 */
function typeOf(node: AxRawNode): string | undefined {
  const found = (node.properties ?? []).find((p) => p.name === 'type' || p.name === 'html-tag');
  return text(found?.value?.value) || undefined;
}

/** 把 AX 树摊平成 RawNode[]：忽略 ignored 节点、无语义的容器与看不见的节点 */
export function flattenAxTree(raw: unknown, maxNodes = 400): RawNode[] {
  if (!raw || typeof raw !== 'object') return [];
  const nodes = (raw as { nodes?: unknown }).nodes;
  if (!Array.isArray(nodes)) return [];
  const byId = new Map<string, AxRawNode>();
  for (const item of nodes) {
    if (item && typeof item === 'object' && typeof (item as AxRawNode).nodeId === 'string') {
      byId.set((item as AxRawNode).nodeId as string, item as AxRawNode);
    }
  }
  const out: RawNode[] = [];
  const seen = new Set<string>();
  const visit = (id: string, depth: number): void => {
    if (out.length >= maxNodes || seen.has(id) || depth > 40) return;
    seen.add(id);
    const node = byId.get(id);
    if (!node || node.ignored === true) return;
    const role = text(node.role?.value).toLowerCase();
    const name = text(node.name?.value);
    const type = typeOf(node);
    if (role && (INTERACTIVE_ROLES.has(role) || name)) {
      const tag = role === 'textbox' || role === 'searchbox' || type ? 'input' : role === 'button' ? 'button' : role === 'link' ? 'a' : role || 'text';
      const sensitive = isSensitive({ name, type, tag });
      const backendNodeId = node.backendDOMNodeId;
      // 敏感字段只留字段名：AX 名称常是「密码 123456」这种「标签 空格 值」结构，
      // 只按 =/: 切会漏掉空格分隔的值，这里按敏感词截断，绝不让口令进快照。
      const sensitiveLabel = name.split(/\s+/)[0] ?? '';
      const safeName = sensitive
        ? (sensitiveLabel && isSensitive({ name: sensitiveLabel, type, tag }) ? sensitiveLabel + '（值已隐藏）' : '敏感字段')
        : name;
      out.push({
        tag,
        role,
        name: safeName,
        ...(sensitive ? { value: '[已隐藏]' } : {}),
        ...(type ? { type } : {}),
        // AXTree 没有 CSS 选择器；backendNodeId 才是它的寻址方式，selector 仅为兼容旧执行路径
        selector: backendNodeId ? '[data-ax-node="' + backendNodeId + '"]' : '',
        visible: true,
        ...(typeof backendNodeId === 'number' && backendNodeId > 0 ? { backendNodeId } : {}),
        source: 'axtree',
      });
    }
    for (const child of node.childIds ?? []) visit(child, depth + 1);
  };
  const root = nodes.find((n) => {
    const item = n as AxRawNode;
    return item && (!item.parentId || item.role?.value === 'RootWebArea' || item.role?.value === 'WebArea');
  }) as AxRawNode | undefined;
  if (root?.nodeId) visit(root.nodeId, 0);
  else for (const item of nodes) visit((item as AxRawNode).nodeId ?? '', 0);
  return out;
}

/** 采集 AXTree：一次启用、一次全树读取；失败由调用方回退 DOM，不在这里吞错 */
export async function collectAxNodes(session: AxSession): Promise<RawNode[]> {
  await session.send('Accessibility.enable', {});
  const tree = await session.send('Accessibility.getFullAXTree', {});
  return flattenAxTree(tree);
}
