# project-workbench · v1 架构规格

Phase 0 定稿。本地单用户工作台以项目和卡片为主视图。用户通过管家与项目对话，项目主负责派工，独立 supervisor 给出带证据的审查意见，用户掌握最终验收权。首个试点是 `tech-radar`（热点追踪工作台）。

## 1. 目标、范围与仓库结构

工作台使用独立仓库。项目以 manifest 指向自己的 `repo` / `cwd`，同一个 checkout 可以登记为多个项目。卡片、角色、会话、证据和用量按 `projectId` 归属。热点追踪和创作工作台共用路径，正好可验证这条隔离边界。

| 阶段 | 交付和判定边界 |
| --- | --- |
| Phase 0 | 现有 schema、校验器、CLI、样例、协议测试和 Codex CLI 验证记录可作为依据。本规格定下实现目标。DSH 真机契约另行 spike，离线原型仅承载设计。 |
| Phase 1 · v1 单卡试点 | DSH Host / Client、管家和项目主、单卡发起到人工验收、四列、可见性、基础用量、手动日报。manual 提供手工卡片路径。 |
| Phase 2 · v1 调度与恢复 | 多卡池、TTL、并发、返回和取消、worker 名册、完整 outbox / 冷启动对账、资源治理。 |
| Phase 3 · v1 审查与汇总 | 独立 supervisor、逐项审查、定时与手动的项目及组合日报、Codex one-shot 接入与用量对账。 |
| 后续 | 第二个 DSH 项目端到端接入、卡片删除或已完成后降级、导出、视觉路由扩展、非 DSH 运行时适配器。v1 范围外还有多用户 RBAC、云同步、遥测、常驻 sidecar、外部 HTTP 服务、甘特图、完整 PM 套件、移动端产品及成本控制。 |

| 目录 | 职责 |
| --- | --- |
| `packages/protocol/`、`packages/cli/` | 与 DSH 解耦的 wire schema、语义校验，面向本地文件的 validate、register dry-run、event envelope。 |
| `packages/core/` | 单写者本地 JSON 存储、版本检查、备份；项目/卡片/claim/dispatch 状态与审计已实现。Pool、outbox 对账、日报、审查、资源治理待 Phase 2/3。 |
| `packages/dsh/` | Host 插件承接身份、RPC、工具、hook 和定时器，Client 提供项目页与管家指令台。 |
| `adapters/dsh/`、`adapters/manual/` | v1 两种运行契约。DSH 为默认接入方向，manual 只维护卡片与证据。 |
| `projects/`、`skills/workbench-integrate/` | 项目登记样例与接入流程。配置描述项目，运行数据由 Host 管理。 |
| `test/`、`docs/` | 验证用例、架构与设计、实施计划、已执行的验收记录。 |

## 2. 主链路与持久化

```text
用户
 ├─ 对话 → 管家（Team off）→ 已获授权的项目/卡片操作
 └─ 看板操作、明确验收 → owner 操作
              ↓
Host 检查身份、项目与版本 → core 单写者 → 更新项目快照
 ├─ manual → 人工开工、提交证据、验收
 └─ dsh → 唤醒项目主（项目 root，Team on）
           → 查池 / claim → 持久化派工意图 → DSH worker 或 Codex one-shot
           → 匹配回报与证据 → Host 更新卡片、用量与资源事实
                                 ├─ UI 每 5 秒读取快照
                                 ├─ 待验收 → supervisor 只读报告 → 用户决定
                                 └─ 09:30 或手动 → 项目日报及组合日报 → 历史
```

工作台状态位于 `$DSH_HOME/integrations/project-workbench/`。Host 是工作台的唯一写入点，CLI、UI 和 agent 通过受控入口提交意图。一次提交同时持久化相关实体、版本和审计索引。写入使用临时文件、原子替换和最近可读备份，失败时保留上一完整版本。在发布本次快照、确认操作成功或调用外部派工之前，先完成相应的持久化。内部关联至少携带 `projectId` 和实体 ID，复合键用于读、写、审计与恢复。

