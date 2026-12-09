# @superedu/design-tokens

三层令牌的**单一事实源**：

| 层 | 用途 | 是否随主题变化 |
| --- | --- | --- |
| primitive | 原始值（色板、间距、圆角、字号…） | 否 |
| semantic | 语义角色（bg / text-primary / border / primary…） | **是，主题只改这一层** |
| component | 组件级参数 | 否（引用语义层） |

## 约定（评审红线）

- 组件样式**只允许**引用 `--color-*` / `--shadow-*` / 组件令牌，禁止硬编码色值。
- 新增令牌：改 `tokens.json` → `npm run tokens`，不要手写 CSS 变量。
- 主题切换只切 `data-theme` 属性，不改 JS 状态驱动的样式。
