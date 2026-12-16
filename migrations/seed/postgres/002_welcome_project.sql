-- Explicit welcome project for PostgreSQL installations. It does not require
-- an existing account: when `admin` exists it owns the project, otherwise the
-- project is ownerless and managed by platform administrators.
BEGIN;

WITH admin_user AS (
  SELECT id FROM users WHERE login_name = 'admin' LIMIT 1
)
INSERT INTO projects (id, project_key, name, owner_user_id, payload, created_at, updated_at)
SELECT
  'welcome',
  'LOOP',
  'LoopForge 体验项目',
  (SELECT id FROM admin_user),
  jsonb_set(
    jsonb_set(
      '{"id": "welcome", "key": "LOOP", "name": "LoopForge 体验项目", "description": "从创建需求、选择 LOOP 到查看运行与审批，体验完整交付流程。", "color": "#3867f4", "workflowId": "welcome-workflow", "clarification": {"enabled": false}, "createdAt": "2026-10-15T00:00:00Z", "updatedAt": "2026-10-15T00:00:00Z"}'::jsonb,
      '{ownerId}',
      to_jsonb(COALESCE((SELECT id FROM admin_user), 0)),
      true
    ),
    '{members}',
    CASE
      WHEN (SELECT id FROM admin_user) IS NULL THEN '[]'::jsonb
      ELSE jsonb_build_array(jsonb_build_object('userId', (SELECT id FROM admin_user), 'role', 'maintainer'))
    END,
    true
  ),
  NOW() AT TIME ZONE 'UTC',
  NOW() AT TIME ZONE 'UTC'
ON CONFLICT DO NOTHING;

INSERT INTO project_members (project_id, user_id, role, created_at)
SELECT 'welcome', id, 'maintainer', NOW() AT TIME ZONE 'UTC'
FROM users
WHERE login_name = 'admin'
LIMIT 1
ON CONFLICT DO NOTHING;

COMMIT;