审计可追溯发起人、项目、卡、attempt、前后状态、原因、时间和证据引用。Host 将操作日志与主状态分开保存，限制日志占用，保留验收与汇总所需的事实。manifest、状态与展示日志均不存密钥。项目路径、会话标题和模型输出均不能充当授权凭据。

## 3. Manifest、事件与适配器

### 接入契约

被管项目在根目录声明 `workbench.project.yaml`，也可使用 JSON。仓库中的 `projects/*.workbench.yaml` 是样例。通过 `workbench-integrate` 先做 schema / 语义检查，再核对本地路径、模型路由、验收条件和可见性。schema 校验与实际路径存在、模型可用是两种检查。

| 字段 | wire 约束与使用方式 |
| --- | --- |
| `protocol`、`project.id`、`project.name` | 固定 `workbench/v1`，ID 满足 `^[a-z0-9][a-z0-9-]{1,63}$`，名称 1–120 字符。schema 拒绝未声明属性。 |
| `project.kind`、`project.adapter` | 两者必填。kind 为 `agent / hybrid / manual`，adapter 为 `dsh / manual`。DSH 项目通常使用 `dsh`，登记文件须显式填写。manual adapter 始终走手工卡片路径。manual kind 搭配 dsh 会得到 warning，按手工项目处理。hybrid 可选择人工推进的卡片。 |
| `repo`、`cwd` | 均在 `project` 内，可为 null。语义校验要求 agent 至少提供一项。工作目录优先取 cwd，再取 repo。hybrid 尚未配置工作目录时，可先维护卡片，需要工程执行时再核实工作目录。 |
| `project.visibility` | 必填。`normal` 默认可见。`masked` 从默认项目列表隐藏，显式显示可找回。`muted` 停止唤醒并排除在项目及组合日报之外。可见性与项目生命周期分别保存。 |
| `description / priority / tags / models` | 可选项目属性。priority 支持 low、medium、high、urgent。模型角色为 planner、executor、visual，null 表示使用工作区默认值。 |
| `acceptance[] / reporting.events[]` | 前者为项目条件的 `{id, criteria}`，后者为该项目允许上报的事件名。字段可选。验收条件为空会得到 warning，接入时提示补足。无声明的项目事件不授予上报权。 |

`maxActiveRuns`、claim TTL、日报时刻、生命周期、Team 绑定均属 Host 本地配置或状态，不写入当前 schema。项目启用时才能领取新工作。停用时保留卡片、会话关联和历史。重复登记同一项目 ID 时核对原绑定，更新元数据有版本记录，两个项目的登记条目不能互相覆盖。

```sh
node packages/cli/src/cli.mjs validate projects/tech-radar.workbench.yaml
node packages/cli/src/cli.mjs register projects/tech-radar.workbench.yaml --dry-run
node packages/cli/src/cli.mjs event emit --project tech-radar --event task.returned --task T-12 --payload '{"reason":"blocked","attempt":2}'
```

Phase 0 的 `validate` 对无效 manifest 返回 1，warning 可与成功并存。`register --dry-run` 校验通过后打印 `action: project.register`、`dryRun: true`、manifest、源路径和时间。省略 dry-run 时，合法输入仍打印预览并返回 2。真实登记由后续 Host 完成。`event emit` 只组装输出，不检查项目登记或事件白名单，亦不写入工作台。

### 事件入口

```json
{
  "protocol": "workbench/v1",
  "event": "task.returned",
  "projectId": "tech-radar",
  "taskId": "T-12",
  "at": "2026-12-01T01:00:00+08:00",
  "payload": { "reason": "blocked", "attempt": 2 }
}
```

