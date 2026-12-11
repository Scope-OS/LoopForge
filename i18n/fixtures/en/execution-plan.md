# Execution plan

## Purpose

Admins can create up to 500 users in one request, and an invalid user rolls back the whole batch.

## Context and scope

Change `internal/users/service.go` and `internal/httpapi/users.go`; no schema changes.

## Tasks

### Task T1: Add the bulk create service method

- Status: `pending`
- Depends on: none
- Target file: `internal/users/service.go`
- Actions: add `CreateMany` that validates each user and inserts all of them in one transaction.
- Evidence of completion: a unit test shows an invalid user leaves the table unchanged.

## Validation and acceptance

Existing test layers: Go unit tests under `internal/`.

Run in `.`:

```bash
go test ./internal/users/...
```

Expected: all tests pass.

## Risks and recovery

The change is additive; revert the commit to roll back.
