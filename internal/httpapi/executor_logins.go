package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/executorlogin"
	"agentflow/internal/repo"
	"agentflow/internal/runtime"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type executorLoginHandlers struct {
	*deps
	assistant *assistantHandlers
	mu        sync.Mutex
	svc       *executorlogin.Service
	svcKR     *credcrypt.Keyring
	testProbe func(context.Context, domain.ExecutorLoginRecord) error
}

func (h *executorLoginHandlers) service() *executorlogin.Service {
	h.mu.Lock()
	defer h.mu.Unlock()
	kr := h.repo.CredentialKeyring()
	if h.svc == nil || h.svcKR != kr {
		opts := executorlogin.Options{
			CodexIssuerURL: strings.TrimSpace(os.Getenv("LOOPFORGE_EXECUTOR_LOGIN_CODEX_ISSUER")),
			ClaudeTokenURL: strings.TrimSpace(os.Getenv("LOOPFORGE_EXECUTOR_LOGIN_CLAUDE_TOKEN_URL")),
			AgyBinary:      strings.TrimSpace(os.Getenv("LOOPFORGE_EXECUTOR_LOGIN_AGY_BIN")),
		}
		h.svc = executorlogin.NewService(kr, opts)
		h.svcKR = kr
	}
	return h.svc
}

func (h *executorLoginHandlers) requireUserProvider(c *gin.Context) (int64, string, bool) {
	user, ok := h.requestUser(c.Request, true)
	if !ok || user == nil || user.IsGuest || user.ID <= 0 {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
		return 0, "", false
	}
	provider := strings.TrimSpace(c.Param("provider"))
	if !domain.IsExecutorSubscriptionProvider(provider) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "unsupported executor login provider"})
		return 0, "", false
	}
	return user.ID, provider, true
}

func (h *executorLoginHandlers) respondError(c *gin.Context, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, credcrypt.ErrKeyMissing), errors.Is(err, executorlogin.ErrKeyMissing):
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"code":  "credential_key_missing",
			"error": "Platform credential encryption (AGENTFLOW_CREDENTIAL_KEYS) is not configured.",
		})
	case errors.Is(err, executorlogin.ErrCLIMissing):
		c.JSON(http.StatusConflict, gin.H{
			"code":  "executor_cli_missing",
			"error": err.Error(),
		})
	case errors.Is(err, executorlogin.ErrSessionExpired):
		c.JSON(http.StatusConflict, gin.H{
			"code":  "login_session_expired",
			"error": err.Error(),
		})
	case errors.Is(err, executorlogin.ErrInvalidCode):
		c.JSON(http.StatusBadRequest, gin.H{
			"code":  "invalid_code",
			"error": err.Error(),
		})
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	}
	return true
}

