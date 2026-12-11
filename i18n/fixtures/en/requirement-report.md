# Requirement report

## Outcome and context

Teams need to import many users at once instead of creating them one by one through the admin page.

## Scope

Add a bulk user import endpoint `POST /api/users/bulk` that accepts up to 500 users per request.

## Out of scope

Importing users from CSV files in the browser.

## Decisions and rationale

Reuse the existing single-user validation so both paths enforce the same rules.

## Acceptance criteria

FIXTURE-ACCEPTANCE: if any user in the batch is invalid, the whole batch is rolled back and nothing is created.

## Assumptions and evidence

User creation lives in `internal/users/service.go`.

## Open questions

None.
