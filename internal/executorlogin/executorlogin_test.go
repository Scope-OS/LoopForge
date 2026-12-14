package executorlogin

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
)

func fakeJWT(claims map[string]any) string {
	hdr := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none"}`))
	raw, _ := json.Marshal(claims)
	body := base64.RawURLEncoding.EncodeToString(raw)
	return hdr + "." + body + ".sig"
}

func testKeyring(t *testing.T) *credcrypt.Keyring {
	t.Helper()
	kr, err := credcrypt.Parse("k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")
	if err != nil {
		t.Fatal(err)
	}
	return kr
}

func TestCodexDeviceFlow(t *testing.T) {
	pollCalls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/accounts/deviceauth/usercode":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"device_auth_id": "dev-123",
				"user_code":      "ABCD-EFGH",
				"interval":       "5",
			})
		case "/api/accounts/deviceauth/token":
			pollCalls++
			if pollCalls == 1 {
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "authorization_pending"})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"authorization_code": "auth-code-1",
				"code_verifier":      "verifier-1",
			})
		case "/oauth/token":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"access_token":  fakeJWT(map[string]any{"sub": "u-1", "exp": time.Now().Add(time.Hour).Unix()}),
				"refresh_token": "rt-codex-1",
				"id_token":      fakeJWT(map[string]any{"sub": "u-1", "email": "dev@openai.test", "https://api.openai.com/auth": map[string]any{"chatgpt_account_id": "acct-1"}}),
				"expires_in":    3600,
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	svc := NewService(testKeyring(t), Options{CodexIssuerURL: srv.URL, HTTPClient: srv.Client()})
	start, err := svc.Start(context.Background(), 7, "codex")
	if err != nil {
		t.Fatal(err)
	}
	if start.Flow != FlowDeviceCode || start.UserCode != "ABCD-EFGH" || start.SessionToken == "" || start.PollIntervalSeconds != 5 {
		t.Fatalf("unexpected start result: %+v", start)
	}
	if _, err := svc.Poll(context.Background(), 7, "codex", start.SessionToken); !errors.Is(err, ErrPending) {
		t.Fatalf("expected ErrPending on first poll, got %v", err)
	}
	done, err := svc.Poll(context.Background(), 7, "codex", start.SessionToken)
	if err != nil {
		t.Fatal(err)
	}
	if done.AccountLabel != "dev@openai.test" || done.AuthSource != domain.ExecutorAuthSourceOAuthDevice {
		t.Fatalf("unexpected completed login: %+v", done)
	}
	if !strings.Contains(string(done.RawPayload), `"refresh_token":"rt-codex-1"`) {
		t.Fatalf("canonical auth.json missing refresh token: %s", done.RawPayload)
	}
}

func TestClaudePKCEFlowAndSetupToken(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/oauth/token" {
			http.NotFound(w, r)
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["code"] != "code-xyz" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token":  "sk-ant-oat-access",
			"refresh_token": "sk-ant-ort-refresh",
			"expires_in":    3600,
			"scope":         "user:inference user:profile",
			"account":       map[string]any{"email_address": "claude@anthropic.test"},
		})
	}))
	defer srv.Close()

	svc := NewService(testKeyring(t), Options{ClaudeTokenURL: srv.URL + "/v1/oauth/token", HTTPClient: srv.Client()})
	start, err := svc.Start(context.Background(), 9, "claude-code")
	if err != nil {
		t.Fatal(err)
	}
	_, afterState, ok := strings.Cut(start.AuthorizeURL, "state=")
	if !ok {
		t.Fatalf("missing state in authorizeUrl: %s", start.AuthorizeURL)
	}
	stateVal, _, _ := strings.Cut(afterState, "&")

	if _, err := svc.Complete(context.Background(), 9, "claude-code", start.SessionToken, "code-xyz#wrong-state", ""); !errors.Is(err, ErrInvalidCode) {
		t.Fatalf("expected ErrInvalidCode on state mismatch, got %v", err)
	}
	done, err := svc.Complete(context.Background(), 9, "claude-code", start.SessionToken, "code-xyz#"+stateVal, "")
	if err != nil {
		t.Fatal(err)
	}
	if done.AccountLabel != "claude@anthropic.test" || done.AuthSource != domain.ExecutorAuthSourceOAuthPKCE {
		t.Fatalf("unexpected claude login: %+v", done)
	}

	setupDone, err := svc.Complete(context.Background(), 9, "claude-code", "", "", "sk-ant-oat01-valid-long-lived-token")
	if err != nil {
		t.Fatal(err)
	}
	if setupDone.AuthSource != domain.ExecutorAuthSourceSetupToken {
		t.Fatalf("expected setup_token source, got %q", setupDone.AuthSource)
	}
}

