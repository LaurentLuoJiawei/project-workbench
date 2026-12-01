# 进展注入方案：派单 brief 与管家 /status

> 状态：方案落盘（codex_astra 被调用两次均因 product-error 未产出，由主 agent 依据代码阅读补写本方案，后续仍走原生 subagent 实现 + codex_sol 审查）。

## 背景

项目主 agent 拿到派单 brief 时，只有当前卡片信息，看不到项目整体进展；管家 `/status` 只列出进行中卡片，看不到最近派单（dispatch）轨迹。本轮自迭代增强「进展可见性」。

## 目标（两个改动点）

1. 派单 brief 增加「当前进展」段：本项目 `todo/in_progress/review` 数量、最近 3 条 dispatch 的状态与时间。
2. 管家 `/status` 输出增加：该项目最近 5 条 dispatch（status/owner/时间）与进行中卡片明细（进行中卡片明细已存在，保留并统一格式）。

## 现状

- `packages/dsh/orchestration.mjs`：
  - `briefFor({ project, card })`（约 32-56 行）目前只拿 `project`/`card`，没有 snapshot。
  - `dispatchCard(cardId)`（约 169-186 行）里已有 `const core = await service()`，可 `core.snapshot()`。
- `packages/dsh/steward.mjs`：
  - `run()`（约 77-234 行）先 `core.snapshot()`；`/status`（约 97-118 行）遍历项目，输出 `formatProjectLine` 和进行中卡片（含 claim 到期），无 dispatch 明细。
- `packages/core/service.mjs`：
  - `snapshot()`（约 169-189 行）返回 `{ projects, cards, dispatches, ... }`。`projects` 是 `projectView`（含 `work` 计数），`dispatches` 是数组，元素约 `{ id, cardId, projectId, owner, status, attempt, createdAt, updatedAt, endedAt, version, reportedAt? }`。
- `packages/core/digest.mjs`：`buildProjectDigest` 已接收 `dispatches`，可参考排序/格式化。

## 设计

### 1. 数据来源与字段

- 数量：直接用 `project.work.todo / in_progress / review`（`projectView` 已算好）；若担心旧数据缺 `work`，兜底 `?? 0`。
- 最近 dispatch：`snapshot.dispatches.filter(d => d.projectId === project.id)`，按 `createdAt` 降序排序，取前 N 条。
- 状态标签映射（新增常量，放 steward.mjs / orchestration.mjs 各自就近）：

```js
const DISPATCH_LABEL = {
  claimed: '已领取',
  running: '运行中',
  reported: '已上报',
  accepted: '已验收',
  rejected: '已打回',
  expired: '已过期',
  failed: '失败',
  cancelled: '已取消',
}
```

- 时间格式化（统一，放一个共享小函数或各自内联，避免引入新依赖）：

```js
function formatTime(iso) {
  if (!iso) return '?'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '?' : d.toISOString().slice(0, 16).replace('T', ' ')
}
```

### 2. briefFor 改动

`briefFor` 新增一个可选参数，保持纯函数、向后兼容：

```js
function briefFor({ project, card, progress })
```

`progress` 为调用方组装好的对象：

```js
{
  work: { todo, in_progress, review },       // 数量
  recentDispatches: [ { id, status, createdAt } ], // 最近 3 条
}
```

在 `dispatchCard` 里：

```js
const snapshot = core.snapshot()
const projectDispatches = snapshot.dispatches
  .filter(d => d.projectId === project.id)
  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
const progress = {
  work: { todo: project.work?.todo ?? 0, in_progress: project.work?.in_progress ?? 0, review: project.work?.review ?? 0 },
  recentDispatches: projectDispatches.slice(0, 3).map(d => ({ id: d.id, status: d.status, createdAt: d.createdAt })),
}
const brief = briefFor({ project, card, progress })
```

「当前进展」段文案样例（插入到「当前状态」之后、步骤列表之前）：

```text
当前进展：待办 3 · 进行中 1 · 待验收 0
最近派单：
- d_abc12345（已领取，2026-12-01 06:00）
- d_def67890（已验收，2026-12-01 05:00）
- d_ghi11111（失败，2026-12-01 04:00）
```

没有 dispatch 时输出 `最近派单：（无）`。

### 3. /status 改动

在 `/status` case 里，每个项目输出完进行中卡片后，追加最近 5 条 dispatch：

```text
  最近派单：
  · d_abc12345（已领取，owner 8962e0b2，2026-12-01 06:00）
  · ...
```

- `owner` 取前 8 位（session id 过长）。
- 时间用 `formatTime`。
- 无 dispatch 时输出 `  · （无）`。
- 排序：`createdAt` 降序，取前 5 条。

### 4. 测试与文档

- `test/dsh-orchestration.test.mjs`：
  - 现有 `dispatch creates...` 用例断言 `prompts[0].content[0].text` 含 card title；补断言含 `当前进展` 与 `待办 0`（新项目无 dispatch 时为 0 条），并把 `briefFor` 的 progress 参数作为独立可测逻辑覆盖（可加一个直接用 `briefFor({project,card,progress})` 的用例，断言含数量与最近 dispatch 文案）。
- `test/dsh-steward.test.mjs`：
  - `setup()` 里 `core.snapshot()` 目前 `dispatches: []`；补一条带 dispatches 的 fixture（含不同 status/owner/createdAt），断言 `/status` reply 含 `最近派单`、dispatch id 前 8 位、状态标签、owner 前 8 位。
- `docs/USAGE.md`：补一段说明派单 brief 含「当前进展」、`/status` 含最近派单明细。

### 5. 边界与风险

- 不引入 React、不改 DSH profile、不改 client.js。
- 不改 `core/service.mjs` 的 `snapshot()` 结构。
- `briefFor` 新参数可选、向后兼容，旧调用（无 progress）不崩溃。
- 时间格式固定，测试用固定 `NOW` 保证确定性。

## 改动文件清单

- `packages/dsh/orchestration.mjs`（briefFor + dispatchCard）
- `packages/dsh/steward.mjs`（/status）
- `test/dsh-orchestration.test.mjs`
- `test/dsh-steward.test.mjs`
- `docs/USAGE.md`
- `docs/design/progress-brief.md`（本文件）
