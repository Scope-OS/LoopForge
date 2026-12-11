# Runtime Adapter — Team mode dispatch templates

> The Main Agent is the team lead; all roles stay resident asynchronously as team members and communicate via send_message.

## Run mode

Fixed `runtime_mode = "ide"` (team-async mode):
- `team_create` creates the team
- `send_message` wakes up/communicates
- team members stay resident asynchronously

## Dispatch primitives

| Primitive | Implementation |
|------|------|
| `dispatch(role, prompt)` | `send_message(recipient=role, content=prompt, summary=...)` |
| `dispatch_parallel(jobs)` | N `Task(name="sub-developer-PT-XX", team_name="multi-agents-devflow-${TASK_SLUG}", subagent_name="developer", prompt=<sub-prompt>)` calls within a single assistant message |
| `notify_main(event, payload)` | `send_message(recipient="main", content=payload, summary=event)` |

## Startup

1. `team_create(team_name="multi-agents-devflow-${TASK_SLUG}")`
2. Pre-spawn, in one go and according to `size_class`, the roles the current mode needs (small → only `solo-developer`; medium/large → 6 roles, excluding `solo-developer`; all on standby)
3. Later stage dispatches wake roles with `send_message(recipient=<role>)`
4. On a `SOLO_overflow` escalation, additionally spawn the 6 multi roles

## Sub-agent reporting

When a team member finishes:
```
send_message(recipient="main", content=<JSON payload>, summary="TASK-XX_completed")
```

## Parallel sub-developers

The developer dispatches all PTs in parallel in one go within a single assistant message:
```
Task(name="sub-developer-PT-01", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="developer", prompt=<sub-prompt for PT-01>)
Task(name="sub-developer-PT-02", team_name="multi-agents-devflow-${TASK_SLUG}",
     subagent_name="developer", prompt=<sub-prompt for PT-02>)
...
```

## Cleanup

1. `send_message(type="shutdown_request", recipient=<member>)` to each member in turn
2. Wait for every `shutdown_response(approve=true)`
3. `team_delete()`
4. Keep `workflow-state.json` and the artifact directory

## Compatibility self-check (once at startup)

| Check | Requirement |
|--------|------|
| `Task` tool available | ✅ Required |
| `team_create` available | ✅ Required |
| `send_message` available | ✅ Required |
| `subagent_name` parameter supported | ✅ Required |
| `workflow-state.json` readable/writable in `{artifacts_dir}/` | ✅ Required |
| `dispatch_parallel` supports multiple Task calls in a single message | ✅ Required |

Any key check fails → **report the error explicitly and abort**; never degrade silently.

## Error handling

| Exception | Handling |
|------|------|
| A team member ends without writing the JSON | Main's inbox wait times out → fall back to reading the JSON to decide on a retry |
| A team member writes JSON fields beyond its authority | Leader gate review sends it back + recorded in decisions[] |
| Task tool call fails | Retry once → still fails → write last_error + pause |
| `team_create` fails | Report the error and abort |
