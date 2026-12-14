# Global IM Channels — Phase 1 Design Specification

**Date:** 2026-12-14  
**Scope:** Shared Channel Foundation + Send-Only Webhooks (`slack_webhook`, `discord_webhook`, `webhook`) + Telegram (`telegram`)  
**Status:** Design Spec (Pending Review)

---

## 1. Goals & Phased Roadmap

LoopForge's current IM integrations (`wecom`, `wecom_webhook`, `feishu`, `dingtalk`) are oriented around China enterprise platforms and hardcode several China-channel assumptions (for example, defaulting every non-WeCom channel to enterprise tenant locking and Chinese-first notices).

This specification introduces English/global community channels while preserving LoopForge's core security and operational model:
- **Outbound-only connectivity:** Interactive channels connect outbound (long-polling or WebSocket) via DB-leased single-active receivers, requiring no public inbound HTTP callback port.
- **Zero-trust authorization:** Interactive channels keep two-stage user account binding (`/bot-bind.html` + DM `/bind <code>`), project-scoped RBAC, and `readonly` / `confirm` write-approval guards.
- **Reliable delivery classification:** Every send classifies outcomes strictly into `delivered`, `not_delivered` (retryable), `rejected`, or `unknown` (never auto-retried for non-idempotent channels).

### Phased Delivery Plan
1. **Phase 1 (this specification):**
   - Shared capability-driven channel registry (`domain.ChannelSpec`) and encrypted multi-secret credential bundles.
   - Bot localization (`EffectiveLocale`) defaulting global channels to English.
   - Send-only webhooks: **Slack Incoming Webhook** (`slack_webhook`), **Discord Webhook** (`discord_webhook`), and **Generic Outbound Webhook** (`webhook`) with SSRF protection, HMAC-SHA256 signing, custom headers, and custom JSON templates.
   - **Telegram** (`telegram`) via pure Go `net/http` Bot API long-polling (`getUpdates`) with full interactive parity (DM/group chat, `@bot` & reply-to-node-question routing, optional chat allowlist, inline keyboard buttons, and DM/group proactive notifications).
2. **Phase 2 (future spec):** **Slack** interactive channel (`slack`, Socket Mode WebSocket + Block Kit cards + workspace `team_id` lock).
3. **Phase 3 (future spec):** **Discord** interactive channel (`discord`, Gateway WebSocket + Embeds/Button Components + guild `guild_id` lock).
4. **Phase 4 (future spec):** **Bidirectional Custom Bridge** (`custom_bridge`, documented HMAC-signed inbound/outbound HTTP protocol for WhatsApp, Matrix, Microsoft Teams, Mattermost, or custom apps).

---

## 2. Shared Channel Foundation, Data Model & Localization

### 2.1 Channel Identifiers & Schema Compatibility
Add four new channel constants in `internal/domain/notification.go`:

| Constant | Value | Length | Role |
| --- | --- | --- | --- |
| `BotChannelTelegram` | `"telegram"` | 8 | Interactive Bot API (long-polling) + DM/group push |
| `BotChannelSlackWebhook` | `"slack_webhook"` | 13 | Send-only Slack Incoming Webhook |
| `BotChannelDiscordWebhook` | `"discord_webhook"` | 15 | Send-only Discord Webhook |
| `BotChannelWebhook` | `"webhook"` | 7 | Send-only Generic Outbound Webhook |

All Phase 1 IDs (and planned Phase 2–4 IDs `slack`, `discord`, `custom_bridge`) are `<= 16` characters, fitting directly in the existing `notification_bots.channel VARCHAR(16)` column on both MySQL and PostgreSQL with no schema migration required.

Corresponding adapter constants in `internal/botinteraction/channel.go`:
- `ChannelTelegram = domain.BotChannelTelegram`
- `ChannelSlackWebhook = domain.BotChannelSlackWebhook`
- `ChannelDiscordWebhook = domain.BotChannelDiscordWebhook`
- `ChannelWebhook = domain.BotChannelWebhook`

### 2.2 Non-Secret Configuration Fields on `domain.NotificationBot`
Stored inside the existing `notification_bots.payload` JSON column (backward-compatible with existing rows):

```go
type WebhookSettings struct {
    DisplayHost             string   `json:"displayHost,omitempty"`             // scheme + host + path (query stripped), safe for UI
    SigningSecretConfigured bool     `json:"signingSecretConfigured,omitempty"` // true when HMAC secret is stored
    HeaderNames             []string `json:"headerNames,omitempty"`             // configured custom header keys (values stay sealed)
    BodyTemplate            string   `json:"bodyTemplate,omitempty"`            // optional Go text/template producing JSON (<= 8 KB)
}
```

New fields on `domain.NotificationBot`:
- `BotUsername string` (`json:"botUsername,omitempty"`) — populated on Telegram save from `getMe` (e.g. `my_loopforge_bot`).
- `DefaultLanguage string` (`json:"defaultLanguage,omitempty"`) — `""` (use channel default), `"en"`, or `"zh"`.
- `AllowedChatIDs []string` (`json:"allowedChatIds,omitempty"`) — optional allowlist of chat/user IDs for non-tenant interactive channels (`telegram`).
- `Webhook *WebhookSettings` (`json:"webhook,omitempty"`) — non-secret metadata and template for `webhook` bots.

