---
description: Run code review on its own (spawn code-reviewer to run CODE-REVIEW)
argument-hint: [TASK_SLUG]
allowed-tools: ["task", "read_file", "write_to_file", "execute_command", "codebase_search", "search_content"]
---

# /review-code

## Usage
```
/review-code [TASK_SLUG]
```

Runs only the code review stage (CODE-REVIEW), without starting the full devflow workflow. Use it when:
- Code development is done and you only want the code review
- You want an independent review of existing code changes

## Preconditions

- `workflow-state.json` exists and `TASK-03` is completed
- `03-code/change-report.md` exists

## Main Agent actions

### Step 1: Check the environment

1. Read `workflow-state.json` → check the preconditions
2. No TASK_SLUG passed → read it from the JSON

### Step 2: spawn code-reviewer

```
Task(subagent_name="code-reviewer", mode="bypassPermissions",
     prompt="Run the CODE-REVIEW code review. workflow_state_path={path}")
```

### Step 3: Wait for completion

When code-reviewer finishes it produces:
- `{artifacts_dir}/03-code/review-report.md`
- Review verdict: PASSED / FAILED

### Completion message

- PASSED → output: Code review passed; run `/run-tests` to move on to the test stage.
- FAILED → output: Code review found issues (P0: X, P1: Y); fix them and run `/review-code` again.
