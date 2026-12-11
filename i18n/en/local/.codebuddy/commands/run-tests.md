---
description: Run the test stage on its own (spawn test-engineer to add and run the tests the changes need)
argument-hint: [TASK_SLUG]
allowed-tools: ["task", "read_file", "write_to_file", "execute_command", "codebase_search", "search_content"]
---

# /run-tests

## Usage
```
/run-tests [TASK_SLUG]
```

Runs only the test stage (TASK-04), without starting the full devflow workflow. test-engineer chooses unit, integration/API or E2E tests based on the actual changes and the project's existing test setup.

Use it when:
- Code review is done and you only want to add and run the necessary tests
- You want to rerun test generation and validation

## Preconditions

- `workflow-state.json` exists and `CODE-REVIEW` is completed (PASSED)
- `03-code/change-report.md` exists

## Main Agent actions

### Step 1: Check the environment

1. Read `workflow-state.json` → check the preconditions
2. No TASK_SLUG passed → read it from the JSON

### Step 2: spawn test-engineer

```
Task(subagent_name="test-engineer", mode="bypassPermissions",
     prompt="Run TASK-04: based on the actual changes and the project's existing test setup, add, run and report the necessary tests. workflow_state_path={path}")
```

### Step 3: Wait for completion

When test-engineer finishes it produces:
- `{artifacts_dir}/04-e2e/test-report.md`
- `{artifacts_dir}/04-e2e/added-cases.md`

### Completion message

Output: The test stage is complete; run `/distill-knowledge` to move on to the knowledge capture stage.
