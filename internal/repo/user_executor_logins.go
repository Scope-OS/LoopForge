package repo

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrExecutorLoginVersionConflict = errors.New("executor login version conflict")

type userExecutorLoginRow struct {
	UserID          int64      `gorm:"column:user_id;primaryKey"`
	Provider        string     `gorm:"column:provider;type:varchar(32);primaryKey"`
	SealedPayload   string     `gorm:"column:sealed_payload;type:text;not null"`
	AccountLabel    string     `gorm:"column:account_label;type:varchar(255);not null;default:''"`
	AuthSource      string     `gorm:"column:auth_source;type:varchar(32);not null"`
	ActiveMode      string     `gorm:"column:active_mode;type:varchar(16);not null;default:'subscription'"`
	ExpiresAt       *time.Time `gorm:"column:expires_at"`
	LastRefreshedAt *time.Time `gorm:"column:last_refreshed_at"`
	Version         int64      `gorm:"column:version;not null;default:1"`
	CreatedAt       time.Time  `gorm:"column:created_at;not null"`
	UpdatedAt       time.Time  `gorm:"column:updated_at;not null"`
}

func (userExecutorLoginRow) TableName() string { return "user_executor_logins" }

// CredentialKeyring returns the keyring installed on UsersRepo.
func (r *UsersRepo) CredentialKeyring() *credcrypt.Keyring {
	return r.credentialKeyring()
}

func executorLoginAAD(userID int64, provider string) string {
	return fmt.Sprintf("user_executor_login:%d:%s", userID, provider)
}

func (r userExecutorLoginRow) summary() domain.ExecutorLoginSummary {
	mode := r.ActiveMode
	if mode != domain.ExecutorLoginModeAPIKey {
		mode = domain.ExecutorLoginModeSubscription
	}
	return domain.ExecutorLoginSummary{
		Connected:    true,
		AccountLabel: r.AccountLabel,
		AuthSource:   r.AuthSource,
		ActiveMode:   mode,
		ExpiresAt:    r.ExpiresAt,
	}
}

func (r *UsersRepo) executorLoginsForUser(userID int64) map[string]domain.ExecutorLoginSummary {
	if r == nil || r.DB == nil || userID <= 0 {
		return nil
	}
	var rows []userExecutorLoginRow
	if err := r.DB.Where("user_id = ?", userID).Find(&rows).Error; err != nil || len(rows) == 0 {
		return nil
	}
	out := make(map[string]domain.ExecutorLoginSummary, len(rows))
	for _, row := range rows {
		if domain.IsExecutorSubscriptionProvider(row.Provider) {
			out[row.Provider] = row.summary()
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func (r *UsersRepo) executorLoginsByUser() map[int64]map[string]domain.ExecutorLoginSummary {
	if r == nil || r.DB == nil {
		return nil
	}
	var rows []userExecutorLoginRow
	if err := r.DB.Find(&rows).Error; err != nil || len(rows) == 0 {
		return nil
	}
	out := make(map[int64]map[string]domain.ExecutorLoginSummary)
	for _, row := range rows {
		if !domain.IsExecutorSubscriptionProvider(row.Provider) {
			continue
		}
		if out[row.UserID] == nil {
			out[row.UserID] = make(map[string]domain.ExecutorLoginSummary)
		}
		out[row.UserID][row.Provider] = row.summary()
	}
	return out
}

func (r *UsersRepo) UpsertExecutorLogin(_ context.Context, userID int64, provider, authSource, accountLabel string, expiresAt *time.Time, rawPayload []byte) (domain.ExecutorLoginSummary, error) {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return domain.ExecutorLoginSummary{}, fmt.Errorf("unsupported executor login provider %q", provider)
	}
	kr := r.CredentialKeyring()
	if kr == nil || kr.CurrentKID() == "" {
		return domain.ExecutorLoginSummary{}, credcrypt.ErrKeyMissing
	}
	sealed, err := kr.Seal(rawPayload, executorLoginAAD(userID, provider))
	if err != nil {
		return domain.ExecutorLoginSummary{}, err
	}
	now := time.Now().UTC()
	var out domain.ExecutorLoginSummary
	err = r.DB.Transaction(func(tx *gorm.DB) error {
		var existing userExecutorLoginRow
		findErr := r.locking(tx).Where("user_id = ? AND provider = ?", userID, provider).Take(&existing).Error
		if findErr != nil && !errors.Is(findErr, gorm.ErrRecordNotFound) {
			return findErr
		}
		row := userExecutorLoginRow{
			UserID:        userID,
			Provider:      provider,
			SealedPayload: sealed,
			AccountLabel:  strings.TrimSpace(accountLabel),
			AuthSource:    authSource,
			ActiveMode:    domain.ExecutorLoginModeSubscription,
			ExpiresAt:     expiresAt,
			Version:       1,
			CreatedAt:     now,
			UpdatedAt:     now,
		}
		if findErr == nil {
			row.Version = existing.Version + 1
			row.CreatedAt = existing.CreatedAt
		}
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "user_id"}, {Name: "provider"}},
			DoUpdates: clause.AssignmentColumns([]string{"sealed_payload", "account_label", "auth_source", "active_mode", "expires_at", "version", "updated_at"}),
		}).Create(&row).Error; err != nil {
			return err
		}
		out = row.summary()
		return nil
	})
	return out, err
}

