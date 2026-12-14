package executorlogin

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
)

const (
	FlowDeviceCode = "device_code"
	FlowPKCEPaste  = "pkce_paste"
	FlowCLIPaste   = "cli_paste"

	sessionTTL           = 10 * time.Minute
	maxCLISessionsPerUsr = 2
)

var (
	ErrKeyMissing     = credcrypt.ErrKeyMissing
	ErrCLIMissing     = errors.New("executor CLI is not installed on the platform host")
	ErrSessionExpired = errors.New("login session expired or not found; please try again")
	ErrInvalidCode    = errors.New("invalid or mismatched authorization code")
	ErrPending        = errors.New("authorization pending")
)

// Options configures provider endpoints and binaries for tests or custom environments.
type Options struct {
	CodexIssuerURL string
	ClaudeTokenURL string
	AgyBinary      string
	HTTPClient     *http.Client
}

// StartResult is returned to the browser to display code/URL instructions.
type StartResult struct {
	Flow                string    `json:"flow"`
	SessionToken        string    `json:"sessionToken,omitempty"`
	SessionID           string    `json:"sessionId,omitempty"`
	UserCode            string    `json:"userCode,omitempty"`
	VerificationURL     string    `json:"verificationUrl,omitempty"`
	AuthorizeURL        string    `json:"authorizeUrl,omitempty"`
	PollIntervalSeconds int       `json:"pollIntervalSeconds,omitempty"`
	ExpiresAt           time.Time `json:"expiresAt"`
}

// CompletedLogin is produced on successful sign-in for encrypted storage in UsersRepo.
type CompletedLogin struct {
	Provider     string
	AuthSource   string
	AccountLabel string
	ExpiresAt    *time.Time
	RawPayload   []byte
}

type Service struct {
	keyring     *credcrypt.Keyring
	opts        Options
	httpClient  *http.Client
	cliSessions *cliSessionRegistry
}

