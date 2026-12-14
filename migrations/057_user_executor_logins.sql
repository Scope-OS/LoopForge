CREATE TABLE IF NOT EXISTS user_executor_logins (
  user_id BIGINT NOT NULL,
  provider VARCHAR(32) NOT NULL,
  sealed_payload TEXT NOT NULL,
  account_label VARCHAR(255) NOT NULL DEFAULT '',
  auth_source VARCHAR(32) NOT NULL,
  active_mode VARCHAR(16) NOT NULL DEFAULT 'subscription',
  expires_at DATETIME NULL,
  last_refreshed_at DATETIME NULL,
  version BIGINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, provider)
);
