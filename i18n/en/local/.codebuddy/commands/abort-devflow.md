---
description: Abort a running devflow workflow
argument-hint: TASK_SLUG or TASK_ID
allowed-tools: ["read_file", "write_to_file", "replace_in_file", "send_message", "team_delete", "list_dir", "search_content", "execute_command"]
---

# /abort-devflow

## Usage
```
/abort-devflow {TASK_SLUG}
/abort-devflow {TASK_ID}
```

## Argument resolution

- First try to match by TASK_SLUG: `{artifacts_root}/{TASK_SLUG}/workflow-state.json`
- If that does not match, scan `{artifacts_root}/*/workflow-state.json` by TASK_ID, matching the `task_id` field
- If neither matches → output "No matching workflow found" and stop

## Main Agent actions (Team mode)

1. Send `send_message(type="shutdown_request", recipient=<member>)` to every live team member, one by one
2. Wait for all `shutdown_response(approve=true)` replies (after a 30s timeout, treat the member as exited)
3. `team_delete()`
4. Write the JSON: `summary.status = "aborted"` / `summary.aborted_at = <ISO8601>` / `summary.abort_reason = "Manually aborted by user"`
5. Keep `workflow-state.json` and the existing artifact directories for auditing

## Output

```
[abort] task_slug={task_slug} | stage={current_stage} | status=aborted | reason=Manually aborted by user
```

## Notes

- After aborting, `/resume-devflow` can continue the run (resuming from the abort point)
- Artifact files already produced and `workflow-state.json` are kept, not deleted, for auditing and recovery
- **Never** delete the artifacts directory or the JSON files
