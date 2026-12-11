# Agent Compatibility and Verification

> **Scheduled for retirement (Local edition only).** LoopForge Local (`loopforge-cli`) is scheduled for retirement and will no longer be maintained; the self-hosted **LoopForge platform edition** is not affected. See the [LoopForge Local usage guide](usage.zh-CN.md).

This document covers LoopForge Local; source paths and development commands all start from `local/`.

## Support matrix

| Host | Classic | Portable |
| --- | --- | --- |
| CodeBuddy | `.codebuddy/` complete package | `.codebuddy/skills/devflow` + Team adapter |
| Codex | `.codex/` + `.agents/skills` | `.agents/skills/devflow` |
| Cursor | `.cursor/` complete package | `.cursor/skills` + two executors |
| Claude Code | `.claude/` complete package | `.claude/skills` + two executors |
| Pi | None (Portable only) | `.pi/skills` + `subagent` adapter (requires `npm:pi-subagents`) |
| DeepSeek Harness | None (Portable only) | `.dsh/skills` + `subagent` adapter (provided by default in DSH base) |
| Hermes Agent | None (Portable only) | `.hermes/skills` + `delegate_task` adapter; first use requires `hermes skills trust .`; the optional `hermes-plugin/` provides the `/loopforge` control command |

Classic's Cursor/Claude directories are generated artifacts; Portable's source of truth lives only in `skills/`.
The two share only explicit behavior contracts and tests, not host runtime files.

## Verification layers

1. **Structure gate**: validates JSON/YAML, Skill frontmatter, manifest references and links.
2. **Drift gate**: `build-classic-hosts.py --check` compares the generated Classic packages byte for byte.
3. **Install gate**: the unified CLI covers 7 hosts × 2 editions (Pi, DSH and Hermes are Portable only), and verifies repeated installs, updates, uninstalls,
   mixed-edition rejection and user-file protection.
4. **Flow regression**: standard-library unit tests and CLI E2E verify the state machine, gates, artifacts and the recovery protocol.
5. **Real-host canary**: before a release or after a major host version upgrade, in an isolated fixture repository, run one small and one medium flow each with the real
   Cursor/Claude/Codex/CodeBuddy CLIs, saving the host
   version, call trace, final state and diff. This layer needs each host's credentials and runtime environment and should not pretend to be
   an ordinary credential-free unit test.

Hermes and DSH are not pinned to private version numbers: the current stable release and later releases must provide the public capabilities listed in the manifest.
When a capability is missing, Hermes must not fake an isolated executor, and DSH/Hermes must both record the reason and degrade per the adapter contract to
`single-context`; this capability policy is the version boundary.

The first four layers run in ordinary PR CI. For the fifth layer, a protected manual or scheduled pipeline is recommended; for any host
change, update the manifest's verification information first, then run the canary. When a host canary fails, do not just update
the snapshot; first determine whether it is a field protocol change, a missing tool, a permission change or a model behavior regression.

## Update steps

1. First determine whether the change belongs to Classic, Portable or a shared behavior contract.
2. For Classic changes, run `python3 scripts/build-classic-hosts.py --write`; for Portable, modify only `skills/`.
3. Run `bash scripts/validate.sh`, `bash scripts/smoke-install.sh` and a secret scan.
4. If the change touches host fields, dispatch or lifecycle, check the official documentation and run the real-host canary.
5. In the PR, list `passed`, `failed`, `blocked` or `not-run` for each host; do not let one
   host's passing result stand in for all hosts.
