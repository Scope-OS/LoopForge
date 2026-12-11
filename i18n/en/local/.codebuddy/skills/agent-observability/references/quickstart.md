## Quickstart

### Install

Merge `templates/settings-hook.json` into `~/.codebuddy/settings.json` or `<project>/.codebuddy/settings.json`.

These hooks must be enabled: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`.

### View the output

After completing a normal session, check:
- `.codebuddy/skills/agent-observability/logs/metrics.ndjson`
- `.codebuddy/skills/agent-observability/logs/.state.json`

### Specify data source paths (optional)

`build_dashboard_data.py` reads from `<skill_root>/logs/metrics.ndjson` and `<skill_root>/logs/.state.json` by default; **without arguments its behavior is completely unchanged**.

To read from another location, override with `--metrics-path` / `--state-path`:

```bash
python3 scripts/build_dashboard_data.py \
  --metrics-path ~/Downloads/metrics.ndjson \
  --state-path  ~/Downloads/.state.json \
  --out dashboard/dashboard-data.json
```

Notes:

- When both arguments are left empty (or omitted), it falls back to the default files under `<skill_root>/logs/`.
- Paths support `~` expansion (as with `~/Downloads/...` in the example above).
- `source.metrics_ndjson` / `source.state_json` in the output `dashboard-data.json` **faithfully reflect the paths actually read**; after an override they naturally point to the files you gave, which makes it easy to check where the data came from.

Key fields:
- `event=tool`: tool duration, `skill`, `rule`
- `event=usage`: `tokens`, `model`, `cost_usd`
- `event=stop`: end-of-session flush and total cost

### Export the slowest tool calls (optional)

`--top-slow N` generates `dashboard-data.json` and additionally prints the N slowest `event=tool` calls to the **terminal** (tool name + duration in ms, in descending order of duration). When investigating "which tool call slowed the session down", you no longer have to dig through the raw ndjson.

```bash
python3 scripts/build_dashboard_data.py --top-slow 5
```

Example output (after the `wrote ...` line):

```
top-slow 5 tool calls (by ms):
  1. Bash    4820ms
  2. Grep    1230ms
  3. Read     310ms
