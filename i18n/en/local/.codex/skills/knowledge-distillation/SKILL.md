---
name: knowledge-distillation
description: General knowledge capture capability. Used to distill reusable experience, technical decisions, pitfalls and process improvements from the requirement, design, implementation, review and test artifacts of devflow or another delivery process.
---

# Knowledge Distillation

This skill provides a knowledge capture methodology. It only defines how to gather, filter, organize and output knowledge items;
the concrete input artifacts and output path are specified by the caller.

## DevFlow Override

When this skill is invoked by the Codex devflow TASK-05 `knowledge-engineer`:

- You must read `task_slug`, `artifacts_dir` and each stage's
  `artifact_path` from `workflow-state.json`.
- You must read the valid artifacts of TASK-01, TASK-02, TASK-03, CODE-REVIEW and TASK-04;
  if any required upstream stage is incomplete or its artifact is missing, TASK-05 should fail and write `last_error`.
- The output path is fixed as `{ARTIFACTS_ROOT}/knowledge/{task_slug}.md`, where
  `ARTIFACTS_ROOT` comes from `artifacts.root_dir` in
  `.codex/assets/devflow.defaults.yaml`.
- Append only; never delete, overwrite or rewrite existing knowledge entries.
- If a knowledge file for the same `task_slug` already exists, first deduplicate by heading and topic; merge similar entries as
  new sub-entries instead of creating synonymous sections again.
- When done, `knowledge-engineer` updates `workflow-state.json`:
  `stages.TASK-05.status = "completed"`, `artifact_path` pointing to the global knowledge file,
  `last_event = "TASK-05_completed"`, `next_target = "leader"`.

## When To Use

- After a requirement or project is delivered, to distill reusable experience.
- After solving a hard technical problem, to record key decisions and pitfalls.
- After reworking code, to capture reusable rework patterns.
- In process retrospectives, to record points where devflow can improve later.

## Step 1: Collect Inputs

Prefer extracting information from structured artifacts:

| Source | What to look for |
|------|----------|
| Requirement analysis | Key constraints, ambiguities clarified, what is in/out of scope |
| Technical design | Architecture decisions, trade-off rationale, risk control |
| Execution plan | Task split, file boundaries, parallel collaboration constraints |
| Code implementation | Reusable rework patterns, key implementation points, actual change boundaries |
| Code review | P0/P1 issues, gate lessons, quality rules |
| Test report | Effective test methods, grounds for deciding no tests were needed, environment limits |

## Step 2: Filter And Distill

Every knowledge item must meet:

| Standard | Requirement | Counter-example |
|------|------|------|
| Reusable | Can be referenced directly in similar future scenarios | This task was created on some day at some time |
| Specific | Includes modules, files, functions, configuration items or process steps | Watch out for something somewhere |
| Conclusion-first | States the recommended practice and the reason | Retells the whole discussion |
| Concise | 1-3 sentences per item | Large blocks copied from the original reports |

Better to write less than to pad with low-value entries.

## Step 3: Categorize

Use the following categories as needed; categories with nothing of value can be omitted:

- Business knowledge: business rules, module responsibilities, data flow.
- Technical decisions: architecture choices, trade-offs and their reasons.
- Rework patterns: reusable ways of reworking code or documents.
- Pitfalls: error-prone points, implicit constraints, environment problems.
- Process improvements: suggestions for improving devflow, review, testing or collaboration processes.

## Output Template

```markdown
---
task_id: {task_id}
stage: TASK-05
author: Knowledge engineer
date: {YYYY-MM-DD}
run_mode: {auto/manual}
---

## {YYYY-MM-DD} | {task_slug} | {title}

### Technical decisions
- ...

### Rework patterns
- ...

### Pitfalls
- ...

### Process improvements
- ...
```

If this delivery produced no new reusable knowledge, still append a brief record stating the grounds for "no new knowledge items",
so that TASK-05 does not look as if it was skipped.

## Write Rules

1. Append, never overwrite: never delete or rewrite existing entries.
2. Idempotent and safe: when the same task is captured again, check existing sections first to avoid duplicates.
3. Traceable: keep the YAML front matter or the date and task slug in the appended section.
4. Stay within your authority: do not modify the artifacts of the requirement, design, code, review, test or other stages.

## Quality Check

Check before finishing:

- Is every knowledge item reusable, specific, conclusion-first and concise?
- Were any key decision rationales or clear pitfalls missed?
- Is there enough context for someone unfamiliar with this task to understand it?
- Were large blocks copied from the original artifacts avoided?
- Was only the knowledge file specified by the caller written?