func TestAntigravityCLIProcessAndCleanup(t *testing.T) {
	binDir := t.TempDir()
	fakeAgy := filepath.Join(binDir, "agy")
	script := `#!/bin/sh
echo "args=$*" > "$HOME/args.txt"
if [ "$1" != "-p" ] || [ "$2" != "login" ]; then
  echo "expected -p login args, got: $*" >&2
  exit 2
fi
echo "Open this URL in your browser: https://accounts.google.com/o/oauth2/v2/auth?client_id=test"
read -r code
mkdir -p "$HOME/.gemini/antigravity-cli"
cat > "$HOME/.gemini/antigravity-cli/antigravity-oauth-token" <<EOF
{"auth_method":"oauth","id_token_email":"agy@google.test","token":{"access_token":"ya29.test","refresh_token":"1//test","token_type":"Bearer"}}
EOF
`
	if err := os.WriteFile(fakeAgy, []byte(script), 0755); err != nil {
		t.Fatal(err)
	}
	svc := NewService(testKeyring(t), Options{AgyBinary: fakeAgy})
	start, err := svc.Start(context.Background(), 12, "agy")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(start.AuthorizeURL, "https://accounts.google.com/") || start.SessionID == "" {
		t.Fatalf("unexpected agy start: %+v", start)
	}
	sess := svc.cliSessions.peek(start.SessionID)
	if sess == nil {
		t.Fatalf("expected active session in registry")
	}
	tempHome := sess.homeDir
	done, err := svc.Complete(context.Background(), 12, "agy", start.SessionID, "http://localhost/?code=4/0test", "")
	if err != nil {
		t.Fatal(err)
	}
	if done.AccountLabel != "agy@google.test" || done.AuthSource != domain.ExecutorAuthSourceCLIOAuth {
		t.Fatalf("unexpected agy login: %+v", done)
	}
	if _, statErr := os.Stat(tempHome); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("expected temp HOME %s to be deleted after completion", tempHome)
	}

	// Missing binary returns ErrCLIMissing.
	svcMissing := NewService(testKeyring(t), Options{AgyBinary: filepath.Join(binDir, "does-not-exist")})
	if _, err := svcMissing.Start(context.Background(), 12, "agy"); !errors.Is(err, ErrCLIMissing) {
		t.Fatalf("expected ErrCLIMissing, got %v", err)
	}
}

func TestDefaultHTTPClientHonorsSSLCertFile(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"device_auth_id": "dev-tls",
			"user_code":      "TLS1-2345",
			"interval":       "5",
		})
	}))
	defer srv.Close()

	cert := srv.Certificate()
	caPath := filepath.Join(t.TempDir(), "ca.pem")
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: cert.Raw})
	if err := os.WriteFile(caPath, pemBytes, 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SSL_CERT_FILE", caPath)

	svc := NewService(testKeyring(t), Options{CodexIssuerURL: srv.URL})
	start, err := svc.Start(context.Background(), 7, "codex")
	if err != nil {
		t.Fatalf("expected Start to trust SSL_CERT_FILE cert, got %v", err)
	}
	if start.UserCode != "TLS1-2345" || start.PollIntervalSeconds != 5 {
		t.Fatalf("unexpected start result: %+v", start)
	}
}
