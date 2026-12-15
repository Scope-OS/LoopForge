# Global IM Channels Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add shared capability-driven IM channel foundations, English localization defaults, three send-only webhook channels (`slack_webhook`, `discord_webhook`, `webhook`), and full-parity Telegram (`telegram`) long-polling + inline-keyboard support.

**Architecture:** Replace hardcoded `wecom` / `wecom_webhook` branches across `domain`, `repo`, `botinteraction`, `notification`, `httpapi`, and `web/ts` with a central `domain.ChannelSpec` capability table and encrypted structured credential bundles (`credcrypt`). Implement Telegram and all webhook adapters using Go's standard `net/http` (zero new Go SDK dependencies) with a shared dial-time SSRF guard for generic webhooks and stateless `<= 64`-byte inline-keyboard callbacks for Telegram.

**Tech Stack:** Go (`net/http`, `encoding/json`, `text/template`, `crypto/hmac`, `gorm`), TypeScript (`web/ts` compiled via `scripts/build-web.sh`), Node test runner (`webtest`).

**Spec:** [docs/superpowers/specs/2026-12-14-global-im-channels-phase1-design.md](../specs/2026-12-14-global-im-channels-phase1-design.md)

## Global Constraints

- All channel kind IDs must be `<= 16` characters to fit `notification_bots.channel VARCHAR(16)` with zero destructive schema migrations (`telegram`, `slack_webhook`, `discord_webhook`, `webhook`).
- Zero new external Go dependencies (`go.mod` unchanged); Telegram and all webhook adapters use standard library `net/http` + `encoding/json`.
- Never store webhook URLs, signing secrets, custom header values, or bot tokens in plaintext `notification_bots.payload` JSON or echo them in GET/PUT responses; seal them via `credcrypt` in `user_bot_credentials` with AAD `bot-credential|<id>|<channel>`.
- Never auto-retry `Unknown` send outcomes on non-idempotent channels (`PushIdempotent == false` for all Phase 1 channels).
- Every Telegram `InlineKeyboardButton.callback_data` must be strictly `<= 64` bytes (stateless encoding, zero new DB tables).
- Never edit generated `web/*.js` / `web/app/*.js` / `webtest/tests/*.mjs` files directly; edit `web/ts/*.ts` and `webtest/ts/*.ts` and compile via `bash scripts/build-web.sh` (which fails if compiled JS duplicates a tracked TS file).
- Preserve all pre-existing unstaged/untracked changes in `/Users/hamidrezakk/scopeos/LoopForge` by committing strictly the files touched by each task (`git add <explicit files> && git commit --only <explicit files> -m ...`).
- Keep existing WeCom, WeCom Webhook, Feishu, and DingTalk behavior and Chinese defaults 100% backward-compatible.

---

## File Structure Map

| File | Responsibility | Task |
| --- | --- | --- |
| `internal/domain/channel_spec.go` | `ChannelSpec` registry, `KnownChannelKind`, `EffectiveLocale`, `FixedWebhookTarget` | Task 1 |
| `internal/domain/notification.go` | New channel constants & `NotificationBot` non-secret fields (`BotUsername`, `DefaultLanguage`, `AllowedChatIDs`, `Webhook`) | Task 1 |
| `internal/domain/bot_mentions.go` | `NormalizeBotMentionsForChannel` (gating `Mobiles` on `MentionUsesMobiles`) | Task 1 |
| `internal/botinteraction/channel.go` | New channel constants, `Verification.BotID`/`BotUsername`, `OutboundMessage.WebhookMeta` | Task 1 |
| `internal/domain/webhook_credential.go` | `WebhookCredential` bundle encode/decode/merge, header validation, `SanitizeWebhookSettings` | Task 2 |
| `internal/repo/notifications.go` | Capability-driven target verification preservation & mention validation | Task 2 |
| `internal/repo/notification_push.go` | `BotGroupTargets` listing discovered group conversations | Task 2 |
| `internal/botinteraction/ssrf.go` | Dial-time SSRF-blocking `http.Client` & `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS` opt-in | Task 3 |
| `internal/botinteraction/channel_slack_webhook.go` | Slack Incoming Webhook validator, mention formatter & `PushSender` | Task 3 |
| `internal/botinteraction/channel_discord_webhook.go` | Discord Webhook validator, colored embed + `allowed_mentions` & `PushSender` | Task 3 |
| `internal/botinteraction/channel_webhook.go` | Generic Outbound Webhook template validator, JSON envelope, HMAC-SHA256 & `PushSender` | Task 3 |
| `internal/botinteraction/channel_telegram.go` | Telegram `getMe`, `getUpdates` long-polling, event mapping, replies & `PushSender` | Task 4 |
| `internal/botinteraction/inbound.go` | Capability-gated `tenantGate`, `AllowedChatIDs` gate, `/start` & localized notices, draft picker handling | Tasks 4–5 |
| `internal/botinteraction/delivery.go` | Capability-driven `sendPolicy` (`bot.PushIdempotent()`) | Task 4 |
| `internal/botinteraction/channel_telegram_cards.go` | Telegram HTML `PushCard` renderer, `<= 64`-byte `callback_data` codec & inline draft pickers | Task 5 |
| `internal/botinteraction/clarify_card.go` | Compact clarify button `Option` resolution (`BotInteractionByPlatformMessage` / pending prefix match) | Task 5 |
| `internal/botinteraction/service.go` | Adapter registration + `SupportsCards` check for non-WeCom interactive cards | Tasks 3–5 |
| `internal/notification/push.go` | Group push targets, `VerifyGroupPushTarget`, `WebhookMeta` population & localized test messages | Task 6 |
| `internal/notification/service.go` | `pushChannel(bot)` & project name lookup helper for `WebhookMeta` | Task 6 |
| `internal/httpapi/notifications.go` | Extended save/get/verify/sessions/tenant endpoints for global channels | Task 6 |
| `internal/locale/messages.en.json` | English translations for new platform notices & errors | Task 6 |
| `web/ts/app/bots.ts` | Grouped channel selector, capability-driven wizard steps, Telegram & webhook editors | Task 7 |
| `web/ts/app/notification-editor.ts` | Capability-driven mention editor across all mention-capable webhooks | Task 7 |
| `web/ts/i18n-en.ts` | English overlay entries for new UI strings | Task 7 |
| `webtest/ts/tests/bots-global-channels.test.ts` | Frontend tests for Telegram, Slack/Discord/Generic webhooks & mention editor | Task 7 |
| `docs/im-channels-global.md` | English setup & webhook HMAC/template reference guide | Task 8 |

---

### Task 1: Domain Channel Registry (`ChannelSpec`), New Channel Kinds, Webhook Settings & `EffectiveLocale`

**Files:**
- Create: `internal/domain/channel_spec.go`, `internal/domain/channel_spec_test.go`
- Modify: `internal/domain/notification.go`, `internal/domain/bot_mentions.go`, `internal/domain/bot_mentions_test.go`, `internal/botinteraction/channel.go`

**Interfaces:**
- Consumes: `agentflow/internal/locale` (`Language`, `English`, `Chinese`, `ContainsHan`).
- Produces:
  - `domain.BotChannelTelegram`, `domain.BotChannelSlackWebhook`, `domain.BotChannelDiscordWebhook`, `domain.BotChannelWebhook`
  - `domain.WebhookSettings`, `domain.ChannelSpec`, `domain.ChannelSpecFor(kind string) ChannelSpec`, `domain.KnownChannelKind(kind string) bool`
  - `(NotificationBot).Spec()`, `IsWebhook()`, `RequiresTenantLock()`, `SupportsInteraction()`, `SupportsCards()`, `SupportsGroupTargets()`, `SupportsMentions()`, `MentionUsesMobiles()`, `PushIdempotent()`, `EffectiveLocale(string) locale.Language`, `FixedWebhookTarget(locale.Language) BotChat`
  - `domain.NormalizeBotMentionsForChannel(kind string, m BotMentions) (*BotMentions, error)`
  - `botinteraction.WebhookMeta` and `OutboundMessage.WebhookMeta`

- [ ] **Step 1: Write the failing domain tests**

Create `internal/domain/channel_spec_test.go`:

```go
package domain

import (
	"agentflow/internal/locale"
	"testing"
)

func TestChannelSpecRegistryAndLengthConstraint(t *testing.T) {
	all := []string{
		BotChannelWeCom,
		BotChannelWeComWebhook,
		BotChannelFeishu,
		BotChannelDingTalk,
		BotChannelTelegram,
		BotChannelSlackWebhook,
		BotChannelDiscordWebhook,
		BotChannelWebhook,
	}
	for _, kind := range all {
		if len(kind) == 0 || len(kind) > 16 {
			t.Fatalf("channel kind %q length = %d, must be 1..16", kind, len(kind))
		}
		if !KnownChannelKind(kind) {
			t.Fatalf("KnownChannelKind(%q) = false", kind)
		}
		spec := ChannelSpecFor(kind)
		if spec.Kind != kind {
			t.Fatalf("ChannelSpecFor(%q).Kind = %q", kind, spec.Kind)
		}
	}
	if KnownChannelKind("unknown_channel") {
		t.Fatal("KnownChannelKind(unknown_channel) = true")
	}

	tg := NotificationBot{Channel: BotChannelTelegram}
	if tg.IsWebhook() || tg.RequiresTenantLock() || !tg.SupportsInteraction() || !tg.SupportsCards() || !tg.SupportsGroupTargets() || tg.SupportsMentions() {
		t.Fatalf("unexpected telegram spec: %+v", tg.Spec())
	}

	for _, wh := range []string{BotChannelSlackWebhook, BotChannelDiscordWebhook, BotChannelWebhook} {
		bot := NotificationBot{Channel: wh}
		if !bot.IsWebhook() || bot.SupportsInteraction() || !bot.SupportsMentions() || bot.MentionUsesMobiles() || bot.RequiresTenantLock() {
			t.Fatalf("unexpected webhook spec for %s: %+v", wh, bot.Spec())
		}
	}
	if !(NotificationBot{Channel: BotChannelWeComWebhook}).MentionUsesMobiles() {
		t.Fatal("wecom_webhook must allow mobile mentions")
	}
}

func TestEffectiveLocaleResolution(t *testing.T) {
	tg := NotificationBot{Channel: BotChannelTelegram}
	if got := tg.EffectiveLocale(""); got != locale.English {
		t.Fatalf("telegram default = %q, want en", got)
	}
	if got := tg.EffectiveLocale("你好"); got != locale.Chinese {
		t.Fatalf("telegram chinese input = %q, want zh", got)
	}
	tgZh := NotificationBot{Channel: BotChannelTelegram, DefaultLanguage: "zh"}
	if got := tgZh.EffectiveLocale(""); got != locale.Chinese {
		t.Fatalf("telegram explicit zh = %q, want zh", got)
	}
	if got := tgZh.EffectiveLocale("hello world"); got != locale.English {
		t.Fatalf("telegram explicit zh with english input = %q, want en", got)
	}

	feishu := NotificationBot{Channel: BotChannelFeishu}
	if got := feishu.EffectiveLocale(""); got != locale.Chinese {
		t.Fatalf("feishu default = %q, want zh", got)
	}
}
```

Add mobile-mention rejection test to `internal/domain/bot_mentions_test.go`:

```go
func TestNormalizeBotMentionsForChannelRejectsMobilesOutsideWeCom(t *testing.T) {
	if _, err := NormalizeBotMentionsForChannel(BotChannelSlackWebhook, BotMentions{Mobiles: []string{"13800001111"}}); err == nil {
		t.Fatal("expected slack_webhook to reject mobile mentions")
	}
	got, err := NormalizeBotMentionsForChannel(BotChannelDiscordWebhook, BotMentions{UserIDs: []string{"123456789012345678"}, All: true})
	if err != nil || got == nil || len(got.UserIDs) != 1 || !got.All {
		t.Fatalf("discord mentions = %+v, err=%v", got, err)
	}
}
```

- [ ] **Step 2: Run domain tests to verify they fail**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/domain -run 'TestChannelSpec|TestEffectiveLocale|TestNormalizeBotMentions'`
Expected: FAIL with undefined `BotChannelTelegram`, `ChannelSpecFor`, `NormalizeBotMentionsForChannel`.

- [ ] **Step 3: Implement `channel_spec.go`, update `notification.go`, `bot_mentions.go`, and `botinteraction/channel.go`**

Create `internal/domain/channel_spec.go`:

```go
package domain

import (
	"agentflow/internal/locale"
	"strings"
)

// ChannelSpec describes the behavioral capabilities of one IM channel.
type ChannelSpec struct {
	Kind                 string
	IsWebhook            bool
	SupportsInteraction  bool
	RequiresTenantLock   bool
	SupportsCards        bool
	SupportsGroupTargets bool
	SupportsMentions     bool
	MentionUsesMobiles   bool
	PushIdempotent       bool
	SupportsWriteAuto    bool
	ImmutableBotID       bool
	DefaultLocale        string
}

var channelSpecs = map[string]ChannelSpec{
	BotChannelWeCom: {
		Kind:                 BotChannelWeCom,
		SupportsInteraction:  true,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		SupportsWriteAuto:    true,
		DefaultLocale:        "zh",
	},
	BotChannelFeishu: {
		Kind:                BotChannelFeishu,
		SupportsInteraction: true,
		RequiresTenantLock:  true,
		SupportsCards:       true,
		PushIdempotent:      true,
		ImmutableBotID:      true,
		DefaultLocale:       "zh",
	},
	BotChannelDingTalk: {
		Kind:                BotChannelDingTalk,
		SupportsInteraction: true,
		RequiresTenantLock:  true,
		SupportsCards:       true,
		ImmutableBotID:      true,
		DefaultLocale:       "zh",
	},
	BotChannelWeComWebhook: {
		Kind:               BotChannelWeComWebhook,
		IsWebhook:          true,
		SupportsMentions:   true,
		MentionUsesMobiles: true,
		ImmutableBotID:     true,
		DefaultLocale:      "zh",
	},
	BotChannelSlackWebhook: {
		Kind:             BotChannelSlackWebhook,
		IsWebhook:        true,
		SupportsMentions: true,
		ImmutableBotID:   true,
		DefaultLocale:    "en",
	},
	BotChannelDiscordWebhook: {
		Kind:             BotChannelDiscordWebhook,
		IsWebhook:        true,
		SupportsMentions: true,
		ImmutableBotID:   true,
		DefaultLocale:    "en",
	},
	BotChannelWebhook: {
		Kind:             BotChannelWebhook,
		IsWebhook:        true,
		SupportsMentions: true,
		ImmutableBotID:   true,
		DefaultLocale:    "en",
	},
	BotChannelTelegram: {
		Kind:                 BotChannelTelegram,
		SupportsInteraction:  true,
		SupportsCards:        true,
		SupportsGroupTargets: true,
		ImmutableBotID:       true,
		DefaultLocale:        "en",
	},
}

// KnownChannelKind reports whether kind is a registered Bot channel identifier.
func KnownChannelKind(kind string) bool {
	_, ok := channelSpecs[strings.TrimSpace(kind)]
	return ok
}

// ChannelSpecFor returns the capability specification for kind, defaulting to WeCom for legacy rows.
func ChannelSpecFor(kind string) ChannelSpec {
	if spec, ok := channelSpecs[strings.TrimSpace(kind)]; ok {
		return spec
	}
	return channelSpecs[BotChannelWeCom]
}

func (b NotificationBot) Spec() ChannelSpec          { return ChannelSpecFor(b.ChannelKind()) }
func (b NotificationBot) IsWebhook() bool            { return b.Spec().IsWebhook }
func (b NotificationBot) RequiresTenantLock() bool   { return b.Spec().RequiresTenantLock }
func (b NotificationBot) SupportsInteraction() bool  { return b.Spec().SupportsInteraction }
func (b NotificationBot) SupportsCards() bool        { return b.Spec().SupportsCards }
func (b NotificationBot) SupportsGroupTargets() bool { return b.Spec().SupportsGroupTargets }
func (b NotificationBot) SupportsMentions() bool     { return b.Spec().SupportsMentions }
func (b NotificationBot) MentionUsesMobiles() bool   { return b.Spec().MentionUsesMobiles }
func (b NotificationBot) PushIdempotent() bool       { return b.Spec().PushIdempotent }

// EffectiveLocale resolves the response language from incoming text, bot override, or channel default.
func (b NotificationBot) EffectiveLocale(incomingText string) locale.Language {
	if strings.TrimSpace(incomingText) != "" {
		if locale.ContainsHan(incomingText) {
			return locale.Chinese
		}
		return locale.English
	}
	switch strings.TrimSpace(b.DefaultLanguage) {
	case string(locale.English):
		return locale.English
	case string(locale.Chinese):
		return locale.Chinese
	}
	if b.Spec().DefaultLocale == string(locale.English) {
		return locale.English
	}
	return locale.Chinese
}