func (r *UsersRepo) ExecutorLoginSecret(_ context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error) {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return domain.ExecutorLoginRecord{}, fmt.Errorf("unsupported executor login provider %q", provider)
	}
	var row userExecutorLoginRow
	if err := r.DB.Where("user_id = ? AND provider = ?", userID, provider).Take(&row).Error; err != nil {
		return domain.ExecutorLoginRecord{}, err
	}
	kr := r.CredentialKeyring()
	if kr == nil {
		return domain.ExecutorLoginRecord{}, credcrypt.ErrKeyMissing
	}
	plain, err := kr.Open(row.SealedPayload, executorLoginAAD(userID, provider))
	if err != nil {
		return domain.ExecutorLoginRecord{}, err
	}
	return domain.ExecutorLoginRecord{
		UserID:       row.UserID,
		Provider:     row.Provider,
		AuthSource:   row.AuthSource,
		AccountLabel: row.AccountLabel,
		ActiveMode:   row.summary().ActiveMode,
		ExpiresAt:    row.ExpiresAt,
		Version:      row.Version,
		RawPayload:   plain,
	}, nil
}

func (r *UsersRepo) CompareAndSwapExecutorLogin(ctx context.Context, userID int64, provider string, expectedVersion int64, rawPayload []byte, expiresAt *time.Time) (domain.ExecutorLoginRecord, error) {
	kr := r.CredentialKeyring()
	if kr == nil || kr.CurrentKID() == "" {
		return domain.ExecutorLoginRecord{}, credcrypt.ErrKeyMissing
	}
	sealed, err := kr.Seal(rawPayload, executorLoginAAD(userID, provider))
	if err != nil {
		return domain.ExecutorLoginRecord{}, err
	}
	now := time.Now().UTC()
	res := r.DB.Model(&userExecutorLoginRow{}).
		Where("user_id = ? AND provider = ? AND version = ?", userID, provider, expectedVersion).
		Updates(map[string]any{
			"sealed_payload":    sealed,
			"expires_at":        expiresAt,
			"last_refreshed_at": now,
			"version":           expectedVersion + 1,
			"updated_at":        now,
		})
	if res.Error != nil {
		return domain.ExecutorLoginRecord{}, res.Error
	}
	if res.RowsAffected == 0 {
		return domain.ExecutorLoginRecord{}, ErrExecutorLoginVersionConflict
	}
	return r.ExecutorLoginSecret(ctx, userID, provider)
}

func (r *UsersRepo) SetExecutorLoginMode(_ context.Context, userID int64, provider, mode string) (domain.ExecutorLoginSummary, error) {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return domain.ExecutorLoginSummary{}, fmt.Errorf("unsupported executor login provider %q", provider)
	}
	if mode != domain.ExecutorLoginModeSubscription && mode != domain.ExecutorLoginModeAPIKey {
		return domain.ExecutorLoginSummary{}, fmt.Errorf("invalid active mode %q", mode)
	}
	now := time.Now().UTC()
	res := r.DB.Model(&userExecutorLoginRow{}).
		Where("user_id = ? AND provider = ?", userID, provider).
		Updates(map[string]any{"active_mode": mode, "updated_at": now})
	if res.Error != nil {
		return domain.ExecutorLoginSummary{}, res.Error
	}
	if res.RowsAffected == 0 {
		return domain.ExecutorLoginSummary{}, gorm.ErrRecordNotFound
	}
	var row userExecutorLoginRow
	if err := r.DB.Where("user_id = ? AND provider = ?", userID, provider).Take(&row).Error; err != nil {
		return domain.ExecutorLoginSummary{}, err
	}
	return row.summary(), nil
}

func (r *UsersRepo) DeleteExecutorLogin(_ context.Context, userID int64, provider string) error {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return fmt.Errorf("unsupported executor login provider %q", provider)
	}
	return r.DB.Where("user_id = ? AND provider = ?", userID, provider).Delete(&userExecutorLoginRow{}).Error
}

func (r *UsersRepo) syncExecutorLoginModeForAPIKey(userID int64, provider, mode string) error {
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return nil
	}
	return r.DB.Model(&userExecutorLoginRow{}).
		Where("user_id = ? AND provider = ?", userID, provider).
		Updates(map[string]any{"active_mode": mode, "updated_at": time.Now().UTC()}).Error
}
