# Hermes Agent adapter

Hermes Agent loads LoopForge through the project's Agent Skills directory: the installer writes
`.hermes/skills/` and does not modify the Hermes user directory or `config.yaml`. The first time Hermes runs in this project,
run `hermes skills trust` as the host's trust prompt instructs; only then does `/devflow`
appear in the session.

## Versions and capability boundaries

The adapter supports the current stable release and later Hermes Agent versions that still provide the project-level `.hermes/skills/`, `hermes skills trust` and
`delegate_task`; it is not tied to private version numbers. Hermes's plugin and skill APIs
are still evolving; LoopForge depends only on these three public capabilities and does not read Hermes's private state files. If the current session has no
`delegate_task`, the medium/large workflow must record a concrete reason and degrade to
`single-context`; it must not pass off the current context as isolated.

## Capability mapping

1. `spawn(role, prompt) -> executor_id`: call
   `delegate_task(goal=<complete stage prompt>, context=<project path and hand-off information>)` and register the
   `delegation_id` in the return value (or an equivalent handle provided by the host) as the `executor_id`.
2. `wait(executor_id)`: wait for Hermes's delegation completion notification; do not poll or guess handles.
3. `close(executor_id)`: Hermes reclaims the sub-Agent after the delegation completes; no extra close is required.
4. `spawn_helper(role, bounded_prompt) -> executor_id`: also call
   `delegate_task`, limiting the read-only scope in the prompt; register the helper with the returned delegation handle.

REQUIREMENT and SUMMARY are still executed by the coordinator. Each DESIGN, IMPLEMENT, REVIEW and TEST
stage must create a new independent delegation; the sub-Agent gets context only from the complete stage prompt and the allowed upstream artifacts.

## Installation and entry point

Run at the project root:

```bash
loopforge skills install hermes
hermes skills trust .
```

After restarting or reopening the Hermes session, use `/devflow <request>`. Task state and artifacts are kept in
`artifacts/<task_slug>/`, the same as other Portable hosts; to uninstall, use
`loopforge skills uninstall hermes`, which deletes only the LoopForge-managed files that have not been modified.
