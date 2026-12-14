package executorlogin

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"agentflow/internal/domain"
)

var googleAuthURLPattern = regexp.MustCompile(`https://accounts\.google\.com/[^\s"'<>]+`)

func (s *Service) startAntigravity(ctx context.Context, userID int64) (StartResult, error) {
	binPath, err := exec.LookPath(s.opts.AgyBinary)
	if err != nil {
		return StartResult{}, ErrCLIMissing
	}
	homeDir, err := os.MkdirTemp("", "loopforge-agy-login-*")
	if err != nil {
		return StartResult{}, err
	}
	_ = os.Chmod(homeDir, 0700)

	cleanupDir := true
	defer func() {
		if cleanupDir {
			_ = os.RemoveAll(homeDir)
		}
	}()

	cmd := exec.Command(binPath, "-p", "login")
	cmd.Env = append(filteredEnv(os.Environ(), "HOME", "XDG_CONFIG_HOME", "DBUS_SESSION_BUS_ADDRESS"),
		"HOME="+homeDir,
		"XDG_CONFIG_HOME="+filepath.Join(homeDir, ".config"),
		"SSH_TTY=1",
		"SSH_CONNECTION=127.0.0.1 0 127.0.0.1 0",
		"BROWSER=false",
	)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return StartResult{}, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return StartResult{}, err
	}
	cmd.Stderr = cmd.Stdout
	if err := cmd.Start(); err != nil {
		return StartResult{}, err
	}

	done := make(chan error, 1)
	urlCh := make(chan string, 1)
	go func() {
		scanner := bufio.NewScanner(io.LimitReader(stdout, 1<<20))
		for scanner.Scan() {
			line := scanner.Text()
			if match := googleAuthURLPattern.FindString(line); match != "" {
				select {
				case urlCh <- match:
				default:
				}
			}
		}
		done <- cmd.Wait()
	}()

	waitCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	var authorizeURL string
	select {
	case authorizeURL = <-urlCh:
	case waitErr := <-done:
		_ = stdin.Close()
		return StartResult{}, fmt.Errorf("Antigravity CLI exited before outputting login URL: %v", waitErr)
	case <-waitCtx.Done():
		_ = stdin.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		return StartResult{}, fmt.Errorf("timed out waiting for Antigravity login URL: %w", waitCtx.Err())
	}

	sessionID, err := randomBase64URL(24)
	if err != nil {
		_ = stdin.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		return StartResult{}, err
	}
	expiresAt := time.Now().UTC().Add(sessionTTL)
	cleanupDir = false
	s.cliSessions.add(&cliLoginSession{
		id:        sessionID,
		userID:    userID,
		homeDir:   homeDir,
		cmd:       cmd,
		stdin:     stdin,
		done:      done,
		expiresAt: expiresAt,
	})
	return StartResult{
		Flow:         FlowCLIPaste,
		SessionID:    sessionID,
		AuthorizeURL: authorizeURL,
		ExpiresAt:    expiresAt,
	}, nil
}

func (s *Service) completeAntigravity(ctx context.Context, userID int64, sessionID, rawCode string) (CompletedLogin, error) {
	sess, ok := s.cliSessions.take(strings.TrimSpace(sessionID), userID)
	if !ok {
		return CompletedLogin{}, ErrSessionExpired
	}
	defer sess.close()

	codeInput := extractAntigravityCode(rawCode)
	if codeInput == "" {
		return CompletedLogin{}, ErrInvalidCode
	}
	if _, err := io.WriteString(sess.stdin, codeInput+"\n"); err != nil {
		return CompletedLogin{}, fmt.Errorf("failed to deliver authorization code to Antigravity CLI: %w", err)
	}
	_ = sess.stdin.Close()

	tokenPath := filepath.Join(sess.homeDir, ".gemini", "antigravity-cli", "antigravity-oauth-token")
	deadline := time.Now().Add(20 * time.Second)
	for {
		if data, err := os.ReadFile(tokenPath); err == nil && len(data) > 0 {
			label, exp, parseErr := validateAntigravityTokenJSON(data)
			if parseErr == nil {
				return CompletedLogin{
					Provider:     "agy",
					AuthSource:   domain.ExecutorAuthSourceCLIOAuth,
					AccountLabel: label,
					ExpiresAt:    exp,
					RawPayload:   data,
				}, nil
			}
		}
		select {
		case <-ctx.Done():
			return CompletedLogin{}, ctx.Err()
		case <-sess.done:
			if data, err := os.ReadFile(tokenPath); err == nil && len(data) > 0 {
				label, exp, parseErr := validateAntigravityTokenJSON(data)
				if parseErr == nil {
					return CompletedLogin{
						Provider:     "agy",
						AuthSource:   domain.ExecutorAuthSourceCLIOAuth,
						AccountLabel: label,
						ExpiresAt:    exp,
						RawPayload:   data,
					}, nil
				}
			}
			return CompletedLogin{}, ErrInvalidCode
		case <-time.After(100 * time.Millisecond):
			if time.Now().After(deadline) {
				return CompletedLogin{}, errors.New("timed out waiting for Antigravity login completion")
			}
		}
	}
}

func extractAntigravityCode(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.ContainsAny(trimmed, "\r\n\x00") {
		return ""
	}
	if strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
		if parsed, err := url.Parse(trimmed); err == nil {
			if c := strings.TrimSpace(parsed.Query().Get("code")); c != "" {
				return c
			}
		}
	}
	return trimmed
}

func validateAntigravityTokenJSON(raw []byte) (label string, expiresAt *time.Time, err error) {
	var doc struct {
		Email   string `json:"id_token_email"`
		IDToken string `json:"id_token"`
		Token   struct {
			Access  string `json:"access_token"`
			Refresh string `json:"refresh_token"`
			Expiry  string `json:"expiry"`
		} `json:"token"`
	}
	if len(raw) > 1<<20 || json.Unmarshal(raw, &doc) != nil || doc.Token.Refresh == "" {
		return "", nil, errors.New("invalid Antigravity login payload")
	}
	label = strings.TrimSpace(doc.Email)
	if label == "" && doc.IDToken != "" {
		parts := strings.Split(doc.IDToken, ".")
		if len(parts) == 3 {
			if b, decErr := base64.RawURLEncoding.DecodeString(parts[1]); decErr == nil {
				var claims struct {
					Email string `json:"email"`
				}
				if json.Unmarshal(b, &claims) == nil {
					label = strings.TrimSpace(claims.Email)
				}
			}
		}
	}
	if doc.Token.Expiry != "" {
		if parsed, parseErr := time.Parse(time.RFC3339, doc.Token.Expiry); parseErr == nil {
			utc := parsed.UTC()
			expiresAt = &utc
		}
	}
	return label, expiresAt, nil
}

func filteredEnv(base []string, drop ...string) []string {
	out := make([]string, 0, len(base))
	for _, entry := range base {
		name, _, ok := strings.Cut(entry, "=")
		if !ok {
			continue
		}
		skip := false
		for _, d := range drop {
			if name == d {
				skip = true
				break
			}
		}
		if !skip {
			out = append(out, entry)
		}
	}
	return out
}
