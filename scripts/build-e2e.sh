#!/usr/bin/env bash
# Compile e2e/ts/ TypeScript sources to runnable .mjs files under e2e/.
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

tsc_bin="$repo_root/chatbot/node_modules/.bin/tsc"
if [[ ! -x "$tsc_bin" ]]; then
  npm --prefix "$repo_root/chatbot" ci --include=dev --no-audit --no-fund
fi

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  while IFS= read -r -d '' ts_file; do
    rel="${ts_file#e2e/ts/}"
    mjs_path="e2e/${rel%.mts}.mjs"
    if git ls-files --error-unmatch "$mjs_path" >/dev/null 2>&1; then
      echo "Duplicate tracked source: both $ts_file and $mjs_path are tracked by git" >&2
      exit 1
    fi
  done < <(find e2e/ts -type f -name '*.mts' -print0)
fi

"$tsc_bin" -p "$repo_root/e2e/tsconfig.json"
