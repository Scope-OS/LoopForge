# Global IM Channels Configuration & Webhook Integration Guide

This guide documents how to configure and operate LoopForge's global community IM and webhook channels: **Telegram** (`telegram`), **Slack Incoming Webhook** (`slack_webhook`), **Discord Webhook** (`discord_webhook`), and **Generic Outbound Webhook** (`webhook`).

For China enterprise IM channels (**WeCom**, **WeCom Group Webhook**, **Feishu**, **DingTalk**), see [im-channels.md](im-channels.md).

---

## 1. Platform Prerequisites

| Environment Variable | Purpose |
| --- | --- |
| `AGENTFLOW_PUBLIC_URL` | Public `http(s)://host` URL used for web approval links and `/bind` verification links returned by bots. |
| `AGENTFLOW_CREDENTIAL_KEYS` | Keyring formatted as `kid:base64(32-byte-key)[,...]` used to encrypt bot tokens, webhook URLs, custom header secrets, and HMAC signing secrets at rest. Saving new secrets fails with `503 credential_key_missing` if unset. |
| `AGENTFLOW_BOT_WORKERS_ENABLED` | Defaults to `true`. Set `false` for maintenance windows to stop polling workers and notification deliveries (`503 bot_maintenance` on bot writes). |
| `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS` | Optional comma-separated SSRF allowlist for Generic Outbound Webhook targets (`hostname`, `*.wildcard.domain`, IP, or CIDR such as `10.20.0.0/16`). Plain `http://` webhook URLs are only permitted when the destination matches this allowlist; public HTTPS targets work without it, while loopback, link-local, RFC1918 private, CGNAT, and metadata IPs are always blocked unless explicitly allowlisted here. |

---

## 2. Channel Comparison

| Channel ID | Mode | Inbound Chat | Interactive Approvals | Notifications & Mentions | Secrets Encrypted at Rest |
| --- | --- | --- | --- | --- | --- |
| `telegram` | Bot API (`getUpdates` long polling) | DM + Group (`@bot` & reply to bot question) | Inline keyboard (`<= 64`-byte `callback_data`) + web confirm fallback | DM (`member`) + Group (`group`) | Bot Token |
| `slack_webhook` | Incoming Webhook (send-only) | — | — | Channel notifications; mentions rendered as `<@USER_ID>` / `<!channel>` | Webhook URL |
| `discord_webhook` | Webhook (send-only) | — | — | Channel embeds; mentions rendered as `<@USER_ID>` / `@everyone` with `allowed_mentions` | Webhook URL |
| `webhook` | Signed JSON POST / Go template | — | — | Structured JSON events; optional HMAC-SHA256 & custom headers | Webhook URL, Signing Secret, Custom Headers |

---

## 3. Telegram (`telegram`)

Telegram runs outbound HTTPS long polling (`getUpdates`) against `https://api.telegram.org`—no public ingress or webhook TLS termination is required.

### 3.1 Create the Bot

