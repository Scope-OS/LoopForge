# Runtime core

Keep the workflow semantics host-independent and delegate the Agent lifecycle to the selected host adapter.

## Abstract operations

An isolated runtime must provide:

1. `spawn(role, prompt) -> executor_id`: create a real, brand-new Agent and return the identifier issued by the host.
2. `send(executor_id, message)`: send additional input without changing the Agent's identity.
3. `wait(executor_id)`: wait for completion or a structured hand-off.
4. `close(executor_id)`: release the Agent once the stage no longer needs retries.
5. `spawn_helper(role, bounded_prompt) -> executor_id`: create a read-only code retrieval or knowledge retrieval helper.

Do not substitute self-made labels for IDs returned by the host. The coordinator may call the state script, ask the user questions, validate artifacts and dispatch tasks, but must not produce the artifacts of isolated stages.

## Adapter selection

- CodeBuddy provides `task|team_create|send_message|team_delete|use_skill`: load [adapters/codebuddy/adapter.md](../adapters/codebuddy/adapter.md) and use the Team member topology; do not treat a plain task subagent as a stage executor.
- Codex provides `spawn_agent|send_message|wait_agent`: load [adapters/codex/adapter.md](../adapters/codex/adapter.md).
- Hermes Agent provides `delegate_task`: load [adapters/hermes/adapter.md](../adapters/hermes/adapter.md) and use the delegation spawn topology; register only the `delegation_id` returned by the host (or an equivalent handle) as the executor ID.
- No supported lifecycle API: first report the limitation and record `fallback_reason`; only then may `single-context` be used.

An isolated workflow may select only one adapter. Unless the adapter explicitly provides a bridge, do not mix the project's native workflow with this state machine. Adapters implement only `spawn/send/wait/close`; they must not copy or rewrite the semantics of the core state, templates and rules.