现有 envelope 中 `taskId` 可选，CLI 默认 `payload` 为 `{}`。接收端由适配器验证版本、项目与发送者绑定、`reporting.events` 白名单，再按事件检查必要的卡、attempt、run、原因和证据。例如试点允许 `task.created / task.returned / run.finished / run.failed`，manual 样例只允许前两项。运行事件须能从受信运行绑定或 payload 唯一定位本次执行。Host 内部事实、来自用户的验收命令与项目上报使用独立的权限路径。

写入方按受信来源记录的稳定标识去重。离散动作也可按业务唯一键识别，例如 `(projectId, cardId, attemptId, runId)` 的首次终态。同一记录重放返回已保存结果。跨项目、过期 attempt 或互相冲突的终态留审计，不推进卡片。无法确定来源标识、执行归属或先后关系时先对账，不用事件时间戳或相同文本猜测。内部关联键无需更改 CLI envelope。

### WorkbenchAdapter

以下是工作台端口。适配器接收 Host 已绑定的项目上下文，所有写操作仍经过 core。

```ts
interface WorkbenchAdapter {
  kind: 'dsh' | 'manual'
  validate(manifest): ValidationReport
  createProjectMain(project): Promise<{ sessionId } | null>
  attachSession(project, sessionId): Promise<void>
  readProgress(project): Promise<ProgressSnapshot>
  sendEvent(event): Promise<void>
  linkEvidence(project, taskId, evidence): Promise<void>
}
```

`validate` 返回 errors / warnings。`createProjectMain` 为 DSH 项目建立或取回唯一 root 绑定，manual 返回 null。`attachSession` 只允许挂接可核验归属的会话，manual 无会话可挂。`readProgress` 返回本项目的卡片、执行事实及快照版本，manual 可只返回卡片进度。`sendEvent` 经上述入口入账，`linkEvidence` 将带来源和定位的引用附在指定卡上。manual 的卡片由用户或代行其明确意图的管家维护，无定时唤醒、派工和自动审查，用户可主动请求只读审查。

## 4. 角色、DSH 与模型

| 角色 | 绑定、工具与边界 |
| --- | --- |
| 管家（Team off） | 全局唯一对话入口。按用户意图登记项目、管理卡片、传达决定、请求项目主查池，读取派工、验收和用量。管家没有 subagent / Team 委派权。 |
| 项目主（Team on） | 每个启用 agent 路径的项目一个 root。查池、claim、规划、使用 subagent 与 Team 工具、收取回报、关联证据。需要用户决定时经管家转达，项目主不直接 `ask_user`。 |
| Worker | 绑定到本项目和授权任务，使用执行工具并向主 agent 报告。DSH 原生 worker 可按 Team 权限领取/完成其工作节点。worker 没有项目管理和最终验收权限。 |
| Supervisor（只读、Team off） | 独立于项目主和 worker。读取项目条件、交付、事件和证据，只输出审查报告。需要模型协助时，深审或视觉辅助也受相同只读范围约束。 |
| Host | 负责授权、存储、确定性 facts、已有角色的唤醒、采样和资源准入。模型叙述不能覆盖 Host 记录的状态、证据或计数。 |

DSH 的接入点沿用仓库契约。项目主按 `ctx.agents.create`、`agentOptions`、`meta.agentPreset` 的约定创建，在首个 prompt 前持久化角色/项目绑定并应用 `agentTeams.setEnabled(agent, true)`。管家和 supervisor 禁用 Team。部分初始化须可对账，绑定或权限未就绪时不得发送首个 prompt。恢复既有 root 时核对原绑定，防止再建第二个 root。

原生 `subagent` spawn 是 continuable。每项目维护 worker roster，记录会话、角色、忙闲、当前任务及最近活动。项目主可通过 `send_message` 复用空闲且绑定有效的本项目 worker，也可创建一次性 DSH worker。复用时生成新 activation，保留原执行历史。Codex 一次调用对应一次执行，结束后回收进程。项目主接收结果并更新关联 TeamTask，Codex 不加入 Team 或领取 TeamTask。

