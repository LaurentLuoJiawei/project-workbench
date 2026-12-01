# 通过 Workbench 新建自迭代项目

本文说明如何用「项目工作台」面板从零新建一个自迭代项目，并走完
「建卡 → 派单 → 验收」的完整链路。工作台是本地数据，不涉及云同步；
所有动作都会写入 `$DSH_HOME/integrations/project-workbench/state.json`（默认状态文件），重启后仍在磁盘上。

## 一、打开面板并新建项目

1. 打开 DSH 的「项目工作台」面板（侧边栏 `项目工作台`）。
2. 点击右上角「＋ 新建项目」，展开新建项目表单。

### 项目目录（repo/cwd）

表单里的「项目目录」是一个可编辑输入框，例如 `/Users/you/project`。
提交时它同时映射为项目的 `repo` 与 `cwd`（二者取同一个值）。留空则
`repo` / `cwd` 为空，主 agent 派单时会缺少工作目录，因此建议填写。

### 项目验收标准（acceptance）

「项目验收标准（一行，可选）」也是一个可编辑输入框。提交时会把这一行
文本包装成验收数组：

```json
{ "id": "a1", "criteria": "你填的验收标准" }
```

即项目的 `acceptance` 字段。留空则不写入验收标准。

### planner 模型（models.planner）

当前版本**没有**可编辑的 planner 输入框。新建项目时 `models` 使用固定
默认值：

- `planner`: `deepseek-account/deepseek-v4-pro`
- `executor`: `deepseek-account/deepseek-flash`
- `visual`: `null`

即 `models` 对象同时含 executor/visual，但只有 planner 会被派单时用于
选择项目主 agent 的模型路由（`project.models?.planner`）。如需改用其它
planner 模型，目前需要修改 `packages/dsh/client.js` 里的默认值或走
`project.update`。

3. 填写「项目名」（必填）以及可选的 `kind`、`visibility`，点击「创建项目」。

## 二、建卡

创建项目后，选中该项目，点击「＋ 新建卡片」，填写：

- 标题（必填）
- 需求（可选的补充说明）
- 验收标准（一行，可选，同样包装成 `acceptance` 数组）

点击「创建卡片」，卡片进入「待办」列。

## 三、派单

在卡片上点击「派单给主 agent」。这会触发 `card.dispatch`：

1. 工作台确保该项目有项目主 agent 会话（`creation-project-main`），
   没有就创建/恢复。
2. 向主 agent 队列发送派单 brief（含项目目录、需求、验收标准）。
3. 主 agent 用 `workbench_pool` 查看待办池，用 `workbench_claim` 领取卡片，
   然后把工作派给 worker 子 agent（原生 subagent）。

## 进展可见性

派单 brief 与管家 `/status` 都会展示当前进展。

### 派单 brief 的「当前进展」

主 agent 收到的派单 brief 在「当前状态」之后追加一段：

```text
当前进展：待办 3 · 进行中 1 · 待验收 0
最近派单：
- d_abc12345（已领取，2026-12-01 06:00）
- d_def67890（已验收，2026-12-01 05:00）
```

`当前进展` 的三项数量来自项目 `work.todo / work.in_progress / work.review`；
`最近派单` 列出该项目最近 3 条 dispatch（按 `createdAt` 降序），没有 dispatch
时显示 `（无）`。

### 管家 /status 的「最近派单」

在管家指令台输入 `/status`，每个项目的进行中卡片之后会追加该项目最近 5 条
dispatch：

```text
  最近派单：
  · d_abc12345（已领取，owner 8962e0b2，2026-12-01 06:00）
```

每条含 dispatch id 前 8 位、状态标签、owner 前 8 位和时间
（`YYYY-MM-DD HH:MM`），没有 dispatch 时显示 `  · （无）`。

## 四、worker 执行与提交证据

worker 子 agent 完成后把证据回给项目主 agent。项目主 agent 调用
`workbench_report_done`，带上 `dispatchId`、证据（`evidence`，如文件
路径/链接/摘要）和简短说明（`note`）。卡片随即从「进行中」进入「待验收」。

> 注意：`workbench_report_done` 是项目主 agent 持有的工具（claim 的
> 一方），worker 的产出先汇总回主 agent，再由主 agent 提交证据。

## 五、验收 / 打回

卡片进入「待验收」后，由 owner（你）决定：

- 「验收」：卡片进入「已完成」，本次 dispatch 记为 accepted。
- 「打回」：填写打回原因，卡片回流到「待办」，`attempt` / `returnCount`
  增加，可再次派单。

## 六、归档管理

工作台支持项目、卡片与主会话的归档。

### 归档项目

在项目行（「暂停/恢复」按钮旁边）点击「归档」会弹出确认：

> 归档项目？归档后从默认列表隐藏，主会话一并归档。

确认后调用 `project.archive`：

1. 项目 `state` 变为 `archived`、记录 `archivedAt`。
2. 有「进行中 / 待验收」的活动卡片时归档会被阻塞（返回
   `workbench/project-active`），需先清空活动卡片再归档。
3. 归档成功后，若项目存在 `mainSessionId`，会 best-effort 调用
   `session.archive` 一并归档主会话（失败不阻塞项目归档）。
4. 归档项目从顶部项目 tab 默认隐藏（`masked` 项目同样从默认列表隐藏）；
   当前选中项目被归档后会自动切到第一个未归档项目或空。

### 归档 / 回流卡片

按卡片状态区分两个操作：

- 「回流」：面向「进行中 / 待验收」的活动卡片，`window.confirm('回流到待办？')`
  确认后调用 `card.cancel`（`mode=return`），把卡片回流到待办。
- 「归档」：面向非活动卡片（如「待办」），`window.confirm('归档卡片？')` 确认后
  调用 `card.archive`，只标记 `archivedAt`，不改卡片状态。活动卡片需先「回流」
  到待办后再归档（`card.archive` 会拒绝 in_progress/review）。

### session.archive

`session.archive` RPC 由 host 注入 `ctx.workspaceRegistry.archiveSession`。
未注入该能力、或注入后底层方法缺失（返回 undefined）时，返回稳定错误码
`workbench/adapter-unavailable`；项目归档联动的主会话归档是 best-effort，
`archiveSession` 抛错或同步异常都不会阻断项目归档。

## 校验命令

改动核心链路后，用以下命令确认全绿：

```bash
npm test           # 跑 test/*.test.mjs（node --test）
npm run validate   # 校验 projects/ 下 6 个 workbench manifest
```
