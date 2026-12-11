# CLI Execution Diagnostics and Fault Localization (v2)

Date: 2026-11-13. Baseline: `43265cd`.

The original problem: after the CLI hung or errored, most errors were collapsed into a single "AI 助手生成失败" ("AI assistant generation failed"); stderr and tool exceptions stayed only in server logs, and the next retry overwrote the generation record stored per session.

This proposal evolves in two steps into a `version: 2` offline, self-explaining diagnostic archive: the UI shows a clear, safe error classification with suggestions, and the single JSON file a user exports contains **environment versions, process lifecycle, platform MCP gateway tool records, termination reason, timeline, and an assessment of evidence boundaries**, so that "having the exported file is enough to scope and locate the problem". At the user's request, the in-progress UI adds no silent reminders such as "running for how long / no progress for how long", so long-running tasks are not affected.

## User experience

- **Specific error card**: a failed reply shows the cause, a stable error code and a suggested action, and offers "查看详情 / 复制诊断 / 下载诊断" ("View details / Copy diagnostics / Download diagnostics"). Even if the CLI fails with zero output, the failure card stays in the conversation.
- **Traceable zero-output stops**: in-progress and successful replies offer a compact, on-demand "诊断信息" ("Diagnostics") panel; if the user clicks "停止" ("Stop") because of a long stretch of zero output, then even though no blank chat message is written, a "诊断信息" ("Diagnostics") entry stays below the current turn on the page so a snapshot can be copied or downloaded.
- **Structured details view**: after expanding the details you can directly see the automatic diagnostic conclusion (`assessment`), evidence and unknown boundaries, the end reason (`termination`), the running instance and versions (`environment`), per-call CLI version / endpoint / process state / signal / output line counts and latest output time, tool and gateway exceptions (`tools`), plus a collapsible execution timeline (`timeline`) and the leading/trailing stderr.
- **Retries do not lose the scene**: each turn's diagnostics are persisted independently by `generationId`, so after a retry or a continued conversation the diagnostic file of any earlier failed turn can still be exported at any time.

## Diagnostic file structure (Version 2)

```text
GET /api/assistant/sessions/:id/generations/:generationId/diagnostics
GET /api/assistant/sessions/:id/generations/:generationId/diagnostics?download=1
```

A single exported JSON file contains the following core dimensions:

1. **Environment and instance (`environment` + per-call configuration)**
   - Platform side: `platformVersion`, `revision`, `modified`, `goVersion`, `os`, `arch`, `instanceId`, `instanceStartedAt`. Key server diagnostic logs uniformly carry `diagnostic=<generationId> instance=<instanceId>`, so in multi-replica deployments backend logs can be correlated within seconds.
   - Call side (`attempts[]`): `cliVersion`, `versionSource` (`managed_inventory` / `package_metadata` / `native_handshake` / `not_reported`), `binarySource` (`explicit_override` / `managed_inventory` / `discovered`), an `endpoint` that keeps only scheme and host (no path, credentials or query parameters), `protocol`, `effort`, `nativeSessionId`, `nativeTurnId`.
2. **CLI process state (`attempts[].process`)**
   - Records `pid`, `state` (`not_started` / `running` / `start_failed` / `exited` / `unknown_after_interruption`), `startedAt`, `finishedAt`, `signal` (captures system signals such as SIGKILL/SIGTERM), `userCpuMs`, `systemCpuMs`, `stdoutLines`, `stderrLines`, `firstStdoutAt`, `lastStdoutAt`, `firstStderrAt`, `lastStderrAt`.
   - Combined with the timeline's `cli.initialized`, `model.turn_started`, `model.first_output_delta` and `protocol.result_received`, this distinguishes "stuck at process start", "stuck in handshake / MCP listing", "stuck waiting for the model's first packet" or "stream broken mid-way" without capturing any content.
3. **Tool and platform MCP gateway calls (`tools[]`)**
   - Covers both CLI protocol reports (`source: "cli"`) and requests actually received by the platform session MCP gateway (`source: "gateway"`), automatically associated with the current `attemptId`.
   - Records `mcp.gateway_initialized`, `mcp.tools_listed` (with tool count and duration) and `mcp.upstream_catalog_failed` (failures fetching the tool catalog from external TAPD/工蜂 (Tencent Gongfeng) MCP are no longer silently swallowed).
   - Only when a tool fails are a redacted error snippet, `statusCode`, `requestId` and `traceId` extracted; successful tools never keep input arguments or response bodies. Tools that had not finished are marked `unfinished` after an interruption, so you can directly locate which external tool call it hung in.
4. **Flush-resistant first-error retention (`firstError`, `firstStderr`, `dropped`)**
   - Keeps the first 8 lines as `firstStderr` and the latest 20 lines as `stderr`, so later retries cannot flush out the initial error.
   - Automatically parses `sampling_error` in structured stderr (e.g. upstream `401`/`429` and `request id` during first-turn retries), filters harmless Codex streaming-order logs (such as `without active item`), and upgrades generic placeholder reconnect notices (`Reconnecting...`) to the first substantive error event stored in `firstError`.
   - Every truncated item is counted by category in `dropped`.
5. **Termination attribution and offline self-explaining assessment (`termination`, `lastCheckpointAt`, `assessment`, `coverage`)**
   - Clearly distinguishes `USER_CANCELLED` (user stopped it; if a `firstError` was captured before the stop, it is proactively surfaced), `USER_STEER` (redirected mid-way), `WORKSPACE_LEASE_LOST` (workspace lease renewal failed), `CHECKPOINT_FAILED`, `GENERATION_SUPERSEDED`, `SERVER_PANIC` and `CHECKPOINT_LOST` (no running-instance heartbeat for more than 45 seconds, with `lastCheckpointAt` attached).
   - `domain.AnalyzeAssistantDiagnostics` runs purely deterministically and offline, clearly separating **observed evidence (`evidence`)**, **causes that cannot be determined from this file alone because of its boundaries (`unknowns`)** and **next troubleshooting actions (`nextSteps`)**; it never fabricates a root cause or forges a distributed `traceId`.

## Storage and privacy boundaries

- Adds a manual migration script `migrations/029_assistant_diagnostics.sql` (following repo rules: no seeding or data backfill in startup code).
- Permission checks match those for a session's non-content attachments: verify login state and project/session access scope; read-only links to public project sessions expose only a fixed-text summary, never detailed diagnostic snippets.
- Redaction covers all kinds of user- and platform-injected API keys, Agent CLI keys, Git tokens, refresh tokens, Authorization headers, common password/secret key-value pairs, PEM private keys, URL query parameters / credential segments (including `/mcp/` session-token paths), local absolute paths, and ANSI control sequences. Prompts, thinking content, tool arguments, successful tool output, environment variables and full stdout are not collected.
