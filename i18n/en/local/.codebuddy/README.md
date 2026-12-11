# DevFlow — Multi-agent development workflow

## Start command

```
/start-devflow {requirement description}
```

Resume after an interruption: `/resume-devflow {TASK_SLUG}`

---

## Command list

### 1. Workflow control

| Command | Purpose |
|------|------|
| `/start-devflow {requirement description}` | Start a complete workflow run (small/medium/large is determined automatically) |
| `/resume-devflow {TASK_SLUG}` | Resume from the breakpoint after an interruption; existing artifacts are not redone |
| `/status-devflow {TASK_SLUG\|TASK_ID}` | View current progress (read-only) |
| `/abort-devflow {TASK_SLUG\|TASK_ID}` | Abort the workflow gracefully, keeping existing artifacts |

### 2. Single-stage commands (advanced)

> Use these to rerun one stage's artifact, or when you only want one capability. Precondition: the upstream stage artifacts already exist.

| Command | Stage | Executing role |
|------|---------|---------|
| `/analyze-requirement {requirement description}` | TASK-01 requirement analysis | Main Agent (including brainstorming) |
| `/design-solution [TASK_SLUG]` | TASK-02 technical design | architect |
| `/develop-code [TASK_SLUG]` | TASK-03 coding | developer |
| `/review-code [TASK_SLUG]` | CODE-REVIEW review | code-reviewer |
| `/run-tests [TASK_SLUG]` | TASK-04 testing | test-engineer |
| `/distill-knowledge [TASK_SLUG]` | TASK-05 knowledge capture | knowledge-engineer |

### 3. Companion Git commands

| Command | Purpose |
|------|------|
| `/git-prepare {branch name} [base branch]` | Pull the latest code and switch to a new branch (use before starting devflow) |
| `/git-commit ["commit message"]` | Stage + Conventional Commits commit + push |

> ⚠️ Command format: there **must be one space** between the slash command and its arguments, otherwise it is not recognized.

---

## Medium and large requirements (≥ 3 files changed) → multi-agent mode

**Human interaction**: only the requirement clarification stage (brainstorming) talks with the user; the rest of the workflow runs automatically.

**Flow**: requirement clarification → technical design → coding → code review → testing → knowledge capture → final summary

**Artifact path**: `artifacts/{task_slug}/`

| Artifact | Path |
|------|------|
| Requirement analysis report | `01-requirement/requirement-report.md` |
| Technical design + execution plan | `02-design/tech-design.md` + `execution-plan.md` |
| Code change report + review report | `03-code/change-report.md` + `review-report.md` |
| Test report and new test cases | `04-e2e/` |
| Captured knowledge | `{artifacts_root}/knowledge/{task_slug}.md` |
| Final summary | `workflow-summary.md` |

---

## Small requirements (≤ 2 files changed) → single-agent mode

**Human interaction**: none; the whole flow runs automatically (requirement understanding → coding → self-check → knowledge capture).

**Artifact path**: `artifacts/{task_slug}/`

| Artifact | Path |
|------|------|
| Solo end-to-end artifacts | `01-solo/` |
| Captured knowledge | `{artifacts_root}/knowledge/{task_slug}.md` |
| Final summary | `workflow-summary.md` |

---

## Notes

1. **Command format**: there **must be one space** between `/start-devflow` and the requirement description, otherwise the command is not recognized.

2. **Noisy startup log**: when multi-agent mode starts, CodeBuddy prints a lot of initialization output (role spawns, team creation, etc.). Just skip it and scroll to the bottom; you don't need to pay attention to it.

3. **Slow code research**: the requirement analysis stage researches the codebase on its own. CodeBuddy IDE ships with a built-in Code Explorer Agent to help explore code, but that agent is slow. If it feels too slow, you can turn it off manually: IDE top-right Settings → Agent → User Agents, and disable Code Explorer.
