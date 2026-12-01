# Codex CLI model verification

Recorded: **2026-12-01** (Asia/Shanghai). Machine: Apple M1 Pro, 32 GB RAM, 10 cores.

## Installation and auth

| Fact | Value |
|---|---|
| Codex CLI used | `~/.local/bin/codex` = **0.172.0** |
| Do not use | fnm default `codex` = 0.142.5; it rejects `gpt-6-astra` (“requires a newer version of Codex”) |
| Auth | `codex login status` → `Logged in using ChatGPT` |
| Test command | `codex exec -m <model> -s read-only --skip-git-repo-check "Reply with exactly: OK"` |

## Results

| Model | Result | Intended role |
|---|---|---|
| `gpt-6.2-astra` | ✅ CLI | 方案、架构、审美、拆解（Astra CLI 可选） |
| `gpt-6-astra` | ✅ CLI + DSH provider | Astra 的 DSH runtime 配置（已验证可用） |
| `gpt-6.2-sol` | ✅ | 联调、审查、验收（复杂） |
| `gpt-6.1-sol` | ✅ | 联调、审查、验收（一般） |
| `gpt-5.6-luna` | ✅ | 明确、重复的执行任务（Luna） |
| `gpt-6.1-terra` | ✅ | 多模态、视觉、计算机操作（Terra） |
| `gpt-6.1-flash` | ❌ 模型名不存在 | 不使用；Flash 走 DSH `deepseek-flash` |
| `gpt-6-flash` | ❌ 模型名不存在 | 不使用 |
| `gpt-6.2-terra` | ❌ 模型名不存在 | 使用 `gpt-6.1-terra` |

Official references:

- [Models | ChatGPT Learn](https://learn.chatgpt.com/docs/models)
- [模型选择 | OpenAI API](https://developers.openai.com/zh-Hans/api/docs/guides/model-selection)

GPT-6.1 Terra requires Codex CLI **0.159.0 or later**; 0.172.0 satisfies it.

## DSH routes (separate from Codex CLI models)

The DSH session currently exposes:

- `deepseek-account/deepseek-flash` — cheap execution / minimal implementation.
- `deepseek-account/deepseek-v4-pro` — planner / complex execution.

These are DSH LLM routes, not Codex CLI models. Do not mix them in one provider
config.

## Runtime provider rows (shipped in `packages/dsh/cordis.patch.yml`)

Codex workers are one-shot. Add one `dsh-subagent-codex` row per model with a
distinct registry name and a PATH that puts `~/.local/bin` first:

```yaml
- id: subagent-codex-astra
  name: '@deepseek-ai/dsh-subagent-codex'
  config:
    providerName: workbench-astra
    model: gpt-6.2-astra
    permissionMode: never
    env:
      PATH: /Users/luojiawei/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin
```

The Astra DSH provider row uses `model: gpt-6-astra` (the model the earlier live
`subagent_codex` session verified); the CLI also accepts `gpt-6.2-astra`.
Repeat for `workbench-sol` (`gpt-6.1-sol`), `workbench-luna` (`gpt-5.6-luna`),
and `workbench-terra` (`gpt-6.1-terra`). The corresponding `tool-subagent`
rows need `maxDepth: provider-managed` because external providers cannot
enforce depth. The existing profile `subagent-codex` row still points at fnm `codex` 0.142.5,
which is too old for these models; use the absolute `~/.local/bin/codex` 0.172.0
path in provider rows (as the workbench rows do).

## Re-run

```bash
cd /Users/luojiawei/Desktop/project-workbench
npm run verify:codex
# or
CODEX_BIN="$HOME/.local/bin/codex" bash scripts/verify-codex-models.sh
```

The script consumes model quota. It is read-only (`-s read-only`) and does not
modify the repository.

Re-run result recorded on 2026-12-01T02:01:21+08:00: all five models passed
(`gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-5.6-luna`, `gpt-6.1-terra`),
Codex CLI 0.172.0.

## Notes

- Model availability is account- and CLI-version-dependent; re-run this check
  after upgrading Codex.
- Codex CLI workers cannot own or claim Agent Teams tasks. The DSH project main
  records their results and updates the team task manually.
- Image generation is separate; see [IMAGE_ASSETS.md](IMAGE_ASSETS.md).
