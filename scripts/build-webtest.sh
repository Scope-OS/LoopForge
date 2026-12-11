#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd "$(dirname "$0")/.." && pwd)
tsc_bin="$repo_root/chatbot/node_modules/.bin/tsc"

if [ ! -x "$tsc_bin" ]; then
  if [ -d "$repo_root/chatbot" ] && command -v npm >/dev/null 2>&1; then
    echo "Installing chatbot TypeScript compiler dependencies..." >&2
    npm --prefix "$repo_root/chatbot" ci --include=dev --no-audit --no-fund >&2
  fi
fi

if [ ! -x "$tsc_bin" ]; then
  echo "error: TypeScript compiler not found at $tsc_bin (run: npm --prefix chatbot ci --include=dev)" >&2
  exit 1
fi

# Prevent tracked legacy .mjs files from coexisting alongside migrated .mts sources.
while IFS= read -r mts_file; do
  mjs_file="webtest/${mts_file#webtest/ts/}"
  mjs_file="${mjs_file%.mts}.mjs"
  if git -C "$repo_root" ls-files --error-unmatch "$mjs_file" >/dev/null 2>&1; then
    echo "error: duplicate tracked JS implementation $mjs_file alongside $mts_file" >&2
    exit 1
  fi
done < <(git -C "$repo_root" ls-files 'webtest/ts/*.mts' 'webtest/ts/**/*.mts')

"$tsc_bin" -p "$repo_root/webtest/tsconfig.json"
