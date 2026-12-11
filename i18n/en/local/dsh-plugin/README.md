# LoopForge DSH plugin

This plugin is a Host bundle for DSH 0.2.1 and later bundle-compatible versions that
connects LoopForge Local to a DeepSeek Harness (DSH) Profile. It reuses the project's Portable workflow in
`.dsh/skills/devflow` and does not copy workflow rules or artifact templates.

## Local installation

First install the DSH Portable Skill in the target project:

```bash
loopforge skills install dsh
```

Then add the bundle from the LoopForge source directory to the target DSH profile (`web` can be replaced with your own
profile name):

```bash
dsh plugin --profile web add -w /path/to/LoopForge/local/dsh-plugin
```

The installer writes `@tencent/loopforge-dsh` into the profile's `dsh.profile.bundles`, and
`cordis.patch.yml` inserts the plugin line; the legacy `dsh-plugin.json` manifest is not read by the current DSH Loader.
After installation, use the read-only checks below to confirm the bundle has been composed:

```bash
dsh --profile web --dump-config
dsh --profile web --dump-config-schema
```

The output should contain `@tencent/loopforge-dsh` and `loopforge-dsh`, and the schema's
`diagnostics` should be empty.

After restarting DSH you can use:

- `/devflow <request>`: run the full workflow directly through the Skill.
- `/loopforge start <request>`: initialize a medium task and show the location of the state file.
- `/loopforge status`: show the latest task, the current stage and gates awaiting approval.
- `/loopforge result`: show the task status and the artifact directory.
- `/loopforge approve [stage]`: approve the current manual gate; REQUIREMENT always requires user confirmation.
- `loopforge_status`: lets the DSH Agent read structured status.

Stage Agents use DSH's `subagent` tool. Without that tool, the workflow must record the reason for the
`single-context` fallback as the protocol requires, and must not fake an isolated executor.

## Uninstall

```bash
dsh plugin --profile web remove loopforge-dsh
loopforge skills uninstall dsh
```
