---
description: Run the design stage on its own (spawn architect to run TASK-02)
argument-hint: [TASK_SLUG]
allowed-tools: ["task", "read_file", "write_to_file", "execute_command", "codebase_search", "search_content"]
---

# /design-solution

## Usage
```
/design-solution [TASK_SLUG]
```

Runs only the design stage (TASK-02), without starting the full devflow workflow. Use it when:
- Requirement analysis is done and you only want the technical design
- You want to regenerate tech-design.md + execution-plan.md

## Preconditions

- `workflow-state.json` exists and `TASK-01` is completed (or `01-requirement/requirement-report.md` exists)
- `size_class ∈ {medium, large}` (small takes the solo path)

## Main Agent actions

### Step 1: Check the environment

1. Read `workflow-state.json` → check the preconditions
2. No TASK_SLUG passed → read it from the JSON

### Step 2: spawn architect

```
Task(subagent_name="architect", mode="bypassPermissions",
     prompt="Run the TASK-02 technical design. workflow_state_path={path}")
```

### Step 3: Wait for completion

When architect finishes it produces:
- `{artifacts_dir}/02-design/tech-design.md`
- `{artifacts_dir}/02-design/execution-plan.md`

### Completion message

Output: Design is complete; run `/develop-code` to move on to the development stage.
