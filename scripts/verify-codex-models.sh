#!/usr/bin/env bash
# Verify Codex CLI model availability for project-workbench.
#
# Read-only model calls. Consumes ChatGPT/Codex quota. Does not modify the repo.
# Override the binary with CODEX_BIN, or the model list with WORKBENCH_CODEX_MODELS.
set -u

CODEX_BIN="${CODEX_BIN:-$HOME/.local/bin/codex}"
DEFAULT_MODELS=(
  "gpt-6.2-astra"
  "gpt-6.2-sol"
  "gpt-6.1-sol"
  "gpt-5.6-luna"
  "gpt-6.1-terra"
)

if [[ ! -x "$CODEX_BIN" ]]; then
  echo "FAIL: Codex binary not executable: $CODEX_BIN" >&2
  echo "Set CODEX_BIN to the Codex 0.172.0+ binary (e.g. ~/.local/bin/codex)." >&2
  exit 1
fi

if [[ -n "${WORKBENCH_CODEX_MODELS:-}" ]]; then
  read -r -a MODELS <<< "$WORKBENCH_CODEX_MODELS"
else
  MODELS=("${DEFAULT_MODELS[@]}")
fi

echo "Codex model verification"
echo "binary: $CODEX_BIN"
echo "version: $("$CODEX_BIN" --version 2>&1 | head -1)"
echo "date: $(date -Iseconds)"
echo

failures=0
for model in "${MODELS[@]}"; do
  output="$(mktemp)"
  start="$(date +%s)"
  if "$CODEX_BIN" exec -m "$model" -s read-only --skip-git-repo-check \
      "Reply with exactly: OK" >"$output" 2>&1; then
    elapsed=$(( $(date +%s) - start ))
    echo "PASS  $model  (${elapsed}s)"
  else
    elapsed=$(( $(date +%s) - start ))
    echo "FAIL  $model  (${elapsed}s)"
    tail -n 3 "$output" | sed 's/^/      /'
    failures=$((failures + 1))
  fi
  rm -f "$output"
done

echo
if (( failures > 0 )); then
  echo "RESULT: $failures model(s) failed"
  exit 1
fi
echo "RESULT: all models passed"