### 2.3 Capability-Driven `ChannelSpec` Registry
Replace scattered `channel != BotChannelWeCom` and `channel == BotChannelWeComWebhook` checks across `internal/domain`, `internal/botinteraction`, `internal/notification`, `internal/httpapi`, `internal/repo`, and `web/ts/app/` with a central capability lookup: `domain.ChannelSpecFor(kind string) ChannelSpec` and `(b NotificationBot) Spec() ChannelSpec`.

```go
type ChannelSpec struct {
    Kind                 string
    IsWebhook            bool // send-only webhook; never opens a receiving Conn
    SupportsInteraction  bool // can enable two-way chat
    RequiresTenantLock   bool // enforces enterprise/workspace tenant discovery & lock
    SupportsCards        bool // renders PushCard actions interactively
    SupportsGroupTargets bool // allows selecting or verifying group chats as push targets
    SupportsMentions     bool // accepts NotificationBinding.Mentions
    MentionUsesMobiles   bool // true only for wecom_webhook
    PushIdempotent       bool // true only for feishu (1h uuid deduplication)
    SupportsWriteAuto    bool // true only for legacy/wecom auto-execution mode
    ImmutableBotID       bool // true for all non-wecom channels after creation
    DefaultLocale        string // "zh" or "en"
}
```

#### Capability Matrix

| Channel | `IsWebhook` | `SupportsInteraction` | `RequiresTenantLock` | `SupportsCards` | `SupportsGroupTargets` | `SupportsMentions` | `MentionUsesMobiles` | `PushIdempotent` | `DefaultLocale` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `wecom` | - | yes | - | yes | yes | - | - | - | `zh` |
| `feishu` | - | yes | yes | yes | - | - | - | yes | `zh` |
| `dingtalk` | - | yes | yes | yes | - | - | - | - | `zh` |
| `wecom_webhook` | yes | - | - | - | fixed | yes | yes | - | `zh` |
| `slack_webhook` | yes | - | - | - | fixed | yes | - | - | `en` |
| `discord_webhook` | yes | - | - | - | fixed | yes | - | - | `en` |
| `webhook` | yes | - | - | - | fixed | yes | - | - | `en` |
| `telegram` | - | yes | - | yes | yes | - | - | - | `en` |

#### Key Behavioral Impacts of Removing Hardcoded Checks
1. **`IsWebhook()`** returns `b.Spec().IsWebhook` (covering `wecom_webhook`, `slack_webhook`, `discord_webhook`, and `webhook`).
   - `FixedWebhookTarget(bot)` returns a channel-appropriate non-secret target descriptor (e.g. `Slack channel (webhook)`, `Discord channel (webhook)`, `Webhook endpoint` or `displayHost` in English/Chinese).
2. **`RequiresTenantLock()`** gates `tenantGate` in `internal/botinteraction/inbound.go`, tenant checks in `internal/notification/push.go`, and Step 2 tenant UI.
   - `telegram` has `RequiresTenantLock = false`: it skips `tenantGate` and Step 2 tenant confirmation while still enforcing `BotUserBinding`, project permissions, and optional `AllowedChatIDs`.
3. **`SupportsGroupTargets`** lets `telegram` list both bound user DMs (`type: "single"`) and discovered/verified group chats (`type: "group"`) as proactive push targets, while `feishu` and `dingtalk` remain DM-only push targets.
4. **`SupportsMentions`** enables `NotificationBinding.Mentions` across all four webhook channels (`wecom_webhook`, `slack_webhook`, `discord_webhook`, `webhook`).

### 2.4 Encrypted Structured Credentials (`internal/repo/bot_credentials.go`)
- Continue storing all credentials in `user_bot_credentials` sealed with `credcrypt` and bound via AAD `bot-credential|<id>|<channel>`.
- **Backward compatibility:** Single-secret channels (`wecom`, `feishu`, `dingtalk`, `wecom_webhook`, `slack_webhook`, `discord_webhook`, `telegram`) continue sealing `{"secret": "..."}` via `botCredentialPayload`.
- **Structured bundle support:** Multi-secret channels (`webhook`, and later `slack` / `custom_bridge`) serialize a JSON bundle inside `botCredentialPayload.Secret` (or a dedicated `Bundle` field inside the sealed JSON payload, exposed as `Credential` fields to adapters):
  ```go
  type WebhookCredential struct {
      URL           string            `json:"url"`
      SigningSecret string            `json:"signingSecret,omitempty"`
      Headers       map[string]string `json:"headers,omitempty"`
  }
  ```