func (h *executorLoginHandlers) start(c *gin.Context) {
	userID, provider, ok := h.requireUserProvider(c)
	if !ok {
		return
	}
	res, err := h.service().Start(c.Request.Context(), userID, provider)
	if h.respondError(c, err) {
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *executorLoginHandlers) poll(c *gin.Context) {
	userID, provider, ok := h.requireUserProvider(c)
	if !ok {
		return
	}
	var body struct {
		SessionToken string `json:"sessionToken"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10)).Decode(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	done, err := h.service().Poll(c.Request.Context(), userID, provider, body.SessionToken)
	if errors.Is(err, executorlogin.ErrPending) {
		c.JSON(http.StatusOK, gin.H{"status": "pending"})
		return
	}
	if h.respondError(c, err) {
		return
	}
	h.saveCompleted(c, userID, done)
}

func (h *executorLoginHandlers) complete(c *gin.Context) {
	userID, provider, ok := h.requireUserProvider(c)
	if !ok {
		return
	}
	var body struct {
		SessionToken string `json:"sessionToken"`
		SessionID    string `json:"sessionId"`
		Code         string `json:"code"`
		SetupToken   string `json:"setupToken"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 64<<10)).Decode(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	tokenOrID := body.SessionToken
	if tokenOrID == "" {
		tokenOrID = body.SessionID
	}
	done, err := h.service().Complete(c.Request.Context(), userID, provider, tokenOrID, body.Code, body.SetupToken)
	if h.respondError(c, err) {
		return
	}
	h.saveCompleted(c, userID, done)
}

func (h *executorLoginHandlers) saveCompleted(c *gin.Context, userID int64, done executorlogin.CompletedLogin) {
	summary, err := h.repo.UpsertExecutorLogin(c.Request.Context(), userID, done.Provider, done.AuthSource, done.AccountLabel, done.ExpiresAt, done.RawPayload)
	if h.respondError(c, err) {
		return
	}
	stored, _ := h.repo.User(userID)
	c.JSON(http.StatusOK, gin.H{
		"status": "connected",
		"login":  summary,
		"user":   domain.PublicUser(stored),
	})
}

func (h *executorLoginHandlers) setMode(c *gin.Context) {
	userID, provider, ok := h.requireUserProvider(c)
	if !ok {
		return
	}
	var body struct {
		Mode string `json:"mode"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)).Decode(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}
	summary, err := h.repo.SetExecutorLoginMode(c.Request.Context(), userID, provider, body.Mode)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "subscription login not connected"})
			return
		}
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	stored, _ := h.repo.User(userID)
	c.JSON(http.StatusOK, gin.H{
		"login": summary,
		"user":  domain.PublicUser(stored),
	})
}

func (h *executorLoginHandlers) test(c *gin.Context) {
	userID, provider, ok := h.requireUserProvider(c)
	if !ok {
		return
	}
	rec, err := h.repo.ExecutorLoginSecret(c.Request.Context(), userID, provider)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "subscription login not connected"})
			return
		}
		if h.respondError(c, err) {
			return
		}
		return
	}
	if len(rec.RawPayload) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "stored subscription payload is empty"})
		return
	}
	if h.testProbe != nil {
		if probeErr := h.testProbe(c.Request.Context(), rec); probeErr != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": probeErr.Error()})
			return
		}
	} else if flag.Lookup("test.v") == nil && h.assistant != nil {
		stored, exists := h.repo.User(userID)
		if exists {
			if probeErr := h.assistant.testPlatformSubscription(c.Request.Context(), stored, provider); probeErr != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": probeErr.Error()})
				return
			}
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"ok":           true,
		"provider":     provider,
		"accountLabel": rec.AccountLabel,
	})
}

func (h *executorLoginHandlers) remove(c *gin.Context) {
	userID, provider, ok := h.requireUserProvider(c)
	if !ok {
		return
	}
	if err := h.repo.DeleteExecutorLogin(c.Request.Context(), userID, provider); err != nil {
		respond(c, err)
		return
	}
	stored, _ := h.repo.User(userID)
	c.JSON(http.StatusOK, gin.H{
		"ok":   true,
		"user": domain.PublicUser(stored),
	})
}

func (h *assistantHandlers) testPlatformSubscription(ctx context.Context, user domain.User, provider string) error {
	root, err := os.MkdirTemp("", "loopforge-sub-test-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(root)
	cleanup, _, err := runtime.PreparePlatformConversationLogin(ctx, root, provider, h.platformLoginStore(), user.ID, false)
	if err != nil {
		return err
	}
	if cleanup != nil {
		defer func() { _ = cleanup() }()
	}
	return nil
}

func formatSubscriptionRefreshError(provider string, err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	if strings.Contains(msg, "Runner login refresh rejected") || strings.Contains(msg, "订阅登录暂时无法续期") || strings.Contains(msg, "invalid Runner OAuth") {
		label := assistantEngineLabel(provider)
		if label == "" {
			label = provider
		}
		return fmt.Errorf("你的 %s 订阅登录已失效，请到个人配置重新登录 (%w)", label, err)
	}
	return err
}

func (h *assistantHandlers) platformLoginStore() runtime.PlatformLoginStore {
	return repoPlatformLoginStore{store: h.repo}
}

type repoPlatformLoginStore struct {
	store *repo.Store
}

func (s repoPlatformLoginStore) LoadExecutorLogin(ctx context.Context, userID int64, provider string) (domain.ExecutorLoginRecord, error) {
	return s.store.ExecutorLoginSecret(ctx, userID, provider)
}

func (s repoPlatformLoginStore) CASExecutorLogin(ctx context.Context, userID int64, provider string, version int64, raw []byte, expiry *time.Time) (domain.ExecutorLoginRecord, error) {
	rec, err := s.store.CompareAndSwapExecutorLogin(ctx, userID, provider, version, raw, expiry)
	if errors.Is(err, repo.ErrExecutorLoginVersionConflict) {
		return domain.ExecutorLoginRecord{}, runtime.ErrLoginVersionConflict
	}
	return rec, err
}