// FixedWebhookTarget returns the non-secret target descriptor for send-only webhook channels.
func (b NotificationBot) FixedWebhookTarget(lang locale.Language) BotChat {
	switch b.ChannelKind() {
	case BotChannelSlackWebhook:
		return BotChat{ID: "webhook", Name: lang.Text("Slack 频道（Webhook）", "Slack channel (webhook)"), Type: "group"}
	case BotChannelDiscordWebhook:
		return BotChat{ID: "webhook", Name: lang.Text("Discord 频道（Webhook）", "Discord channel (webhook)"), Type: "group"}
	case BotChannelWebhook:
		name := lang.Text("自定义 Webhook", "Custom webhook")
		if b.Webhook != nil && strings.TrimSpace(b.Webhook.DisplayHost) != "" {
			name = b.Webhook.DisplayHost
		}
		return BotChat{ID: "webhook", Name: name, Type: "group"}
	default:
		return WeComWebhookTarget()
	}
}
```

Update `internal/domain/notification.go`:
- Add `WebhookSettings` struct and new fields on `NotificationBot`:
```go
type WebhookSettings struct {
	DisplayHost             string   `json:"displayHost,omitempty"`
	SigningSecretConfigured bool     `json:"signingSecretConfigured,omitempty"`
	HeaderNames             []string `json:"headerNames,omitempty"`
	BodyTemplate            string   `json:"bodyTemplate,omitempty"`
}
```
  Add on `NotificationBot`:
```go
	BotUsername     string           `json:"botUsername,omitempty"`
	DefaultLanguage string           `json:"defaultLanguage,omitempty"`
	AllowedChatIDs  []string         `json:"allowedChatIds,omitempty"`
	Webhook         *WebhookSettings `json:"webhook,omitempty"`
```
- Add constants:
```go
	BotChannelTelegram       = "telegram"
	BotChannelSlackWebhook   = "slack_webhook"
	BotChannelDiscordWebhook = "discord_webhook"
	BotChannelWebhook        = "webhook"
```
- Update `(b NotificationBot) ChannelKind()` switch to include `BotChannelTelegram`, `BotChannelSlackWebhook`, `BotChannelDiscordWebhook`, `BotChannelWebhook` (and remove duplicate `IsWebhook()` definition now in `channel_spec.go`).

Update `internal/domain/bot_mentions.go`:
```go
// NormalizeBotMentionsForChannel trims, de-duplicates, and validates mentions for kind.
func NormalizeBotMentionsForChannel(kind string, m BotMentions) (*BotMentions, error) {
	if !ChannelSpecFor(kind).SupportsMentions {
		if !m.Empty() {
			return nil, fmt.Errorf("channel %s does not support mentions", kind)
		}
		return nil, nil
	}
	if !ChannelSpecFor(kind).MentionUsesMobiles && len(m.Mobiles) > 0 {
		return nil, fmt.Errorf("当前渠道不支持通过手机号提醒成员")
	}
	return NormalizeBotMentions(m)
}
```

Update `internal/botinteraction/channel.go`:
- Add constants:
```go
	ChannelTelegram       = domain.BotChannelTelegram
	ChannelSlackWebhook   = domain.BotChannelSlackWebhook
	ChannelDiscordWebhook = domain.BotChannelDiscordWebhook
	ChannelWebhook        = domain.BotChannelWebhook
```
- Add `BotID string` and `BotUsername string` to `Verification`.
- Add `WebhookMeta` struct and `WebhookMeta *WebhookMeta` field to `OutboundMessage`:
```go
type WebhookMeta struct {
	Event       string
	BotID       string
	BotName     string
	ProjectID   string
	ProjectName string
	RunID       string
	SourceType  string
	SourceName  string
	DetailsURL  string
	Title       string
}
```

- [ ] **Step 4: Run domain & botinteraction compile check**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/domain ./internal/botinteraction -run 'TestChannelSpec|TestEffectiveLocale|TestNormalizeBotMentions'`
Expected: PASS.

- [ ] **Step 5: Commit Task 1**

```bash
cd LoopForge
git add internal/domain/channel_spec.go internal/domain/channel_spec_test.go internal/domain/notification.go internal/domain/bot_mentions.go internal/domain/bot_mentions_test.go internal/botinteraction/channel.go
git commit --only internal/domain/channel_spec.go internal/domain/channel_spec_test.go internal/domain/notification.go internal/domain/bot_mentions.go internal/domain/bot_mentions_test.go internal/botinteraction/channel.go -m "feat(domain): add global IM channel capability registry and localization"
```

---

### Task 2: Encrypted Structured Credential Bundles & Target Listing in `repo`

**Files:**
- Create: `internal/domain/webhook_credential.go`, `internal/domain/webhook_credential_test.go`
- Modify: `internal/repo/bot_credentials_test.go`, `internal/repo/notifications.go`, `internal/repo/notification_push.go`

**Interfaces:**
- Consumes: `domain.ChannelSpec`, `domain.WebhookSettings` (Task 1); `credcrypt.Keyring`, `UsersRepo.BotCredential` (`internal/repo/bot_credentials.go`).
- Produces:
  - `domain.WebhookCredential{URL, SigningSecret, Headers}`
  - `domain.EncodeWebhookCredential(WebhookCredential) (string, error)`, `domain.DecodeWebhookCredential(string) (WebhookCredential, error)`
  - `domain.MergeWebhookCredential(existing, patch WebhookCredential, clearSigningSecret, clearHeaders bool) WebhookCredential`
  - `domain.ValidateWebhookHeaders(headers map[string]string) (map[string]string, error)`
  - `domain.SanitizeWebhookSettings(cred WebhookCredential, bodyTemplate string) *WebhookSettings`
  - `(NotificationsRepo).BotGroupTargets(bot domain.NotificationBot) ([]domain.BotChat, error)`

- [ ] **Step 1: Write failing tests for webhook credential bundle & group targets**

Create `internal/domain/webhook_credential_test.go`:

```go
package domain

import (
	"reflect"
	"testing"
)

func TestWebhookCredentialEncodeMergeAndSanitize(t *testing.T) {
	headers, err := ValidateWebhookHeaders(map[string]string{
		"Authorization": "Bearer top-secret",
		"X-Team":        "platform",
	})
	if err != nil {
		t.Fatalf("ValidateWebhookHeaders: %v", err)
	}
	orig := WebhookCredential{
		URL:           "https://hooks.example.com/ingest?token=secret-query",
		SigningSecret: "hmac-secret-1",
		Headers:       headers,
	}
	encoded, err := EncodeWebhookCredential(orig)
	if err != nil {
		t.Fatalf("EncodeWebhookCredential: %v", err)
	}
	decoded, err := DecodeWebhookCredential(encoded)
	if err != nil || !reflect.DeepEqual(decoded, orig) {
		t.Fatalf("roundtrip = %+v, err=%v", decoded, err)
	}

	// Partial edit preserves URL, signing secret, and existing header values.
	merged := MergeWebhookCredential(orig, WebhookCredential{
		Headers: map[string]string{"Authorization": "", "X-New": "123"},
	}, false, false)
	if merged.URL != orig.URL || merged.SigningSecret != "hmac-secret-1" || merged.Headers["Authorization"] != "Bearer top-secret" || merged.Headers["X-New"] != "123" {
		t.Fatalf("merged = %+v", merged)
	}

	cleared := MergeWebhookCredential(orig, WebhookCredential{}, true, true)
	if cleared.SigningSecret != "" || len(cleared.Headers) != 0 || cleared.URL != orig.URL {
		t.Fatalf("cleared = %+v", cleared)
	}

	settings := SanitizeWebhookSettings(orig, `{"msg": {{toJson .Text}}}`)
	if settings.DisplayHost != "https://hooks.example.com/ingest" {
		t.Fatalf("DisplayHost leaked query or wrong: %q", settings.DisplayHost)
	}
	if !settings.SigningSecretConfigured || !reflect.DeepEqual(settings.HeaderNames, []string{"Authorization", "X-Team"}) {
		t.Fatalf("settings = %+v", settings)
	}

	for _, bad := range []map[string]string{
		{"Host": "evil.com"},
		{"X-LoopForge-Signature": "spoof"},
		{"X-Good": "line1\r\nEvil: 1"},
	} {
		if _, err := ValidateWebhookHeaders(bad); err == nil {
			t.Fatalf("expected error for invalid header %v", bad)
		}
	}
}
```

Add `TestWebhookBundleAndGroupTargets` to `internal/repo/bot_credentials_test.go`:

```go
func TestWebhookBundleAndGroupTargets(t *testing.T) {
	s, err := OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	s.SetCredentialKeyring(testKeyring(t, "a1"))
	cred := domain.WebhookCredential{
		URL:           "https://example.com/hook?key=secret",
		SigningSecret: "sig-secret",
		Headers:       map[string]string{"Authorization": "Bearer abc"},
	}
	raw, err := domain.EncodeWebhookCredential(cred)
	if err != nil {
		t.Fatal(err)
	}
	bot := domain.NotificationBot{
		ID:        "wh-1",
		ProjectID: "p",
		OwnerID:   1,
		Name:      "Generic",
		Channel:   domain.BotChannelWebhook,
		BotID:     "webhook-1234",
		Webhook:   domain.SanitizeWebhookSettings(cred, ""),
		Enabled:   true,
	}
	if err := s.SaveNotificationBot(bot, raw); err != nil {
		t.Fatal(err)
	}
	gotRaw, err := s.BotCredential("wh-1")
	if err != nil {
		t.Fatal(err)
	}
	gotCred, err := domain.DecodeWebhookCredential(gotRaw)
	if err != nil || gotCred.SigningSecret != "sig-secret" || gotCred.Headers["Authorization"] != "Bearer abc" {
		t.Fatalf("decoded = %+v, err=%v", gotCred, err)
	}

	tg := domain.NotificationBot{ID: "tg-1", ProjectID: "p", OwnerID: 1, Name: "TG", Channel: domain.BotChannelTelegram, BotID: "12345", Enabled: true, InteractionEnabled: true}
	if err := s.SaveNotificationBot(tg, "12345:token"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.EnqueueBotInteraction(domain.BotInteraction{ID: "m-1", BotID: "tg-1", ProjectID: "p", SenderID: "100", Content: "hi"}, "group", "-100999"); err != nil {
		t.Fatal(err)
	}
	groups, err := s.BotGroupTargets(tg)
	if err != nil || len(groups) != 1 || groups[0].ID != "-100999" || groups[0].Type != "group" {
		t.Fatalf("BotGroupTargets = %+v, err=%v", groups, err)
	}
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/domain ./internal/repo -run 'TestWebhookCredential|TestWebhookBundleAndGroupTargets'`
Expected: FAIL with undefined `WebhookCredential` and `BotGroupTargets`.

- [ ] **Step 3: Implement `webhook_credential.go` and update `repo/notifications.go` & `repo/notification_push.go`**

Create `internal/domain/webhook_credential.go`:

```go
package domain

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strings"
)

// WebhookCredential is the sealed secret bundle for generic outbound webhooks.
type WebhookCredential struct {
	URL           string            `json:"url"`
	SigningSecret string            `json:"signingSecret,omitempty"`
	Headers       map[string]string `json:"headers,omitempty"`
}

const maxWebhookCustomHeaders = 10

func EncodeWebhookCredential(c WebhookCredential) (string, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func DecodeWebhookCredential(raw string) (WebhookCredential, error) {
	var c WebhookCredential
	if err := json.Unmarshal([]byte(raw), &c); err != nil {
		return WebhookCredential{}, err
	}
	if strings.TrimSpace(c.URL) == "" {
		return WebhookCredential{}, errors.New("webhook url is missing")
	}
	return c, nil
}

// MergeWebhookCredential merges an edit request onto an existing decrypted bundle
// without wiping omitted secret fields unless explicitly cleared.
func MergeWebhookCredential(existing, patch WebhookCredential, clearSigningSecret, clearHeaders bool) WebhookCredential {
	out := WebhookCredential{
		URL:           strings.TrimSpace(patch.URL),
		SigningSecret: strings.TrimSpace(patch.SigningSecret),
	}
	if out.URL == "" {
		out.URL = existing.URL
	}
	switch {
	case clearSigningSecret:
		out.SigningSecret = ""
	case out.SigningSecret == "":
		out.SigningSecret = existing.SigningSecret
	}
	switch {
	case clearHeaders:
		out.Headers = nil
	case patch.Headers == nil:
		if len(existing.Headers) > 0 {
			out.Headers = make(map[string]string, len(existing.Headers))
			for k, v := range existing.Headers {
				out.Headers[k] = v
			}
		}
	default:
		out.Headers = make(map[string]string, len(patch.Headers))
		for k, v := range patch.Headers {
			key := strings.TrimSpace(k)
			if key == "" {
				continue
			}
			if v == "" {
				if prev, ok := lookupHeaderCaseInsensitive(existing.Headers, key); ok {
					out.Headers[key] = prev
					continue
				}
			}
			out.Headers[key] = v
		}
	}
	return out
}

func lookupHeaderCaseInsensitive(m map[string]string, target string) (string, bool) {
	for k, v := range m {
		if strings.EqualFold(k, target) {
			return v, true
		}
	}
	return "", false
}

// ValidateWebhookHeaders checks custom header names and values for safety.
func ValidateWebhookHeaders(headers map[string]string) (map[string]string, error) {
	if len(headers) == 0 {
		return nil, nil
	}
	if len(headers) > maxWebhookCustomHeaders {
		return nil, fmt.Errorf("at most %d custom headers are allowed", maxWebhookCustomHeaders)
	}
	out := make(map[string]string, len(headers))
	seen := make(map[string]bool, len(headers))
	for rawKey, val := range headers {
		key := strings.TrimSpace(rawKey)
		if key == "" || len(key) > 64 || !validHTTPToken(key) {
			return nil, fmt.Errorf("invalid header name %q", rawKey)
		}
		lower := strings.ToLower(key)
		if seen[lower] {
			return nil, fmt.Errorf("duplicate header name %q", key)
		}
		seen[lower] = true
		if isReservedWebhookHeader(lower) {
			return nil, fmt.Errorf("header %q cannot be overridden", key)
		}
		if strings.ContainsAny(val, "\r\n\x00") || len(val) > 1024 {
			return nil, fmt.Errorf("invalid value for header %q", key)
		}
		out[key] = val
	}
	return out, nil
}

func isReservedWebhookHeader(lower string) bool {
	switch lower {
	case "host", "content-length", "transfer-encoding", "connection", "user-agent", "content-type":
		return true
	}
	return strings.HasPrefix(lower, "x-loopforge-")
}

func validHTTPToken(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') {
			continue
		}
		switch c {
		case '!', '#', '$', '%', '&', '\'', '*', '+', '-', '.', '^', '_', '`', '|', '~':
			continue
		default:
			return false
		}
	}
	return true
}

// SanitizeWebhookSettings extracts non-secret display metadata for storage in NotificationBot.Payload.
func SanitizeWebhookSettings(cred WebhookCredential, bodyTemplate string) *WebhookSettings {
	names := make([]string, 0, len(cred.Headers))
	for k := range cred.Headers {
		names = append(names, k)
	}
	sort.Strings(names)
	return &WebhookSettings{
		DisplayHost:             SanitizedWebhookDisplayHost(cred.URL),
		SigningSecretConfigured: strings.TrimSpace(cred.SigningSecret) != "",
		HeaderNames:             names,
		BodyTemplate:            bodyTemplate,
	}
}

func SanitizedWebhookDisplayHost(rawURL string) string {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host + u.EscapedPath()
}
```

Update `internal/repo/notifications.go`:
- Line 90: keep verified target check only for DM targets on non-WeCom, non-webhook channels:
```go
		if b.Target != nil && b.ChannelKind() != domain.BotChannelWeCom && !b.IsWebhook() && b.Target.Type != "group" {
			target := *b.Target
			target.VerifiedAt = nil
			if binding, err := r.BotPushTarget(b, target.ID); err == nil {
				target.VerifiedAt = binding.TargetVerifiedAt
			}
			b.Target = &target
		}
```
- Line 849: replace `bot.IsWebhook()` with `bot.SupportsMentions()` and call `domain.NormalizeBotMentionsForChannel(bot.ChannelKind(), *binding.Mentions)`.
- Line 917: replace `!bot.IsWebhook()` with `!bot.SupportsMentions()`, and reject `Mobiles` when `!bot.MentionUsesMobiles()`.

Update `internal/repo/notification_push.go`:
Add `BotGroupTargets`:
```go
// BotGroupTargets lists group conversations observed by a channel supporting group targets.
func (r *NotificationsRepo) BotGroupTargets(bot domain.NotificationBot) ([]domain.BotChat, error) {
	if !bot.SupportsGroupTargets() {
		return nil, nil
	}
	var rows []botConversationRow
	if err := r.DB.Where("bot_id = ? AND chat_type = ?", bot.ID, "group").Order("updated_at DESC").Limit(200).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]domain.BotChat, 0, len(rows))
	for _, row := range rows {
		label := "Telegram group " + row.ChatID
		var verifiedAt *time.Time
		if bot.Target != nil && bot.Target.ID == row.ChatID && bot.Target.Type == "group" {
			if strings.TrimSpace(bot.Target.Name) != "" {
				label = bot.Target.Name
			}
			verifiedAt = bot.Target.VerifiedAt
		}
		out = append(out, domain.BotChat{ID: row.ChatID, Name: label, Type: "group", VerifiedAt: verifiedAt})
	}
	return out, nil
}
```

- [ ] **Step 4: Run tests to verify pass**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/domain ./internal/repo -run 'TestWebhookCredential|TestWebhookBundleAndGroupTargets|TestBotCredential'`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```bash
cd LoopForge
git add internal/domain/webhook_credential.go internal/domain/webhook_credential_test.go internal/repo/bot_credentials_test.go internal/repo/notifications.go internal/repo/notification_push.go
git commit --only internal/domain/webhook_credential.go internal/domain/webhook_credential_test.go internal/repo/bot_credentials_test.go internal/repo/notifications.go internal/repo/notification_push.go -m "feat(repo): store sealed webhook credential bundles and list group push targets"
```