```

Notes:

- **Off by default**: without this argument nothing extra is printed, and the existing output is unchanged down to the character.
- **Read-only**: the result is only printed to the terminal and not written to `dashboard-data.json`; the output structure is exactly the same as when it is off, and the dashboard is unaffected.
- Only `event=tool` events are counted; a missing or non-numeric `ms` falls back to `0`, consistent with the dashboard's other statistics.
- When `N` exceeds the actual number of tool events, all of them are taken without error; when there are no tool events at all, this section is not printed.

### Custom model pricing overrides (optional)

For models the built-in price table `config/pricing.json` does not cover (self-hosted models, internal code names, newly released models not yet added),
`cost_usd` cannot be computed. You do not need to edit the built-in file to add prices for these models; just write an override file **containing only the differences**.

**Where**: by default `<project_root>/.codebuddy/agent-observability/pricing.overrides.json`
(`<project_root>` is the level that contains `.codebuddy/`, e.g. `/Users/me/my-project`).

It is deliberately placed **outside** the `skills/` tree, for three reasons:

- `scripts/build-classic-hosts.py` syncs the whole `.codebuddy/skills` tree into `.claude/` `.cursor/`;
  inside the tree, every change would cause `--check` drift and would also copy your prices into the generated host bundles;
- `config/pricing.json` is an asset bundled with the skill and later updates will overwrite it; the override file will not be;
- it is a pure data file: delete or rename it to disable it, with no restart needed (each hook run is a new process).

**Format**: keys are model names (matched ignoring case and leading/trailing whitespace), values are the fields to override.
Units are exactly the same as `config/pricing.json`, **USD / 1M tokens**, and only four fields are available:
`input`, `output`, `cache_read`, `cache_write`.

```json
{
  "my-model": { "output": 9.0 },
  "gpt-4o": { "output": 99.0 }
}
```

**Merging is per field**: the file above changes only `output`; `my-model`'s `input`/`cache_read`/`cache_write`
keep the built-in values (when the built-in table has no `my-model`, fields not overridden count as 0), and `gpt-4o`'s `input` is still the built-in `2.5`.
You can add models that are not in the built-in table, but you **cannot delete** built-in models or fields (merging can only add, never remove).

**Two environment variables** (both support `~` expansion):

| Environment variable | Effect | Priority |
|---|---|---|
| `AOBS_PRICES_PATH` | **Replaces** the whole base table (the built-in `config/pricing.json` is no longer read) | Low |
| `AOBS_PRICING_OVERRIDES_PATH` | **Layers** a patch on top of that base table, pointing to any path | High |

When both are set, the fields in the override file win.

> ⚠️ **Applies only to new events, not retroactively**: `cost_usd` is written into `metrics.ndjson` at hook time,
> so after adding prices only usage events produced **afterwards** are computed at the new prices; historical costs already written to disk are not recomputed.

**Problems degrade silently**: if the override file does not exist, the JSON is invalid, the top level is not an object, or a field value is not a number,
all four cases automatically fall back to the built-in price table alone: no error, no output, and the hook still exits 0
(otherwise a single formatting typo would break the whole hook chain). So "my change had no effect" usually means the file was not read;
run a diagnosis first:

```bash
python3 - <<'PY'
import sys
sys.path.insert(0, "scripts")
from core import emitter
print("path   :", emitter.resolve_overrides_path())
print("loaded :", emitter.load_price_overrides())
print("gpt-4o :", emitter.load_prices().get("gpt-4o"))
PY
```

`path` is the location actually read (not the one you assumed); an empty `loaded` means the file was not read or every field was judged invalid.

**Hint on the dashboard**: item 4 of the "Suggested attention" (建议关注) card, "Model pricing" (模型定价), lists models that **missed the price table entirely**
(model name + number of usage events lacking a cost). Models hit by fuzzy matching (longest substring) do get a cost and do not appear there.
The fix is to add the model to the override file; when every model has a price, this item shows green.

### FAQ

- No logs: check the hook command path.
- `ms` is empty: usually pre/post were not paired.
- No `usage`: `transcript_path` is missing, the tail has no usage, or the increment was deduplicated.

### Known issues (unfixed)

- **`raw_response` is often missing for tool failure events (a timing race between PostToolUse and the transcript being written to disk)**:
  Reproduced in a real CodeBuddy CLI session: a `Bash` call deliberately made to fail (`exitCode=1`;
  in the transcript, `function_call_result.providerData.toolResult.rawResponse` really did carry
  `is_error:true`/`exitCode:1`/`tool_error_code`), yet the `tool_details` of the `tool` event finally written to `metrics.ndjson`
  had no `raw_response` field at all.
  The measured timestamps pinpoint the root cause: the PostToolUse hook recorded this call at `ts=...396.524`,
  but the `function_call_result` in the transcript was actually written to disk at `timestamp=...396.609`,
  **85ms later**. At the moment the hook fired and scanned the transcript file, the CLI had not yet written
  the execution result record to disk, so `find_current_tool_context()` (`core/collector.py`) could only see the
  `function_call` (request), not the `function_call_result` (result). The merge logic of
  `merge_tool_records()` / `tool_details_from_record()` has been verified separately and is fine:
  as long as the data really is in the file, the full `raw_response` is parsed correctly; the problem is purely that the read happens
  one step before the CLI writes to disk. `collect_transcript_entries()` uses a persisted incremental byte-offset
  cursor, and once this window is missed it does not go back and rescan on later calls, so the chance is lost for good. The direct consequence is that
  `tool_call_failed()` in `build_dashboard_data.py` (however its decision logic is changed) never gets the
  data, and the "tool failure rate"/`failures` list misses this kind of fast-failing call.
  How to reproduce: have CodeBuddy run a command that is certain to fail quickly (e.g. `ls /path/does/not/exist`;
  the faster the command, the easier to reproduce, because the race window between the hook firing and the transcript being written is tighter),
  then compare whether `tool_details.raw_response` exists on that `tool` event in `metrics.ndjson`
  against the order of the `timestamp`s of the `function_call`/`function_call_result` records
  in the corresponding transcript `.jsonl`.

  **Scope of impact (precisely located, not guessed)**: `raw_response` has only two consumers in `build_dashboard_data.py`:
  `tool_call_failed()` (feeding the `day.failures` count and `session.status` in `build_daily_and_sessions()`)
  and `build_failures()` (the data source of the "tool failures panel"). Counted on real data:
  only 2 of 107 tool events carried `raw_response`, and only
  `Bash` calls carry this field (Read/Edit/Write/SendMessage and other tools never do and are not affected by
  this issue). When it is missing, `tool_call_failed()` defaults to "not failed", so the effect is **consistent
  under-reporting, never false positives**: the "normal" shown by the tool failure rate/failure panel/session status column may hide Bash failures that really
  happened. turns, duration, dispatch, cost, token, skill/rule hits,
  devflow stage durations and the session list itself are completely unaffected; it is purely an observability blind spot and does not affect how devflow actually
  runs.

  **Three fix attempts have all failed and all been rolled back (see "Fix directions tried and abandoned" below)**:
  The evidence that really blocks direction A is odd: in three independent tests, with the budget raised from 160ms to 500ms and then to
  2000ms, the measured gap was each time precisely "a few dozen to a hundred-odd milliseconds more than the budget" (206/564/2151ms).
  That does not look like waiting for an independent fixed delay; it looks more like **the hook's own synchronous wait blocking the CLI from writing to disk**:
  the longer it waits, the later the result arrives. This causal relationship has not been verified yet; until it is,
  adding more synchronous waiting in the hook is very likely a dead end and is not recommended.

### Fix directions tried and abandoned (for future reference, to avoid repeating the same mistakes)

1. **Direction A: synchronous bounded retry in PostToolUse** (poll with `claim=False` until `raw_response` arrives
   or the timeout hits, only for `tool_name=="Bash"`). Three real end-to-end verifications with budgets of 160ms/500ms/
   2000ms all failed, and the "gap ≈ budget + constant" pattern strongly suggests the wait itself may be slowing down the CLI's
   writes to disk (see above). Do not keep raising the budget until this causal relationship is understood.
2. **Direction B: defer to the `pending_tool_emits` retry queue and fill in on the next hook firing or at session Stop**
   (`claim=False` probe + deferred `claim=True`, to avoid consuming the call_id too early).
   The logic and unit tests passed, but end-to-end verification exposed a deeper, pre-existing
   architectural problem independent of this fix: `find_current_tool_context()` (tool context lookup) and
   `emit_transcript_events()` (usage token scan) share the same persisted byte-offset cursor
   (`core/state.py` distinguishes it only by `(sid, transcript_path)`, not by purpose).
   `emit_transcript_events()` unconditionally advances this cursor on every `handle_post()`, and once it has
   moved past a stretch of content, any later tool context retry within that range **finds no data at all**
   (not just a missing `raw_response`; even `call_id`/`arguments` are gone), which is worse than not fixing it.
   Verified for real twice: the `tool_details` of both end-to-end test calls were completely empty when finally written to disk.
   To make direction B viable, tool context lookup must first get its own cursor independent of the usage scan;
   that is a larger change that needs careful design, and no detailed plan exists yet.

The implementation and rollback records of both directions are in the session memory (`project-agent-observability-raw-response-race`).
