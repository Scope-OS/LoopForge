#!/usr/bin/env bash
# Compile Go-embedded runtime scripts under internal/preview/ and internal/runtime/.
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

tsc_bin="$repo_root/chatbot/node_modules/.bin/tsc"
if [[ ! -x "$tsc_bin" ]]; then
  npm --prefix "$repo_root/chatbot" ci --include=dev --no-audit --no-fund
fi

check_no_tracked_duplicates() {
  local ts_dir="$1"
  local out_dir="$2"
  local src_ext="$3"
  local out_ext="$4"
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 0
  [[ -d "$ts_dir" ]] || return 0
  while IFS= read -r -d '' ts_file; do
    local rel="${ts_file#${ts_dir}/}"
    local out_path="${out_dir}/${rel%.${src_ext}}.${out_ext}"
    if git ls-files --error-unmatch "$out_path" >/dev/null 2>&1; then
      echo "Duplicate tracked source: both $ts_file and $out_path are tracked by git" >&2
      exit 1
    fi
  done < <(find "$ts_dir" -type f -name "*.${src_ext}" ! -name '*.d.ts' ! -name '*.d.mts' -print0)
}

check_no_tracked_duplicates "internal/preview/ts" "internal/preview" "ts" "js"
check_no_tracked_duplicates "internal/runtime/ts" "internal/runtime" "mts" "mjs"

"$tsc_bin" -p "$repo_root/internal/preview/tsconfig.json"
if [[ -f "$repo_root/internal/runtime/tsconfig.json" ]]; then
  "$tsc_bin" -p "$repo_root/internal/runtime/tsconfig.json"
fi