---

### Task 3: Shared SSRF-Safe Dialer & Send-Only Webhooks (`slack_webhook`, `discord_webhook`, `webhook`)

**Files:**
- Create: `internal/botinteraction/ssrf.go`, `internal/botinteraction/channel_slack_webhook.go`, `internal/botinteraction/channel_discord_webhook.go`, `internal/botinteraction/channel_webhook.go`, `internal/botinteraction/channel_webhooks_test.go`
- Modify: `internal/botinteraction/service.go`, `internal/botinteraction/push.go`

**Interfaces:**
- Consumes: `domain.ChannelSpec`, `domain.WebhookCredential`, `domain.BotMentions`, `OutboundMessage`, `SendResult`.
- Produces:
  - `botinteraction.SlackWebhookURL(raw string) (string, error)`
  - `botinteraction.DiscordWebhookURL(raw string) (string, error)`
  - `botinteraction.ValidateGenericWebhookURL(raw, allowedHostsEnv string) (string, error)`
  - `botinteraction.ValidateGenericWebhookTemplate(tpl string) error`
  - `newSlackWebhookChannel()`, `newDiscordWebhookChannel()`, `newGenericWebhookChannel()` registered in `Service.New()`

- [ ] **Step 1: Write failing tests for SSRF, Slack, Discord, and Generic Webhooks**

Create `internal/botinteraction/channel_webhooks_test.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSlackWebhookURLAndPush(t *testing.T) {
	valid := "https://hooks.slack.com/services/" + "T00000001/" + "B00000002/" + "XXXXXXXXXXXXXXXXXXXXXXXX"
	if got, err := SlackWebhookURL(" " + valid + " "); err != nil || got != valid {
		t.Fatalf("SlackWebhookURL = %q, %v", got, err)
	}
	for _, bad := range []string{
		"",
		"http://hooks.slack.com/services/" + "T00000001/" + "B00000002/" + "XXXXXXXXXXXXXXXXXXXXXXXX",
		"https://evil.example/services/T00000001/B00000002/XXXXXXXXXXXXXXXXXXXXXXXX",
		"https://hooks.slack.com/services/T1/B2/short?x=1",
	} {
		if _, err := SlackWebhookURL(bad); err == nil {
			t.Fatalf("accepted invalid slack URL %q", bad)
		}
	}

	var status int
	var respBody string
	var gotPayload map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &gotPayload)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(respBody))
	}))
	defer srv.Close()

	ch := &slackWebhookChannel{http: srv.Client(), overrideEndpoint: srv.URL}
	status, respBody = 200, "ok"
	res := ch.Push(context.Background(), domain.NotificationBot{Channel: ChannelSlackWebhook}, Credential{Secret: valid}, OutboundMessage{
		Text:     "Build passed",
		Mentions: domain.BotMentions{UserIDs: []string{"U123456"}, All: true},
	})
	if res.Outcome != Delivered {
		t.Fatalf("res = %+v", res)
	}
	if !strings.Contains(gotPayload["text"].(string), "<@U123456>") || !strings.Contains(gotPayload["text"].(string), "<!channel>") {
		t.Fatalf("slack payload = %+v", gotPayload)
	}

	for _, tc := range []struct {
		code    int
		body    string
		outcome SendOutcome
	}{
		{429, "rate_limited", NotDelivered},
		{404, "no_service", Rejected},
		{502, "bad gateway", Unknown},
	} {
		status, respBody = tc.code, tc.body
		out := ch.Push(context.Background(), domain.NotificationBot{Channel: ChannelSlackWebhook}, Credential{Secret: valid}, OutboundMessage{Text: "hi"})
		if out.Outcome != tc.outcome {
			t.Fatalf("status %d -> %+v, want %s", tc.code, out, tc.outcome)
		}
	}
}

func TestDiscordWebhookURLAndPush(t *testing.T) {
	raw := "https://discordapp.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz/"
	want := "https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz"
	if got, err := DiscordWebhookURL(raw); err != nil || got != want {
		t.Fatalf("DiscordWebhookURL = %q, %v", got, err)
	}

	var gotQuery string
	var gotBody map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotQuery = r.URL.RawQuery
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &gotBody)
		w.WriteHeader(200)
		_, _ = w.Write([]byte(`{"id":"99887766"}`))
	}))
	defer srv.Close()

	ch := &discordWebhookChannel{http: srv.Client(), overrideEndpoint: srv.URL}
	res := ch.Push(context.Background(), domain.NotificationBot{Channel: ChannelDiscordWebhook}, Credential{Secret: want}, OutboundMessage{
		Text:        "Deploy failed",
		Mentions:    domain.BotMentions{UserIDs: []string{"111222333444555666"}},
		WebhookMeta: &WebhookMeta{Event: "failed", Title: "Deploy"},
	})
	if res.Outcome != Delivered || res.PlatformMessageID != "99887766" || gotQuery != "wait=true" {
		t.Fatalf("discord res = %+v, query=%q", res, gotQuery)
	}
	if !strings.Contains(gotBody["content"].(string), "<@111222333444555666>") {
		t.Fatalf("discord body = %+v", gotBody)
	}
}

func TestGenericWebhookSSRFTemplateAndHMAC(t *testing.T) {
	if err := ValidateGenericWebhookTemplate(`{"msg": {{toJson .Text}}}`); err != nil {
		t.Fatalf("valid template rejected: %v", err)
	}
	if err := ValidateGenericWebhookTemplate(`not json {{.Text}}`); err == nil {
		t.Fatal("non-JSON template accepted")
	}

	var gotSig, gotTS, gotEvent string
	var gotBody []byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotSig = r.Header.Get("X-LoopForge-Signature")
		gotTS = r.Header.Get("X-LoopForge-Timestamp")
		gotEvent = r.Header.Get("X-LoopForge-Event")
		gotBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(204)
	}))
	defer srv.Close()

	cred := domain.WebhookCredential{
		URL:           srv.URL + "/hook",
		SigningSecret: "super-secret",
		Headers:       map[string]string{"X-Custom": "alpha"},
	}
	rawCred, _ := domain.EncodeWebhookCredential(cred)

	// Blocked without allowlist because httptest binds to 127.0.0.1.
	blockedCh := newGenericWebhookChannelWithAllowlist("")
	if _, err := ValidateGenericWebhookURL(cred.URL, ""); err == nil {
		t.Fatal("expected http loopback URL to be rejected without allowlist")
	}
	resBlocked := blockedCh.Push(context.Background(), domain.NotificationBot{Channel: ChannelWebhook}, Credential{Secret: rawCred}, OutboundMessage{Text: "hi"})
	if resBlocked.Outcome != Rejected {
		t.Fatalf("expected SSRF block -> Rejected, got %+v", resBlocked)
	}

	// Permitted with explicit allowlist.
	allowedCh := newGenericWebhookChannelWithAllowlist("127.0.0.0/8")
	res := allowedCh.Push(context.Background(), domain.NotificationBot{
		ID:      "bot-wh",
		Name:    "Relay",
		Channel: ChannelWebhook,
		Webhook: &domain.WebhookSettings{BodyTemplate: `{"event": {{toJson .Event}}, "text": {{toJson .Text}}}`},
	}, Credential{Secret: rawCred}, OutboundMessage{
		InteractionID: "deliv-1",
		Text:          "Hello \"World\"",
		WebhookMeta:   &WebhookMeta{Event: "succeeded"},
	})
	if res.Outcome != Delivered || gotEvent != "succeeded" {
		t.Fatalf("allowed push = %+v, event=%q", res, gotEvent)
	}
	mac := hmac.New(sha256.New, []byte("super-secret"))
	mac.Write([]byte(gotTS + "."))
	mac.Write(gotBody)
	wantSig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	if gotSig != wantSig {
		t.Fatalf("signature = %q, want %q", gotSig, wantSig)
	}
	var parsed map[string]any
	if err := json.Unmarshal(gotBody, &parsed); err != nil || parsed["text"] != `Hello "World"` {
		t.Fatalf("body = %s, err=%v", gotBody, err)
	}
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/botinteraction -run 'TestSlackWebhook|TestDiscordWebhook|TestGenericWebhook'`
Expected: FAIL with undefined symbols.

- [ ] **Step 3: Implement `ssrf.go`, `channel_slack_webhook.go`, `channel_discord_webhook.go`, `channel_webhook.go`, and update `service.go` & `push.go`**

Create `internal/botinteraction/ssrf.go`:

```go
package botinteraction

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"strings"
	"time"
)

var ErrSSRFBlocked = errors.New("webhook target points to a blocked internal or private network address")

type webhookAllowlist struct {
	hosts []string
	cidrs []netip.Prefix
}

func parseWebhookAllowlist(raw string) webhookAllowlist {
	var out webhookAllowlist
	for _, entry := range strings.Split(raw, ",") {
		item := strings.ToLower(strings.TrimSpace(entry))
		if item == "" {
			continue
		}
		if p, err := netip.ParsePrefix(item); err == nil {
			out.cidrs = append(out.cidrs, p)
			continue
		}
		if addr, err := netip.ParseAddr(item); err == nil {
			out.cidrs = append(out.cidrs, netip.PrefixFrom(addr, addr.BitLen()))
			continue
		}
		out.hosts = append(out.hosts, item)
	}
	return out
}

func (a webhookAllowlist) allowsHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	if addr, err := netip.ParseAddr(h); err == nil {
		return a.allowsAddr(addr)
	}
	for _, pattern := range a.hosts {
		if pattern == h {
			return true
		}
		if strings.HasPrefix(pattern, "*.") && strings.HasSuffix(h, pattern[1:]) && len(h) > len(pattern[1:]) {
			return true
		}
	}
	return false
}

func (a webhookAllowlist) allowsAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	for _, c := range a.cidrs {
		if c.Contains(addr) {
			return true
		}
	}
	return false
}

func isBlockedIP(ip net.IP, allow webhookAllowlist, host string) bool {
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return true
	}
	addr = addr.Unmap()
	if allow.allowsAddr(addr) || allow.allowsHost(host) {
		return false
	}
	if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() || addr.IsInterfaceLocalMulticast() {
		return true
	}
	// Block CGNAT 100.64.0.0/10 and IPv6 site-local/benchmarking ranges.
	cgnat := netip.MustParsePrefix("100.64.0.0/10")
	return cgnat.Contains(addr)
}

func envWebhookAllowlist() string {
	return os.Getenv("AGENTFLOW_WEBHOOK_ALLOWED_HOSTS")
}

func newSSRFProtectedClient(timeout time.Duration, allowedEnv string) *http.Client {
	allow := parseWebhookAllowlist(allowedEnv)
	dialer := &net.Dialer{Timeout: 8 * time.Second, KeepAlive: 30 * time.Second}
	transport := &http.Transport{
		Proxy: nil,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			for _, ipAddr := range ips {
				if isBlockedIP(ipAddr.IP, allow, host) {
					return nil, ErrSSRFBlocked
				}
			}
			var lastErr error
			for _, ipAddr := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ipAddr.IP.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("no addresses resolved for %s", host)
			}
			return nil, lastErr
		},
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

// ValidateGenericWebhookURL checks scheme, format, and allowlist rules on save/send.
func ValidateGenericWebhookURL(raw, allowedEnv string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) == 0 || len(trimmed) > 512 {
		return "", errors.New("webhook URL must be 1 to 512 characters")
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Host == "" || u.User != nil || u.Fragment != "" {
		return "", errors.New("invalid webhook URL")
	}
	allow := parseWebhookAllowlist(allowedEnv)
	host := u.Hostname()
	switch strings.ToLower(u.Scheme) {
	case "https":
	case "http":
		if !allow.allowsHost(host) {
			return "", errors.New("webhook URL must use https:// (or be listed in AGENTFLOW_WEBHOOK_ALLOWED_HOSTS)")
		}
	default:
		return "", errors.New("webhook URL must use https://")
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		if isBlockedIP(addr.AsSlice(), allow, host) {
			return "", ErrSSRFBlocked
		}
	}
	return u.String(), nil
}
```

Create `internal/botinteraction/channel_slack_webhook.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const slackWebhookTextLimit = 38000

var (
	slackSegmentPattern = regexp.MustCompile(`^[A-Za-z0-9]{6,64}$`)
	errSlackWebhookURL  = errors.New("enter a valid Slack Incoming Webhook URL (https://hooks.slack.com/services/...)")
)

// SlackWebhookURL validates and normalizes a Slack Incoming Webhook URL.
func SlackWebhookURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	u, err := url.Parse(trimmed)
	if err != nil || u.Scheme != "https" || u.Host != "hooks.slack.com" || u.RawQuery != "" || u.User != nil || u.Fragment != "" {
		return "", errSlackWebhookURL
	}
	parts := strings.Split(strings.TrimPrefix(u.Path, "/"), "/")
	if len(parts) != 4 || parts[0] != "services" {
		return "", errSlackWebhookURL
	}
	for _, seg := range parts[1:] {
		if !slackSegmentPattern.MatchString(seg) {
			return "", errSlackWebhookURL
		}
	}
	return "https://hooks.slack.com" + u.Path, nil
}

type slackWebhookChannel struct {
	http             *http.Client
	overrideEndpoint string // tests only
}

func newSlackWebhookChannel() *slackWebhookChannel {
	return &slackWebhookChannel{
		http: &http.Client{
			Timeout: 15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (s *slackWebhookChannel) Kind() string { return ChannelSlackWebhook }

func (s *slackWebhookChannel) Verify(_ context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	_, err := SlackWebhookURL(cred.Secret)
	return Verification{}, err
}

func (s *slackWebhookChannel) Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error) {
	return nil, ErrChannelNotReady
}

func (s *slackWebhookChannel) Push(ctx context.Context, _ domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	target, err := SlackWebhookURL(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Slack webhook URL"}
	}
	if s.overrideEndpoint != "" {
		target = s.overrideEndpoint
	}
	text := strings.TrimSpace(msg.Markdown)
	if text == "" {
		text = msg.Text
	}
	var mentions []string
	for _, id := range msg.Mentions.UserIDs {
		mentions = append(mentions, "<@"+id+">")
	}
	if msg.Mentions.All {
		mentions = append(mentions, "<!channel>")
	}
	if len(mentions) > 0 {
		suffix := strings.Join(mentions, " ")
		text = truncateUTF8(text, slackWebhookTextLimit-len(suffix)-1) + "\n" + suffix
	} else {
		text = truncateUTF8(text, slackWebhookTextLimit)
	}
	raw, _ := json.Marshal(map[string]string{"text": text})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(raw))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build Slack webhook request"}
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.http.Do(req)
	if err != nil {
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Slack"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Slack webhook did not return a response; delivery status unknown"}
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	switch {
	case resp.StatusCode == http.StatusOK && strings.TrimSpace(string(data)) == "ok":
		return SendResult{Outcome: Delivered}
	case resp.StatusCode == http.StatusOK:
		return SendResult{Outcome: Delivered}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Slack rate limit exceeded; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Slack returned a server error; delivery status unknown"}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Slack rejected the webhook request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}
```

Create `internal/botinteraction/channel_discord_webhook.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const discordEmbedDescLimit = 4096

var (
	discordSnowflakePattern = regexp.MustCompile(`^[0-9]{15,25}$`)
	discordTokenPattern     = regexp.MustCompile(`^[A-Za-z0-9._-]{16,128}$`)
	errDiscordWebhookURL    = errors.New("enter a valid Discord Webhook URL (https://discord.com/api/webhooks/<id>/<token>)")
)

// DiscordWebhookURL validates and normalizes a Discord webhook URL.
func DiscordWebhookURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	u, err := url.Parse(trimmed)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Fragment != "" {
		return "", errDiscordWebhookURL
	}
	host := strings.ToLower(u.Host)
	if host == "discordapp.com" {
		host = "discord.com"
	}
	if host != "discord.com" {
		return "", errDiscordWebhookURL
	}
	trimmedPath := strings.Trim(u.Path, "/")
	parts := strings.Split(trimmedPath, "/")
	if len(parts) != 4 || parts[0] != "api" || parts[1] != "webhooks" {
		return "", errDiscordWebhookURL
	}
	if !discordSnowflakePattern.MatchString(parts[2]) || !discordTokenPattern.MatchString(parts[3]) {
		return "", errDiscordWebhookURL
	}
	return "https://discord.com/api/webhooks/" + parts[2] + "/" + parts[3], nil
}

type discordWebhookChannel struct {
	http             *http.Client
	overrideEndpoint string // tests only
}

func newDiscordWebhookChannel() *discordWebhookChannel {
	return &discordWebhookChannel{
		http: &http.Client{
			Timeout: 15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
}

func (d *discordWebhookChannel) Kind() string { return ChannelDiscordWebhook }

func (d *discordWebhookChannel) Verify(_ context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	_, err := DiscordWebhookURL(cred.Secret)
	return Verification{}, err
}

func (d *discordWebhookChannel) Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error) {
	return nil, ErrChannelNotReady
}

func discordEmbedColor(meta *WebhookMeta) int {
	if meta == nil {
		return 0x3B82F6
	}
	switch meta.Event {
	case "succeeded":
		return 0x22C55E
	case "failed":
		return 0xEF4444
	case "waiting", "waiting_reminder":
		return 0xF59E0B
	default:
		return 0x3B82F6
	}
}

func (d *discordWebhookChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	target, err := DiscordWebhookURL(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Discord webhook URL"}
	}
	if d.overrideEndpoint != "" {
		target = d.overrideEndpoint
	}
	desc := strings.TrimSpace(msg.Markdown)
	if desc == "" {
		desc = msg.Text
	}
	embed := map[string]any{
		"description": truncateUTF8(desc, discordEmbedDescLimit),
		"color":       discordEmbedColor(msg.WebhookMeta),
	}
	title := bot.Name
	if msg.WebhookMeta != nil {
		if strings.TrimSpace(msg.WebhookMeta.Title) != "" {
			title = msg.WebhookMeta.Title
		}
		if strings.TrimSpace(msg.WebhookMeta.DetailsURL) != "" {
			embed["url"] = msg.WebhookMeta.DetailsURL
		}
	}
	if strings.TrimSpace(title) != "" {
		embed["title"] = truncateUTF8(title, 256)
	}
	var mentions []string
	for _, id := range msg.Mentions.UserIDs {
		mentions = append(mentions, "<@"+id+">")
	}
	parse := []string{}
	if msg.Mentions.All {
		mentions = append(mentions, "@everyone")
		parse = append(parse, "everyone")
	}
	users := append([]string{}, msg.Mentions.UserIDs...)
	payload := map[string]any{
		"embeds": []map[string]any{embed},
		"allowed_mentions": map[string]any{
			"parse": parse,
			"users": users,
		},
	}
	if len(mentions) > 0 {
		payload["content"] = strings.Join(mentions, " ")
	}
	raw, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target+"?wait=true", bytes.NewReader(raw))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build Discord webhook request"}
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := d.http.Do(req)
	if err != nil {
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Discord"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Discord webhook did not return a response; delivery status unknown"}
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 16384))
	switch {
	case resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNoContent:
		var out struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(data, &out)
		return SendResult{Outcome: Delivered, PlatformMessageID: out.ID}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Discord rate limit exceeded; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Discord returned a server error; delivery status unknown"}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Discord rejected the webhook request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}
```

