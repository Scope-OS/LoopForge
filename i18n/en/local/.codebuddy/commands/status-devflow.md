---
description: Show the current progress of a devflow workflow
argument-hint: TASK_SLUG or TASK_ID
allowed-tools: ["read_file", "list_dir", "search_content"]
---

# /status-devflow

## Usage
```
/status-devflow {TASK_SLUG}
/status-devflow {TASK_ID}
```

## Argument resolution

- First try to match by TASK_SLUG: `{artifacts_root}/{TASK_SLUG}/workflow-state.json`
- If that does not match, scan `{artifacts_root}/*/workflow-state.json` by TASK_ID, matching the `task_id` field
- If neither matches → output "No matching workflow found" and stop

## Main Agent actions

1. **Parse arguments**: extract TASK_SLUG or TASK_ID (required; stop if empty)
2. **Locate the state file**: locate `workflow-state.json` using the argument resolution rules above
3. **Read the JSON**: extract the key fields
4. **Output a one-line progress summary**:

```
task_slug: {task_slug} | stage: {current_stage} | status: {status} | retry: {retry_count} | last_error: {last_error || "none"}
```

5. If any stages are completed, append a short table of each stage's status:

```
| Stage | Status | Artifact path |
|------|------|---------|
| TASK-02 | completed | {artifact_path} |
| ... | ... | ... |
```

## Notes

- This command is read-only and modifies no files
- It does not trigger the scheduling loop