1. Open [@BotFather](https://t.me/BotFather) on Telegram and send `/newbot`.
2. Copy the HTTP API token (`<digits>:<token>`, validated against `^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$`).
3. Recommended for group chats: send `/setprivacy` to `@BotFather`, pick your bot, and confirm Privacy Mode is enabled if you only want the bot triggered on `@bot` mentions, `/commands`, or replies to the bot's messages (recommended), OR disable Privacy Mode if you want the bot to observe general group context.
4. Recommended: send `/setcommands` to register commands such as `bind`, `help`, `new`, `project`, `reset`, and `status`.

### 3.2 Configure in LoopForge

1. Open **Project -> Bots -> New Bot** and select **Telegram** (`telegram`).
2. Paste the Bot Token. LoopForge verifies it on save via Telegram `getMe` and displays the resolved `@username`.
3. Optionally configure:
   - **Allowed Chat IDs (`allowedChatIds`)**: comma- or newline-separated numeric Telegram chat IDs (positive user/DM IDs or negative group/supergroup IDs such as `-1001234567890`). Leave empty to allow any reachable DM or group; if non-empty, messages from unlisted chats are ignored.
   - **Default Language (`defaultLanguage`)**: `en` (default for global channels) or `zh` for localized bot replies, cards, and notifications.
4. Choose the bot's execution scope (Read-only, Workspace write, Auto execute on web confirm), executor, and model, then click **Create**.

### 3.3 Binding Members & Group Notification Targets

- **Direct messages & member binding (`/bind`)**:
  - Open a DM with your Telegram bot or send `/bind` to receive a one-time LoopForge account binding link (requires `AGENTFLOW_PUBLIC_URL`), or initiate binding from the LoopForge UI to obtain a `/bind <code>` command.
  - Once bound, LoopForge displays the member under verified DM targets in Notification settings.
- **Group notification targets**:
  - Add the bot to your Telegram group or supergroup.
  - Obtain the group's numeric `chat_id` (for example `-1001234567890`).
  - Under the Telegram bot's **Group Targets** section (or Notification rule editor), enter the numeric **Group Chat ID**, an optional display label, and click **Verify & Save**. LoopForge calls `getChat` to confirm the bot has access and records `verifiedAt`.
  - In **Notification Rules**, pick the Telegram bot and select either a bound member (DM) or a verified Group target.

### 3.4 Group Interaction & Inline Approvals

- **Triggering in groups**: Mention `@your_bot_username` or reply directly to a message/question sent by the bot (replies to a clarification/question card route directly to that pending node question without needing another `@mention`).
- **Inline keyboard cards**: Approval, human-gate, and clarification prompts use Telegram inline keyboards with compact `<= 64`-byte callback tokens. Clicking an action executes directly (when authorized and unambiguous) or falls back to the LoopForge web confirmation link.

---

## 4. Slack Incoming Webhook (`slack_webhook`)

Slack Incoming Webhooks provide fast, send-only notifications into a specific Slack channel without installing an interactive bot app.

### 4.1 Create the Webhook URL

1. Create or open a Slack App at `https://api.slack.com/apps`.
2. Enable **Incoming Webhooks**, click **Add New Webhook to Workspace**, choose the target channel, and copy the Webhook URL (`https://hooks.slack.com/services/...`).

### 4.2 Configure in LoopForge

1. Open **Project -> Bots -> New Bot** and select **Slack Webhook** (`slack_webhook`).
2. Paste the Slack **Webhook URL** (validated against `hooks.slack.com/services/...`), set **Default Language** (`en` or `zh`), and save.
3. Add a **Notification Rule** pointing to the Slack Webhook bot and click **Send Test**.
4. **Mentions**: On Notification Rules targeting `slack_webhook`, specify Slack Member IDs (for example `U012AB3CD`) to format `<@U012AB3CD>`, or enable Mention All (`<!channel>`).

---

## 5. Discord Webhook (`discord_webhook`)

Discord Webhooks send rich color-coded embeds into a Discord channel with explicit mention controls.

### 5.1 Create the Webhook URL

1. In Discord, open **Channel Settings -> Integrations -> Webhooks -> New Webhook**.
2. Choose the channel and click **Copy Webhook URL** (`https://discord.com/api/webhooks/<id>/<token>`).

### 5.2 Configure in LoopForge

1. Open **Project -> Bots -> New Bot** and select **Discord Webhook** (`discord_webhook`).
2. Paste the **Webhook URL**, set **Default Language** (`en` or `zh`), and save.
3. Add a **Notification Rule** using this bot and test it.
4. **Mentions**: Specify Discord User IDs (snowflake IDs) to format `<@USER_ID>` or enable Mention All (`@everyone`). LoopForge includes explicit `allowed_mentions` (`users` / `parse: ["everyone"]`) so pings trigger reliably without opening unintended `@here` or role mentions.

---

## 6. Generic Outbound Webhook (`webhook`)

Use `webhook` to integrate custom services, incident tools, PagerDuty/Opsgenie bridges, n8n/Zapier flows, or internal automation endpoints.

### 6.1 Configure in LoopForge

1. Select **Generic Webhook** (`webhook`) when creating a bot.
2. Fill in:
   - **Webhook URL**: `https://...` (or `http://...` only if explicitly allowed by `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS`).
   - **Signing Secret** (optional, recommended): used to sign every delivery with HMAC-SHA256.
   - **Custom Headers** (optional): JSON object of static headers sent on every request (stored encrypted at rest and masked on read). Reserved headers (`Host`, `Content-Length`, `Content-Type`, `User-Agent`, `X-LoopForge-*`) are rejected.
   - **Payload Template** (optional): Go `text/template` producing valid JSON. Leave empty to send the default LoopForge JSON envelope.
   - **Default Language**: `en` or `zh`.

### 6.2 HTTP Headers & HMAC-SHA256 Signature Verification

Every request is sent as `POST` with:

- `Content-Type: application/json`
- `User-Agent: LoopForge-Webhook/1.0`
- `X-LoopForge-Event: <event>`
- `X-LoopForge-Delivery: <delivery_id>`
- `X-LoopForge-Timestamp: <unix_seconds>`
- `X-LoopForge-Signature: sha256=<hex>` (present when a Signing Secret is configured)

The signature covers `"<timestamp>.<raw_request_body>"` using HMAC-SHA256:

```bash
# Pseudocode verification formula:
expected = "sha256=" + hex(hmac_sha256(secret, X_LoopForge_Timestamp + "." + raw_body))
constant_time_equals(expected, X_LoopForge_Signature)
```

Verify in Node.js:

```js
import crypto from "node:crypto";

export function verifyLoopForgeSignature(secret, timestamp, rawBody, headerSig) {
  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(headerSig || ""), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

Verify in Python:

```python
import hashlib
import hmac

def verify_loopforge_signature(secret: str, timestamp: str, raw_body: bytes, header_sig: str) -> bool:
    msg = timestamp.encode("utf-8") + b"." + raw_body
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header_sig or "")
```

### 6.3 Default JSON Envelope & Custom Go Template Reference

When **Payload Template** is blank, LoopForge sends the structured envelope directly (`Event`, `DeliveryID`, `Timestamp`, `Bot`, `Project`, `Run`, `Text`, `Markdown`, `DetailsURL`, `Mentions`).

When **Payload Template** is provided (max 8,192 bytes; rendered output must be valid JSON up to 65,536 bytes), the same envelope is passed as `.`:

| Field | Description |
| --- | --- |
| `.Event` | Event identifier (for example notification event / card event type). |
| `.DeliveryID` | Unique delivery ID matching `X-LoopForge-Delivery`. |
| `.Timestamp` | Unix timestamp (seconds, `int64`) matching `X-LoopForge-Timestamp`. |
| `.Bot.ID`, `.Bot.Name` | Bot ID and display name. |
| `.Project.ID`, `.Project.Name` | Project ID and display name. |
| `.Run.ID`, `.Run.SourceType`, `.Run.SourceName` | Associated LOOP run or source metadata (empty when not run-scoped). |
| `.Text` | Rendered plain-text summary. |
| `.Markdown` | Rendered markdown body. |
| `.DetailsURL` | Deep link into the LoopForge run or approval page (empty if `AGENTFLOW_PUBLIC_URL` is unset). |
| `.Mentions.UserIDs`, `.Mentions.All` | Mentioned user ID slice and mention-all boolean flag. |

Available template functions:

- `toJson` — marshals a value to a JSON literal (always use `toJson` for strings to avoid JSON escaping bugs)
- `truncate <maxLen> <str>` — rune-safe truncation
- `join <sep> <slice>` — joins a string slice
- `default <fallback> <val>` — falls back when empty
- `upper <str>`, `lower <str>` — ASCII/Unicode case conversion

Example custom template:

```json
{
  "event": {{ toJson .Event }},
  "project": {{ toJson (default "unknown" .Project.Name) }},
  "summary": {{ toJson (truncate 200 .Text) }},
  "url": {{ toJson .DetailsURL }},
  "mentions": {{ toJson .Mentions.UserIDs }}
}
```