Create `internal/botinteraction/channel_webhook.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"text/template"
	"time"
)

const (
	genericWebhookMaxTemplateBytes = 8192
	genericWebhookMaxBodyBytes     = 65536
)

type webhookEnvelope struct {
	Event      string                  `json:"event"`
	DeliveryID string                  `json:"deliveryId"`
	Timestamp  string                  `json:"timestamp"`
	Bot        webhookBotPayload       `json:"bot"`
	Project    webhookProjectPayload   `json:"project"`
	Run        webhookRunPayload       `json:"run"`
	Text       string                  `json:"text"`
	Markdown   string                  `json:"markdown"`
	DetailsURL string                  `json:"detailsUrl"`
	Mentions   webhookMentionsPayload  `json:"mentions"`
}

type webhookBotPayload struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type webhookProjectPayload struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type webhookRunPayload struct {
	ID         string `json:"id"`
	SourceType string `json:"sourceType"`
	SourceName string `json:"sourceName"`
}

type webhookMentionsPayload struct {
	UserIDs []string `json:"userIds"`
	All     bool     `json:"all"`
}

var webhookTemplateFuncs = template.FuncMap{
	"toJson": func(v any) (string, error) {
		b, err := json.Marshal(v)
		if err != nil {
			return "", err
		}
		return string(b), nil
	},
	"truncate": func(n int, s string) string {
		if n <= 0 {
			return ""
		}
		return truncateUTF8(s, n)
	},
	"join": func(sep string, items []string) string {
		return strings.Join(items, sep)
	},
	"default": func(fallback, val string) string {
		if strings.TrimSpace(val) == "" {
			return fallback
		}
		return val
	},
	"upper": strings.ToUpper,
	"lower": strings.ToLower,
}

func parseWebhookTemplate(src string) (*template.Template, error) {
	if len(src) > genericWebhookMaxTemplateBytes {
		return nil, fmt.Errorf("body template exceeds %d bytes", genericWebhookMaxTemplateBytes)
	}
	return template.New("webhook").Funcs(webhookTemplateFuncs).Option("missingkey=zero").Parse(src)
}

// ValidateGenericWebhookTemplate ensures a user-provided template parses and produces valid JSON <= 64 KB.
func ValidateGenericWebhookTemplate(src string) error {
	if strings.TrimSpace(src) == "" {
		return nil
	}
	tpl, err := parseWebhookTemplate(src)
	if err != nil {
		return fmt.Errorf("invalid body template: %w", err)
	}
	sample := webhookEnvelope{
		Event:      "succeeded",
		DeliveryID: "deliv-sample",
		Timestamp:  "2026-12-14T00:00:00Z",
		Bot:        webhookBotPayload{ID: "bot-sample", Name: "Sample Bot"},
		Project:    webhookProjectPayload{ID: "proj-sample", Name: "Sample Project"},
		Run:        webhookRunPayload{ID: "run-sample", SourceType: "run", SourceName: "Sample LOOP"},
		Text:       "Sample notification body",
		Markdown:   "### Sample notification body",
		DetailsURL: "https://loopforge.example/#/runs/run-sample",
		Mentions:   webhookMentionsPayload{UserIDs: []string{"alice"}, All: false},
	}
	var buf bytes.Buffer
	if err := tpl.Execute(&buf, sample); err != nil {
		return fmt.Errorf("body template execution failed: %w", err)
	}
	if buf.Len() > genericWebhookMaxBodyBytes {
		return fmt.Errorf("rendered body exceeds %d bytes", genericWebhookMaxBodyBytes)
	}
	if !json.Valid(buf.Bytes()) {
		return errors.New("rendered body template must produce valid JSON")
	}
	return nil
}

type genericWebhookChannel struct {
	allowlist string
	http      *http.Client
}

func newGenericWebhookChannel() *genericWebhookChannel {
	return newGenericWebhookChannelWithAllowlist(envWebhookAllowlist())
}

func newGenericWebhookChannelWithAllowlist(allowlist string) *genericWebhookChannel {
	return &genericWebhookChannel{
		allowlist: allowlist,
		http:      newSSRFProtectedClient(15*time.Second, allowlist),
	}
}

func (g *genericWebhookChannel) Kind() string { return ChannelWebhook }

func (g *genericWebhookChannel) Verify(_ context.Context, bot domain.NotificationBot, cred Credential) (Verification, error) {
	parsed, err := domain.DecodeWebhookCredential(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	if _, err := ValidateGenericWebhookURL(parsed.URL, g.allowlist); err != nil {
		return Verification{}, err
	}
	if _, err := domain.ValidateWebhookHeaders(parsed.Headers); err != nil {
		return Verification{}, err
	}
	if bot.Webhook != nil {
		if err := ValidateGenericWebhookTemplate(bot.Webhook.BodyTemplate); err != nil {
			return Verification{}, err
		}
	}
	return Verification{}, nil
}

func (g *genericWebhookChannel) Connect(context.Context, domain.NotificationBot, Credential, InboundSink) (Conn, error) {
	return nil, ErrChannelNotReady
}

func buildGenericWebhookBody(bot domain.NotificationBot, msg OutboundMessage, now time.Time) ([]byte, string, error) {
	meta := WebhookMeta{}
	if msg.WebhookMeta != nil {
		meta = *msg.WebhookMeta
	}
	if meta.Event == "" {
		meta.Event = "notification"
	}
	if meta.BotID == "" {
		meta.BotID = bot.ID
	}
	if meta.BotName == "" {
		meta.BotName = bot.Name
	}
	if meta.ProjectID == "" {
		meta.ProjectID = bot.ProjectID
	}
	users := msg.Mentions.UserIDs
	if users == nil {
		users = []string{}
	}
	md := msg.Markdown
	if md == "" {
		md = msg.Text
	}
	env := webhookEnvelope{
		Event:      meta.Event,
		DeliveryID: msg.InteractionID,
		Timestamp:  now.UTC().Format(time.RFC3339),
		Bot:        webhookBotPayload{ID: meta.BotID, Name: meta.BotName},
		Project:    webhookProjectPayload{ID: meta.ProjectID, Name: meta.ProjectName},
		Run:        webhookRunPayload{ID: meta.RunID, SourceType: meta.SourceType, SourceName: meta.SourceName},
		Text:       msg.Text,
		Markdown:   md,
		DetailsURL: meta.DetailsURL,
		Mentions:   webhookMentionsPayload{UserIDs: users, All: msg.Mentions.All},
	}
	if bot.Webhook == nil || strings.TrimSpace(bot.Webhook.BodyTemplate) == "" {
		raw, err := json.Marshal(env)
		return raw, meta.Event, err
	}
	tpl, err := parseWebhookTemplate(bot.Webhook.BodyTemplate)
	if err != nil {
		return nil, meta.Event, err
	}
	var buf bytes.Buffer
	if err := tpl.Execute(&buf, env); err != nil {
		return nil, meta.Event, err
	}
	if buf.Len() > genericWebhookMaxBodyBytes || !json.Valid(buf.Bytes()) {
		return nil, meta.Event, errors.New("rendered webhook body is invalid or exceeds 64 KB")
	}
	return buf.Bytes(), meta.Event, nil
}

func (g *genericWebhookChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	parsed, err := domain.DecodeWebhookCredential(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid webhook credentials"}
	}
	target, err := ValidateGenericWebhookURL(parsed.URL, g.allowlist)
	if err != nil {
		code := "credential_invalid"
		if errors.Is(err, ErrSSRFBlocked) {
			code = "ssrf_blocked"
		}
		return SendResult{Outcome: Rejected, Code: code, SafeDetail: err.Error()}
	}
	now := time.Now().UTC()
	body, eventName, err := buildGenericWebhookBody(bot, msg, now)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "template_error", SafeDetail: err.Error()}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(body))
	if err != nil {
		return SendResult{Outcome: NotDelivered, Code: "request", SafeDetail: "Failed to build webhook request"}
	}
	for k, v := range parsed.Headers {
		req.Header.Set(k, v)
	}
	ts := strconv.FormatInt(now.Unix(), 10)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "LoopForge-Webhook/1.0")
	req.Header.Set("X-LoopForge-Event", eventName)
	req.Header.Set("X-LoopForge-Delivery", msg.InteractionID)
	req.Header.Set("X-LoopForge-Timestamp", ts)
	if strings.TrimSpace(parsed.SigningSecret) != "" {
		mac := hmac.New(sha256.New, []byte(parsed.SigningSecret))
		mac.Write([]byte(ts + "."))
		mac.Write(body)
		req.Header.Set("X-LoopForge-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	}
	resp, err := g.http.Do(req)
	if err != nil {
		if errors.Is(err, ErrSSRFBlocked) {
			return SendResult{Outcome: Rejected, Code: "ssrf_blocked", SafeDetail: ErrSSRFBlocked.Error()}
		}
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to webhook endpoint"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Webhook request did not return a response; delivery status unknown"}
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		return SendResult{Outcome: Delivered}
	case resp.StatusCode == http.StatusTooManyRequests:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Webhook endpoint returned HTTP 429; will retry"}
	case resp.StatusCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Webhook endpoint returned HTTP " + strconv.Itoa(resp.StatusCode)}
	default:
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(resp.StatusCode), SafeDetail: "Webhook endpoint rejected the request (HTTP " + strconv.Itoa(resp.StatusCode) + ")"}
	}
}
```

Update `internal/botinteraction/service.go` in `New()`:
```go
	s.channels[ChannelSlackWebhook] = newSlackWebhookChannel()
	s.channels[ChannelDiscordWebhook] = newDiscordWebhookChannel()
	s.channels[ChannelWebhook] = newGenericWebhookChannel()
```

Update `internal/botinteraction/push.go` line 45:
```go
func PushIdempotent(bot domain.NotificationBot) bool {
	return bot.PushIdempotent()
}
```

- [ ] **Step 4: Run tests to verify pass**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/botinteraction -run 'TestSlackWebhook|TestDiscordWebhook|TestGenericWebhook|TestWeComWebhook'`
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```bash
cd LoopForge
git add internal/botinteraction/ssrf.go internal/botinteraction/channel_slack_webhook.go internal/botinteraction/channel_discord_webhook.go internal/botinteraction/channel_webhook.go internal/botinteraction/channel_webhooks_test.go internal/botinteraction/service.go internal/botinteraction/push.go
git commit --only internal/botinteraction/ssrf.go internal/botinteraction/channel_slack_webhook.go internal/botinteraction/channel_discord_webhook.go internal/botinteraction/channel_webhook.go internal/botinteraction/channel_webhooks_test.go internal/botinteraction/service.go internal/botinteraction/push.go -m "feat(botinteraction): add Slack, Discord, and SSRF-safe generic outbound webhooks"
```

---

### Task 4: Telegram Core Adapter (`getMe`, `getUpdates`, Inbound Routing, Replies & Push)

**Files:**
- Create: `internal/botinteraction/channel_telegram.go`, `internal/botinteraction/channel_telegram_test.go`
- Modify: `internal/botinteraction/service.go`, `internal/botinteraction/inbound.go`, `internal/botinteraction/delivery.go`

**Interfaces:**
- Consumes: `domain.NotificationBot`, `Channel`, `Conn`, `PushSender`, `InboundEvent`, `OutboundMessage`, `SendResult`.
- Produces:
  - `botinteraction.ValidateTelegramToken(raw string) (string, error)`
  - `newTelegramChannel()` registered in `Service.New()` for `ChannelTelegram`
  - `allowedChatGate(bot, ev)` and localized notices via `bot.EffectiveLocale(...)` in `internal/botinteraction/inbound.go`

- [ ] **Step 1: Write failing Telegram core adapter tests**

Create `internal/botinteraction/channel_telegram_test.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

const testTelegramToken = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"

func TestValidateTelegramToken(t *testing.T) {
	if got, err := ValidateTelegramToken(" " + testTelegramToken + " "); err != nil || got != testTelegramToken {
		t.Fatalf("ValidateTelegramToken = %q, %v", got, err)
	}
	for _, bad := range []string{"", "not-a-token", "12345:short", "abc:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"} {
		if _, err := ValidateTelegramToken(bad); err == nil {
			t.Fatalf("accepted invalid token %q", bad)
		}
	}
}

func TestTelegramVerifyAndLongPollingLifecycle(t *testing.T) {
	var mu sync.Mutex
	var offsets []int64
	var failOnce = true
	var sent []map[string]any
	var deletedWebhook bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/getMe"):
			_, _ = w.Write([]byte(`{"ok":true,"result":{"id":123456789,"is_bot":true,"username":"loopforge_test_bot"}}`))
		case strings.HasSuffix(r.URL.Path, "/deleteWebhook"):
			deletedWebhook = true
			_, _ = w.Write([]byte(`{"ok":true,"result":true}`))
		case strings.HasSuffix(r.URL.Path, "/getUpdates"):
			var req struct {
				Offset int64 `json:"offset"`
			}
			raw, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(raw, &req)
			mu.Lock()
			offsets = append(offsets, req.Offset)
			mu.Unlock()
			if req.Offset == 0 {
				_, _ = w.Write([]byte(`{"ok":true,"result":[{"update_id":101,"message":{"message_id":55,"from":{"id":777,"username":"alice"},"chat":{"id":-10042,"type":"supergroup"},"text":"@loopforge_test_bot check status","entities":[{"type":"mention","offset":0,"length":19}],"reply_to_message":{"message_id":40,"from":{"id":999}}}}]}`))
				return
			}
			select {
			case <-r.Context().Done():
			case <-time.After(150 * time.Millisecond):
				_, _ = w.Write([]byte(`{"ok":true,"result":[]}`))
			}
		case strings.HasSuffix(r.URL.Path, "/sendMessage"):
			var body map[string]any
			raw, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(raw, &body)
			mu.Lock()
			sent = append(sent, body)
			mu.Unlock()
			_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":88,"chat":{"id":-10042}}}`))
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()

	ch := &telegramChannel{base: srv.URL, http: srv.Client(), pollHTTP: srv.Client(), pollTimeout: 1}
	bot := domain.NotificationBot{ID: "tg-bot", Channel: ChannelTelegram, BotID: "123456789", BotUsername: "loopforge_test_bot"}
	v, err := ch.Verify(context.Background(), bot, Credential{Secret: testTelegramToken})
	if err != nil || v.BotID != "123456789" || v.BotUsername != "loopforge_test_bot" {
		t.Fatalf("Verify = %+v, err=%v", v, err)
	}

	gotEvents := make(chan InboundEvent, 4)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	conn, err := ch.Connect(ctx, bot, Credential{Secret: testTelegramToken}, func(_ context.Context, ev InboundEvent) (InboundAck, error) {
		mu.Lock()
		shouldFail := failOnce
		failOnce = false
		mu.Unlock()
		if shouldFail {
			return InboundAck{}, errors.New("transient db error")
		}
		gotEvents <- ev
		return InboundAck{Accepted: true, InteractionID: "int-1"}, nil
	})
	if err != nil {
		t.Fatalf("Connect: %v", err)
	}
	defer conn.Close()

	select {
	case ev := <-gotEvents:
		if ev.SenderID != "777" || ev.ChatID != "-10042" || ev.ChatType != "group" || !ev.Mentioned || ev.Text != "check status" || ev.ParentID != "-10042:40" || ev.MessageID != "-10042:55" {
			t.Fatalf("unexpected inbound event: %+v", ev)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for inbound event")
	}
	if !deletedWebhook {
		t.Fatal("expected deleteWebhook call on connect")
	}
	mu.Lock()
	if len(offsets) < 2 || offsets[0] != 0 || offsets[1] != 0 {
		t.Fatalf("expected offset 0 to be retried after sink failure, got %v", offsets)
	}
	mu.Unlock()

	res := conn.Reply(context.Background(), OutboundMessage{
		ChatID: "-10042",
		Text:   "All green <ok> & ready",
		Route:  ReplyRoute{MessageID: "55"},
	})
	if res.Outcome != Delivered || res.PlatformMessageID != "-10042:88" {
		t.Fatalf("Reply = %+v", res)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(sent) != 1 || sent[0]["parse_mode"] != "HTML" || !strings.Contains(sent[0]["text"].(string), "&lt;ok&gt; &amp; ready") {
		t.Fatalf("sent payload = %+v", sent)
	}
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/botinteraction -run 'TestValidateTelegramToken|TestTelegramVerifyAndLongPollingLifecycle'`
Expected: FAIL with undefined `ValidateTelegramToken` and `telegramChannel`.

- [ ] **Step 3: Implement `channel_telegram.go`, register in `service.go`, update `inbound.go` & `delivery.go`**

Create `internal/botinteraction/channel_telegram.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	telegramDefaultAPI   = "https://api.telegram.org"
	telegramTextLimit    = 4096
	telegramMaxResponse  = 256 << 10
	telegramDefaultPollS = 25
)

var (
	telegramTokenPattern = regexp.MustCompile(`^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$`)
	errTelegramToken     = errors.New("enter a valid Telegram Bot Token from @BotFather")
)

func ValidateTelegramToken(raw string) (string, error) {
	token := strings.TrimSpace(raw)
	if !telegramTokenPattern.MatchString(token) {
		return "", errTelegramToken
	}
	return token, nil
}

type telegramChannel struct {
	svc         *Service
	base        string
	http        *http.Client
	pollHTTP    *http.Client
	pollTimeout int
}

func newTelegramChannel(svc *Service) *telegramChannel {
	noRedirect := func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &telegramChannel{
		svc:         svc,
		base:        telegramDefaultAPI,
		http:        &http.Client{Timeout: sendTimeout, CheckRedirect: noRedirect},
		pollHTTP:    &http.Client{Timeout: 35 * time.Second, CheckRedirect: noRedirect},
		pollTimeout: telegramDefaultPollS,
	}
}

func (t *telegramChannel) Kind() string { return ChannelTelegram }

func (t *telegramChannel) call(ctx context.Context, client *http.Client, token, method string, payload any) (int, []byte, error) {
	var body io.Reader
	httpMethod := http.MethodGet
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return 0, nil, err
		}
		body = bytes.NewReader(raw)
		httpMethod = http.MethodPost
	}
	target := strings.TrimRight(t.base, "/") + "/bot" + token + "/" + method
	req, err := http.NewRequestWithContext(ctx, httpMethod, target, body)
	if err != nil {
		return 0, nil, err
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, telegramMaxResponse))
	return resp.StatusCode, data, err
}

