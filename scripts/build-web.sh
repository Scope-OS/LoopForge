#!/usr/bin/env bash
# Compile web/ts/ TypeScript sources to classic browser scripts in web/.
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

tsc_bin="$repo_root/chatbot/node_modules/.bin/tsc"
if [[ ! -x "$tsc_bin" ]]; then
  npm --prefix "$repo_root/chatbot" ci --include=dev --no-audit --no-fund
fi

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  while IFS= read -r -d '' ts_file; do
    rel="${ts_file#web/ts/}"
    js_path="web/${rel%.ts}.js"
    if git ls-files --error-unmatch "$js_path" >/dev/null 2>&1; then
      echo "Duplicate tracked source: both $ts_file and $js_path are tracked by git" >&2
      exit 1
    fi
  done < <(find web/ts -type f -name '*.ts' ! -name '*.d.ts' -print0)
  if [[ -d web/ts-tests ]]; then
    while IFS= read -r -d '' ts_file; do
      rel="${ts_file#web/ts-tests/}"
      js_path="web/${rel%.ts}.js"
      if git ls-files --error-unmatch "$js_path" >/dev/null 2>&1; then
        echo "Duplicate tracked source: both $ts_file and $js_path are tracked by git" >&2
        exit 1
      fi
    done < <(find web/ts-tests -type f -name '*.ts' ! -name '*.d.ts' -print0)
  fi
fi

"$tsc_bin" -p "$repo_root/web/tsconfig.json"
"$tsc_bin" -p "$repo_root/web/tsconfig.extension.json"
if [[ -f "$repo_root/web/tsconfig.tests.json" ]]; then
  "$tsc_bin" -p "$repo_root/web/tsconfig.tests.json"
fi
bash "$repo_root/scripts/build-runtime-js.sh"
if [[ -f "$repo_root/scripts/build-webtest.sh" && -f "$repo_root/webtest/tsconfig.json" ]]; then
  bash "$repo_root/scripts/build-webtest.sh"
fi