- **Partial-update merging on `PUT /api/notification-bots/:id`:**
  - If `webhook.url` is blank on edit, keep the existing sealed URL.
  - If `webhook.signingSecret` is blank on edit and `clearSigningSecret` is false, keep the existing signing secret.
  - If `webhook.headers` is omitted/nil on edit and `clearHeaders` is false, keep the existing header map; when `webhook.headers` is provided, entries with an empty value preserve an existing matching header's secret value unless explicitly removed/cleared.
  - Any secret change increments `CredentialVersion` and bumps `ConfigVersion` atomically in the same transaction.
- **Secret isolation:** `GET /api/notification-bots` and `GET /api/notification-bots/:id` never return `url` (which may embed tokens/query keys), `signingSecret`, or custom header values; they only return `WebhookSettings` (`displayHost`, `signingSecretConfigured`, `headerNames`, `bodyTemplate`).

### 2.5 Localization (`EffectiveLocale`)
Add `(b NotificationBot) EffectiveLocale(incomingText string) locale.Language`:
1. If `strings.TrimSpace(incomingText) != ""`:
   - If `locale.ContainsHan(incomingText)` → `locale.Chinese`.
   - Otherwise → `locale.English`.
2. Else if `b.DefaultLanguage == "en"` → `locale.English`; if `"zh"` → `locale.Chinese`.
3. Else → `locale.English` when `b.Spec().DefaultLocale == "en"`, else `locale.Chinese`.

Use `EffectiveLocale` for:
- Inbound fixed notices (`noticeUnsupported`, `noticeTooLong`, bind instructions, `/start` help, rate-limit notices).
- Card action status lines, button labels, and toast responses (`pushCardActionLabel`, `cardActionStatus`, draft status lines).
- Proactive test messages (`VerifyPushTarget`, `TestBot`).
- Adapter `SafeDetail` error summaries where user-visible.

Existing Chinese channels (`wecom`, `wecom_webhook`, `feishu`, `dingtalk`) have `DefaultLocale == "zh"` and preserve their exact existing Chinese defaults.

---

## 3. Send-Only Webhooks (`slack_webhook`, `discord_webhook`, `webhook`)

All three channels implement `botinteraction.Channel` and `botinteraction.PushSender`:
- `Connect(...)` returns `ErrChannelNotReady`.
- `PushIdempotent` is `false`: `Unknown` delivery outcomes are surfaced for operator confirmation/manual resend and are never automatically retried.
- Setup follows the two-step webhook wizard (**① Configure Webhook → ② Send Test**).

### 3.1 Slack Incoming Webhook (`slack_webhook`)
- **File:** `internal/botinteraction/channel_slack_webhook.go`
- **Validation (`SlackWebhookURL`):**
  - Requires `https://hooks.slack.com/services/<T>/<B>/<token>` where each path segment matches `^[A-Za-z0-9]{6,64}$`, with no query string, userinfo, or fragment.
  - `BotID` on create is derived deterministically from the first URL: `"slack-wh-" + sha256(url)[:8]`.
  - HTTP client disables redirects (`http.ErrUseLastResponse`).
- **Payload & Mentions:**
  - Sends `{"text": <content>}` (`Content-Type: application/json`), using `msg.Markdown` if non-empty else `msg.Text`, safely truncated to Slack's practical text limit (`38000` bytes on UTF-8 rune boundaries).
  - Appends mention tokens when present: `<@USER_ID>` for each entry in `msg.Mentions.UserIDs` and `<!channel>` when `msg.Mentions.All` is true.
- **Outcome Classification:**
  - `200` with body `"ok"` (trimmed) → `Delivered`
  - `429` → `NotDelivered` (`Retryable: true`, rate-limited)
  - `400`, `403`, `404`, `410` → `Rejected`
  - `5xx` or post-dial/post-write transport error → `Unknown`
  - Dial/DNS failure → `NotDelivered` (`Retryable: true`)

### 3.2 Discord Webhook (`discord_webhook`)
- **File:** `internal/botinteraction/channel_discord_webhook.go`
- **Validation (`DiscordWebhookURL`):**
  - Requires `https://discord.com/api/webhooks/<snowflake>/<token>` (normalizing `discordapp.com` to `discord.com`), where `<snowflake>` matches `^[0-9]{15,25}$` and `<token>` matches `^[A-Za-z0-9._-]{16,128}$`. Strips query/trailing slash; disables redirects.
  - `BotID` on create is derived as `"discord-wh-" + sha256(normalizedURL)[:8]`.
- **Payload & Mentions:**
  - Posts to `<normalizedURL>?wait=true` so Discord returns the created message JSON containing `"id"` (stored as `PlatformMessageID`).
  - Builds a Discord `embed`:
    - `title`: derived from `WebhookMeta.Title` / event header (truncated to `<= 256` runes)
    - `description`: `msg.Markdown` or `msg.Text` (truncated safely to `<= 4096` chars)
    - `color`: `0x22C55E` (`succeeded`), `0xEF4444` (`failed`), `0xF59E0B` (`waiting` / `waiting_reminder`), `0x3B82F6` (`test` / default)
    - `url`: `WebhookMeta.DetailsURL` when non-empty
  - Mentions are placed in top-level `content` (`<@USER_ID>` for `UserIDs`, `@everyone` for `All`) with explicit `allowed_mentions`:
    - `users`: `msg.Mentions.UserIDs` (empty slice if none)
    - `parse`: `["everyone"]` only when `msg.Mentions.All` is true, else `[]` (preventing unintended `@here`/`@everyone`/role pings from message text).