func (t *telegramChannel) Verify(ctx context.Context, _ domain.NotificationBot, cred Credential) (Verification, error) {
	token, err := ValidateTelegramToken(cred.Secret)
	if err != nil {
		return Verification{}, err
	}
	status, data, err := t.call(ctx, t.http, token, "getMe", nil)
	if err != nil {
		return Verification{}, errors.New("Telegram Bot API is unreachable; please try again")
	}
	var out struct {
		OK          bool   `json:"ok"`
		ErrorCode   int    `json:"error_code"`
		Description string `json:"description"`
		Result      struct {
			ID       int64  `json:"id"`
			Username string `json:"username"`
		} `json:"result"`
	}
	if json.Unmarshal(data, &out) != nil || status != http.StatusOK || !out.OK || out.Result.ID == 0 {
		return Verification{}, errors.New("Telegram rejected the Bot Token")
	}
	return Verification{
		BotID:       strconv.FormatInt(out.Result.ID, 10),
		BotUsername: out.Result.Username,
	}, nil
}

type telegramConn struct {
	ch     *telegramChannel
	bot    domain.NotificationBot
	token  string
	cancel context.CancelFunc
	done   chan struct{}
	once   sync.Once
}

func (c *telegramConn) Done() <-chan struct{} { return c.done }
func (c *telegramConn) Close() error {
	c.cancel()
	c.once.Do(func() { close(c.done) })
	return nil
}

type telegramUser struct {
	ID        int64  `json:"id"`
	IsBot     bool   `json:"is_bot"`
	Username  string `json:"username"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
}

type telegramChat struct {
	ID    int64  `json:"id"`
	Type  string `json:"type"`
	Title string `json:"title"`
}

type telegramEntity struct {
	Type   string `json:"type"`
	Offset int    `json:"offset"`
	Length int    `json:"length"`
}

type telegramMessage struct {
	MessageID       int64            `json:"message_id"`
	From            *telegramUser    `json:"from"`
	Chat            telegramChat     `json:"chat"`
	Text            string           `json:"text"`
	Caption         string           `json:"caption"`
	Entities        []telegramEntity `json:"entities"`
	CaptionEntities []telegramEntity `json:"caption_entities"`
	ReplyToMessage  *telegramMessage `json:"reply_to_message"`
}

type telegramCallbackQuery struct {
	ID      string           `json:"id"`
	From    telegramUser     `json:"from"`
	Message *telegramMessage `json:"message"`
	Data    string           `json:"data"`
}

type telegramUpdate struct {
	UpdateID      int64                  `json:"update_id"`
	Message       *telegramMessage       `json:"message"`
	CallbackQuery *telegramCallbackQuery `json:"callback_query"`
}

func (t *telegramChannel) Connect(ctx context.Context, bot domain.NotificationBot, cred Credential, sink InboundSink) (Conn, error) {
	token, err := ValidateTelegramToken(cred.Secret)
	if err != nil {
		return nil, err
	}
	connCtx, cancel := context.WithCancel(ctx)
	conn := &telegramConn{ch: t, bot: bot, token: token, cancel: cancel, done: make(chan struct{})}
	_, _, _ = t.call(connCtx, t.http, token, "deleteWebhook", map[string]any{"drop_pending_updates": false})
	go conn.pollLoop(connCtx, sink)
	return conn, nil
}

func (c *telegramConn) pollLoop(ctx context.Context, sink InboundSink) {
	defer c.once.Do(func() { close(c.done) })
	var offset int64
	for ctx.Err() == nil {
		status, data, err := c.ch.call(ctx, c.ch.pollHTTP, c.token, "getUpdates", map[string]any{
			"offset":          offset,
			"timeout":         c.ch.pollTimeout,
			"allowed_updates": []string{"message", "callback_query"},
		})
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
				continue
			}
		}
		if status == http.StatusConflict || status == http.StatusUnauthorized {
			return
		}
		var rsp struct {
			OK     bool             `json:"ok"`
			Result []telegramUpdate `json:"result"`
		}
		if json.Unmarshal(data, &rsp) != nil || !rsp.OK {
			select {
			case <-ctx.Done():
				return
			case <-time.After(2 * time.Second):
				continue
			}
		}
		for _, upd := range rsp.Result {
			if upd.Message != nil {
				if ev, ok := telegramMessageEvent(c.bot, upd.UpdateID, upd.Message); ok {
					if _, err := sink(ctx, ev); err != nil {
						goto retrySleep
					}
				}
			}
			offset = upd.UpdateID + 1
		}
		continue
	retrySleep:
		select {
		case <-ctx.Done():
			return
		case <-time.After(1 * time.Second):
		}
	}
}

func telegramDisplayName(u *telegramUser) string {
	if u == nil {
		return ""
	}
	if strings.TrimSpace(u.Username) != "" {
		return "@" + strings.TrimSpace(u.Username)
	}
	return truncate(strings.TrimSpace(strings.TrimSpace(u.FirstName)+" "+strings.TrimSpace(u.LastName)), 191)
}

func telegramMessageEvent(bot domain.NotificationBot, updateID int64, msg *telegramMessage) (InboundEvent, bool) {
	if msg == nil || msg.From == nil || msg.From.IsBot {
		return InboundEvent{}, false
	}
	chatType := ""
	switch msg.Chat.Type {
	case "private":
		chatType = "single"
	case "group", "supergroup":
		chatType = "group"
	default:
		return InboundEvent{}, false
	}
	chatID := strconv.FormatInt(msg.Chat.ID, 10)
	msgID := strconv.FormatInt(msg.MessageID, 10)
	text := msg.Text
	msgType := "text"
	if strings.TrimSpace(text) == "" {
		msgType = "unsupported"
	}
	mentioned := chatType == "single"
	if chatType == "group" {
		if msg.ReplyToMessage != nil && msg.ReplyToMessage.From != nil && strconv.FormatInt(msg.ReplyToMessage.From.ID, 10) == bot.BotID {
			mentioned = true
		}
		if bot.BotUsername != "" && msg.Text != "" {
			target := "@" + strings.ToLower(bot.BotUsername)
			for _, ent := range msg.Entities {
				if ent.Type != "mention" && ent.Type != "bot_command" {
					continue
				}
				sub := telegramUTF16Slice(msg.Text, ent.Offset, ent.Length)
				if strings.EqualFold(sub, target) || strings.HasSuffix(strings.ToLower(sub), target) {
					mentioned = true
					if ent.Type == "mention" {
						text = strings.TrimSpace(strings.Replace(text, sub, "", 1))
					} else {
						text = strings.TrimSpace(strings.Replace(text, target, "", 1))
					}
					break
				}
			}
		}
	}
	parentID := ""
	if msg.ReplyToMessage != nil && msg.ReplyToMessage.MessageID != 0 {
		parentID = chatID + ":" + strconv.FormatInt(msg.ReplyToMessage.MessageID, 10)
	}
	return InboundEvent{
		Channel:    ChannelTelegram,
		AppID:      bot.BotID,
		EventID:    strconv.FormatInt(updateID, 10),
		MessageID:  chatID + ":" + msgID,
		SenderID:   strconv.FormatInt(msg.From.ID, 10),
		SenderName: telegramDisplayName(msg.From),
		ChatID:     chatID,
		ChatType:   chatType,
		MsgType:    msgType,
		Text:       text,
		Mentioned:  mentioned,
		ParentID:   parentID,
		Route:      ReplyRoute{MessageID: msgID},
	}, true
}

func telegramUTF16Slice(s string, offset, length int) string {
	if offset < 0 || length <= 0 {
		return ""
	}
	var pos, start, end int
	start, end = -1, -1
	for idx, r := range s {
		if pos == offset {
			start = idx
		}
		step := 1
		if r >= 0x10000 {
			step = 2
		}
		pos += step
		if start >= 0 && pos >= offset+length {
			end = idx + utf8.RuneLen(r)
			break
		}
	}
	if start < 0 {
		return ""
	}
	if end < 0 {
		end = len(s)
	}
	return s[start:end]
}

func (c *telegramConn) Reply(ctx context.Context, msg OutboundMessage) SendResult {
	return c.ch.sendMessage(ctx, c.bot, c.token, msg)
}

func (t *telegramChannel) Push(ctx context.Context, bot domain.NotificationBot, cred Credential, msg OutboundMessage) SendResult {
	token, err := ValidateTelegramToken(cred.Secret)
	if err != nil {
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Invalid Telegram Bot Token"}
	}
	return t.sendMessage(ctx, bot, token, msg)
}

func (t *telegramChannel) sendMessage(ctx context.Context, bot domain.NotificationBot, token string, msg OutboundMessage) SendResult {
	if strings.TrimSpace(msg.ChatID) == "" {
		return SendResult{Outcome: Rejected, Code: "target_missing", SafeDetail: "Missing Telegram chat ID"}
	}
	chunks := splitTelegramText(msg.Text, telegramTextLimit)
	var lastMsgID string
	for i, chunk := range chunks {
		body := map[string]any{
			"chat_id":    msg.ChatID,
			"text":       html.EscapeString(chunk),
			"parse_mode": "HTML",
		}
		if i == 0 {
			if replyID, err := strconv.ParseInt(strings.TrimSpace(msg.Route.MessageID), 10, 64); err == nil && replyID > 0 {
				body["reply_to_message_id"] = replyID
				body["allow_sending_without_reply"] = true
			}
		}
		res := t.postSendMessage(ctx, token, body, chunk)
		if res.Outcome != Delivered {
			return res
		}
		lastMsgID = res.PlatformMessageID
	}
	return SendResult{Outcome: Delivered, PlatformMessageID: lastMsgID}
}

func (t *telegramChannel) postSendMessage(ctx context.Context, token string, body map[string]any, plainFallback string) SendResult {
	status, data, err := t.call(ctx, t.http, token, "sendMessage", body)
	if err == nil && status == http.StatusBadRequest && strings.Contains(string(data), "parse entities") && plainFallback != "" {
		delete(body, "parse_mode")
		body["text"] = plainFallback
		status, data, err = t.call(ctx, t.http, token, "sendMessage", body)
	}
	return classifyTelegramSend(status, data, err, fmt.Sprint(body["chat_id"]))
}

func classifyTelegramSend(status int, data []byte, err error, chatID string) SendResult {
	if err != nil {
		var op *net.OpError
		var dns *net.DNSError
		if (errors.As(err, &op) && op.Op == "dial") || errors.As(err, &dns) {
			return SendResult{Outcome: NotDelivered, Code: "dial_failed", Retryable: true, SafeDetail: "Unable to connect to Telegram API"}
		}
		return SendResult{Outcome: Unknown, Code: "transport", SafeDetail: "Telegram send did not confirm delivery"}
	}
	var out struct {
		OK          bool   `json:"ok"`
		ErrorCode   int    `json:"error_code"`
		Description string `json:"description"`
		Parameters  *struct {
			RetryAfter int `json:"retry_after"`
		} `json:"parameters"`
		Result *struct {
			MessageID int64 `json:"message_id"`
			Chat      struct {
				ID int64 `json:"id"`
			} `json:"chat"`
		} `json:"result"`
	}
	_ = json.Unmarshal(data, &out)
	switch {
	case status == http.StatusOK && out.OK:
		msgID := ""
		if out.Result != nil && out.Result.MessageID != 0 {
			cid := chatID
			if out.Result.Chat.ID != 0 {
				cid = strconv.FormatInt(out.Result.Chat.ID, 10)
			}
			msgID = cid + ":" + strconv.FormatInt(out.Result.MessageID, 10)
		}
		return SendResult{Outcome: Delivered, PlatformMessageID: msgID}
	case status == http.StatusTooManyRequests || out.ErrorCode == 429:
		return SendResult{Outcome: NotDelivered, Code: "429", Retryable: true, SafeDetail: "Telegram rate limit exceeded; will retry"}
	case status >= 500 || out.ErrorCode >= 500:
		return SendResult{Outcome: Unknown, Code: strconv.Itoa(max(status, out.ErrorCode)), SafeDetail: "Telegram server error; delivery unknown"}
	case status == http.StatusUnauthorized || out.ErrorCode == 401:
		return SendResult{Outcome: Rejected, Code: "credential_invalid", SafeDetail: "Telegram Bot Token was rejected"}
	default:
		detail := strings.TrimSpace(out.Description)
		if detail == "" {
			detail = fmt.Sprintf("Telegram rejected the message (HTTP %d)", status)
		}
		return SendResult{Outcome: Rejected, Code: strconv.Itoa(max(status, out.ErrorCode)), SafeDetail: detail}
	}
}

func splitTelegramText(s string, maxRunes int) []string {
	if utf8.RuneCountInString(s) <= maxRunes {
		return []string{s}
	}
	var parts []string
	rem := s
	for len(rem) > 0 {
		if utf8.RuneCountInString(rem) <= maxRunes {
			parts = append(parts, rem)
			break
		}
		count, cut := 0, len(rem)
		lastNewline := -1
		for idx, r := range rem {
			if r == '\n' {
				lastNewline = idx
			}
			count++
			if count >= maxRunes {
				cut = idx
				break
			}
		}
		if lastNewline > cut/2 {
			cut = lastNewline + 1
		}
		parts = append(parts, strings.TrimSpace(rem[:cut]))
		rem = strings.TrimSpace(rem[cut:])
	}
	return parts
}
```

Update `internal/botinteraction/service.go`, `internal/botinteraction/inbound.go`, and `internal/botinteraction/delivery.go`:
- `service.go`: add `s.channels[ChannelTelegram] = newTelegramChannel(s)` in `New()`.
- `delivery.go`: change `sendPolicy` to `return repo.BotSendPolicy{Idempotent: bot.PushIdempotent()}`.
- `inbound.go`:
  - Add `allowedChatGate(bot domain.NotificationBot, ev InboundEvent) bool`: returns `true` when `len(bot.AllowedChatIDs) == 0`, else checks whether `ev.ChatID` or `ev.SenderID` is in `bot.AllowedChatIDs` (trimmed).
  - In `accept()`:
    - Replace `if bot.ChannelKind() != domain.BotChannelWeCom {` with `if bot.ChannelKind() != domain.BotChannelWeCom {` keeping group mention/node-question check and non-text/length check, while gating `tenantGate` specifically on `if bot.RequiresTenantLock() { ... }` and calling `if !allowedChatGate(bot, ev) { return s.ignore(ev, "chat_not_allowed"), nil }`.
    - Localize `noticeUnsupported`, `noticeTooLong`, and `/start` greeting for already-bound DM users using `lang := bot.EffectiveLocale(ev.Text)`:
      - `lang.Text(noticeUnsupported, "Only text messages are supported right now. Please send text.")`
      - `lang.Text(noticeTooLong, "Message exceeds 8000 characters. Please shorten it and try again.")`
      - If `bot.ChannelKind() == ChannelTelegram && ev.ChatType == "single" && (strings.TrimSpace(ev.Text) == "/start" || strings.HasPrefix(strings.TrimSpace(ev.Text), "/start "))`: if `_, err := s.Store.BotUserBinding(bot.IdentityScope(), ev.SenderID); err == nil` → `return s.enqueueNotice(item, ev, lang.Text("机器人已连接，直接发送问题即可开始对话；发送 /unbind 可解除绑定。", "Bot connected. Send any question to start chatting, or /unbind to unlink your account."))` (else fall through so unbound `/start` triggers the normal bind link).

- [ ] **Step 4: Run Telegram core tests**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/botinteraction -run 'TestValidateTelegramToken|TestTelegramVerifyAndLongPollingLifecycle'`
Expected: PASS.

- [ ] **Step 5: Commit Task 4**

```bash
cd LoopForge
git add internal/botinteraction/channel_telegram.go internal/botinteraction/channel_telegram_test.go internal/botinteraction/service.go internal/botinteraction/inbound.go internal/botinteraction/delivery.go
git commit --only internal/botinteraction/channel_telegram.go internal/botinteraction/channel_telegram_test.go internal/botinteraction/service.go internal/botinteraction/inbound.go internal/botinteraction/delivery.go -m "feat(botinteraction): add Telegram Bot API long-polling adapter and allowlist"
```

---

### Task 5: Telegram Interactive Card Parity (Inline Keyboards, <= 64-Byte Callbacks & Draft Pickers)

**Files:**
- Create: `internal/botinteraction/channel_telegram_cards.go`, `internal/botinteraction/channel_telegram_cards_test.go`
- Modify: `internal/botinteraction/channel_telegram.go`, `internal/botinteraction/service.go`, `internal/botinteraction/inbound.go`, `internal/botinteraction/clarify_card.go`

**Interfaces:**
- Consumes: `PushCard`, `PushCardSelect`, `InboundAck`, `BotPendingDraft`, `BotClarifySession` (`internal/botinteraction/push_card.go`, `clarify_card.go`).
- Produces:
  - `telegramCardHTML(card *PushCard, lang locale.Language) string`
  - `telegramCardKeyboard(card *PushCard, picker string) [][]telegramInlineButton`
  - `decodeTelegramCallback(data string) (InboundEvent, telegramPickerIntent, bool)`

- [ ] **Step 1: Write failing tests for Telegram inline keyboards, 64-byte cap, draft picker & callbacks**

Create `internal/botinteraction/channel_telegram_cards_test.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"agentflow/internal/locale"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTelegramCardEncodingRespects64ByteLimit(t *testing.T) {
	card := &PushCard{
		DeliveryID: "deliv-1234567890abcdef",
		Tag:        "Approval Required",
		Title:      "Deploy <prod> & verify",
		Reason:     "Waiting on gate",
		Required:   "Owner approval",
		Rows:       [][2]string{{"LOOP", "Release v2"}},
		Actions: []PushCardAction{
			{Key: "approve", Text: "Approve"},
			{Key: "reject", Text: "Reject", Danger: true},
		},
		DetailsURL: "https://loopforge.example/#/runs/r1",
	}
	text := telegramCardHTML(card, locale.English)
	if !strings.Contains(text, "<b>Deploy &lt;prod&gt; &amp; verify</b>") {
		t.Fatalf("escaped HTML = %q", text)
	}
	kb := telegramCardKeyboard(card, "")
	if len(kb) < 2 {
		t.Fatalf("keyboard rows = %+v", kb)
	}
	for _, row := range kb {
		for _, btn := range row {
			if len(btn.CallbackData) > 64 {
				t.Fatalf("callback_data %q exceeds 64 bytes (%d)", btn.CallbackData, len(btn.CallbackData))
			}
		}
	}
	ev, picker, ok := decodeTelegramCallback(kb[0][0].CallbackData)
	if !ok || picker != "" || ev.Action != "approve" || ev.DeliveryID != card.DeliveryID {
		t.Fatalf("decoded = %+v, picker=%q, ok=%v", ev, picker, ok)
	}

	// Draft card with selects renders summary toggle buttons and picker sub-views.
	draftCard := &PushCard{
		DraftID: "draft-9988776655443322",
		Title:   "Confirm write operation",
		Selects: []*PushCardSelect{
			{Key: DraftActionRepo, Label: "Repository", Initial: "api", Options: []PushCardOption{{Value: "api", Text: "api"}, {Value: "web", Text: "web"}}},
			{Key: DraftActionSOP, Label: "LOOP", Initial: "bugfix", Options: []PushCardOption{{Value: "bugfix", Text: "bugfix"}}},
		},
		Actions: []PushCardAction{
			{Key: DraftActionConfirm, Text: "Confirm"},
			{Key: DraftActionCancel, Text: "Cancel", Danger: true},
		},
	}
	mainKB := telegramCardKeyboard(draftCard, "")
	if mainKB[0][0].CallbackData != "d|sr|draft-9988776655443322" {
		t.Fatalf("expected repo picker toggle button, got %+v", mainKB[0][0])
	}
	repoKB := telegramCardKeyboard(draftCard, DraftActionRepo)
	if repoKB[0][0].CallbackData != "d|pr|draft-9988776655443322|0" || repoKB[len(repoKB)-1][0].CallbackData != "d|bk|draft-9988776655443322" {
		t.Fatalf("repo picker kb = %+v", repoKB)
	}
	evPick, _, ok := decodeTelegramCallback("d|pr|draft-9988776655443322|1")
	if !ok || evPick.Action != DraftActionRepo || evPick.Option != "#1" || evPick.DeliveryID != "draft-9988776655443322" {
		t.Fatalf("decoded pick = %+v, ok=%v", evPick, ok)
	}
}

func TestTelegramCallbackAnswersAndEditsMessageInPlace(t *testing.T) {
	var answeredToast string
	var editedText string
	var editedMarkup any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		switch {
		case strings.HasSuffix(r.URL.Path, "/answerCallbackQuery"):
			answeredToast = body["text"].(string)
			_, _ = w.Write([]byte(`{"ok":true,"result":true}`))
		case strings.HasSuffix(r.URL.Path, "/editMessageText"):
			editedText = body["text"].(string)
			editedMarkup = body["reply_markup"]
			_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":77}}`))
		}
	}))
	defer srv.Close()

	ch := &telegramChannel{base: srv.URL, http: srv.Client(), pollHTTP: srv.Client()}
	conn := &telegramConn{ch: ch, bot: domain.NotificationBot{ID: "tg-1", Channel: ChannelTelegram, BotID: "123"}, token: testTelegramToken}
	err := conn.handleCallback(context.Background(), &telegramCallbackQuery{
		ID:      "cb-1",
		From:    telegramUser{ID: 777, Username: "alice"},
		Message: &telegramMessage{MessageID: 77, Chat: telegramChat{ID: -10042, Type: "supergroup"}},
		Data:    "n|ap|deliv-1",
	}, func(_ context.Context, ev InboundEvent) (InboundAck, error) {
		if ev.Action != "approve" || ev.DeliveryID != "deliv-1" || ev.CardChatID != "-10042" {
			t.Fatalf("unexpected callback event: %+v", ev)
		}
		return InboundAck{
			Accepted: true,
			Toast:    "Approved",
			Card:     &PushCard{DeliveryID: "deliv-1", Title: "Deploy", Status: "Approved by Alice"},
		}, nil
	})
	if err != nil {
		t.Fatalf("handleCallback: %v", err)
	}
	if answeredToast != "Approved" || !strings.Contains(editedText, "Approved by Alice") || editedMarkup != nil {
		t.Fatalf("toast=%q text=%q markup=%v", answeredToast, editedText, editedMarkup)
	}
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/botinteraction -run 'TestTelegramCard'`
Expected: FAIL with undefined `telegramCardHTML`, `telegramCardKeyboard`, `decodeTelegramCallback`, `handleCallback`.

- [ ] **Step 3: Implement `channel_telegram_cards.go`, wire into `channel_telegram.go`, `service.go`, `inbound.go`, and `clarify_card.go`**

Create `internal/botinteraction/channel_telegram_cards.go`:

```go
package botinteraction

