<!-- devflow-template: execution-plan@1.1 -->
# Execution plan

> Keep the plan compact. Record only the goals, tasks, validation and risks needed for execution; actual changes and deviations go in the change report — do not maintain a process log here.

## Purpose

{{describe what capability the user ultimately gets, and how to observe that it works}}

## Context and scope

{{describe the current implementation, key modules, repo-relative paths, constraints and non-goals}}

## Tasks

<!-- You must use the Markdown task blocks below; do not change them to YAML/JSON, parallel_tasks or a free-form table. -->

### Task T1: {{action-oriented task name}}

- Status: `pending`
- Depends on: {{none, or task IDs}}
- Target file: `{{repo-relative path}}`
- Actions: {{describe where to change, the behavior and any required interfaces}}
- Completion evidence: {{describe the observable result once this task is done}}

<!-- Copy whole task blocks as needed. Headings must start with "### Task"; every block must keep "Status" and "Target file". -->

## Validation and acceptance

Existing test capabilities: {{list the test levels, config/directories and commands that already exist in the repo; state explicitly whether integration, contract or E2E tests exist}}

Coverage mapping: {{map acceptance criteria and high-risk behavior to suitable test levels the project already has; if E2E exists and this change touches its user journeys, adding or updating E2E tests is required}}

Run in `{{working directory}}`:

```bash
{{project-native validation commands}}
```

<!-- The bash code block may use # comments; it must contain at least one actually executable command. -->

Expected observations: {{specific output, behavior, response or pass condition}}

## Risks and recovery

{{describe high-risk steps, retryability, failure recovery and rollback method}}