| 渠道 | 已知名称与用途 |
| --- | --- |
| DSH | `deepseek-account/deepseek-v4-pro` 用于规划/复杂执行，`deepseek-account/deepseek-flash` 用于轻量执行与可选日报叙述。 |
| Codex CLI 0.172.0 | 2026-12-01 仓库记录通过 `gpt-6.2-astra`（架构/设计）、`gpt-6.2-sol` 和 `gpt-6.1-sol`（联调/审查）、`gpt-5.6-luna`（明确执行）、`gpt-6.1-terra`（视觉）。 |
| 无效名称 | `gpt-6.1-flash`、`gpt-6-flash`、`gpt-6.2-terra`。Flash 走 DSH 的 deepseek-flash。 |

CLI 记录证明当次模型可用，Host 内 provider row、PATH 选择、隔离和回报尚需联测，失效时提示实际路由错误。部署细节见 [Codex 记录](CODEX_MODELS.md)。

## 5. 四层实体与状态迁移

| 实体 | 关联与权责 | 结束条件 |
| --- | --- | --- |
| Card | `(projectId, cardId)` 对应一项用户交付，含条件、列、徽标、尝试与退回次数、证据、版本和验收记录。 | 用户在待验收列决定通过。 |
| Dispatch / Attempt | 一张卡可有多次有序尝试，每次授权至多创建一个 attempt。包含租约、授权来源、outbox 和回报关联。 | 结案、失败、取消或待核实，审计保留历次尝试。 |
| TeamTask | 可选的 DSH Team DAG 工作节点，归项目 root，引用处理它的 attempt。一次尝试可拆出多个节点。 | 节点完成仅表示局部工作结束。 |
| Run / Activation | 每次 worker 执行一条记录，关联 attempt、可选 TeamTask、实际会话/进程、模型、证据和用量。 | 成功、失败、取消或执行结果待核实。复用会话仍逐次计数。 |

### 卡片

四列固定为 **待办 `todo` → 进行中 `in_progress` → 待验收 `review` → 已完成 `done`**。以下由 Host 按卡版本和当前 attempt 检查后提交。

| 起点 | 输入与前置条件 | 提交后的卡片 |
| --- | --- | --- |
| 新建 | 管家受用户委托建卡或有效的建卡事件 | `todo`，记录交付条件。 |
| `todo` | 项目主对可领卡成功 claim 并记录派工意图。manual 由用户开始 | `in_progress`，保留负责人与当前尝试。 |
| `in_progress` | 主 agent 汇齐本次交付证据、报告可验收。人工卡由用户提交 | `review`。单个 worker 结束只触发汇报及查池。 |
| `review` | 用户明确通过当前交付版本 | `done`，记录用户决定、证据和时间。审查全部 pass 仍需此步。 |
| `review` | 用户退回，说明缺口 | `todo`，保留检查项、退回原因和次数。 |
| `in_progress` 或 `review` | 确认受阻、失去进展、暂停或需人工处理 | 回 `todo`，附 `blocked / stalled / paused / needs_human` 相应徽标。未核实的旧执行保留占位与对账关联。 |
| 未完成且未归档 | 用户明确取消，选择归档或回流 | 记录 `cancelled`，回 `todo` 或以该列状态归档。归档从活动看板及可领池隐藏，取消与归档均可追溯。 |

`planning`、`error` 可描述尝试进展或故障。所有徽标均不新增一列。已挂起、归档、等待人工、结果未知及无新处理决定的退回卡不能被抢领。退回时记原因，同一失败报告只计一次。累计三次退回挂 `needs_human`，管家呈现处理入口。允许用户决定何时恢复。取消运行中的卡还须跟踪实际执行的终止情况，迟到的回报只归入原尝试。已完成卡在 v1 保留验收历史。

### Dispatch outbox 与启动对账

