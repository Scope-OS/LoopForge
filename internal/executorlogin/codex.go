package executorlogin

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"agentflow/internal/domain"
)

const (
	codexOAuthClientID        = "app_EMoamEEZ73f0CkXaXp7hrann"
	codexDeviceVerifyFallback = "https://auth.openai.com/codex/device"
)

func (s *Service) startCodex(ctx context.Context, userID int64) (StartResult, error) {
	issuer := strings.TrimRight(s.opts.CodexIssuerURL, "/")
	body, _ := json.Marshal(map[string]string{"client_id": codexOAuthClientID})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, issuer+"/api/accounts/deviceauth/usercode", bytes.NewReader(body))
	if err != nil {
		return StartResult{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return StartResult{}, fmt.Errorf("could not reach Codex device authorization: %w", err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 256<<10))
	if err != nil || resp.StatusCode != http.StatusOK {
		return StartResult{}, fmt.Errorf("Codex device authorization failed (HTTP %d)", resp.StatusCode)
	}
	var dc struct {
		DeviceAuthID string          `json:"device_auth_id"`
		UserCode     string          `json:"user_code"`
		Interval     json.RawMessage `json:"interval"`
		VerifyURL    string          `json:"verification_url"`
	}
	if json.Unmarshal(raw, &dc) != nil || dc.DeviceAuthID == "" || dc.UserCode == "" {
		return StartResult{}, fmt.Errorf("invalid Codex device authorization response")
	}
	interval := parseFlexibleInt(dc.Interval)
	if interval <= 0 {
		interval = 5
	}
	verifyURL := strings.TrimSpace(dc.VerifyURL)
	if verifyURL == "" {
		verifyURL = codexDeviceVerifyFallback
	}
	expiresAt := time.Now().UTC().Add(sessionTTL)
	token, err := s.sealSession(sealedSessionPayload{
		UserID:       userID,
		Provider:     "codex",
		Flow:         FlowDeviceCode,
		DeviceAuthID: dc.DeviceAuthID,
		UserCode:     dc.UserCode,
		ExpiresAt:    expiresAt,
	})
	if err != nil {
		return StartResult{}, err
	}
	return StartResult{
		Flow:                FlowDeviceCode,
		SessionToken:        token,
		UserCode:            dc.UserCode,
		VerificationURL:     verifyURL,
		PollIntervalSeconds: interval,
		ExpiresAt:           expiresAt,
	}, nil
}

func (s *Service) pollCodex(ctx context.Context, userID int64, sessionToken string) (CompletedLogin, error) {
	sess, err := s.openSession(userID, "codex", sessionToken)
	if err != nil {
		return CompletedLogin{}, err
	}
	issuer := strings.TrimRight(s.opts.CodexIssuerURL, "/")
	body, _ := json.Marshal(map[string]string{
		"device_auth_id": sess.DeviceAuthID,
		"user_code":      sess.UserCode,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, issuer+"/api/accounts/deviceauth/token", bytes.NewReader(body))
	if err != nil {
		return CompletedLogin{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return CompletedLogin{}, fmt.Errorf("Codex authorization poll failed: %w", err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 256<<10))
	if err != nil {
		return CompletedLogin{}, err
	}
	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusTooManyRequests {
		return CompletedLogin{}, ErrPending
	}
	if resp.StatusCode != http.StatusOK {
		var errDoc struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(raw, &errDoc)
		if errDoc.Error == "authorization_pending" || errDoc.Error == "slow_down" {
			return CompletedLogin{}, ErrPending
		}
		return CompletedLogin{}, ErrSessionExpired
	}
	var codeResp struct {
		AuthCode     string `json:"authorization_code"`
		CodeVerifier string `json:"code_verifier"`
	}
	if json.Unmarshal(raw, &codeResp) != nil || codeResp.AuthCode == "" {
		return CompletedLogin{}, fmt.Errorf("invalid Codex device token response")
	}

	form := url.Values{}
	form.Set("grant_type", "authorization_code")
	form.Set("code", codeResp.AuthCode)
	form.Set("redirect_uri", issuer+"/deviceauth/callback")
	form.Set("client_id", codexOAuthClientID)
	form.Set("code_verifier", codeResp.CodeVerifier)
	tokenReq, err := http.NewRequestWithContext(ctx, http.MethodPost, issuer+"/oauth/token", strings.NewReader(form.Encode()))
	if err != nil {
		return CompletedLogin{}, err
	}
	tokenReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokenResp, err := s.httpClient.Do(tokenReq)
	if err != nil {
		return CompletedLogin{}, fmt.Errorf("Codex token exchange failed: %w", err)
	}
	defer tokenResp.Body.Close()
	tokenRaw, err := io.ReadAll(io.LimitReader(tokenResp.Body, 512<<10))
	if err != nil || tokenResp.StatusCode != http.StatusOK {
		return CompletedLogin{}, fmt.Errorf("Codex token exchange rejected (HTTP %d)", tokenResp.StatusCode)
	}
	var tokens struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
		ID      string `json:"id_token"`
		Expires int64  `json:"expires_in"`
	}
	if json.Unmarshal(tokenRaw, &tokens) != nil || tokens.Access == "" || tokens.Refresh == "" {
		return CompletedLogin{}, fmt.Errorf("Codex OAuth response missing tokens")
	}

	email, accountID := parseCodexIDClaims(tokens.ID)
	if email == "" {
		email, _ = parseCodexIDClaims(tokens.Access)
	}
	authDoc := map[string]any{
		"auth_mode": "chatgpt",
		"tokens": map[string]any{
			"access_token":  tokens.Access,
			"refresh_token": tokens.Refresh,
			"id_token":      tokens.ID,
			"account_id":    accountID,
		},
		"last_refresh": time.Now().UTC().Format(time.RFC3339Nano),
	}
	canonical, err := json.Marshal(authDoc)
	if err != nil {
		return CompletedLogin{}, err
	}
	var exp *time.Time
	if tokens.Expires > 0 {
		t := time.Now().UTC().Add(time.Duration(tokens.Expires) * time.Second)
		exp = &t
	}
	return CompletedLogin{
		Provider:     "codex",
		AuthSource:   domain.ExecutorAuthSourceOAuthDevice,
		AccountLabel: email,
		ExpiresAt:    exp,
		RawPayload:   canonical,
	}, nil
}

func parseFlexibleInt(raw json.RawMessage) int {
	var n int
	if json.Unmarshal(raw, &n) == nil {
		return n
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		if parsed, err := strconv.Atoi(strings.TrimSpace(s)); err == nil {
			return parsed
		}
	}
	return 0
}

func parseCodexIDClaims(jwt string) (email, accountID string) {
	parts := strings.Split(jwt, ".")
	if len(parts) != 3 {
		return "", ""
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", ""
	}
	var claims struct {
		Email string `json:"email"`
		Auth  struct {
			AccountID string `json:"chatgpt_account_id"`
		} `json:"https://api.openai.com/auth"`
	}
	if json.Unmarshal(raw, &claims) != nil {
		return "", ""
	}
	return strings.TrimSpace(claims.Email), strings.TrimSpace(claims.Auth.AccountID)
}