func defaultHTTPClient() *http.Client {
	var tr *http.Transport
	if base, ok := http.DefaultTransport.(*http.Transport); ok && base != nil {
		tr = base.Clone()
	} else {
		tr = &http.Transport{}
	}
	for _, envKey := range []string{"SSL_CERT_FILE", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE"} {
		caPath := strings.TrimSpace(os.Getenv(envKey))
		if caPath == "" {
			continue
		}
		pemBytes, err := os.ReadFile(caPath)
		if err != nil {
			continue
		}
		pool, err := x509.SystemCertPool()
		if err != nil || pool == nil {
			pool = x509.NewCertPool()
		}
		if pool.AppendCertsFromPEM(pemBytes) {
			var tlsCfg *tls.Config
			if tr.TLSClientConfig != nil {
				tlsCfg = tr.TLSClientConfig.Clone()
			} else {
				tlsCfg = &tls.Config{}
			}
			tlsCfg.RootCAs = pool
			if tlsCfg.MinVersion == 0 {
				tlsCfg.MinVersion = tls.VersionTLS12
			}
			tr.TLSClientConfig = tlsCfg
			break
		}
	}
	return &http.Client{
		Timeout:   20 * time.Second,
		Transport: tr,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func NewService(keyring *credcrypt.Keyring, opts Options) *Service {
	client := opts.HTTPClient
	if client == nil {
		client = defaultHTTPClient()
	}
	if strings.TrimSpace(opts.CodexIssuerURL) == "" {
		opts.CodexIssuerURL = "https://auth.openai.com"
	}
	if strings.TrimSpace(opts.ClaudeTokenURL) == "" {
		opts.ClaudeTokenURL = "https://platform.claude.com/v1/oauth/token"
	}
	if strings.TrimSpace(opts.AgyBinary) == "" {
		opts.AgyBinary = "agy"
	}
	return &Service{
		keyring:     keyring,
		opts:        opts,
		httpClient:  client,
		cliSessions: newCLISessionRegistry(),
	}
}

func (s *Service) Start(ctx context.Context, userID int64, provider string) (StartResult, error) {
	if s.keyring == nil || s.keyring.CurrentKID() == "" {
		return StartResult{}, ErrKeyMissing
	}
	if !domain.IsExecutorSubscriptionProvider(provider) {
		return StartResult{}, fmt.Errorf("unsupported provider %q", provider)
	}
	switch provider {
	case "codex":
		return s.startCodex(ctx, userID)
	case "claude-code":
		return s.startClaude(userID)
	case "agy":
		return s.startAntigravity(ctx, userID)
	default:
		return StartResult{}, fmt.Errorf("unsupported provider %q", provider)
	}
}

func (s *Service) Poll(ctx context.Context, userID int64, provider, sessionToken string) (CompletedLogin, error) {
	if s.keyring == nil || s.keyring.CurrentKID() == "" {
		return CompletedLogin{}, ErrKeyMissing
	}
	if provider != "codex" {
		return CompletedLogin{}, fmt.Errorf("provider %q does not support device polling", provider)
	}
	return s.pollCodex(ctx, userID, sessionToken)
}

func (s *Service) Complete(ctx context.Context, userID int64, provider, sessionTokenOrID, code, setupToken string) (CompletedLogin, error) {
	if s.keyring == nil || s.keyring.CurrentKID() == "" {
		return CompletedLogin{}, ErrKeyMissing
	}
	switch provider {
	case "claude-code":
		return s.completeClaude(ctx, userID, sessionTokenOrID, code, setupToken)
	case "agy":
		return s.completeAntigravity(ctx, userID, sessionTokenOrID, code)
	default:
		return CompletedLogin{}, fmt.Errorf("provider %q does not support code completion", provider)
	}
}

type sealedSessionPayload struct {
	UserID       int64     `json:"userId"`
	Provider     string    `json:"provider"`
	Flow         string    `json:"flow"`
	Verifier     string    `json:"verifier,omitempty"`
	State        string    `json:"state,omitempty"`
	DeviceAuthID string    `json:"deviceAuthId,omitempty"`
	UserCode     string    `json:"userCode,omitempty"`
	ExpiresAt    time.Time `json:"expiresAt"`
}

func sessionAAD(userID int64, provider string) string {
	return fmt.Sprintf("executor_login_session:%d:%s", userID, provider)
}

func (s *Service) sealSession(payload sealedSessionPayload) (string, error) {
	if s.keyring == nil || s.keyring.CurrentKID() == "" {
		return "", ErrKeyMissing
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	return s.keyring.Seal(raw, sessionAAD(payload.UserID, payload.Provider))
}

func (s *Service) openSession(userID int64, provider, token string) (sealedSessionPayload, error) {
	if s.keyring == nil {
		return sealedSessionPayload{}, ErrKeyMissing
	}
	raw, err := s.keyring.Open(strings.TrimSpace(token), sessionAAD(userID, provider))
	if err != nil {
		return sealedSessionPayload{}, ErrSessionExpired
	}
	var payload sealedSessionPayload
	if json.Unmarshal(raw, &payload) != nil || payload.UserID != userID || payload.Provider != provider {
		return sealedSessionPayload{}, ErrSessionExpired
	}
	if time.Now().UTC().After(payload.ExpiresAt) {
		return sealedSessionPayload{}, ErrSessionExpired
	}
	return payload, nil
}

func randomBase64URL(numBytes int) (string, error) {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

type cliLoginSession struct {
	id        string
	userID    int64
	homeDir   string
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	done      chan error
	expiresAt time.Time
}

func (c *cliLoginSession) close() {
	if c == nil {
		return
	}
	if c.stdin != nil {
		_ = c.stdin.Close()
	}
	if c.cmd != nil && c.cmd.Process != nil {
		_ = c.cmd.Process.Kill()
	}
	if c.homeDir != "" {
		_ = os.RemoveAll(c.homeDir)
	}
}

type cliSessionRegistry struct {
	mu       sync.Mutex
	sessions map[string]*cliLoginSession
}

func newCLISessionRegistry() *cliSessionRegistry {
	return &cliSessionRegistry{sessions: make(map[string]*cliLoginSession)}
}

func (r *cliSessionRegistry) add(sess *cliLoginSession) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pruneLocked(time.Now().UTC())
	// Bound active CLI login sessions per user (evict oldest if at limit).
	var userSessions []*cliLoginSession
	for _, existing := range r.sessions {
		if existing.userID == sess.userID {
			userSessions = append(userSessions, existing)
		}
	}
	for len(userSessions) >= maxCLISessionsPerUsr {
		oldestIdx := 0
		for i := 1; i < len(userSessions); i++ {
			if userSessions[i].expiresAt.Before(userSessions[oldestIdx].expiresAt) {
				oldestIdx = i
			}
		}
		evict := userSessions[oldestIdx]
		delete(r.sessions, evict.id)
		go evict.close()
		userSessions = append(userSessions[:oldestIdx], userSessions[oldestIdx+1:]...)
	}
	r.sessions[sess.id] = sess
}

func (r *cliSessionRegistry) take(id string, userID int64) (*cliLoginSession, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pruneLocked(time.Now().UTC())
	sess, ok := r.sessions[id]
	if !ok || sess.userID != userID {
		return nil, false
	}
	delete(r.sessions, id)
	return sess, true
}

func (r *cliSessionRegistry) peek(id string) *cliLoginSession {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.sessions[id]
}

func (r *cliSessionRegistry) pruneLocked(now time.Time) {
	for id, sess := range r.sessions {
		if now.After(sess.expiresAt) {
			delete(r.sessions, id)
			go sess.close()
		}
	}
}