| 本地状态迁移 | 提交点与含义 |
| --- | --- |
| 新授权 → `prepared` | 单写事务检查卡版本、claim、准入和旧执行，写授权、attempt、占位、outbox 与目标身份。此时尚未发 prompt。 |
| `prepared` → `prompt_queued` | 发件方先保存“将发送”及同一关联键，再调 DSH 的 `sessionController.prompt`。从此即使本地无回执也可能已送达。 |
| `prompt_queued` → `prompt_accepted` | 保存接收凭据。在 prompt 接受后调用 `sessions.flush`，记录持久化结果。flush 失败进入对账，接受不等于 worker 已启动。 |
| `prompt_accepted` → `agent_started` → `running` | 由绑定会话、TeamTask、job 或 worker 的匹配事实确认启动，预留容量转为实占。 |
| `running` → `reported` → `reviewing` → `done` | 回报入账后主 agent 汇总交付，进入审查。用户接受对应交付后关闭本次尝试。用户退回时将本次尝试记为 `failed` 并记录验收原因，卡片按退回规则入池。 |
| 非终态 → `failed / cancelled / outcome_unknown` | 已证实失败时回待办并记录原因。已证实取消时遵从用户的归档或回流决定。仅释放已结束执行的占位。可能送达却缺乏证据时锁定旧尝试，只对账，不重发。 |

启动时 Host 先读一致快照，按项目和 attempt 核对 outbox、会话、worker 和回报，再开放调度。若只能读到较早备份，须补对故障时段的外部事实，单凭备份中的 `prepared` 无法证明未发送。四类情况决定下一步。

| 看到的事实 | 恢复动作 |
| --- | --- |
| ① 只有 `prepared`，持久化边界能证明未发送 | 撤回未发送占位或在原授权仍有效时完成**首次**投递。失效租约先释放、卡片回池。 |
| ② 有发送可能或接收回执，未找到确定执行/终态 | 核对会话持久化与关联键。已接收则跟踪原请求。仍无法证明结果时记 `outcome_unknown`，待人工核实，保留占位。 |
| ③ 匹配到仍在执行的会话/任务/进程 | 恢复 run、名册、容量和观察位置，继续观察同一次执行。 |
| ④ 匹配到可信的成功、失败或取消终态 | 以稳定键补记缺失终态、证据与用量，释放占位，按当前卡版本转移。重复启动产生同一结果。 |

表中的 prompt 与 flush 对应 DSH 会话投递。Codex one-shot 由项目主在同一份派工意图下关联单次进程的启动与退出凭据，进程退出后保留结果。其 provider 回执与稳定关联字段须经 Phase 0 spike 验证。

旧尝试未停止或归属仍有歧义时禁止创建竞争 attempt。Host 不推断 DSH 恰好一次送达。可关联的回执/冷启动事实及其持久性列入 spike。

### TeamTask 与 Run 的事实投影

下表使用工作台本地描述归一化执行事实。DSH 原始状态、依赖和回报字段的对应关系由 Phase 0 spike 验证。两类对象通过绑定的 attempt 关联到 Card，均不能触发用户验收。

| 层 | 迁移 | 事实要求与影响 |
| --- | --- | --- |
| TeamTask | 等待依赖 → 可领取 → 执行中 | 项目主建立本项目 DAG。前置节点已满足后才可领取，记录 DSH 执行者或代管 Codex 执行的项目主。 |
| TeamTask | 执行中 → 完成 / 失败 / 取消 | 记录节点结果与证据。仅完成可以满足后继依赖。主 agent 汇齐交付后再按卡片表提交。 |
| Run | 预留 → 已启动 → 执行中 | 从本次授权关联到唯一 activation，记录实际 worker、会话和开始事实。 |
| Run | 执行中 → 成功 / 失败 / 取消 | 匹配的终态只结算一次，释放槽位，通知项目主。申请取消本身不证明进程已退出。 |
| Run 或 Dispatch | 送达/执行不明 → 查明原执行状态 | 补齐可信证据后，可从 `outcome_unknown` 恢复观察，或据已证实的终态补记结果。归属仍不清时保留占位和人工入口。 |