- **Outcome Classification:**
  - `200` or `204` → `Delivered` (extracting `id` as `PlatformMessageID` if JSON present)
  - `429` → `NotDelivered` (`Retryable: true`)
  - `400`, `401`, `403`, `404` → `Rejected`
  - `5xx` or post-write transport error → `Unknown`
  - Dial/DNS failure → `NotDelivered` (`Retryable: true`)

### 3.3 Generic Outbound Webhook (`webhook`)
- **Files:** `internal/botinteraction/channel_webhook.go`, `internal/botinteraction/ssrf.go`
- **URL Validation & SSRF Defense:**
  - Requires valid URL with no userinfo/fragment and `len <= 512`.
  - Default scheme: `https://` only.
  - Custom `DialContext` resolves DNS and verifies **every resolved IP** at connection time (preventing DNS rebinding):
    - Rejects loopback (`127.0.0.0/8`, `::1`), RFC1918 private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), CGNAT (`100.64.0.0/10`), IPv6 ULA (`fc00::/7`), multicast, and unspecified (`0.0.0.0/8`, `::`).
  - **Self-hosted internal allowlist (`AGENTFLOW_WEBHOOK_ALLOWED_HOSTS`):**
    - Comma-separated hostnames (case-insensitive exact or `*.domain`) and/or IP/CIDR entries (e.g., `n8n.internal,10.20.0.0/16`).
    - Matching targets bypass the private-IP block and are permitted to use `http://` in addition to `https://`.
  - Redirects disabled (`http.ErrUseLastResponse`); `3xx` responses are treated as `Rejected` (not followed).
  - Non-secret `DisplayHost` stored in `WebhookSettings` as `<scheme>://<host><path>` (query string omitted so URL-embedded API keys are never exposed).
- **Structured Metadata (`OutboundMessage.WebhookMeta`):**
  - Extend `OutboundMessage` with optional `WebhookMeta *WebhookMeta`:
    ```go
    type WebhookMeta struct {
        Event      string // succeeded, failed, waiting, waiting_reminder, test
        BotID      string
        BotName    string
        ProjectID  string
        ProjectName string
        RunID      string
        SourceType string // run, schedule_job, assistant_task
        SourceName string
        DetailsURL string
        Title      string
    }
    ```
  - Populated by `notification/service.go` and `notification/push.go` for all proactive deliveries and tests.
- **Default JSON Envelope** (when `BodyTemplate` is empty):
  ```json
  {
    "event": "succeeded",
    "deliveryId": "deliv-...",
    "timestamp": "2026-12-14T20:00:00Z",
    "bot": { "id": "bot-...", "name": "Deploy Alerts" },
    "project": { "id": "proj-...", "name": "Core API" },
    "run": { "id": "run-...", "sourceType": "run", "sourceName": "PR Review" },
    "text": "...",
    "markdown": "...",
    "detailsUrl": "https://...",
    "mentions": { "userIds": ["alice"], "all": false }
  }
  ```
- **Custom JSON Body Template:**
  - Optional Go `text/template` (`<= 8192` bytes, `missingkey=zero`).
  - Safe `FuncMap` with only pure string/JSON helpers: `toJson`, `truncate`, `join`, `default`, `upper`, `lower`. No filesystem, network, or env functions.
  - Input context exposes: `Event`, `DeliveryID`, `Timestamp`, `Bot` (`ID`, `Name`), `Project` (`ID`, `Name`), `Run` (`ID`, `SourceType`, `SourceName`), `Text`, `Markdown`, `DetailsURL`, `Mentions` (`UserIDs`, `All`).
  - **Save-time validation:** Parses template, executes against a deterministic sample context, checks rendered output `<= 65536` bytes, and asserts `json.Valid(out)` before saving.
  - **Send-time validation:** Re-checks `<= 65536` bytes and `json.Valid(out)` (`template_error` → `Rejected`).
- **Headers & HMAC-SHA256 Signing:**
  - Always sends:
    - `Content-Type: application/json`
    - `User-Agent: LoopForge-Webhook/1.0`
    - `X-LoopForge-Event: <event>`
    - `X-LoopForge-Delivery: <deliveryId>`
    - `X-LoopForge-Timestamp: <unix_seconds>`
  - When `signingSecret` is configured:
    - `X-LoopForge-Signature: sha256=<hex(HMAC-SHA256(signingSecret, timestamp + "." + body))>`
  - Custom headers: up to 10 entries; rejects empty names, invalid HTTP header token characters, CR/LF in values, and reserved names (`Host`, `Content-Length`, `Transfer-Encoding`, `Connection`, `X-LoopForge-*`).