import (
	"agentflow/internal/domain"
	"agentflow/internal/locale"
	"context"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"
)

type telegramInlineButton struct {
	Text         string `json:"text"`
	CallbackData string `json:"callback_data,omitempty"`
	URL          string `json:"url,omitempty"`
}

type telegramPickerIntent string

const (
	telegramPickerShowRepo telegramPickerIntent = "show_repo"
	telegramPickerShowSOP  telegramPickerIntent = "show_sop"
	telegramPickerBack     telegramPickerIntent = "back"
)

var telegramNotifyCodes = map[string]string{
	"approve": "ap",
	"retry":   "rt",
	"reject":  "rj",
	"pass":    "ps",
	"resume":  "rs",
	"decline": "dc",
}

var telegramNotifyDecode = map[string]string{
	"ap": "approve",
	"rt": "retry",
	"rj": "reject",
	"ps": "pass",
	"rs": "resume",
	"dc": "decline",
}

var telegramDraftCodes = map[string]string{
	DraftActionConfirm:      "cf",
	DraftActionConfirmStart: "cs",
	DraftActionCancel:       "cx",
}

var telegramDraftDecode = map[string]string{
	"cf": DraftActionConfirm,
	"cs": DraftActionConfirmStart,
	"cx": DraftActionCancel,
}

var telegramClarifyCodes = map[string]string{
	ClarifyActionNext:      "nx",
	ClarifyActionEnd:       "en",
	ClarifyActionSave:      "sv",
	ClarifyActionSaveStart: "ss",
	ClarifyActionYes:       "ys",
	ClarifyActionNo:        "no",
}

var telegramClarifyDecode = map[string]string{
	"nx": ClarifyActionNext,
	"en": ClarifyActionEnd,
	"sv": ClarifyActionSave,
	"ss": ClarifyActionSaveStart,
	"ys": ClarifyActionYes,
	"no": ClarifyActionNo,
}

func telegramCardHTML(card *PushCard, lang locale.Language) string {
	var lines []string
	if card.Tag != "" && card.Title != "" {
		lines = append(lines, fmt.Sprintf("<b>[%s] %s</b>", html.EscapeString(card.Tag), html.EscapeString(card.Title)))
	} else if card.Title != "" {
		lines = append(lines, fmt.Sprintf("<b>%s</b>", html.EscapeString(card.Title)))
	}
	if strings.TrimSpace(card.Body) != "" {
		lines = append(lines, html.EscapeString(card.Body))
	}
	if strings.TrimSpace(card.Reason) != "" {
		lines = append(lines, html.EscapeString(card.Reason))
	}
	for _, row := range card.Rows {
		if strings.TrimSpace(row[0]) == "" && strings.TrimSpace(row[1]) == "" {
			continue
		}
		lines = append(lines, fmt.Sprintf("<b>%s:</b> %s", html.EscapeString(row[0]), html.EscapeString(row[1])))
	}
	if strings.TrimSpace(card.Required) != "" {
		lbl := card.RequiredLabel
		if lbl == "" {
			lbl = lang.Text("待处理", "Pending")
		}
		lines = append(lines, fmt.Sprintf("<b>%s:</b> %s", html.EscapeString(lbl), html.EscapeString(card.Required)))
	}
	if strings.TrimSpace(card.Hint) != "" {
		lines = append(lines, "<i>"+html.EscapeString(card.Hint)+"</i>")
	}
	if strings.TrimSpace(card.Status) != "" {
		lines = append(lines, "", "✅ <b>"+html.EscapeString(card.Status)+"</b>")
	}
	return truncateUTF8(strings.Join(lines, "\n"), telegramTextLimit)
}

func telegramSelectValueLabel(sel *PushCardSelect) string {
	for _, opt := range sel.Options {
		if opt.Value == sel.Initial {
			return opt.Text
		}
	}
	if sel.Initial != "" {
		return sel.Initial
	}
	return sel.Placeholder
}

func telegramCardKeyboard(card *PushCard, picker string) [][]telegramInlineButton {
	if card == nil || strings.TrimSpace(card.Status) != "" {
		return nil
	}
	var rows [][]telegramInlineButton
	if card.DraftID != "" && (picker == DraftActionRepo || picker == DraftActionSOP) {
		for _, sel := range card.Selects {
			if sel.Key != picker {
				continue
			}
			prefix := "pr"
			if picker == DraftActionSOP {
				prefix = "pl"
			}
			for idx, opt := range sel.Options {
				data := fmt.Sprintf("d|%s|%s|%d", prefix, card.DraftID, idx)
				if len(data) <= 64 {
					label := opt.Text
					if opt.Value == sel.Initial {
						label = "✓ " + label
					}
					rows = append(rows, []telegramInlineButton{{Text: label, CallbackData: data}})
				}
			}
		}
		back := "d|bk|" + card.DraftID
		if len(back) <= 64 {
			rows = append(rows, []telegramInlineButton{{Text: "← Back", CallbackData: back}})
		}
		return rows
	}

	if card.DraftID != "" {
		for _, sel := range card.Selects {
			code := "sr"
			if sel.Key == DraftActionSOP {
				code = "ss"
			}
			data := fmt.Sprintf("d|%s|%s", code, card.DraftID)
			if len(data) <= 64 {
				rows = append(rows, []telegramInlineButton{{
					Text:         fmt.Sprintf("%s: %s ▾", sel.Label, telegramSelectValueLabel(sel)),
					CallbackData: data,
				}})
			}
		}
	}

	var actionRow []telegramInlineButton
	for _, act := range card.Actions {
		if act.Key == "answer" {
			continue
		}
		var cb string
		switch {
		case card.DraftID != "":
			if code, ok := telegramDraftCodes[act.Key]; ok {
				cb = fmt.Sprintf("d|%s|%s", code, card.DraftID)
			}
		case card.ClarifyID != "":
			if code, ok := telegramClarifyCodes[act.Key]; ok {
				if act.Key == ClarifyActionYes || act.Key == ClarifyActionNo {
					ref := truncate(act.Ref, 12)
					cb = fmt.Sprintf("c|%s|%s|%s", code, card.ClarifyID, ref)
				} else {
					cb = fmt.Sprintf("c|%s|%s", code, card.ClarifyID)
				}
			}
		case card.DeliveryID != "":
			if code, ok := telegramNotifyCodes[act.Key]; ok {
				cb = fmt.Sprintf("n|%s|%s", code, card.DeliveryID)
			}
		}
		if cb != "" && len(cb) <= 64 {
			actionRow = append(actionRow, telegramInlineButton{Text: act.Text, CallbackData: cb})
			if len(actionRow) == 2 {
				rows = append(rows, actionRow)
				actionRow = nil
			}
		}
	}
	if len(actionRow) > 0 {
		rows = append(rows, actionRow)
	}
	if strings.TrimSpace(card.DetailsURL) != "" {
		label := card.DetailsLabel
		if label == "" {
			label = "View details"
		}
		rows = append(rows, []telegramInlineButton{{Text: label, URL: card.DetailsURL}})
	}
	return rows
}

func decodeTelegramCallback(data string) (InboundEvent, telegramPickerIntent, bool) {
	parts := strings.Split(data, "|")
	if len(parts) < 3 {
		return InboundEvent{}, "", false
	}
	switch parts[0] {
	case "n":
		action, ok := telegramNotifyDecode[parts[1]]
		if !ok || parts[2] == "" {
			return InboundEvent{}, "", false
		}
		return InboundEvent{Action: action, DeliveryID: parts[2]}, "", true
	case "d":
		draftID := parts[2]
		if draftID == "" {
			return InboundEvent{}, "", false
		}
		switch parts[1] {
		case "sr":
			return InboundEvent{DeliveryID: draftID}, telegramPickerShowRepo, true
		case "ss":
			return InboundEvent{DeliveryID: draftID}, telegramPickerShowSOP, true
		case "bk":
			return InboundEvent{DeliveryID: draftID}, telegramPickerBack, true
		case "pr":
			if len(parts) != 4 {
				return InboundEvent{}, "", false
			}
			return InboundEvent{Action: DraftActionRepo, DeliveryID: draftID, Option: "#" + parts[3]}, "", true
		case "pl":
			if len(parts) != 4 {
				return InboundEvent{}, "", false
			}
			return InboundEvent{Action: DraftActionSOP, DeliveryID: draftID, Option: "#" + parts[3]}, "", true
		default:
			action, ok := telegramDraftDecode[parts[1]]
			if !ok {
				return InboundEvent{}, "", false
			}
			return InboundEvent{Action: action, DeliveryID: draftID}, "", true
		}
	case "c":
		action, ok := telegramClarifyDecode[parts[1]]
		if !ok || parts[2] == "" {
			return InboundEvent{}, "", false
		}
		opt := ""
		if len(parts) >= 4 {
			opt = parts[3]
		}
		return InboundEvent{Action: action, DeliveryID: parts[2], Option: opt}, "", true
	default:
		return InboundEvent{}, "", false
	}
}

