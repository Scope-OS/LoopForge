package executorlogin

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"agentflow/internal/domain"
)

const (
	claudeOAuthClientID    = "9d1c250a-e61b-44d9-88ed-5944d1962f5e" // gitleaks:allow public OAuth client ID shipped by Claude Code CLI
	claudeAuthorizeBaseURL = "https://claude.ai/oauth/authorize"
	claudeRedirectURI      = "https://console.anthropic.com/oauth/code/callback"
	claudeOAuthScopes      = "org:create_api_key user:profile user:inference"
)

func (s *Service) startClaude(userID int64) (StartResult, error) {
	verifier, err := randomBase64URL(32)
	if err != nil {
		return StartResult{}, err
	}
	state, err := randomBase64URL(24)
	if err != nil {
		return StartResult{}, err
	}
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])

	q := url.Values{}
	q.Set("code", "true")
	q.Set("client_id", claudeOAuthClientID)
	q.Set("response_type", "code")
	q.Set("redirect_uri", claudeRedirectURI)
	q.Set("scope", claudeOAuthScopes)
	q.Set("code_challenge", challenge)
	q.Set("code_challenge_method", "S256")
	q.Set("state", state)

	expiresAt := time.Now().UTC().Add(sessionTTL)
	token, err := s.sealSession(sealedSessionPayload{
		UserID:    userID,
		Provider:  "claude-code",
		Flow:      FlowPKCEPaste,
		Verifier:  verifier,
		State:     state,
		ExpiresAt: expiresAt,
	})
	if err != nil {
		return StartResult{}, err
	}
	return StartResult{
		Flow:         FlowPKCEPaste,
		SessionToken: token,
		AuthorizeURL: claudeAuthorizeBaseURL + "?" + q.Encode(),
		ExpiresAt:    expiresAt,
	}, nil
}

func (s *Service) completeClaude(ctx context.Context, userID int64, sessionToken, rawCode, setupToken string) (CompletedLogin, error) {
	if trimmed := strings.TrimSpace(setupToken); trimmed != "" {
		if !strings.HasPrefix(trimmed, "sk-ant-") || strings.ContainsAny(trimmed, " \t\r\n\x00") || len(trimmed) < 16 {
			return CompletedLogin{}, ErrInvalidCode
		}
		return CompletedLogin{
			Provider:     "claude-code",
			AuthSource:   domain.ExecutorAuthSourceSetupToken,
			AccountLabel: "setup-token",
			RawPayload:   []byte(trimmed),
		}, nil
	}

	sess, err := s.openSession(userID, "claude-code", sessionToken)
	if err != nil {
		return CompletedLogin{}, err
	}
	code, pastedState := parseClaudeCodeInput(rawCode)
	if code == "" || (pastedState != "" && pastedState != sess.State) {
		return CompletedLogin{}, ErrInvalidCode
	}
	if pastedState == "" {
		return CompletedLogin{}, ErrInvalidCode
	}

	payload := map[string]string{
		"grant_type":    "authorization_code",
		"code":          code,
		"state":         pastedState,
		"client_id":     claudeOAuthClientID,
		"redirect_uri":  claudeRedirectURI,
		"code_verifier": sess.Verifier,
	}
	rawBody, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.opts.ClaudeTokenURL, bytes.NewReader(rawBody))
	if err != nil {
		return CompletedLogin{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return CompletedLogin{}, fmt.Errorf("Claude token exchange failed: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 512<<10))
	if err != nil || resp.StatusCode != http.StatusOK {
		if resp.StatusCode >= 400 && resp.StatusCode < 500 {
			return CompletedLogin{}, ErrInvalidCode
		}
		return CompletedLogin{}, fmt.Errorf("Claude token exchange rejected (HTTP %d)", resp.StatusCode)
	}
	var tokens struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
		Expires int64  `json:"expires_in"`
		Scope   string `json:"scope"`
		Account *struct {
			Email string `json:"email_address"`
		} `json:"account"`
	}
	if json.Unmarshal(body, &tokens) != nil || tokens.Access == "" || tokens.Refresh == "" {
		return CompletedLogin{}, fmt.Errorf("Claude OAuth response missing tokens")
	}
	expiresIn := tokens.Expires
	if expiresIn <= 0 {
		expiresIn = 3600
	}
	expiresAt := time.Now().UTC().Add(time.Duration(expiresIn) * time.Second)
	scopes := strings.Fields(tokens.Scope)
	if len(scopes) == 0 {
		scopes = strings.Fields(claudeOAuthScopes)
	}
	credentialsDoc := map[string]any{
		"claudeAiOauth": map[string]any{
			"accessToken":  tokens.Access,
			"refreshToken": tokens.Refresh,
			"expiresAt":    expiresAt.UnixMilli(),
			"scopes":       scopes,
		},
	}
	canonical, err := json.Marshal(credentialsDoc)
	if err != nil {
		return CompletedLogin{}, err
	}
	label := ""
	if tokens.Account != nil {
		label = strings.TrimSpace(tokens.Account.Email)
	}
	return CompletedLogin{
		Provider:     "claude-code",
		AuthSource:   domain.ExecutorAuthSourceOAuthPKCE,
		AccountLabel: label,
		ExpiresAt:    &expiresAt,
		RawPayload:   canonical,
	}, nil
}

func parseClaudeCodeInput(raw string) (code, state string) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ""
	}
	if strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		if parsed, err := url.Parse(trimmed); err == nil {
			q := parsed.Query()
			if c := strings.TrimSpace(q.Get("code")); c != "" {
				return c, strings.TrimSpace(q.Get("state"))
			}
		}
	}
	c, s, ok := strings.Cut(trimmed, "#")
	if !ok {
		return strings.TrimSpace(trimmed), ""
	}
	return strings.TrimSpace(c), strings.TrimSpace(s)
}
