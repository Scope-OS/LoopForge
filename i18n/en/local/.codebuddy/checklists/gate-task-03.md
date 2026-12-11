# TASK-03 gate: code implementation (developer self-check + leader peer review)

> ⚠️ **Merged into the CODE-REVIEW stage pre-checks** (code-reviewer Step 0).
> After TASK-03 completes there is no longer a separate leader gate review; the flow goes directly to code-reviewer.
> This file is kept for reference; the two hard gates, out-of-scope check + acceptance completion, have moved to `code-reviewer.md` Step 0 and `gate-code-review.md`.

## Hard gates (automatic checks)

- [ ] Artifact file exists: `{artifacts_dir}/03-code/change-report.md`
- [ ] YAML front matter is complete (task_id, stage, author, date, run_mode)
- [ ] **Out-of-scope check**: files actually changed ⊆ the union of all PT-XX `files_whitelist` in execution-plan.md (any out-of-scope file → send back immediately)
- [ ] **Acceptance completion**: every acceptance item of every PT has been verified and its result is PASS (the Acceptance verification results table in change-report.md has no FAIL entries) ⭐
- [ ] **API documentation artifact check** ⭐: whenever this requirement **adds, modifies or deletes** HTTP API endpoints (including route changes, request/response structure changes and endpoint behavior changes), `{artifacts_dir}/03-code/api-docs.md` must exist and not be empty (missing → send back immediately and ask the developer to run Step 6.5 to generate it)
- [ ] In workflow-state.json, `stages.TASK-03.artifact_path` points to change-report.md and `parallel_tasks_summary` has been written

## Soft gates (AI judgment)

- [ ] Every code change traces back to the technical design (no out-of-scope changes)
- [ ] Self-check completed (design comparison, functional correctness, coding conventions, security)
- [ ] Each sub-developer's partial report has been consolidated, and none wrote back workflow-state.json on its own
- [ ] No SQL injection risk (all SQL uses parameterized queries)
- [ ] No hard-coded credentials
