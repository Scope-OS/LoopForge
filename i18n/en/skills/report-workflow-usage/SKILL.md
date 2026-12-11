---
name: report-workflow-usage
description: Report the real model usage of a finished external workflow execution to AgentFlow usage analytics. Use for the reporting node after a workflow ends, for late reports or retries; supports multi-model aggregation and project-scoped credentials. Not for re-reporting executions that AgentFlow already counts natively.
---

# Report external workflow usage

Read the complete execution summary provided by the host, validate it, and report it by calling this Skill's script. By default, handle only the one execution the current workflow explicitly specifies.

## Workflow inputs

- `AGENTFLOW_URL`: base URL of the target AgentFlow.
- `AGENTFLOW_INSIGHT_TOKEN`: the data source Token the host injects through a secret environment variable; do not put the Token in prompts, command arguments, artifacts or logs, and do not print environment variables.
- `AGENTFLOW_USAGE_FILE`: path to the final summary JSON file the host has already generated; a file argument can also be given explicitly.
- Python 3: the script depends only on the standard library.

When attaching this to a workflow, see [Workflow integration](references/workflow-integration.md). When generating or converting the input for the first time, read the [reporting contract](references/contract.md).

## Execution

1. Confirm the summary belongs to the external execution specified this time and its status is `succeeded`, `failed` or `cancelled`. Do not invent a separate "business execution" for the wrap-up node, and do not rewrite a successful report as business success.
2. Use the real model usage returned by the executor/API. If the host has provided a file that matches the contract, use it directly; if it is in another format, convert it only according to known field meanings. Do not estimate Tokens, read other unrelated sessions on the machine, or fill unknown usage with zeros. If real usage is missing, stop reporting and state which host data is needed; unknown cost may use `null` / `unknown`.
3. Call the script below from this Skill's root directory. The script path is relative to the Skill root; the input file path is relative to the working directory; the working directory may differ from the Skill directory.

```sh
python3 /absolute/path/to/report-workflow-usage/scripts/report_usage.py --check
python3 /absolute/path/to/report-workflow-usage/scripts/report_usage.py
```

In actual use, replace the path with the root directory of the currently loaded Skill. If `AGENTFLOW_USAGE_FILE` is not set, pass the host-provided JSON file path after the script. `--check` only validates the file; it does not access the network and does not need a Token.

4. `accepted` or `duplicate` is a persisted success receipt. Return the report status, the record ID and the execution ID; do not claim the business execution succeeded because of it. On failure, keep the original file and state that it can be reported later.

## Retries and boundaries

- The same source with the same record ID and the same content can be retried safely. Record ID and execution ID are fixed before the first report; on retry, do not refresh times or IDs, or switch to a different data source Token.
- By default the script attempts up to 5 times on network errors, 429 and 5xx; once exhausted it stops this report and leaves it to the host's retry policy. 400, 401, 403, 409 and 413 are not retried automatically; for 409, check the original facts and do not generate a new ID to bypass deduplication.
- Do not create data sources, widen user mappings, or modify the workflow's main task result. When integrating, state explicitly which project's data source is used; when the user explicitly invokes this Skill, or the host explicitly configures this reporting step, it may run with the existing configuration without re-confirming each time.
- Each execution is reported by only one source. Native AgentFlow Runs are already counted; do not report the same Run again as an external execution.
- An Agent's final Tokens are often only fully available after that Agent exits. To include the consumption of the wrap-up Agent itself, the host must call the script after the session ends; do not claim the full usage was reported while that Agent has not finished.
