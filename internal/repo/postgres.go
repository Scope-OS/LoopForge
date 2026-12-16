package repo

import (
	"errors"
	"fmt"
	"strings"
	"sync"

	mysqldriver "github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"gorm.io/gorm/migrator"
	"gorm.io/gorm/schema"
)

// IsPostgresDSN reports whether dsn targets PostgreSQL rather than MySQL.
func IsPostgresDSN(dsn string) bool {
	trimmed := strings.TrimSpace(dsn)
	lower := strings.ToLower(trimmed)
	if strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://") {
		return true
	}
	return strings.Contains(lower, "host=") && strings.Contains(lower, "dbname=") && !strings.Contains(lower, "tcp(")
}

// ParseDatabaseCacheKey returns a stable cache key identifying the target
// database instance for both PostgreSQL and MySQL DSNs.
func ParseDatabaseCacheKey(dsn string) (string, error) {
	dsn = strings.TrimSpace(dsn)
	if IsPostgresDSN(dsn) {
		cfg, err := pgx.ParseConfig(dsn)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("postgres\x00%s:%d\x00%s", cfg.Host, cfg.Port, cfg.Database), nil
	}
	cfg, err := mysqldriver.ParseDSN(dsn)
	if err != nil {
		return "", err
	}
	return cfg.Net + "\x00" + cfg.Addr + "\x00" + cfg.DBName, nil
}

// pgDialector wraps gorm's PostgreSQL dialector so existing MySQL column
// type tags (json, mediumtext, longtext, mediumblob, longblob) map cleanly to
// native PostgreSQL types (jsonb, text, bytea) during incremental migration.
type pgDialector struct {
	*postgres.Dialector
}

func newPGDialector(dsn string) gorm.Dialector {
	base, _ := postgres.Open(dsn).(*postgres.Dialector)
	return &pgDialector{Dialector: base}
}

func (d *pgDialector) Migrator(db *gorm.DB) gorm.Migrator {
	return postgres.Migrator{
		Migrator: migrator.Migrator{
			Config: migrator.Config{
				DB:                          db,
				Dialector:                   d,
				CreateIndexAfterCreateTable: true,
			},
		},
	}
}

func (d *pgDialector) DataTypeOf(field *schema.Field) string {
	switch strings.ToLower(strings.TrimSpace(string(field.DataType))) {
	case "mediumblob", "longblob", "blob":
		return "bytea"
	case "mediumtext", "longtext":
		return "text"
	case "json":
		return "jsonb"
	default:
		return d.Dialector.DataTypeOf(field)
	}
}

func isPGDeadlock(err error) bool {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code == "40P01" || pgErr.Code == "40001"
	}
	return false
}

func isPGLockTimeout(err error) bool {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code == "55P03"
	}
	return false
}

// IsLockWaitTimeout reports whether err is a MySQL lock wait timeout (1205) or
// PostgreSQL lock_not_available (55P03).
func IsLockWaitTimeout(err error) bool {
	if isPGLockTimeout(err) {
		return true
	}
	var sqlErr *mysqldriver.MySQLError
	return errors.As(err, &sqlErr) && sqlErr.Number == 1205
}

var (
	pkCacheOnce sync.Once
	pkCache     map[string][]clause.Column
)

func pkColumnsForTable(db *gorm.DB, table string) []clause.Column {
	pkCacheOnce.Do(func() {
		pkCache = make(map[string][]clause.Column)
		for _, model := range allModels() {
			stmt := &gorm.Statement{DB: db}
			if err := stmt.Parse(model); err != nil || stmt.Schema == nil {
				continue
			}
			cols := make([]clause.Column, 0, len(stmt.Schema.PrimaryFields))
			for _, f := range stmt.Schema.PrimaryFields {
				if f.DBName != "" {
					cols = append(cols, clause.Column{Name: f.DBName})
				}
			}
			if len(cols) > 0 {
				pkCache[stmt.Schema.Table] = cols
			}
		}
	})
	if cols := pkCache[table]; len(cols) > 0 {
		return cols
	}
	return []clause.Column{{Name: "id"}}
}

// ensurePostgresGeneratedColumns adds the stored generated columns and indexes
// on run_telemetry and run_logs that MySQL installations receive from
// migrations/001_run_obs_generated_columns.sql.
func ensurePostgresGeneratedColumns(db *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE run_telemetry ADD COLUMN IF NOT EXISTS adapter VARCHAR(255) GENERATED ALWAYS AS (COALESCE(NULLIF(payload->'source'->>'adapter', ''), 'unknown')) STORED`,
		`CREATE INDEX IF NOT EXISTS idx_run_telemetry_run_adapter ON run_telemetry (run_id, adapter)`,
		`ALTER TABLE run_logs ADD COLUMN IF NOT EXISTS level VARCHAR(32) GENERATED ALWAYS AS (COALESCE(NULLIF(payload->>'level', ''), 'info')) STORED`,
		`CREATE INDEX IF NOT EXISTS idx_run_logs_run_level ON run_logs (run_id, level)`,
	}
	for _, stmt := range stmts {
		if err := db.Exec(stmt).Error; err != nil {
			return fmt.Errorf("postgres generated columns: %w", err)
		}
	}
	return nil
}

// pgJSONTextPath builds a PostgreSQL jsonb text-extraction expression for a
// compile-time constant dot-separated path (e.g. "projectId" or "a.b").
func pgJSONTextPath(col, dotPath string) string {
	trimmed := strings.TrimPrefix(dotPath, "$.")
	parts := strings.Split(trimmed, ".")
	if len(parts) == 1 {
		return col + "->>'" + parts[0] + "'"
	}
	return col + "#>>'{" + strings.Join(parts, ",") + "}'"
}

// pgJSONPath builds a PostgreSQL jsonb extraction expression preserving JSON type.
func pgJSONPath(col, dotPath string) string {
	trimmed := strings.TrimPrefix(dotPath, "$.")
	parts := strings.Split(trimmed, ".")
	if len(parts) == 1 {
		return col + "->'" + parts[0] + "'"
	}
	return col + "#>'{" + strings.Join(parts, ",") + "}'"
}
