<!-- devflow-template: test-report@1.1 -->
# Test report

## Scope

{{describe the requirements, modules and risks covered}}

## Test capabilities

{{list the test levels the repo actually has, with evidence paths/config/commands; if E2E exists, state its coverage boundary; if not, do not force a new framework in for the sake of the process}}

## Coverage matrix

{{record each row as "acceptance criterion or risk | suitable existing test level | test case or command | result"; if the project already has E2E and this change's behavior falls within its coverage boundary, include the corresponding E2E test cases}}

## Commands

{{record the full commands actually run and their working directory}}

## Results

{{separate passed, failed and blocked, with key evidence}}

## Not run and remaining risks

{{describe tests not run, why and the impact; write "None" if there are none}}
