package runtime

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"agentflow/internal/domain"
)

type platformLoginStoreContextKey struct{}
type platformLoginStoreContextValue struct {
	store  PlatformLoginStore
	userID int64
}

// WithPlatformLoginStore attaches a user's encrypted platform login store to ctx
// for platform-hosted conversation and sandbox executions.
func WithPlatformLoginStore(ctx context.Context, store PlatformLoginStore, userID int64) context.Context {
	if store == nil || userID <= 0 {
		return ctx
	}
	return context.WithValue(ctx, platformLoginStoreContextKey{}, platformLoginStoreContextValue{
		store:  store,
		userID: userID,
	})
}

// PlatformLoginStoreFrom extracts the platform login store and user ID from ctx.
func PlatformLoginStoreFrom(ctx context.Context) (PlatformLoginStore, int64, bool) {
	if ctx == nil {
		return nil, 0, false
	}
	val, ok := ctx.Value(platformLoginStoreContextKey{}).(platformLoginStoreContextValue)
	if !ok || val.store == nil || val.userID <= 0 {
		return nil, 0, false
	}
	return val.store, val.userID, true
}

var ErrLoginVersionConflict = errors.New("login version conflict")

// PlatformLoginStore persists encrypted user executor logins for platform execution.
type PlatformLoginStore interface {
	LoadExecutorLogin(ctx context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error)
	CASExecutorLogin(ctx context.Context, userID int64, provider string, version int64, raw []byte, expiry *time.Time) (domain.ExecutorLoginRecord, error)
}

// LoginStore abstracts host-file or DB-backed subscription credentials for runnerLoginManager.
type LoginStore interface {
	Provider() string
	Key() string
	Read(ctx context.Context) (runnerLoginSnapshot, int64, error)
	CompareAndSwap(ctx context.Context, expectedVersion int64, updated []byte, expiry *time.Time) (runnerLoginSnapshot, int64, error)
}

type DBLoginStore struct {
	store    PlatformLoginStore
	userID   int64
	provider string
	mu       sync.Mutex
}

func NewDBLoginStore(store PlatformLoginStore, userID int64, provider string) *DBLoginStore {
	return &DBLoginStore{store: store, userID: userID, provider: provider}
}

func (s *DBLoginStore) Provider() string { return s.provider }

func (s *DBLoginStore) Key() string {
	return fmt.Sprintf("db:%d:%s", s.userID, s.provider)
}

func (s *DBLoginStore) Read(ctx context.Context) (runnerLoginSnapshot, int64, error) {
	rec, err := s.store.LoadExecutorLogin(ctx, s.userID, s.provider)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	return snapshotFromExecutorRecord(s.provider, rec)
}

func (s *DBLoginStore) CompareAndSwap(ctx context.Context, expectedVersion int64, updated []byte, expiry *time.Time) (runnerLoginSnapshot, int64, error) {
	rec, err := s.store.CASExecutorLogin(ctx, s.userID, s.provider, expectedVersion, updated, expiry)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	return snapshotFromExecutorRecord(s.provider, rec)
}

func snapshotFromExecutorRecord(provider string, rec domain.ExecutorLoginRecord) (runnerLoginSnapshot, int64, error) {
	if provider == AgentCLIAntigravity {
		parsed, err := parseAntigravityLogin(rec.RawPayload)
		if err != nil {
			return runnerLoginSnapshot{}, 0, err
		}
		return runnerLoginSnapshot{
			raw:      append([]byte(nil), rec.RawPayload...),
			identity: parsed.Email,
			access:   parsed.Token.Access,
			refresh:  parsed.Token.Refresh,
		}, rec.Version, nil
	}
	if rec.AuthSource == domain.ExecutorAuthSourceSetupToken {
		return runnerLoginSnapshot{
			raw:    append([]byte(nil), rec.RawPayload...),
			access: string(rec.RawPayload),
		}, rec.Version, nil
	}
	snap, err := parseRunnerOAuth(provider, rec.RawPayload)
	if err != nil {
		return runnerLoginSnapshot{}, 0, err
	}
	snap.identity = rec.AccountLabel
	return snap, rec.Version, nil
}