- **Outcome Classification:**
  - `200`–`299` → `Delivered`
  - `429` or dial/DNS failure → `NotDelivered` (`Retryable: true`)
  - SSRF block (`ssrf_blocked`), `template_error`, `3xx`, or non-429 `4xx` → `Rejected`
  - `500`–`599` or post-write transport error → `Unknown`

### 3.4 Generalized Mention Validation (`internal/domain/bot_mentions.go`)
- Allow `UserIDs` matching `^[A-Za-z0-9_.@-]{1,64}$` (already covers Slack IDs like `U012AB3CD`, Discord snowflakes like `123456789012345678`, and WeCom/generic handles), plus `All` (`@all` / `<!channel>` / `@everyone`).
- Keep `maxBotMentions = 20`.
- `notification/service.go` and `repo/notifications.go` persist `Mentions` whenever `bot.Spec().SupportsMentions` is true, and reject `Mobiles` unless `bot.Spec().MentionUsesMobiles` is true (`wecom_webhook`).

---

## 4. Telegram Channel (`telegram`)

Pure Go `net/http` Bot API adapter (`internal/botinteraction/channel_telegram.go`) with zero external SDK dependencies, avoiding external reconnect/lifecycle bugs and matching the control model of `channel_dingtalk.go`.

### 4.1 Setup & Credential Verification (`getMe`)
- Admin creates a bot via `@BotFather` and enters only the **Bot Token** (`<digits>:<secret>`, validated against `^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$`).
- `Verify` calls `GET https://api.telegram.org/bot<token>/getMe` (15s timeout, no redirects, bounded 64 KB response).
- On `ok: true`, extracts:
  - `BotID` = `strconv.FormatInt(result.ID, 10)` (stored as immutable `bot.BotID` and used in `ReceiveSlot` so two configurations cannot poll the same Telegram bot simultaneously).
  - `BotUsername` = `result.Username` (stored on `NotificationBot.BotUsername` for display and group `@mention` matching).
- Verification errors never leak the Bot Token in logs or `SafeDetail` strings.
- `RequiresTenantLock = false`: no Step 2 organization confirmation is needed.

### 4.2 Inbound Long-Polling (`getUpdates`) & Lease Supervision
- `Connect` starts a single cancellable goroutine supervised by `botinteraction.Service`'s existing DB-leased connection loop (`bot_connections` lease + exponential backoff reconnect + credential reload on each attempt).
- **Startup handshake:** Calls `POST /deleteWebhook` with `{"drop_pending_updates": false}` so any lingering webhook configuration does not block `getUpdates`.
- **Polling loop:**
  - `POST /getUpdates` with `{"offset": offset, "timeout": 25, "allowed_updates": ["message", "callback_query"]}` using a `35s` HTTP request timeout bound to `conn`'s cancelable context (ensuring fast shutdown/disable).
  - **409 Conflict handling:** If Telegram returns HTTP `409` (another poller is running with the same token outside LoopForge), close `conn` and surface a clear English diagnostic `lastError` without tight-looping.
  - **At-least-once offset advance:** For each update in order, translate to `InboundEvent` and invoke `sink(ctx, ev)`.
    - Advance `offset = update.UpdateID + 1` **only when `sink` returns `err == nil`** (covering both `Accepted: true` and `Accepted: false` duplicates/ignored events).
    - If `sink` returns a storage error, do **not** advance `offset`; sleep briefly (`1s` or context cancel) and break/retry so Telegram redelivers and `BotMessageID(bot.IdentityScope(), ev.MessageID)` deduplicates cleanly.

### 4.3 Inbound Event Mapping, Group Routing & Access Control
- **Chat types:**
  - `"private"` → `ChatType = "single"`
  - `"group"`, `"supergroup"` → `ChatType = "group"`
  - `"channel"` or missing sender → ignored (`unsupported_chat_type`).
- **Identity & threading fields:**
  - `AppID` = `bot.BotID`
  - `SenderID` = `strconv.FormatInt(from.ID, 10)`
  - `SenderName` = display name (`@username` or `First Last`, truncated to 191 bytes)
  - `ChatID` = `strconv.FormatInt(chat.ID, 10)`
  - `MessageID` = `<chat_id>:<message_id>` (for `callback_query`: `cb:<callback_query.id>`)
  - `Route.MessageID` = `strconv.FormatInt(message.MessageID, 10)` (passed as `reply_to_message_id` on replies)
  - `ParentID`: if `message.ReplyToMessage != nil`, set to `<chat_id>:<reply_to_message.message_id>`. This integrates directly with `Service.repliesToNodeQuestion`, allowing group members to reply directly to a waiting node's question without `@mentioning` the bot.
