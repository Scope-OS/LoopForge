---
description: Run requirement analysis on its own (without starting the full devflow workflow)
argument-hint: [requirement title] | requirement description
allowed-tools: ["use_skill", "read_file", "write_to_file", "search_content", "list_dir", "execute_command", "ask_followup_question", "codebase_search"]
---

# /analyze-requirement

## Usage
```
/analyze-requirement {requirement description}
```

Runs only the requirement analysis stage (TASK-01), without starting the full devflow workflow. Use it when you:
- Only want requirement analysis and clarification, without moving on to design yet
- Want to generate requirement-report.md in advance for later use

## Main Agent actions

### Step 1: Prepare the environment

1. **Parse arguments**: extract title + requirement (required)
2. **Read configuration**: `assets/devflow.defaults.yaml`
3. **Confirm workflow-state.json exists**:
   - Exists → read task_slug / artifacts_dir
   - Does not exist → tell the user to run `/start-devflow` first to initialize (or run the Phase 0 initialization automatically)

### Step 2: Autonomous AI requirement analysis

The Main Agent completes this on its own (no interaction with the user):
1. Read the project structure, the code of the relevant modules and the existing interface definitions
2. Identify the modules, services, database tables and upstream/downstream dependencies the requirement involves
3. Sort out technical constraints, compatibility requirements and architectural limits
4. Keep the analysis results in context for now

### Step 3: Requirement clarification — brainstorming

The Main Agent calls `use_skill("brainstorming")`, injecting devflow context overrides:
- Write the artifact to `{artifacts_dir}/01-requirement/requirement-report.md`
- Skip calling writing-plans
- The artifact contains: the AI requirement analysis results + the clarification Q&A + the converged conclusions

### Step 4: Save the artifact

1. Save `requirement-report.md` (with YAML front matter)
2. Update `workflow-state.json`:
   - `stages.TASK-01.status = "completed"`
   - `last_event = "TASK-01_completed"`
   - Append to `decisions[]` a record with `kind="requirement_analysis_completed"`

### Completion message

Output: Requirement analysis is complete; run `/design-solution` to move on to the design stage.