## 6. Pool Scheduler

Host 负责唤醒，项目主读池、选择卡、claim 并委派。Host 合并同一项目的待处理唤醒，只保留触发原因。重复通知不代表新的派工授权。

1. 新卡入池、退回卡、worker 完成 hook、用户手动查池均触发检查。每 5 分钟也检查一次，仅在有待办且有容量时定时唤醒。停用、muted、manual 项目不唤醒。worker 完成先记终态/释放实际容量，再通知本项目主。
2. 项目主通过草稿中的 `workbench_pool` 查本项目池与已占容量，使用 claim / release 领取或释放卡片。工具接线由 Phase 0 spike 验证。Host 原子检查卡版本、可领资格、是否已有有效租约、`maxActiveRuns` 及全局资源准入，再签发含 owner、到期时间的 claim。TTL 在 Host 可配置，具体时长随 spike 测定。租约只对当前持有者和尝试有效。
3. 每项目默认 `maxActiveRuns = 4`。按并行执行计数，已获准待启动和待核实的执行也占位，同一执行从预留到运行只算一次。拆分多个 worker 时逐个准入。空闲常驻 worker 计入全局资源监测，不占项目运行槽。
4. 项目主在委派前落 outbox。无副作用的过期 claim 可释放并回池。已投递、已启动或难以判断的 claim 到期只能触发对账。旧持有者迟到的 release、报告或超时不能撤销新租约。
5. 退回会唤醒项目主以便查看原因和处理其他卡。Host、定时器和 hook 都不自动重派。重开尝试要记录新的明确处理决定、解除阻塞并重新 claim。`needs_human` 及未知结果须先经用户处理。失败/取消保留原 attempt 和证据。

## 7. 进度、用量与日报

Host 消费本地 `agent/status`、`session/event` 中的 `turn/end`、任务回报、worker 完成以及 token ledger，按已绑定项目归并为确定性 facts。Client 每 **5 秒**读一次快照。显示最近事件与上次成功读取时间。事件在到达时写入，UI 刷新失败时保留上次事实和时间。只读刷新本身不唤醒项目主。

用量按 provider、模型、项目与 run 关联。累计快照与增量分开对账，同一 run 重放不能重复计入。冷读缺项标“未上报”或“待对账”，已有实测值与覆盖范围一起显示。只展示实报 token 和金额。没有实报价格就留空。不估算、不设配额、不因用量高而停工。

日报在本地时区每天 **09:30** 以及手动按钮触发，时刻可改。取每个 active 且未 muted 项目的事实（含只维护卡片的项目），生成项目日报。以同一截止点汇总一份组合日报。`masked` 只改变默认显示，在默认组合视图中也遮蔽该项目明细。保留生成时间、触发方式、时区、事实截止位置与历史 `digests[]`，同一项目同一计划时隙防重。手动生成另留记录。两次汇总间卡片继续更新。

日报包含距上份记录以来的交付、退回/阻塞/取消、主 agent 摘要、supervisor 结论、已知用量、待决策与下一步。Host 先出可核验的事实，廉价模型可生成叙述。模型不可用或总结失败时仍可生成事实版。历史日报按当时快照展示。

## 8. Supervisor 与用户验收

进入 `review` 后按交付版本发起独立审查，manual 由用户请求。supervisor **先发布可见 checklist**，各项附出处，再逐项输出 **criterion → evidence → reasoning → pass / fail / need-evidence**。项目项直接引用 manifest 的 `acceptance[].id` 和原条件。通用质量门检查交付可打开、约定测试/回放结果可复核、证据可定位且属于本次交付。缺少项目条件时明确列出缺口。