- **Group `@mention` detection (`Mentioned`):**
  - `true` if `message.Entities` (or `CaptionEntities`) contains a `"mention"` matching `@<botUsername>` (case-insensitive) or a `"bot_command"` targeting `@<botUsername>` (strip the leading `@<botUsername>` mention from `Text`).
  - `true` if `message.ReplyToMessage != nil && message.ReplyToMessage.From != nil && strconv.FormatInt(message.ReplyToMessage.From.ID, 10) == bot.BotID`.
  - Unmentioned group messages that do not reply to a node question are dropped by `accept()` with `group_not_mentioned` and counted in connection diagnostics.
- **`AllowedChatIDs` gate:**
  - If `len(bot.AllowedChatIDs) > 0`, check `ev.ChatID` (and for DMs, `ev.SenderID`) against the trimmed allowlist before account binding or enqueueing; unauthorized chats are dropped with `Ignored: "chat_not_allowed"` (logged in diagnostics, no reply sent).
- **Non-text & `/start` handling:**
  - Photos, stickers, voice notes, documents without text → `MsgType = "unsupported"` → `accept()` replies with localized `noticeUnsupported`.
  - Text > `channelTextLimit` (8000 runes) → `noticeTooLong`.
  - `/start` in DM:
    - If sender is unbound, map to normal inbound flow so LoopForge immediately replies with the 15-minute account-binding link.
    - If sender is bound, treat `/start` (or `/start <payload>`) as a quick greeting/help notice without invoking the LLM.
- **Account binding & write policy:**
  - Uses existing `/bot-bind.html`, `/bind <code>`, `/unbind`, `readonly` (default), and `confirm` write modes (`BotWriteAuto` is disallowed for Telegram, same as Feishu/DingTalk).

### 4.4 Reply & Interactive Card Parity (Inline Keyboards & <= 64-Byte Callbacks)
- **Replies (`Conn.Reply`):**
  - Calls `POST /sendMessage` with `chat_id`, `text` (formatted as Telegram HTML with plain-text fallback if Telegram returns `400 can't parse entities`), and `reply_to_message_id` when `msg.Route.MessageID` is numeric (`allow_sending_without_reply: true`).
  - Splits messages exceeding Telegram's `4096`-character limit into sequential chunks cleanly on newline/rune boundaries.
- **Card Rendering (`PushCard` → HTML + `inline_keyboard`):**
  - Renders `PushCard` title, tag badge, reason, key-value rows, required field, and hint into clean escaped Telegram HTML (`<b>`, `<code>`, `<a href="...">`).
  - **Stateless `<= 64`-byte `callback_data` encoding** (no extra DB mapping table required):
    - **Notification card actions** (`n|<2char>|<deliveryID>`):
      - `approve` → `ap`, `retry` → `rt`, `reject` → `rj`, `pass` → `ps`, `resume` → `rs`, `decline` → `dc`.
      - Example: `n|ap|deliv-9f8e7d6c5b4a` (21 bytes).
    - **Write-confirmation draft actions** (`d|<2char>|<draftID>`):
      - `draft_confirm` → `cf`, `draft_confirm_start` → `cs`, `draft_cancel` → `cx`, `show_repos` → `sr`, `show_sops` → `ss`, `back` → `bk`.
      - Selecting a Repository or LOOP option: `d|pr|<draftID>|<idx>` and `d|pl|<draftID>|<idx>` (resolving `<idx>` against `draft.SOP.Repositories` / `draft.SOP.Options` in `Store.BotPendingDraft`).
    - **Clarification card actions** (`c|<idx>|<clarifyID>`):
      - Resolves button `Ref` by zero-based index from the stored clarification session's action list (since `clarify-<12hex>` is 20 chars, total length is `<= 26` bytes).
    - **Length guard:** Every encoded `callback_data` is asserted `<= 64` bytes before attaching; if an unusually long custom ID ever exceeds 64 bytes, the button falls back to the web URL button instead of failing the Telegram API call.
  - **Drop-downs (`PushCardSelect`):**
    - Because Telegram inline keyboards have buttons rather than dropdown menus, each `PushCardSelect` renders as a summary button (`Repository: <selected> ▾` → `d|sr|<draftID>`, `LOOP: <selected> ▾` → `d|ss|<draftID>`).
    - Tapping it edits the Telegram message in place (`editMessageText`) to list the candidate options (`d|pr|<draftID>|<idx>` / `d|pl|<draftID>|<idx>`) plus a `← Back` (`d|bk|<draftID>`) button, without mutating interaction records.
    - Tapping an option updates the draft in DB (`SetBotPendingDraftRepository` / `SetBotPendingDraftChoice`) and edits the message back to the main confirmation card showing the updated selection.
  - **Node question answers:**
    - Instead of a modal text field, the Telegram question card includes the hint `"Reply directly to this message with your answer"`, which routes via `ParentID` (`repliesToNodeQuestion`).
  - **Callback acknowledgment & in-place settle:**
    - Every `callback_query` immediately calls `POST /answerCallbackQuery` with `ack.Toast`.
    - When `ack.Card != nil`, calls `POST /editMessageText` on `(chat_id, message_id)` to replace the keyboard with the settled status line (`card.Status`), preventing duplicate clicks.

