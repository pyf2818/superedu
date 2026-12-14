# M31 落地说明：OpenAI 兼容协议的兜底分支修复

> 目标：把 `openai-compat.ts` 里「工具结果缺 `tool_call_id` 时降级成 `user`」这条兜底分支修对，让发出的请求体对主流模型网关都合法。
> 结论：**原来的降级是半边修复——只把结果转成文本，调用还悬在那里，严格网关照样 400。正确做法是调用与结果成对降级。**

## 一、先查清事实：各家网关的容错差异

改动前先核实了 OpenAI 兼容协议在四家实现里的真实行为（而非凭印象），因为「降级成 user 到底能不能救场」取决于网关校验哪一侧：

| 网关 | `role=tool` 缺 `tool_call_id` | `assistant.tool_calls` 缺对应 tool 响应 | 后果 |
| --- | --- | --- | --- |
| OpenAI 官方 | 400 | 400（`did not have response messages`） | 请求发不出去 |
| DeepSeek | 400（字段 required） | 400（同一错误文本） | 请求发不出去；思考模式还要求逐轮回传 `reasoning_content` |
| Qwen / DashScope | 400（自有错误码 `invalid_parameter_error`） | 400 | 请求发不出去；重复 tool_call id 也 400 |
| Ollama `/v1` | 不校验，靠 `name` 匹配，匹配不上则静默失配 | 不校验，但上下文截断可能 500 | 不报错，但模型可能重复调用 |

**关键推论**：原兜底只处理了 `tool` 这一侧（转成 `user`），却留下了 `assistant.tool_calls` 这条悬空调用。对前三家，请求照样因「缺响应」被 400 拒；对 Ollama，虽然不报错，但调用与结果失配，模型可能重复调用工具。所以这条兜底分支**三家救不了、一家静默出错**，等于白改。

## 二、改法：配对不变量 + 成对降级

在序列化层建立最后一道防线——不管孤儿消息是压缩剪枝、pi 适配还是模型复用 id 造成的，出去的 wire 一定满足配对不变量：

- 每条 `role=tool` 必带 `tool_call_id`，且对应前文某条 `assistant.tool_calls[].id`
- 每个 `assistant.tool_calls[].id` 有且仅有一条 tool 响应

实现（`agent-runtime/src/models/openai-compat.ts`）：

1. 新增 `pairToolResponses(messages)`：按 `tool_call_id` 精确配对，处理重复 id / 缺 id / 孤儿。
   **只要某条 assistant 有一个调用配不上，整组作废**——绝不做「半边降级」，那只会把另一半变成孤儿。
2. `serializeMessages` 三路输出：
   - 完整配对 → 原生 `assistant.tool_calls` + `role=tool`（含 id），走 Prompt Cache 稳定前缀；
   - 破损的 assistant → 调用意图写进正文（`- kb.search {...}`）降级为纯文本 assistant；
   - 孤儿 / 缺 id 的 tool → 转 `user` 文本，不制造独立 `tool` 角色。

降级后模型仍「看得见」刚才想调什么，但不再触发配对校验；协议自洽，四家网关都能收。

## 三、为什么放在序列化层，而不是修上游

孤儿消息有三个来源：`compactHistory` 剪枝时可能切开 assistant 与 tool、`pi-adapter` 的 `toolResult` 可能缺 id、模型偶尔复用 tool id。逐个上游堵需要改三处且容易遗漏；放在序列化层做统一收口，**不管上游怎么脏，出网消息一定合法**，也更贴合「网关是最终裁判」的事实。

## 四、验证

- `npm run harness:协议组`：19/19（新增 7 条）— 缺 id / 孤儿 / 悬空调用 / 重复 id 四类破损都能降级且协议自洽
- `npm run test:openai-compat`（新增）：11/11 — 起一个严格配对校验的 mock 网关：
  - 绕过序列化层的裸破损请求被 400 拒绝（证明 mock 校验真的生效，不是摆设）
  - 完整配对走原生协议并放行，网关看到真实的 `tool_calls` / `tool_call_id`
  - 缺 id / 孤儿两类破损经序列化后全部放行，请求体满足配对不变量
- 回归：test:session 37/37、test:question 10/10、test:kernel-unify 30/30、test:agent 35/35、test:profiles 36/36、smoke:api 322/322
- 门禁：lint 0 error、typecheck（内核+三端）、check:size 495 文件、check:arch R1–R7

## 五、如实标注的不足

1. **DeepSeek 思考模式**：官方要求带 `tools` 的请求逐轮回传 `reasoning_content`，当前 `DeltaShape` 虽定义了该字段，`stream()` 并未把它当 `delta` 吐出，因此思考模式多轮工具调用仍可能被 400。这是流式推理链的独立缺口，不在本次兜底分支范围。
2. **重复 tool id** 是模型侧偶发行为（OpenAI 社区有实录），本修复按出现顺序认领、多余的降级，能保证请求合法，但不能阻止模型产生重复 id。
3. 降级为文本后，模型看到的是「意图描述」而非结构化调用——少数强依赖工具链的模型可能仍需一次额外轮次才能恢复，但不会再被协议层卡死。

## 六、交接要点

- 配对逻辑在 `pairToolResponses`，序列化在 `serializeMessages`，两函数都在 `agent-runtime/src/models/openai-compat.ts`，体积仍在门禁内。
- 新增测试 `tools/openai-compat-test.mjs` 自带 mock 网关（随机端口、自带开关），不依赖真实模型或外网。
- 若后续要补 reasoning_content 回传，需在 `ModelMessage` 加字段、在 `stream()` 吐 delta、在 `serializeMessages` 写回 `reasoning_content`，三处一起改。
