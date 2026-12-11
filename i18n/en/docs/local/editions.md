# LoopForge Local: Classic / Portable

> **Scheduled for retirement (Local edition only).** LoopForge Local (`loopforge-cli`) is scheduled for retirement and will no longer be maintained; the self-hosted **LoopForge platform edition** is not affected. See the [LoopForge Local usage guide](usage.zh-CN.md).

LoopForge Local ships two built-in workflows, with source code in `local/`. To prevent the same host from loading both workflows at once, and to prevent state and
artifacts from conflicting, the installer allows only one edition to be enabled per host in each project; to switch,
use `install --force`. This distinction is a release contract, not an extra layer of copied runtime files.

| Edition | Repository source of truth | Entry point | Maintenance |
| --- | --- | --- | --- |
| Portable | `skills/` | CodeBuddy/Cursor/Claude/DeepSeek Harness/Hermes use `/devflow`, Codex uses `$devflow`, Pi uses `/skill:devflow` | Modify the canonical Skill and the adapter manifest |
| Classic (default) | `.codebuddy/`, `.codex/`, `.cursor/`, `.claude/` | CodeBuddy/Cursor/Claude use `/start-devflow`, Codex uses `$devflow-codex` | `.codebuddy` is the reference behavior; Cursor/Claude are produced by the generator |

All paths in the table are relative to `local/`. The installer installs the corresponding assets into the target project's host-native directories,
such as `.codebuddy/` or `.agents/skills/`. Run the install commands in the target project that needs the workflow;
cloning the LoopForge platform repository itself does not automatically enable the local workflows.

## Check before installing

```bash
loopforge editions
loopforge plan claude
loopforge plan claude --edition portable
loopforge skills install claude
```

`plan` only reads the install assets and does not modify the target project. After an actual install, the edition and a
digest of every managed file are recorded in the project's `.devflow/install-state.json`.

Portable's Pi adaptation is declarative: `skills install pi` installs only `.pi/skills/`, and isolated
(medium/large) mode additionally needs the public extension `pi install npm:pi-subagents` to provide the `subagent` tool.

DeepSeek Harness uses `skills install dsh` to install into `.dsh/skills/`. The DSH base profile provides the
`subagent` tool by default; if the current profile lacks that tool, the plugin records the specific reason and degrades medium/large flows to
`single-context`, without faking an isolated executor.

Hermes Agent uses `skills install hermes` to install into the project's `.hermes/skills/`. When Hermes discovers project skills for the first time,
it requires explicitly trusting the repository: run `hermes skills trust .` in the project root. medium/large stages use Hermes's
`delegate_task` to create independent sub-Agents; when the current session lacks that tool, the reason must be recorded and the flow degraded to `single-context`.
To view state, artifacts and approvals independently, you can optionally install `local/hermes-plugin/`; the plugin only calls the project's
`workflow_state.py` and does not overwrite the Hermes profile configuration.