func (t *telegramChannel) sendCardMessage(ctx context.Context, bot domain.NotificationBot, token string, msg OutboundMessage) SendResult {
	lang := bot.EffectiveLocale("")
	text := telegramCardHTML(msg.Card, lang)
	if text == "" {
		text = html.EscapeString(msg.Text)
	}
	body := map[string]any{
		"chat_id":    msg.ChatID,
		"text":       text,
		"parse_mode": "HTML",
	}
	if kb := telegramCardKeyboard(msg.Card, ""); len(kb) > 0 {
		body["reply_markup"] = map[string]any{"inline_keyboard": kb}
	}
	if replyID, err := strconv.ParseInt(strings.TrimSpace(msg.Route.MessageID), 10, 64); err == nil && replyID > 0 {
		body["reply_to_message_id"] = replyID
		body["allow_sending_without_reply"] = true
	}
	return t.postSendMessage(ctx, token, body, msg.Text)
}

func (c *telegramConn) handleCallback(ctx context.Context, cq *telegramCallbackQuery, sink InboundSink) error {
	if cq == nil || cq.Message == nil {
		return nil
	}
	ev, picker, ok := decodeTelegramCallback(cq.Data)
	chatID := strconv.FormatInt(cq.Message.Chat.ID, 10)
	msgID := strconv.FormatInt(cq.Message.MessageID, 10)
	if !ok {
		_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{
			"callback_query_id": cq.ID,
			"text":              c.bot.EffectiveLocale("").Text("操作已失效", "Action expired"),
		})
		return nil
	}
	if picker != "" {
		// Picker sub-menu navigation updates the inline keyboard without creating an interaction.
		card, err := c.ch.draftCardForPicker(ctx, c.bot, ev.DeliveryID, cq.From.ID)
		_ = err
		if card != nil {
			pickerKey := ""
			if picker == telegramPickerShowRepo {
				pickerKey = DraftActionRepo
			} else if picker == telegramPickerShowSOP {
				pickerKey = DraftActionSOP
			}
			c.editCardMarkup(ctx, chatID, msgID, card, pickerKey)
		}
		_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{"callback_query_id": cq.ID})
		return nil
	}
	chatType := "single"
	if cq.Message.Chat.Type != "private" {
		chatType = "group"
	}
	ev.Channel = ChannelTelegram
	ev.AppID = c.bot.BotID
	ev.EventID = cq.ID
	ev.MessageID = "cb:" + cq.ID
	ev.SenderID = strconv.FormatInt(cq.From.ID, 10)
	ev.SenderName = telegramDisplayName(&cq.From)
	ev.ChatID = chatID
	ev.ChatType = chatType
	ev.CardChatID = chatID
	ev.Route = ReplyRoute{MessageID: msgID}

	ack, err := sink(ctx, ev)
	if err != nil {
		_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{
			"callback_query_id": cq.ID,
			"text":              c.bot.EffectiveLocale("").Text("暂时无法处理，请稍后重试", "Temporarily unavailable; please try again"),
		})
		return err
	}
	_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "answerCallbackQuery", map[string]any{
		"callback_query_id": cq.ID,
		"text":              ack.Toast,
	})
	if ack.Card != nil {
		c.editCardMarkup(ctx, chatID, msgID, ack.Card, "")
	}
	return nil
}

func (c *telegramConn) editCardMarkup(ctx context.Context, chatID, msgID string, card *PushCard, picker string) {
	mid, err := strconv.ParseInt(msgID, 10, 64)
	if err != nil {
		return
	}
	body := map[string]any{
		"chat_id":    chatID,
		"message_id": mid,
		"text":       telegramCardHTML(card, c.bot.EffectiveLocale("")),
		"parse_mode": "HTML",
	}
	if kb := telegramCardKeyboard(card, picker); len(kb) > 0 {
		body["reply_markup"] = map[string]any{"inline_keyboard": kb}
	}
	_, _, _ = c.ch.call(ctx, c.ch.http, c.token, "editMessageText", body)
}

func (t *telegramChannel) draftCardForPicker(_ context.Context, bot domain.NotificationBot, draftID string, senderID int64) (*PushCard, error) {
	if t.svc == nil || t.svc.Store == nil {
		return nil, nil
	}
	draft, err := t.svc.Store.BotPendingDraft(draftID, time.Now().UTC())
	if err != nil || draft.ConfigID != bot.ID || draft.SenderID != strconv.FormatInt(senderID, 10) {
		return nil, err
	}
	return t.svc.draftCardByID(draft), nil
}
```

Update `internal/botinteraction/channel_telegram.go`:
- In `pollLoop`: handle `upd.CallbackQuery != nil` before `upd.Message != nil`:
```go
			if upd.CallbackQuery != nil {
				if err := c.handleCallback(ctx, upd.CallbackQuery, sink); err != nil {
					goto retrySleep
				}
				offset = upd.UpdateID + 1
				continue
			}
```
- In `sendMessage`: dispatch card messages when `msg.Card != nil`:
```go
	if msg.Card != nil {
		return t.sendCardMessage(ctx, bot, token, msg)
	}
