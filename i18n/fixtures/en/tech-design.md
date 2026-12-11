# Technical design

## Context

Users are created one at a time by `UserService.Create` in `internal/users/service.go`.

## Evidence and constraints

The database supports transactions; requests are limited to 1 MB.

## Approach

FIXTURE-APPROACH: wrap the batch in one database transaction and call the existing validation for each user.

## Impact

`internal/users/service.go`, `internal/httpapi/users.go` and their tests.

## Risks

Large batches hold the transaction open longer; the 500-user cap bounds this.

## Rollback

Revert the commit; the endpoint is new, so no data migration is involved.

## Validation strategy

Unit tests for the service and an HTTP test for the endpoint.