### 4.5 Proactive Push Targets (Bound DMs + Telegram Groups)
- **Target listing (`GET /api/notification-bots/:id/sessions`):**
  - Returns:
    1. Bound project members' DMs (`ChatType: "single"`, from `BotPushTargets`), AND
    2. Discovered Telegram groups (`ChatType: "group"`, from `bot_conversations` for this bot where `chat_type = 'group'`).
- **Manual Group Chat ID entry & verification (`POST /api/notification-bots/:id/targets/verify`):**
  - Accepts either a listed `targetId` OR `{ targetId: "-100...", targetType: "group", targetName: "Release Alerts" }` for a group where the bot is already a member.
  - Sends a localized trial `sendMessage` to that DM or group.
  - Only upon `Delivered` does it persist `bot.Target` (with `VerifiedAt` set for DMs, or verified group metadata on `Target` for groups). Failed/unknown trials do not overwrite `bot.Target` and return the safe error detail.
- **Re-verification & delivery classification:**
  - DM targets re-check binding & project visibility before every proactive send (matching Feishu/DingTalk).
  - Group targets remain valid until disabled/changed or rejected by Telegram (`400 chat not found`, `403 bot was kicked` → `Rejected` / `target_unavailable`).
  - `SendResult` mapping: `200` + `ok:true` → `Delivered` (`PlatformMessageID = "<chat_id>:<message_id>"`); `429` (using `parameters.retry_after` if present) → `NotDelivered` (`Retryable: true`); `400`/`401`/`403`/`404` → `Rejected`; `5xx`/post-write timeout → `Unknown`.

---

## 5. HTTP API, Web UI, Documentation & Verification Strategy

### 5.1 HTTP API Changes (`internal/httpapi/notifications.go`)
- **`POST /api/notification-bots` and `PUT /api/notification-bots/:id`:**
  - Accept new `channel` values: `telegram`, `slack_webhook`, `discord_webhook`, `webhook`.
  - New optional request fields:
    - `defaultLanguage` (`""` | `"en"` | `"zh"`)
    - `allowedChatIds` (`[]string`, trimmed/deduplicated numeric or `@`-stripped chat IDs for `telegram`)
    - `webhook` (`{ url, signingSecret, headers, bodyTemplate, clearSigningSecret, clearHeaders }`)
  - Validation rules:
    - For `slack_webhook` and `discord_webhook`: validate pinned host/path format; derive immutable `BotID` on create; seal URL in `Secret`.
    - For `webhook`: validate URL scheme/SSRF rules, custom header rules, and `bodyTemplate` via sample render (`<= 64 KB` valid JSON); derive immutable `BotID` on create; merge partial secret updates; seal `{url, signingSecret, headers}` bundle; store sanitized `WebhookSettings` on `NotificationBot`.
    - For `telegram`: validate token format and call `Verify` (`getMe`) before saving; set `BotID` and `BotUsername` from `getMe`; ignore/reject manual `BotID` mismatches; enforce `WriteApproval` in `{readonly, confirm}`.
  - Never echo secrets (`url`, `signingSecret`, header values, token) in responses.
- **`GET /api/notification-bots/:id/sessions`:**
  - Use `bot.Spec()` to return bound DMs + discovered groups for `telegram`, bound DMs for `feishu`/`dingtalk`, fixed target for webhooks, and `wecom-cli` sessions for `wecom`.
- **`POST /api/notification-bots/:id/targets/verify`:**
  - Support `targetType: "group"` for `telegram` (validating numeric Telegram chat ID format `^-?[0-9]{5,25}$`), running a live trial send before saving.

### 5.2 Web UI Changes (`web/ts/app/bots.ts`, `web/ts/app/notification-editor.ts`, `web/ts/i18n-en.ts`)
- **Channel Picker (`bots.ts`):**
  - Group `<select name="channel">` into `<optgroup label="Global / Community">` (`Telegram`, `Slack Webhook`, `Discord Webhook`, `Generic Webhook`) and `<optgroup label="China Enterprise">` (`WeCom`, `WeCom Group Webhook`, `Feishu`, `DingTalk`).
  - Default new-bot selection to `telegram` when UI language is English (`wecom` when Chinese).
  - Replace WeCom-specific empty-state guide headline (`"让任务进展抵达企业微信"`) with channel-neutral copy (`"Connect a messaging channel"` / `"连接消息通知与对话渠道"`).
- **Capability-Driven Setup Wizard (`bots.ts`):**
  - Replace hardcoded `channel === 'wecom'` / `channel === 'wecom_webhook'` branches with capability helpers (`botIsWebhook`, `botNeedsTenant`, `botSupportsGroups`, `botSupportsAllowlist`):
    - Webhooks (`wecom_webhook`, `slack_webhook`, `discord_webhook`, `webhook`): **① Configure Webhook → ② Send Test**
    - `telegram`: **① Credentials & Settings → ② Notification Target (DM or Group)**
    - `feishu` / `dingtalk`: unchanged 3-step Enterprise Confirmation flow
    - `wecom`: unchanged 3-step flow
