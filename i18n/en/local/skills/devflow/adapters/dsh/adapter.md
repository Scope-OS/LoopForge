# DeepSeek Harness adapter

Supports the current stable release and later DSH versions that still provide the public `subagent` tool; it is not tied to private version numbers.
Profiles without that tool can still run, but medium/large must record the reason and degrade to
`single-context`.

DSH creates independent stage executors through the `subagent` tool. Each stage must use a new sub-Agent,
and the sub-Agent name returned by the tool is registered in `workflow_state.py` as the `executor_id`.

## Capability mapping

1. `spawn(role, prompt) -> executor_id`: call `subagent` with the complete stage prompt; the returned
   sub-Agent name is the `executor_id`.
2. `wait(executor_id)`: end the current turn and wait for DSH to deliver the sub-Agent completion notification automatically.
3. `close(executor_id)`: the host reclaims the DSH sub-Agent after it completes; no extra call is needed.
4. `spawn_helper(role, bounded_prompt) -> executor_id`: also uses `subagent`, with the read-only scope
   explicitly limited by the prompt.

DSH has no LoopForge-specific send/close lifecycle API. Do not fake executor IDs, and do not mark
ordinary current-context work as isolated; if the current session has no `subagent` tool, you must degrade to `single-context` with a concrete
reason and record `fallback_reason`.

## Entry points

After installing the Portable Skill, use `/devflow <request>` in DSH, or initialize the task through the LoopForge DSH plugin's
`/loopforge start <request>`. Task state and artifacts are kept under the project's
`artifacts/<task_slug>/`; when human confirmation is needed, the plugin shows the stage awaiting approval and the approval command.
