---
description: Run knowledge capture on its own (spawn knowledge-engineer to run TASK-05)
argument-hint: [TASK_SLUG]
allowed-tools: ["task", "use_skill", "read_file", "write_to_file", "execute_command", "codebase_search", "search_content"]
---

# /distill-knowledge

## Usage
```
/distill-knowledge [TASK_SLUG]
```

Runs only the knowledge capture stage (TASK-05), without starting the full devflow workflow. Use it when:
- Testing is done and you only want to capture knowledge
- You want to add knowledge distillation to the artifacts of an existing run

## Preconditions

- `workflow-state.json` exists and TASK-02 ~ TASK-04 + CODE-REVIEW are completed
- The artifact files of each stage exist

## Main Agent actions

### Step 1: Check the environment

1. Read `workflow-state.json` → check the preconditions
2. No TASK_SLUG passed → read it from the JSON

### Step 2: spawn knowledge-engineer

```
Task(subagent_name="knowledge-engineer", mode="bypassPermissions",
     prompt="Run the TASK-05 knowledge capture. workflow_state_path={path}")
```

### Step 3: Wait for completion

When knowledge-engineer finishes it produces:
- `{ARTIFACTS_ROOT}/knowledge/{task_slug}.md` (the global knowledge file)

### Completion message

Output: Knowledge capture is complete. All stages have finished; use `/status-devflow` to view the workflow status.
