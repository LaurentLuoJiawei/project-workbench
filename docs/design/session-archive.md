# 会话与卡片归档管理方案

> 状态：方案落盘（codex_astra 本轮连续 3 次调用均因 product-error 未产出，由主 agent 依据代码阅读补写；实现仍走原生 subagent，审查走 codex_sol，若 sol 同样失败会如实记录并自行复核）。

## 背景

项目/卡片/主会话目前缺少完整归档闭环：面板能暂停项目但不能归档；卡片「取消」只有回流；没有把项目主会话一并归档的机制。本轮补齐。

## 目标（三个改动点）

1. 面板项目行新增「归档」按钮（带确认），调用现有 `project.archive` RPC；归档项目从默认项目 tab 隐藏。
2. 卡片「取消」改为两个选项：回流（`card.cancel` mode=return）和归档（`card.archive`）。
3. 新增 `session.archive` RPC：调用 `ctx.workspaceRegistry.archiveSession(sessionId)`；项目归档时把该项目主会话一并归档；加测试。

## 现状（关键代码）

- `packages/dsh/client.js`：
  - `createApi(ctx)`（约 618-651 行）有 `cancel: (cardId, mode) => call('card.cancel', ...)`、`pause/resume` 等，缺 `archiveProject` / `archiveCard`。
  - `CardView`（约 170-256 行）「取消回流」按钮（约 209-217 行）`api.cancel(card.id, 'return')`。
  - `WorkbenchPanel` 项目行（约 502-518 行）有「打开主会话/新建卡片/暂停/恢复」，无归档。
  - 项目 tab（约 486-492 行）`snapshot.projects.map(...)`，未过滤归档。
- `packages/dsh/rpc.mjs`：
  - 已有 `project.archive`（约 59-60 行）、`card.archive`（约 122-129 行）、`card.cancel`（约 112-121 行）；缺 `session.archive`。
- `packages/dsh/orchestration.mjs`：`ctx.workspaceRegistry` 目前用 `list`/`resolveByPath`/`attachSession`（`attachToWorkspace`，约 276-289 行）。
- `packages/core/service.mjs`：
  - `archiveProject`（约 317-335 行）有活动卡片时阻塞（除非 `force:true`），成功后 `state='archived'`、`archivedAt`。
  - `archiveCard`（约 568-580 行）仅设置 `archivedAt`。
  - `cancelCard`（约 547-560 行）mode=return/archive。
  - `snapshot()`（约 169-189 行）返回全部项目（含归档）。

## 设计

### 1. UI（client.js）

- 新增 api 方法：
  - `archiveProject: projectId => call('project.archive', { projectId })`
  - `archiveCard: cardId => call('card.archive', { cardId })`
- 项目行新增「归档」按钮：`window.confirm('归档项目？归档后从默认列表隐藏，主会话一并归档。')`，确认后 `run(() => api.archiveProject(project.id))`；成功后把 `selectedId` 切到第一个未归档项目或 `null`。
- 归档项目默认隐藏：定义 `const visibleProjects = (snapshot?.projects ?? []).filter(p => !p.archivedAt)`，用它渲染项目 tab、计算 `selectedProject`，并让 `refresh` 里的选中有效性校验也基于 `visibleProjects`。项目归档后若当前选中项被隐藏，自动切走。
- 卡片「取消」拆两个按钮：
  - 「回流」：`window.confirm('回流到待办？')` → `api.cancel(card.id, 'return')`。
  - 「归档」：`window.confirm('归档卡片？')` → `api.archiveCard(card.id)`。
  - 二者仍走 `run(...)` 包装（统一 busy/refresh/error 处理）。

### 2. RPC（rpc.mjs）

- `createRpcHandler(options)` 新增可选 `archiveSession` 函数（由 host 注入，内部包一层 `ctx.workspaceRegistry.archiveSession`）。
- 新增 case：
  ```js
  case 'session.archive': {
    if (typeof options.archiveSession !== 'function') {
      throw new WorkbenchError('workbench/adapter-unavailable', 'session archive is unavailable')
    }
    return { ok: true, value: await options.archiveSession(payload.sessionId) }
  }
  ```
- `project.archive` 增强：归档成功后，若返回项目有 `mainSessionId` 且存在 `options.archiveSession`，则 best-effort `await options.archiveSession(archived.mainSessionId).catch(() => {})`（主会话归档失败不阻塞项目归档）；无 `archiveSession` 则跳过（提示 owner 的兜底后续可选做）。
- 说明：`archiveSession(sessionId)` 契约返回 Promise，返回什么就原样透传。

### 3. 核心边界

- `archiveProject` 默认不传 force：有活动卡片时 UI 会收到 `workbench/project-active` 错误（面板已有 error 展示），符合「先清空活动卡片再归档」的预期，不强杀。
- 卡片「归档」用 `card.archive`（只标记 archivedAt，不改状态），与「回流」的 `card.cancel mode=return`（回流到 todo）语义区分，避免用 `card.cancel mode=archive` 造成重复语义。
- 不改 `core/service.mjs` 的 snapshot/持久化结构。

### 4. 测试与文档

- `test/dsh-rpc.test.mjs`：
  - 新增 `session.archive` 用例：`setup(t, { archiveSession: async id => ({ id, archived: true }) })`，断言 `call(handler,'session.archive',{sessionId:'s1'})` 返回 `{id:'s1',archived:true}`。
  - 无 `archiveSession` 时 `session.archive` 返回 `workbench/adapter-unavailable`。
  - 新增「project.archive 一并归档主会话」用例：先 `project.create`（含 `mainSessionId:'s-main'`），再 `archiveSession` fake 记录调用，`project.archive` 后断言 fake 被以 `'s-main'` 调用。
- `docs/USAGE.md`：补一段说明项目/卡片/主会话归档步骤与 `session.archive` 行为。

### 5. 风险边界

- 不引入新依赖、不改 DSH profile、不改 `core/service.mjs` 结构。
- `archiveSession` 为可选注入，未注入时 `session.archive` 返回稳定错误码。
- 项目归档联动主会话归档是 best-effort，不因 archiveSession 异常阻断项目归档。

## 改动文件清单

- `packages/dsh/client.js`（项目归档按钮 + 卡片回流/归档 + tab 过滤）
- `packages/dsh/rpc.mjs`（session.archive case + project.archive 联动）
- `packages/dsh/host-service.mjs`（若需把 workspaceRegistry.archiveSession 注入 createRpcHandler options）
- `test/dsh-rpc.test.mjs`
- `docs/USAGE.md`
- `docs/design/session-archive.md`（本文件）
