# Shared AI scheduled tasks and project subscriptions

A shared definition is an immutable published version; a project subscription is still an independent `ScheduleJob`. The prompt is not copied, and the publishing project's credentials, Bot and execution records are not inherited. Publishing a new version does not change existing subscriptions.

- `GET /api/shared-schedule-tasks`: lists the latest version of published tasks, as an array response; any user signed in to the platform can browse shared definitions.
- `GET /api/shared-schedule-tasks/{id}/versions`: returns the immutable definitions in descending version order; an unknown task returns 404.
- `POST /api/schedule-jobs/{id}/publish`: publishes a shared version from a standalone AI task. The caller must have write permission on the source project. The body is `name, description, prompt, parameters, changeNote, baseVersion`. The first publish uses baseVersion=0, later ones use the current latest version; a concurrent update returns 409. Trigger configurations and subscriptions cannot be published again.
- `PUT/POST /api/schedule-jobs`: a subscription fills in `skipDispatch=true, sharedTaskId, sharedTaskVersion, parameterValues, projectId`. The version must be specified explicitly. Parameters are validated on save; no copy of the prompt is stored. Name, schedule, model, enabled state and notifications still belong to this project. If schedule/model are omitted on first creation, the defaults of the selected published version are used.
- Upgrading uses the same save endpoint with an explicit change to `sharedTaskVersion`. Parameters are revalidated against the new version's definition; there is no implicit upgrade. A task that is already running keeps the version it started with; later runs use the saved version.
- Reading, saving, running and deleting a new subscription are checked against the target project's permissions; execution uses the target project Owner's credentials. A publisher cannot gain write permission on a subscribing project through a shared definition.

Parameter structure: `{name,label,type,required,default}`, where type is string/integer/number/boolean; all values are strings. Prompts use `{{params.days}}`. At most 20 parameters, with unique names; undefined, unknown, missing required, or wrongly typed parameters return 400. Defaults only apply to fields that were not submitted; an explicit empty value cannot bypass the required check. The prompt itself has no length limit, substitution is done in a single pass, and template expressions inside parameter values are kept as-is.

```json
{"name":"需求停滞巡检","prompt":"检查超过 {{params.days}} 天未更新的需求，汇总实际结果。","parameters":[{"name":"days","label":"停滞天数","type":"integer","required":true,"default":"3"}],"baseVersion":0,"changeNote":"首次发布"}
```

(Example values: name "Stalled requirement check", prompt "Check requirements not updated for more than {{params.days}} days and summarize the actual results.", label "Stalled days", changeNote "First release".)

Published versions store only the task definition and the recommended schedule. Deleting the source task does not affect published versions or subscriptions, and versions are not pruned by the retention window of the general definition history. The first version does not provide version deletion, automatic upgrades, or inheritance of the execution identity.