例如热点追踪的 `reproducible` 要求相同 report.json 重渲染一致，缺采或断线时仍能生成本地日报。若只提供两次渲染结果，未提供离线回放，则引用两份产物、指出缺少哪次运行，判 `need-evidence`。若提供显示离线失败的记录则判 `fail`。reasoning 是证据与条件之间可复核的简要依据。

报告由 Host 按卡、attempt、交付版本记录，每项保留证据定位、理由、结论和审查时间。补证据可启动新审查并保留旧报告。supervisor 无工程写入、派工或改卡权限，不能自验收。用户在看过当前交付后作出通过或退回决定，可经管家或验收控件提交。Host 校验 owner 和版本，记录决定。迟到的旧审查始终附在旧版本。

## 9. Resource Governor

Host 周期采样并在申请执行容量前复核。32 GB 机器的默认水位如下。数量与 lag 达到阈值即触发，空闲内存低于阈值时触发。任一指标触发硬水位时优先执行硬策略。

| 指标（Host / 全局，除非注明） | 软 | 硬 |
| --- | ---: | ---: |
| Host RSS | ≥ 4 GB | ≥ 6 GB |
| 系统 free memory | < 8 GB | < 4 GB |
| 工作台存活 worker 总数（含空闲常驻） | ≥ 10 | ≥ 12 |
| 工作台 Codex 子进程 | ≥ 3 | ≥ 4 |
| 活跃 jobs | ≥ 16 | ≥ 24 |
| 调度队列长度 | ≥ 100 | ≥ 200 |
| Host 事件循环 lag | ≥ 250 ms | ≥ 500 ms |

资源面板同时展示 heap、agent 数、定时器、状态/日志大小与项目已占槽位。全局 worker 水位和每项目运行上限分别核算；每项目默认 `maxActiveRuns = 4`，资源硬水位为 6。Codex 子进程另受进程水位约束。准入时连同已有预留检查新增执行，防止并发启动越过硬上限。

| 状态 | Host 动作 |
| --- | --- |
| 正常 | 在项目槽位与全局容量内准入。 |
| 软水位 | 新工作排队、降低并行度，继续接收回报。记录触发指标、实测值和采样时间。 |
| 硬水位 | 拒绝新 spawn / claim。已排队且确认未发送的工作以 `resource` 为退回原因回到待办。回收工作台拥有的空闲 worker 和空闲 Codex 子进程，保护用户会话、管家和正在回报的项目主。 |
| 持续恶化或持久化故障 | 尽可能保存状态、暂停调度并通知用户，保留可读快照。避免反复拉起进程。 |
| 回落 | 复核水位与进程归属、对账已有占位，再恢复正常查池。卡片重派仍遵守原授权规则。 |

## 10. 权限的四层执行

1. **角色工具集**。Host 持久化 owner / project / root / role 绑定，通过作用域内的 `tools.restrict` 最小授权，首个 prompt 前生效。
2. **工具可见性**。`when` 随绑定角色与会话上下文决定呈现，管家看不到委派工具，worker 看不到项目管理，supervisor 只看到读取/审查能力。
3. **工具体校验**。每次从可信会话解析身份，再验证项目、卡、attempt、当前版本/租约与允许的状态迁移。显式 owner 验收与 agent 报告走不同授权判定。
4. **全局守卫**。`tools.guard` 在执行边界拦截越权，即使工具被直接调用或收到伪造参数也应拒绝。Client RPC 仅接受认证 owner，在 Host 执行同样的作用域与状态检查。拒绝操作留下审计记录。

权限测试必须覆盖跨项目的同名卡、同 checkout 的不同项目、伪造角色/会话标题、supervisor 调用写工具、worker 尝试接受卡片、过期租约和绕开 UI 的直接调用。

## 11. 失败模式与验收