```

Update `internal/botinteraction/service.go`:
- Line 327: change `if current.ChannelKind() == domain.BotChannelFeishu {` to `if current.SupportsCards() && current.ChannelKind() != domain.BotChannelWeCom {` so Telegram (and later Slack/Discord) automatically gets `DraftCardFor` and `clarifyCardFor` cards on outbound replies.

Update `internal/botinteraction/inbound.go`:
- In `acceptDraftAction`, when `ev.Action == DraftActionRepo || ev.Action == DraftActionSOP` and `strings.HasPrefix(ev.Option, "#")`: resolve the index into the matching `draft.SOP.Repositories` or `draft.SOP.Options` entry before calling `SetBotPendingDraftRepository` / `SetBotPendingDraftChoice`.
- Use `bot.EffectiveLocale(ev.Text)` for `cardActionStatus` / `pushCardActionLabel` / `draftStatusLine` strings when `bot.EffectiveLocale("") == locale.English`.

Update `internal/botinteraction/clarify_card.go`:
- In `acceptClarifyAction`:
  - For `ClarifyActionYes`/`ClarifyActionNo`: if `ev.Option != ""`, match either exact `sess.Pending[i].ID == ev.Option` OR `strings.HasPrefix(sess.Pending[i].ID, ev.Option)` (supporting Telegram's 12-char compact pending prefix).
  - For `ClarifyActionNext`/`End`/`Save`/`SaveStart`: if `ev.Option == ""` and `ev.Route.MessageID != ""`, resolve `post` via `s.Store.BotInteractionByPlatformMessage(bot.ID, ev.ChatID+":"+ev.Route.MessageID)` (falling back to latest active `ActionClarifyPost` of `sess.ID`).

- [ ] **Step 4: Run Telegram card & inbound tests**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/botinteraction -run 'TestTelegram'`
Expected: PASS.

- [ ] **Step 5: Commit Task 5**

```bash
cd LoopForge
git add internal/botinteraction/channel_telegram_cards.go internal/botinteraction/channel_telegram_cards_test.go internal/botinteraction/channel_telegram.go internal/botinteraction/service.go internal/botinteraction/inbound.go internal/botinteraction/clarify_card.go
git commit --only internal/botinteraction/channel_telegram_cards.go internal/botinteraction/channel_telegram_cards_test.go internal/botinteraction/channel_telegram.go internal/botinteraction/service.go internal/botinteraction/inbound.go internal/botinteraction/clarify_card.go -m "feat(botinteraction): add Telegram inline keyboard cards and compact callback routing"
```

---

### Task 6: Notification Service, HTTP API & Localization Wiring

**Files:**
- Modify: `internal/notification/push.go`, `internal/notification/service.go`, `internal/httpapi/notifications.go`, `internal/locale/messages.en.json`
- Create: `internal/httpapi/bot_global_channels_test.go`, `internal/notification/global_channels_test.go`

**Interfaces:**
- Consumes: `domain.ChannelSpec`, `domain.WebhookCredential`, `domain.SanitizeWebhookSettings`, `NotificationsRepo.BotGroupTargets`, `botinteraction.ValidateTelegramToken`, `botinteraction.SlackWebhookURL`, `botinteraction.DiscordWebhookURL`, `botinteraction.ValidateGenericWebhookURL`, `botinteraction.ValidateGenericWebhookTemplate`.
- Produces:
  - `(notification.Service).VerifyGroupPushTarget(ctx, bot, chatID, name) (domain.BotChat, error)`
  - Extended `POST/PUT /api/notification-bots`, `GET /api/notification-bots/:id/sessions`, `POST /api/notification-bots/:id/targets/verify`, `GET /api/notification-bots/:id/tenant`

- [ ] **Step 1: Write failing tests for `notification` and `httpapi`**

Create `internal/notification/global_channels_test.go`:

```go
package notification

import (
	"agentflow/internal/botinteraction"
	"agentflow/internal/domain"
	"agentflow/internal/repo"
	"context"
	"testing"
)

type stubPushChannel struct {
	kind    string
	lastMsg botinteraction.OutboundMessage
	result  botinteraction.SendResult
}

func (s *stubPushChannel) Kind() string { return s.kind }
func (s *stubPushChannel) Verify(context.Context, domain.NotificationBot, botinteraction.Credential) (botinteraction.Verification, error) {
	return botinteraction.Verification{}, nil
}
func (s *stubPushChannel) Connect(context.Context, domain.NotificationBot, botinteraction.Credential, botinteraction.InboundSink) (botinteraction.Conn, error) {
	return nil, botinteraction.ErrChannelNotReady
}
func (s *stubPushChannel) Push(_ context.Context, _ domain.NotificationBot, _ botinteraction.Credential, msg botinteraction.OutboundMessage) botinteraction.SendResult {
	s.lastMsg = msg
	return s.result
}

func TestVerifyTelegramGroupTargetAndWebhookMeta(t *testing.T) {
	store, err := repo.OpenTest()
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := New(store)

	tgStub := &stubPushChannel{kind: domain.BotChannelTelegram, result: botinteraction.SendResult{Outcome: botinteraction.Delivered, PlatformMessageID: "-100123:9"}}
	svc.Interactions.RegisterChannel(tgStub)
	tgBot := domain.NotificationBot{ID: "tg-1", ProjectID: "p-1", Name: "TG", Channel: domain.BotChannelTelegram, BotID: "123", Enabled: true}
	_ = store.PutProject(domain.Project{ID: "p-1", Name: "Core API", OwnerID: 1})
	if err := store.SaveNotificationBot(tgBot, "123:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef"); err != nil {
		t.Fatal(err)
	}
	target, err := svc.VerifyGroupPushTarget(context.Background(), tgBot, "-100123", "Release Chat")
	if err != nil || target.ID != "-100123" || target.Type != "group" || target.VerifiedAt == nil {
		t.Fatalf("VerifyGroupPushTarget = %+v, err=%v", target, err)
	}
	if tgStub.lastMsg.ChatType != "group" || tgStub.lastMsg.Text == "" {
		t.Fatalf("trial msg = %+v", tgStub.lastMsg)
	}

	whStub := &stubPushChannel{kind: domain.BotChannelWebhook, result: botinteraction.SendResult{Outcome: botinteraction.Delivered}}
	svc.Interactions.RegisterChannel(whStub)
	whBot := domain.NotificationBot{ID: "wh-1", ProjectID: "p-1", Name: "Relay", Channel: domain.BotChannelWebhook, BotID: "wh-1", Enabled: true}
	if err := store.SaveNotificationBot(whBot, `{"url":"https://example.com/hook"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendWebhookTest(context.Background(), whBot); err != nil {
		t.Fatalf("SendWebhookTest: %v", err)
	}
	if whStub.lastMsg.WebhookMeta == nil || whStub.lastMsg.WebhookMeta.Event != "test" || whStub.lastMsg.WebhookMeta.ProjectName != "Core API" {
		t.Fatalf("WebhookMeta = %+v", whStub.lastMsg.WebhookMeta)
	}
}
```

Create `internal/httpapi/bot_global_channels_test.go`:

```go
package httpapi

import (
	"agentflow/internal/botinteraction"
	"agentflow/internal/credcrypt"
	"agentflow/internal/domain"
	"agentflow/internal/notification"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

type fakeVerifyChannel struct {
	kind   string
	verify botinteraction.Verification
}

func (f *fakeVerifyChannel) Kind() string { return f.kind }
func (f *fakeVerifyChannel) Verify(context.Context, domain.NotificationBot, botinteraction.Credential) (botinteraction.Verification, error) {
	return f.verify, nil
}
func (f *fakeVerifyChannel) Connect(context.Context, domain.NotificationBot, botinteraction.Credential, botinteraction.InboundSink) (botinteraction.Conn, error) {
	return nil, botinteraction.ErrChannelNotReady
}

func TestGlobalChannelsSaveMergeAndSecretIsolation(t *testing.T) {
	f := cvBNewHTTPFixture(t)
	k, _ := credcrypt.Parse("k1:" + base64.StdEncoding.EncodeToString([]byte(strings.Repeat("k", 32))))
	f.s.SetCredentialKeyring(k)
	nh := &notificationHandlers{deps: &deps{repo: f.s, engine: f.e}, service: notification.New(f.s)}
	nh.service.Interactions.RegisterChannel(&fakeVerifyChannel{
		kind:   domain.BotChannelTelegram,
		verify: botinteraction.Verification{BotID: "987654", BotUsername: "loop_tg_bot"},
	})

	// 1. Create Telegram bot with token only (no botId required).
	tgReq := map[string]any{
		"projectId":          "platform",
		"name":               "TG Alerts",
		"channel":            "telegram",
		"secret":             "987654:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
		"enabled":            true,
		"interactionEnabled": true,
		"allowedChatIds":     []string{"-10099", " 12345 "},
	}
	rec := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", tgReq, nh.bots, nil, true)
	if rec.Code != 200 {
		t.Fatalf("create telegram status=%d body=%s", rec.Code, rec.Body.String())
	}
	var created domain.NotificationBot
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	if created.BotID != "987654" || created.BotUsername != "loop_tg_bot" || len(created.AllowedChatIDs) != 2 {
		t.Fatalf("created telegram = %+v", created)
	}

	// 2. Create Generic Webhook with secret query URL + signingSecret + custom header; verify secrets never leak.
	whReq := map[string]any{
		"projectId": "platform",
		"name":      "n8n Relay",
		"channel":   "webhook",
		"enabled":   true,
		"webhook": map[string]any{
			"url":           "https://hooks.example.com/ingest?apiKey=secret123",
			"signingSecret": "hmac-1",
			"headers":       map[string]string{"Authorization": "Bearer tok-1"},
			"bodyTemplate":  `{"msg": {{toJson .Text}}}`,
		},
	}
	recWH := cvBDirectHandlerRequest(t, f, http.MethodPost, "/api/notification-bots", whReq, nh.bots, nil, true)
	if recWH.Code != 200 {
		t.Fatalf("create webhook status=%d body=%s", recWH.Code, recWH.Body.String())
	}
	if strings.Contains(recWH.Body.String(), "secret123") || strings.Contains(recWH.Body.String(), "hmac-1") || strings.Contains(recWH.Body.String(), "tok-1") {
		t.Fatalf("secret leaked in response: %s", recWH.Body.String())
	}
	var whBot domain.NotificationBot
	_ = json.Unmarshal(recWH.Body.Bytes(), &whBot)
	if whBot.Webhook == nil || whBot.Webhook.DisplayHost != "https://hooks.example.com/ingest" || !whBot.Webhook.SigningSecretConfigured {
		t.Fatalf("webhook settings = %+v", whBot.Webhook)
	}
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/notification ./internal/httpapi -run 'TestVerifyTelegramGroupTargetAndWebhookMeta|TestGlobalChannelsSaveMergeAndSecretIsolation'`
Expected: FAIL.

- [ ] **Step 3: Implement `notification/push.go`, `notification/service.go`, `httpapi/notifications.go`, and `locale/messages.en.json`**

Update `internal/notification/push.go`:
- `pushTargets(bot)`:
  - If `bot.IsWebhook()`: return `[]domain.BotChat{bot.FixedWebhookTarget(bot.EffectiveLocale(""))}`, `nil`.
  - If `bot.RequiresTenantLock() && bot.TenantState != domain.BotTenantLocked`: return error.
  - Fetch `targets, err := s.Store.BotPushTargets(bot)`.
  - If `bot.SupportsGroupTargets()`: append `groups, err := s.Store.BotGroupTargets(bot)`.
  - Return combined slice.
- `checkPushTarget(bot, sender, requireVerified)`: gate tenant lock check on `if bot.RequiresTenantLock() && bot.TenantState != domain.BotTenantLocked`.
- Add `VerifyGroupPushTarget(ctx context.Context, bot domain.NotificationBot, chatID, name string) (domain.BotChat, error)`:
  - Verify `bot.SupportsGroupTargets()`, `bot.Enabled`, and `^-?[0-9]{5,25}$` for `chatID`.
  - Send localized trial message (`bot.EffectiveLocale("")`) via `s.Interactions.Push(..., ChatID: chatID, ChatType: "group")`.
  - Record delivery in `CreateNotificationDelivery` / `BeginNotificationPush` / `FinishNotificationPush`.
  - On `Delivered`, return `domain.BotChat{ID: chatID, Name: resolvedName, Type: "group", VerifiedAt: &now}`.
- Update `checkDeliveryTarget`:
  - If `bot.IsWebhook()`: return nil.
  - If `item.Origin != domain.NotificationOriginChat`: if `item.TargetType == "group" && bot.SupportsGroupTargets() && bot.Target != nil && bot.Target.ID == item.TargetID`, return empty binding + nil; else `s.checkPushTarget(bot, item.TargetID, true)`.
  - If `item.TargetType == "group"`: check `bot.RequiresTenantLock() && bot.TenantState != domain.BotTenantLocked`.
- Update `SendWebhookTest` & `processPush`:
  - Localize `SendWebhookTest` content via `bot.EffectiveLocale("")`.
  - Populate `msg.WebhookMeta` (`Event`, `BotID`, `BotName`, `ProjectID`, `ProjectName` from `s.Store.Project(bot.ProjectID)`, `RunID`, `SourceType`, `SourceName`, `DetailsURL`, `Title`) on both `SendWebhookTest` and `processPush` when `bot.IsWebhook()` or `bot.ChannelKind() == domain.BotChannelDiscordWebhook`.
  - In `processPush`, populate `msg.Markdown = content` and `msg.Mentions = domain.DeliveryMentions(*item)` whenever `bot.SupportsMentions()`.

Update `internal/httpapi/notifications.go`:
- `botChannelOpen(channel string) bool`: return `domain.KnownChannelKind(channel)`.
- Add `DefaultLanguage string`, `AllowedChatIDs []string`, `Webhook *webhookSaveInput`, `TargetType string`, `TargetName string` to `save` request struct:
  ```go
  type webhookSaveInput struct {
      URL                string            `json:"url"`
      SigningSecret      string            `json:"signingSecret"`
      Headers            map[string]string `json:"headers"`
      BodyTemplate       string            `json:"bodyTemplate"`
      ClearSigningSecret bool              `json:"clearSigningSecret"`
      ClearHeaders       bool              `json:"clearHeaders"`
  }
  ```
- Handle per-channel validation & credential assembly in `save`:
  - `slack_webhook`: validate with `botinteraction.SlackWebhookURL`; derive `BotID = "slack-wh-" + sha256[:8]` on create.
  - `discord_webhook`: validate with `botinteraction.DiscordWebhookURL`; derive `BotID = "discord-wh-" + sha256[:8]` on create.
  - `webhook`: decode existing sealed bundle when `old != nil`; merge via `domain.MergeWebhookCredential`; validate `URL`, `Headers`, `BodyTemplate`; set `req.Secret` to `domain.EncodeWebhookCredential(merged)` whenever secrets/URL changed or `old == nil`; populate `bot.Webhook = domain.SanitizeWebhookSettings(merged, bodyTemplate)`; derive `BotID = "webhook-" + sha256(merged.URL)[:8]` on create.
  - `telegram`: accept token in `req.Secret`, validate format with `botinteraction.ValidateTelegramToken`, normalize `AllowedChatIDs` (trim, dedupe, max 100 entries), call `adapter.Verify` to populate `bot.BotID = verified.BotID` and `bot.BotUsername = verified.BotUsername` before saving (ensuring `old != nil` verifies the token belongs to the same `old.BotID`).
  - `DefaultLanguage`: accept `""`, `"en"`, `"zh"`.
  - `bot.Target` on webhook save: `target := bot.FixedWebhookTarget(bot.EffectiveLocale("")); bot.Target = &target`.
  - `req.TargetID` on non-WeCom save: if `req.TargetType == "group" && bot.SupportsGroupTargets()`, verify via `h.service.VerifyGroupPushTarget(ctx, bot, *req.TargetID, req.TargetName)`; else keep existing `h.service.VerifyPushTarget`.
- Gate `tenant` and `verifyTarget` endpoints on `bot.RequiresTenantLock()` / `!bot.IsWebhook()`.
- Extend `verifyTarget` request struct to accept optional `TargetType` and `TargetName` and call `VerifyGroupPushTarget` when `targetType == "group"`.

Update `internal/locale/messages.en.json` with English translations for any Chinese fallback errors added or reused by global channels.

- [ ] **Step 4: Run `notification` and `httpapi` tests**

Run: `cd LoopForge && GOCACHE=/tmp/agentflow-gocache go test -v ./internal/notification ./internal/httpapi -run 'TestVerifyTelegramGroupTargetAndWebhookMeta|TestGlobalChannelsSaveMergeAndSecretIsolation|TestBot'`
Expected: PASS.

- [ ] **Step 5: Commit Task 6**

```bash
cd LoopForge
git add internal/notification/push.go internal/notification/service.go internal/httpapi/notifications.go internal/locale/messages.en.json internal/notification/global_channels_test.go internal/httpapi/bot_global_channels_test.go
git commit --only internal/notification/push.go internal/notification/service.go internal/httpapi/notifications.go internal/locale/messages.en.json internal/notification/global_channels_test.go internal/httpapi/bot_global_channels_test.go -m "feat(httpapi): wire Telegram and webhook channels into notification API and push service"
```

---

### Task 7: Web UI, Notification Mention Editor & Frontend Tests

**Files:**
- Modify: `web/ts/app/bots.ts`, `web/ts/app/notification-editor.ts`, `web/ts/i18n-en.ts`
- Create: `webtest/ts/tests/bots-global-channels.test.ts`

**Interfaces:**
- Consumes: `/api/notification-bots`, `/api/notification-bots/:id/sessions`, `/api/notification-bots/:id/targets/verify` JSON contracts from Task 6.
- Produces:
  - Updated `BOT_CHANNELS` capability metadata & grouped channel selector in `bots.ts`
  - Capability-driven `botSteps`, `botStepAllowed`, `botStepDone`, `botEditTabHTML`
  - Telegram token + allowlist + group target UI; Slack/Discord/Generic webhook editors; generalized mention editor in `notification-editor.ts`
  - Compiled JS via `bash scripts/build-web.sh`

- [ ] **Step 1: Write failing frontend tests in `webtest/ts/tests/bots-global-channels.test.ts`**

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

test('bot editor supports telegram token, group target verification, and generic webhook config', async (t) => {
  const app = await loadApp();
  t.after(app.close);

  app.router.post('/api/notification-bots', (call: { body: Record<string, unknown> }) => ({
    id: call.body.channel === 'telegram' ? 'bot-tg' : 'bot-wh',
    projectId: 'project-1',
    ownerId: 'user-1',
    name: call.body.name,
    channel: call.body.channel,
    botId: call.body.channel === 'telegram' ? '123456' : 'webhook-abcd',
    botUsername: call.body.channel === 'telegram' ? 'loopforge_bot' : '',
    enabled: true,
    interactionEnabled: call.body.channel === 'telegram',
    secretConfigured: true,
    configVersion: 1,
    webhook: call.body.channel === 'webhook'
      ? { displayHost: 'https://hooks.example.com/ingest', signingSecretConfigured: true, headerNames: ['X-Api-Key'], bodyTemplate: '{"text":{{toJson .Text}}}' }
      : undefined,
    target: call.body.channel === 'webhook' ? { id: 'webhook', name: 'https://hooks.example.com/ingest', type: 'group' } : null,
  }));
  app.router.get('/api/notification-bots/bot-tg/sessions', { sessions: [], total: 0 });
  app.router.put('/api/notification-bots/bot-tg', (call: { body: Record<string, unknown> }) => ({
    id: 'bot-tg',
    projectId: 'project-1',
    name: 'TG Bot',
    channel: 'telegram',
    botId: '123456',
    botUsername: 'loopforge_bot',
    enabled: true,
    interactionEnabled: true,
    configVersion: 2,
    target: { id: call.body.targetId, name: call.body.targetName || 'Release Group', type: 'group', verifiedAt: '2026-12-14T20:00:00Z' },
  }));
  app.router.get('/api/notification-deliveries', []);

  app.evaluate(`botUI.projectId=state.projectFilter;botUI.items=[];botUI.loading=false;renderBots();botOpenEditor(null)`);
  const host = () => app.document.querySelector('#botsContent');

  // Switch to Telegram: Bot ID input is hidden, Step 2 skips tenant lock.
  let form = host().querySelector('#botForm') as HTMLFormElement;
  const chSelect = form.elements.namedItem('channel') as HTMLSelectElement;
  assert.ok(chSelect.querySelector('option[value="telegram"]'));
  assert.ok(chSelect.querySelector('option[value="slack_webhook"]'));
  assert.ok(chSelect.querySelector('option[value="discord_webhook"]'));
  assert.ok(chSelect.querySelector('option[value="webhook"]'));
  chSelect.value = 'telegram';
  chSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(4);

  form = host().querySelector('#botForm') as HTMLFormElement;
  assert.equal(form.elements.namedItem('botId'), null);
  (form.elements.namedItem('name') as HTMLInputElement).value = 'TG Bot';
  (form.elements.namedItem('secret') as HTMLInputElement).value = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef';
  form.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);

  assert.equal(app.evaluate('botUI.step'), 2);
  const groupInput = host().querySelector('#botManualGroupId') as HTMLInputElement;
  assert.ok(groupInput);
  groupInput.value = '-1001234567890';
  host().querySelector('#botVerifyManualGroup')?.dispatchEvent(new app.window.Event('click', { bubbles: true }));
  await settle(8);
  const put = app.router.calls.find((c: { method: string; path: string }) => c.method === 'PUT' && c.path.endsWith('/bot-tg'));
  assert.equal(put.body.targetId, '-1001234567890');
  assert.equal(put.body.targetType, 'group');
});

test('notification mention editor shows for slack_webhook and discord_webhook without mobile numbers', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  const htmlSlack = app.evaluate(`notificationMentionsHTML({}, { id: 'b1', name: 'Slack', channel: 'slack_webhook' })`);
  assert.match(htmlSlack, /data-mention-user-ids/);
  assert.doesNotMatch(htmlSlack, /data-mention-mobiles/);
  const htmlWeCom = app.evaluate(`notificationMentionsHTML({}, { id: 'b2', name: 'WeCom', channel: 'wecom_webhook' })`);
  assert.match(htmlWeCom, /data-mention-mobiles/);
});
```

- [ ] **Step 2: Build and run test to verify failure**

Run: `cd LoopForge && bash scripts/build-web.sh && node --test webtest/tests/bots-global-channels.test.mjs`
Expected: FAIL (missing `telegram` option and `slack_webhook` mentions support).

- [ ] **Step 3: Implement updates in `web/ts/app/bots.ts`, `web/ts/app/notification-editor.ts`, and `web/ts/i18n-en.ts`**

Update `web/ts/app/bots.ts`:
- Expand `BotChannelId`:
  ```ts
  type BotChannelId='wecom'|'wecom_webhook'|'feishu'|'dingtalk'|'telegram'|'slack_webhook'|'discord_webhook'|'webhook';
  ```
- Extend `BotChannelMeta` & `BOT_CHANNELS` with capability flags:
  - `group: 'global' | 'china'`
  - `isWebhook: boolean`
  - `needsTenant: boolean`
  - `needsAppId: boolean` (false for webhooks and `telegram`)
  - `supportsGroups: boolean`
  - `supportsMentions: boolean`
  - `mentionUsesMobiles: boolean`
- Update `BotRecord` interface with `botUsername?: string`, `defaultLanguage?: string`, `allowedChatIds?: string[]`, `webhook?: { displayHost?: string; signingSecretConfigured?: boolean; headerNames?: string[]; bodyTemplate?: string }`, and draft fields `_webhookUrl`, `_signingSecret`, `_clearSigningSecret`, `_headers`, `_clearHeaders`, `_bodyTemplate`, `_allowedChatIdsText`.
- Default `botOpenEditor(null)` channel: `const defaultChannel:BotChannelId=typeof lfIsEnglish==='function'&&lfIsEnglish()?'telegram':'wecom'` (keeping existing Chinese tests defaulting to `wecom`).
- Group `<select name="channel">` into `<optgroup label="Global / Community">` and `<optgroup label="China Enterprise">`.
- Update `botSteps`, `botStepAllowed`, `botStepDone`, `botEditTabHTML`, `botCredentialPaneHTML`, `botPushTargetPaneHTML`:
  - `telegram`: Step 1 Credentials & Settings (Bot Token, optional Allowed Chat IDs textarea, Default Language select, `readonly`/`confirm` permissions, `@username` badge once saved); Step 2 Notification Target (DM + discovered groups list + `#botManualGroupId` / `#botManualGroupName` + `#botVerifyManualGroup` button calling `PUT /api/notification-bots/:id` with `targetType: 'group'`).
  - `slack_webhook` / `discord_webhook`: 2-step webhook wizard with platform-specific URL hints & placeholders.
  - `webhook`: 2-step webhook wizard with Target URL, Signing Secret + Clear toggle, dynamic Custom Headers key/value rows (pre-populating configured header names with empty secret placeholder), and Body Template textarea + clickable variable chips.
- Replace WeCom-only empty-state guide title with channel-neutral copy.

Update `web/ts/app/notification-editor.ts`:
- Replace `if (bot?.channel !== 'wecom_webhook') return '';` in `notificationMentionsHTML` with capability check covering `wecom_webhook`, `slack_webhook`, `discord_webhook`, and `webhook`.
- Show `data-mention-mobiles` only when `bot?.channel === 'wecom_webhook'`; customize placeholder & `@all` label per channel (`<!channel>` for Slack, `@everyone` for Discord, `mentions.all` for Generic Webhook).

Update `web/ts/i18n-en.ts` for all new user-facing copy.

- [ ] **Step 4: Compile TypeScript & run frontend tests**

Run: `cd LoopForge && bash scripts/build-web.sh && node --test webtest/tests/bots.test.mjs webtest/tests/bots-global-channels.test.mjs`
Expected: PASS (both existing `bots.test.mjs` and new `bots-global-channels.test.ts`).

- [ ] **Step 5: Commit Task 7**

```bash
cd LoopForge
git add web/ts/app/bots.ts web/ts/app/notification-editor.ts web/ts/i18n-en.ts webtest/ts/tests/bots-global-channels.test.ts
git commit --only web/ts/app/bots.ts web/ts/app/notification-editor.ts web/ts/i18n-en.ts webtest/ts/tests/bots-global-channels.test.ts -m "feat(web): add Telegram, Slack, Discord, and generic webhook channel UI"
```

---

### Task 8: Documentation & Full Regression Verification

**Files:**
- Create: `docs/im-channels-global.md`
- Modify: `docs/im-channels.md`, `README.md`

**Interfaces:**
- Consumes: Final implemented API contracts, env var (`AGENTFLOW_WEBHOOK_ALLOWED_HOSTS`), header names (`X-LoopForge-Signature`, `X-LoopForge-Event`, `X-LoopForge-Delivery`, `X-LoopForge-Timestamp`), and UI flows from Tasks 1–7.
- Produces: Complete English user/operator guide + passing Go & Web test suites.

- [ ] **Step 1: Write `docs/im-channels-global.md` and link from `docs/im-channels.md` & `README.md`**

Include concrete sections in `docs/im-channels-global.md`:
1. **Telegram Bot Setup (`telegram`)**: `@BotFather` token creation, group privacy mode (`/setprivacy`), `@bot` mention & reply-to-node-question behavior, optional `Allowed Chat IDs`, finding a group `chat_id`, inline button approvals, and two-stage `/bind`.
2. **Slack Incoming Webhook (`slack_webhook`)**: creating a Slack Incoming Webhook URL (`https://hooks.slack.com/services/...`), mention formatting (`UserID` -> `<@USER_ID>`, `@all` -> `<!channel>`).
3. **Discord Webhook (`discord_webhook`)**: creating a Discord channel webhook, embed color mapping, mention formatting (`UserID` -> `<@USER_ID>`, `@all` -> `@everyone`).
4. **Generic Outbound Webhook (`webhook`)**: default JSON envelope schema, `X-LoopForge-Signature` (`sha256=HMAC-SHA256(secret, timestamp + "." + body)`) verification example, custom JSON body template variables & functions (`toJson`, `truncate`, `join`, `default`, `upper`, `lower`), SSRF defaults & `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS` opt-in for self-hosted n8n/Mattermost/Teams bridges.

Add a brief cross-link to `docs/im-channels-global.md` at the top of `docs/im-channels.md` and in the IM channels section of `README.md`.

- [ ] **Step 2: Run full backend & frontend verification suite**

Run:
```bash
cd LoopForge
GOCACHE=/tmp/agentflow-gocache go test -p=16 ./internal/domain ./internal/repo ./internal/botinteraction ./internal/notification ./internal/httpapi ./internal/locale -count=1 -timeout=4m
bash scripts/build-web.sh
node --test webtest/tests/bots.test.mjs webtest/tests/bots-global-channels.test.mjs webtest/tests/i18n-english-surface.test.mjs
```
Expected: All tests PASS with 0 failures and clean TypeScript compilation.

- [ ] **Step 3: Commit Task 8**

```bash
cd LoopForge
git add docs/im-channels-global.md docs/im-channels.md README.md
git commit --only docs/im-channels-global.md docs/im-channels.md README.md -m "docs: add English global IM channels setup and webhook integration guide"
```

---

## Self-Review Checklist
- Every spec section (Foundation/Schema/Creds/Locale, Slack/Discord/Generic Webhooks, Telegram polling + inline cards + DM/group targets, HTTP API, Web UI, Docs, Tests) maps cleanly to Tasks 1–8.
- No external Go packages added (`go.mod` untouched).
- All callbacks fit `<= 64` bytes; all channel IDs fit `<= 16` chars.
- Existing WeCom, Feishu, and DingTalk behavior and Chinese test suites remain backward-compatible.
