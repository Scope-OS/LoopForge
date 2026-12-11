# Gate: CODE-REVIEW (code review gate)

> The code-reviewer performs the review in the CODE-REVIEW stage + the leader peer-reviews the quality of the review report.

## Must pass (any failure → FAILED)

### Mandatory pre-checks (formerly gate-task-03, merged here) ⭐
- [ ] **Out-of-scope check**: files actually changed ⊆ the union of all PTs' `files_whitelist` in execution-plan.md (any out-of-scope file → FAILED immediately)
- [ ] **Acceptance completion**: every acceptance item of every PT has been verified and its result is PASS (the Acceptance verification results table in change-report.md has no FAIL entries)
- [ ] **API documentation artifact check** ⭐: whenever this requirement **adds, modifies or deletes** HTTP API endpoints (including route changes, request/response structure changes and endpoint behavior changes), `{artifacts_dir}/03-code/api-docs.md` must exist and not be empty; if it is missing → FAILED immediately and the developer is asked to generate it

### Code quality review
- [ ] **Security**: no SQL injection risk (all SQL uses parameterized queries)
- [ ] **Security**: no hard-coded credentials (passwords, keys, tokens, etc.)
- [ ] **Security**: user input is validated and sanitized
- [ ] **Security**: sensitive operations have access control
- [ ] **Performance**: no obvious N+1 query problems
- [ ] **Performance**: large-data queries use pagination or streaming
- [ ] **Performance**: new/modified SQL queries are backed by reasonable indexes
- [ ] **Conventions**: code changes match the design in tech-design.md
- [ ] **Conventions**: no unhandled errors/exceptions (panics, uncaught exceptions, etc.)
- [ ] **Conventions**: key business logic is logged

## Recommended checks (not mandatory, but encouraged)

- [ ] Reasonable function/method length (no more than 80 lines per function)
- [ ] Clear, self-explanatory naming
- [ ] Necessary comments (complex logic, business rules, explanations of hacks)
- [ ] No redundant code (dead code, commented-out code blocks)
- [ ] Reasonable transaction control (no long transactions, rollback handled)
- [ ] Concurrency safety (shared resources protected by locks or using lock-free structures)

## Verdict criteria

| Result | Condition |
|------|------|
| **PASSED** | Every "Must pass" item is checked and there are no critical issues |
| **FAILED** | Any "Must pass" item is unchecked, or a critical security/performance issue was found |
