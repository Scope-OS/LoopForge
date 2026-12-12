#!/usr/bin/env bash
# Compile first-party local/ runtime scripts (CLI, DSH plugin, CLS uploader).
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

tsc_bin="$repo_root/chatbot/node_modules/.bin/tsc"
if [[ ! -x "$tsc_bin" ]]; then
  npm --prefix "$repo_root/chatbot" ci --include=dev --no-audit --no-fund
fi

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  for tracked_js in \
    local/bin/loopforge.mjs \
    local/dsh-plugin/index.js \
    local/.codebuddy/skills/agent-observability/scripts/core/cls_uploader.mjs \
    local/.claude/skills/agent-observability/scripts/core/cls_uploader.mjs \
    local/.cursor/skills/agent-observability/scripts/core/cls_uploader.mjs; do
    if git ls-files --error-unmatch "$tracked_js" >/dev/null 2>&1; then
      echo "Duplicate tracked source: emitted artifact $tracked_js is still tracked by git" >&2
      exit 1
    fi
  done
fi

out_dir="$repo_root/local/.ts-out"
rm -rf "$out_dir"
"$tsc_bin" -p "$repo_root/local/tsconfig.json"

# local/bin/ holds only this generated (gitignored) file, so a fresh checkout has no such directory.
mkdir -p "$repo_root/local/bin"
install -m 0755 "$out_dir/bin/loopforge.mjs" "$repo_root/local/bin/loopforge.mjs"
install -m 0644 "$out_dir/dsh-plugin/index.js" "$repo_root/local/dsh-plugin/index.js"
for host in codebuddy claude cursor; do
  install -m 0644 "$out_dir/observability/cls_uploader.mjs" \
    "$repo_root/local/.$host/skills/agent-observability/scripts/core/cls_uploader.mjs"
done
rm -rf "$out_dir"
