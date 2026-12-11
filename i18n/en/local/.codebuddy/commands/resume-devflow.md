---
description: Resume an interrupted devflow workflow
argument-hint: TASK_SLUG (e.g. fix-login_20260513_1204)
allowed-tools: ["use_skill", "task", "team_create", "send_message", "read_file", "write_to_file", "search_content", "list_dir", "execute_command"]
---

# /resume-devflow

## Usage
```
/resume-devflow {TASK_SLUG}
/resume-devflow {TASK_ID}
```

## Argument resolution

- First try to match by TASK_SLUG: `{artifacts_root}/{TASK_SLUG}/workflow-state.json`
- If that does not match, scan `{artifacts_root}/*/workflow-state.json` by TASK_ID, matching the `task_id` field
- If neither matches → output "No matching workflow found" and stop

## Main Agent actions

1. **Parse** TASK_SLUG or TASK_ID (required; stop if empty)
2. **Locate the state file**: locate `workflow-state.json` using the argument resolution rules above (stop if it does not exist)
3. **Read the state**: size_class / current_stage / next_target / last_event
4. **Rebuild the Team**: `team_create(team_name="multi-agents-devflow-${TASK_SLUG}")` → pre-spawn according to `size_class` in the JSON (small → only `solo-developer`; medium/large → the 6 roles, excluding `solo-developer`), all on standby
5. **Dispatch the resumed run**: compute the next target from the Routing Table + current_stage, and wake it with `send_message(recipient=<target>)`
6. **Enter the scheduling loop**: same as `/start-devflow`

Team member resume contract: read the JSON first → if the artifact already exists and passes self-check → send the completion event directly; otherwise continue from the breakpoint.
**Never** delete existing artifacts / reset the JSON / regenerate TASK_SLUG.