| 故障 | 可观察的处理结果 |
| --- | --- |
| 路径/模型不可用或适配器初始化失败 | 报具体项目、字段/路由与原因，保留登记资料和待办。不静默换模型或唤起其他项目。 |
| 并发 claim / 双击验收 | 单写者以版本和租约做比较并更新。只有一次状态变更，冲突方收到最新状态。 |
| prompt 或 flush 后崩溃、worker 失联 | 按四类事实对账，匹配到原 run 才接续。未知时保留占位、阻止重派、提示核实。 |
| 重复或滞后的完成 hook、取消后才收到产物 | 记入原 run，已有终态与人工决定优先。卡片不跳列，计数与用量不重复。 |
| 证据丢失/打不开、审查服务不可用 | 显示缺项或审查尚未完成，卡片留在待验收，用户可要求补件。 |
| 断线/磁盘写失败/快照损坏 | UI 展示上次成功读取时间与故障。Host 暂停有副作用的派工、恢复可读备份，先对账再接收新写入。 |

**Phase 0 spike 验证**（目标环境 DSH 0.2.2-rc.3）。以下接口名均来自仓库 README 或原草稿。其签名、时序、回执字段、hook 重放及权限覆盖以真机结果为准。

| Spike | 通过时必须留下的证据 |
| --- | --- |
| Client slots / owner RPC | `main` 与 `sidebar.panellist` 可挂载，`connection.fetch.register` / `connection.rpc.call` 可返回含 `details` 的错误。跨项目或未授权操作被拒。 |
| 角色、Team、worker | 项目 root 在首个 prompt 前正确绑定并启用 Team。两个项目无交叉，管家无委派，supervisor 写入被拒。原生 worker 能实际启动、`send_message` 接续和停止。 |
| 投递、恢复与证据 | 验证 `sessionController.prompt`、`sessions.flush` 的接受/落盘顺序，`agent/status`、`session/event`、`ctx.jobs` 可提供哪些稳定关联。在发送前后和回报前后重启，记录能区分的恢复情形。 |
| Codex 与冷读 | 验证独立 provider rows 命中记录的 CLI，Codex 不出现在 Team 成员中。核对 `tokenUsage` / `sessionStats` 热读、冷读与进程终止后的对账行为。 |

**实施验收**。已执行的 Phase 0 记录含 7 项协议测试和模型 preflight。下列运行时场景属于后续验收。

| 层级 | 场景与可判定结果 |
| --- | --- |
| protocol / CLI | agent 缺路径、未知版本/字段报错，manual 无路径可通过，空条件提示 warning。dry-run 无副作用，事件字段与 CLI 输出一致，接收端拒绝越界来源/事件。 |
| core | 使用受控时钟同时竞争同一 claim，过期、三次退回、取消回流/归档、乱序终态、崩溃四分支均可复现。无双重派工，容量守恒，只有用户验收能到 done。 |
| DSH adapter | fake context 测工具权限、角色路由、事件归属与故障。真实 Host 执行上表 spike，并留调用、拒绝和恢复的本地记录。 |
| 单卡试点 | 管家为 tech-radar 建卡，项目主接单委派，worker 回传一手证据与重渲染记录。UI 下一轮轮询可见。用户可退回后再验收，重载可追溯到原交付。manual 样例手工走同样四列、无 agent 启动。 |
| 调度与资源 | 同时发入新卡、完成、定时和手动唤醒。验证项目默认 4 槽和全局各水位、队列回流、回落恢复，用户会话与进行中的回报保留。 |
| 审查、日报与隔离 | checklist 先出现，缺证得到 need-evidence。自动及手动日报均有项目/组合历史，muted 排除，改时刻不改变 5 秒刷新。相同 checkout 上的两项目不能互读私有卡、claim 或重复归集 token。 |

实施阶段按 [PLAN.md](PLAN.md) 推进，运行结果记入 [ACCEPTANCE.md](ACCEPTANCE.md)。产品仓库的既有测试与类型检查保持独立。界面动作及对应字段见 [AESTHETIC.md](AESTHETIC.md)。