- **Channel-Specific Form Controls:**
  - `telegram`: single **Bot Token** field (no manual App ID), read-only `@username` badge after save, optional **Allowed Chat IDs** input (comma/newline-separated), **Default Language** selector (`Auto / English / 中文`), and `readonly` / `confirm` permission selector. Step ② lists bound users + discovered groups + a "Manual Group Chat ID" input with **Test & Save**.
  - `slack_webhook` / `discord_webhook`: Webhook URL input with platform-specific placeholder & setup hint.
  - `webhook`: Target URL, optional Signing Secret (with "Clear secret" option when configured), dynamic key-value Custom Headers list (displaying configured header names on edit without exposing values), optional JSON Body Template textarea with clickable variable reference (`event`, `deliveryId`, `project`, `run`, `text`, `markdown`, `detailsUrl`, `mentions`), and inline validation error feedback on save.
- **Notification Mention Editor (`notification-editor.ts`):**
  - Show mentions editor whenever `botIsMentionCapable(bot)` (`wecom_webhook`, `slack_webhook`, `discord_webhook`, `webhook`).
  - Render the Phone Numbers textarea **only** for `wecom_webhook`; adapt User IDs label/placeholder and `@all` label per channel (`<!channel>` for Slack, `@everyone` for Discord, `mentions.all` for Generic Webhook).
- **Build step:** Compile `web/ts` into `web/app` (`npm run build:ts` / project TS build) and update `web/ts/i18n-en.ts` + `internal/locale/messages.en.json` for all new strings.

### 5.3 Documentation
- Add `docs/im-channels-global.md` covering setup instructions in English:
  - Telegram (`@BotFather`, `/setprivacy` considerations for groups vs. `@bot` mentions, finding group `chat_id`, inline button approvals).
  - Slack Incoming Webhooks & Discord Webhooks (creating webhook URLs, formatting user IDs for mentions).
  - Generic Outbound Webhook (JSON envelope schema, `X-LoopForge-Signature` HMAC-SHA256 verification snippet, template variables, `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS` for self-hosted internal services).
- Link `docs/im-channels-global.md` from `docs/im-channels.md` and `README.md`.

### 5.4 Testing & Verification Strategy
1. **Domain & Credentials (`internal/domain`, `internal/repo`):**
   - `ChannelSpec` table assertions (length `<= 16` for all channel IDs, capability invariants, `EffectiveLocale` resolution).
   - `NormalizeBotMentions` for Slack user IDs, Discord snowflakes, and generic IDs.
   - Sealed `WebhookCredential` bundle round-trip, AAD channel binding, partial-update merge without secret loss, and backward compatibility with legacy single-string credentials.
2. **Webhook Adapters (`internal/botinteraction/channel_webhooks_test.go`):**
   - Host pinning validation for `slack_webhook` and `discord_webhook`; mention formatting (`<@U...>`, `<!channel>`, `<@id>`, `@everyone` + `allowed_mentions`).
   - SSRF dialer tests blocking `127.0.0.1`, `::1`, `10.0.0.0/8`, `169.254.169.254`, and simulated DNS-rebinding lookups, plus `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS` opt-in.
   - Custom JSON template validation (rejecting invalid JSON, oversized output, non-JSON injection) and HMAC-SHA256 signature verification (`timestamp + "." + body`).
   - Delivery outcome mapping (`200`/`204`/`429`/`4xx`/`5xx`/transport timeout) across all three webhook adapters.
3. **Telegram Adapter (`internal/botinteraction/channel_telegram_test.go`):**
   - Mock Telegram Bot API (`httptest.Server`) testing:
     - `getMe` credential verification & immutable `BotID` / `BotUsername`.
     - `getUpdates` long-polling, `deleteWebhook` on connect, `409 Conflict` surfacing, context cancellation on `Close()`.
     - Offset non-advancement on transient DB error + duplicate `MessageID` deduplication on redelivery.
     - DM & group `@bot` mention stripping, reply-to-bot routing, reply-to-node-question routing (`ParentID`), `AllowedChatIDs` filtering, `/start` + two-stage `/bind`, and non-text / >8000-rune notices in English.
     - All inline keyboard callbacks (notification actions, draft confirm/cancel, inline Repo/LOOP dropdown sub-menus, clarify options) verifying `len(callback_data) <= 64`, `answerCallbackQuery`, and `editMessageText` in-place status replacement.
     - Proactive DM and group `Push` + `VerifyPushTarget` trial confirmation.
4. **HTTP API & Notification Service (`internal/httpapi`, `internal/notification`):**
   - Create/update validation, secret non-leakage on GET, manual Telegram group target verification, webhook test delivery, and `NotificationDelivery.Mentions` persistence across all mention-capable channels.
5. **Frontend (`web/ts`, `webtest`):**
   - TypeScript build clean with zero errors; UI tests covering grouped channel selector, capability-driven steps, generic webhook fields, Telegram group target verification, and mention editor fields per channel.
