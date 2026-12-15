# Global IM Channels Configuration & Webhook / Bridge Integration Guide

This guide documents how to configure and operate LoopForge's global community IM, webhook, and bridge channels:

- **Interactive channels (two-way chat, inline/button approvals, DM & channel/room alerts):**
  - **Telegram** (`telegram`)
  - **Slack Socket Mode** (`slack`)
  - **Discord Gateway** (`discord`)
  - **Bidirectional Custom Bridge** (`custom_bridge` — WhatsApp, Matrix, MS Teams, Mattermost, or custom apps)
- **Send-only webhook channels:**
  - **Slack Incoming Webhook** (`slack_webhook`)
  - **Discord Webhook** (`discord_webhook`)
  - **Generic Outbound Webhook** (`webhook`)

For China enterprise IM channels (**WeCom**, **WeCom Group Webhook**, **Feishu**, **DingTalk**), see [im-channels.md](im-channels.md).

---

## 1. Platform Prerequisites

| Environment Variable | Purpose |
| --- | --- |
| `AGENTFLOW_PUBLIC_URL` | Public `http(s)://host` URL used for web approval links and `/bind` verification links returned by bots. |
| `AGENTFLOW_CREDENTIAL_KEYS` | Keyring formatted as `kid:base64(32-byte-key)[,...]` used to encrypt bot tokens, webhook URLs, custom header secrets, and HMAC signing secrets at rest. Saving new secrets fails with `503 credential_key_missing` if unset. |
| `AGENTFLOW_BOT_WORKERS_ENABLED` | Defaults to `true`. Set `false` for maintenance windows to stop polling/WebSocket workers and notification deliveries (`503 bot_maintenance` on bot writes). |
| `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS` | Optional comma-separated SSRF allowlist for Generic Outbound Webhook and Custom Bridge outbound targets (`hostname`, `*.wildcard.domain`, IP, or CIDR such as `10.20.0.0/16`). Plain `http://` URLs are only permitted when the destination matches this allowlist; public HTTPS targets work without it, while loopback, link-local, RFC1918 private, CGNAT, and metadata IPs are always blocked unless explicitly allowlisted here. |

---

## 2. Channel Comparison

| Channel ID | Mode | Inbound Chat | Interactive Approvals | Tenant / Scope Lock | Notification Targets | Secrets Encrypted at Rest |
| --- | --- | --- | --- | --- | --- | --- |
| `telegram` | Bot API (`getUpdates` long polling) | DM + Group (`@bot` & reply to bot question) | Inline keyboard (`<= 64`-byte `callback_data`) + web confirm | Optional `AllowedChatIDs` | Bound DM + Group (`chat_id`) | Bot Token |
| `slack` | Socket Mode WebSocket (outbound) | DM + Channel `@bot` / thread | Block Kit buttons & selects (`chat.update` / ephemeral) | Workspace (`team_id`) + `AllowedChatIDs` | Bound DM (`conversations.open`) + Channel (`C...`/`G...`) | Bot Token (`xoxb-`) + App-Level Token (`xapp-`) |
| `discord` | Gateway v10 WebSocket (outbound) | DM + Guild `@bot` / reply | Embeds + Action Row buttons/selects | Guild (`guild_id`) + `AllowedChatIDs` | Bound DM + Guild Channel (snowflake) | Bot Token |
| `custom_bridge` | Bidirectional signed HTTP v1 | Adapter-forwarded (`single` / `group`) | Structured JSON `card` + `action` callback | `AllowedChatIDs` | DM + Room/Channel ID | Outbound URL, Outbound/Inbound HMAC Secrets, Custom Headers |
| `slack_webhook` | Incoming Webhook (send-only) | — | — | — | Fixed Slack channel (`<@USER_ID>` / `<!channel>`) | Webhook URL |
| `discord_webhook` | Webhook (send-only) | — | — | — | Fixed Discord channel (`<@USER_ID>` / `@everyone`) | Webhook URL |
| `webhook` | Signed JSON POST / Go template | — | — | — | Fixed HTTPS endpoint | Webhook URL, Signing Secret, Custom Headers |

---

## 3. Telegram (`telegram`)

Telegram runs outbound HTTPS long polling (`getUpdates`) against `https://api.telegram.org`—no public ingress or webhook TLS termination is required.

### 3.1 Create the Bot

1. Open [@BotFather](https://t.me/BotFather) on Telegram and send `/newbot`.
2. Copy the HTTP API token (`<digits>:<token>`, validated against `^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$`).
3. Recommended for group chats: send `/setprivacy` to `@BotFather`, pick your bot, and keep Privacy Mode enabled if you only want the bot triggered on `@bot` mentions, `/commands`, or replies to the bot's messages.
4. Recommended: send `/setcommands` to register commands such as `bind`, `help`, `new`, `project`, `reset`, and `status`.

### 3.2 Configure in LoopForge

1. Open **Project -> Bots -> New Bot** and select **Telegram** (`telegram`).
2. Paste the Bot Token. LoopForge verifies it on save via Telegram `getMe` and displays the resolved `@username`.
3. Optionally set **Allowed Chat IDs** and **Default Language** (`en` or `zh`), choose execution scope & model, and click **Save and continue**.
4. In Step 2, select a `/bind`-verified user DM or manually enter a numeric group `chat_id` (for example `-1001234567890`) and click **Test & Save Channel/Group**.

---

## 4. Slack Socket Mode (`slack`)

Slack connects outbound over WebSocket using Slack **Socket Mode** (`apps.connections.open`), so LoopForge never needs a public inbound callback URL.

### 4.1 Create & Configure the Slack App

1. At `https://api.slack.com/apps`, create a new Slack App (**From scratch**) and choose your Workspace.
2. Under **Settings -> Socket Mode**, enable **Socket Mode** and generate an **App-Level Token** (`xapp-...`) with scope `connections:write`.
3. Under **Features -> OAuth & Permissions**, add Bot Token Scopes:
   - `app_mentions:read`
   - `chat:write`
   - `channels:history`, `groups:history` (for reading thread context / `@bot` mentions in channels)
   - `im:history`, `im:write` (for direct messages and proactive DM notifications)
   - `users:read`
4. Install the app to your Workspace and copy the **Bot User OAuth Token** (`xoxb-...`).
5. Under **Features -> Event Subscriptions**, turn on Events and subscribe to bot events: `app_mention`, `message.im`, `message.channels`, `message.groups`.
6. Under **Features -> Interactivity & Shortcuts**, turn **Interactivity** on so Block Kit approval buttons and dropdowns send `block_actions` payloads over Socket Mode.

### 4.2 Configure in LoopForge

1. Open **Project -> Bots -> New Bot** and select **Slack** (`slack`).
2. Enter:
   - **Slack Bot Token (`xoxb-...`)** and **Slack App-Level Token (`xapp-...`)**. LoopForge verifies both via `auth.test` and `apps.connections.open` on save.
   - Optional **Workspace Team ID** (for example `T01234567`): if omitted, confirm the candidate workspace in Step 2 after sending the bot a first direct message in Slack.
   - Optional **Allowed Chat IDs** and **Default Language**.
3. After workspace confirmation (Step 2), pick a `/bind`-verified Slack user DM or enter a Slack channel ID (`C...` or `G...`) in Step 3 and click **Test & Save Channel/Group**. (Make sure the Slack bot is `/invite`d into private/public channels before testing.)

---

## 5. Discord Gateway (`discord`)

Discord connects outbound over **Gateway v10 WebSocket** (`GET /gateway/bot`, intents `37377`: `GUILDS | GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT`).

### 5.1 Create the Discord Bot

1. Open the Discord Developer Portal (`https://discord.com/developers/applications`), create an Application, and open the **Bot** tab.
2. Enable **Privileged Gateway Intents -> Message Content Intent** (required to read `@bot` message text in server channels).
3. Copy the **Bot Token**.
4. Under **OAuth2 -> URL Generator**, select scope `bot` (and optionally `applications.commands`), grant permissions `View Channels`, `Send Messages`, `Send Messages in Threads`, `Embed Links`, and `Read Message History`, then invite the bot to your Discord server.

### 5.2 Configure in LoopForge

1. Open **Project -> Bots -> New Bot** and select **Discord** (`discord`).
2. Enter the **Bot Token**. LoopForge verifies it via `GET /users/@me` and `GET /gateway/bot`.
3. Strongly recommended: fill in **Discord Server (Guild) ID** (snowflake, e.g. `123456789012345678`) so both channel messages and DMs validate server membership (`/guilds/{guildId}/members/{userId}`).
4. Confirm your server in Step 2 (or pre-lock via Guild ID), then select a `/bind`-verified user DM or verify a Discord channel ID (snowflake) in Step 3.
5. Approval prompts and interactive drafts render as color-coded Discord **Embeds** with interactive **Buttons** and **String Select** menus (`INTERACTION_CREATE`).

---

## 6. Bidirectional Custom Bridge (`custom_bridge`)

Use `custom_bridge` to integrate external messaging systems (WhatsApp Business API, Matrix, Microsoft Teams, Mattermost, Zulip, or internal chat platforms) over a simple, symmetric, HMAC-SHA256 signed HTTP protocol without modifying LoopForge's Go binary.

### 6.1 Configure in LoopForge

1. Select **Custom Bridge** (`custom_bridge`) when creating a bot.
2. Enter:
   - **Bridge outbound URL**: HTTPS endpoint on your bridge service (`http://...` only if explicitly permitted in `AGENTFLOW_WEBHOOK_ALLOWED_HOSTS`).
   - **Outbound HMAC secret** (optional, recommended): signs LoopForge's requests to your bridge.
   - **Inbound callback HMAC secret** (`>= 16` chars, required): use the **Generate** button or paste a high-entropy secret.
   - **Custom outbound headers** (optional, e.g. `Authorization: Bearer ...`).
3. On save, LoopForge sends a signed `type: "verify"` request to your Outbound URL (must respond `2xx`) and displays the generated **Inbound endpoint**:
   `POST <AGENTFLOW_PUBLIC_URL>/api/bot-bridges/<botId>/inbound`

### 6.2 Signing & Replay Protection (Both Directions)

Both LoopForge outbound calls (`verify`, `reply`, `push`) and your bridge's inbound callbacks authenticate using two headers:

- `X-LoopForge-Timestamp`: Unix timestamp in decimal seconds (inbound requests outside `±300` seconds are rejected with `401`)
- `X-LoopForge-Signature`: `sha256=<hex(HMAC-SHA256(secret, "<timestamp>.<raw_body>"))>`

### 6.3 Outbound Protocol (LoopForge -> Your Bridge)

LoopForge sends `POST` with `Content-Type: application/json`, `User-Agent: LoopForge-Bridge/1.0`, `X-LoopForge-Event: <verify|reply|push>`, `X-LoopForge-Delivery`, `X-LoopForge-Timestamp`, and `X-LoopForge-Signature`:

```json
{
  "protocolVersion": "1",
  "type": "push",
  "botId": "bot-abc123",
  "botName": "Matrix Bridge",
  "deliveryId": "dlv-123",
  "sendKey": "sk-123",
  "chatId": "!room:matrix.org",
  "chatType": "group",
  "replyToMessageId": "ext-msg-42",
  "text": "Approval needed for node Deploy",
  "markdown": "",
  "card": {
    "deliveryId": "dlv-123",
    "tag": "Pending Approval",
    "title": "Deploy to Staging",
    "body": "Ready for human review",
    "rows": [["Project", "LoopForge"]],
    "actions": [
      {"key": "approve", "text": "Approve"},
      {"key": "reject", "text": "Send back", "danger": true}
    ],
    "detailsUrl": "https://loopforge.example/#/runs/r-1"
  }
}
```

Return any `2xx` JSON response; optionally include `{"messageId": "<platform-message-id>"}` so reply-to-question routing can correlate future replies (`parentId`). HTTP `429` triggers retries; `5xx` marks delivery `unknown`; other `4xx` marks `rejected`.

### 6.4 Inbound Protocol (Your Bridge -> LoopForge)

Send signed `POST` to `/api/bot-bridges/<botId>/inbound` (max 256 KB, bypasses browser cookie auth because it validates the bridge's HMAC signature):

```json
{
  "eventId": "ev-9001",
  "messageId": "ext-msg-100",
  "senderId": "@alice:matrix.org",
  "senderName": "Alice",
  "chatId": "!room:matrix.org",
  "chatType": "group",
  "msgType": "text",
  "text": "status",
  "mentioned": true,
  "parentId": "ext-msg-42"
}
```

For button/card callbacks, set `action` (`approve`, `reject`, `retry`, `draft_confirm`, `clarify_yes`, etc.), `deliveryId` (the `deliveryId`/`draftId`/`clarifyId` from the card), and optionally `option` / `selections`.

LoopForge responds with HTTP `200`:

```json
{
  "accepted": true,
  "interactionId": "int-xyz",
  "ignored": "",
  "toast": "Received",
  "card": { "status": "Approved by Alice" }
}
```

When `card` is non-null, update/replace the card message on your target platform so buttons cannot be clicked twice.

---

## 7. Slack Incoming Webhook (`slack_webhook`)

Slack Incoming Webhooks provide fast, send-only notifications into a specific Slack channel without installing an interactive bot app.

1. At `https://api.slack.com/apps`, enable **Incoming Webhooks**, add one to your target channel, and copy the URL (`https://hooks.slack.com/services/...`).
2. Select **Slack Webhook** (`slack_webhook`) in LoopForge, paste the URL, and save.
3. Configure mentions on Notification Rules using Slack Member IDs (`<@USER_ID>`) or Mention All (`<!channel>`).

---

## 8. Discord Webhook (`discord_webhook`)

Discord Webhooks send rich color-coded embeds into a Discord channel with explicit mention controls.

1. In Discord, open **Channel Settings -> Integrations -> Webhooks -> New Webhook** and copy the Webhook URL (`https://discord.com/api/webhooks/<id>/<token>`).
2. Select **Discord Webhook** (`discord_webhook`) in LoopForge, paste the URL, and save.
3. Configure mentions on Notification Rules using Discord snowflake User IDs (`<@USER_ID>`) or Mention All (`@everyone`). LoopForge includes explicit `allowed_mentions` so pings notify reliably without exposing unintended role/`@here` mentions.

---

## 9. Generic Outbound Webhook (`webhook`)

Use `webhook` to integrate one-way notification sinks (PagerDuty/Opsgenie relays, n8n/Zapier webhooks, or custom receivers).

### 9.1 Headers & HMAC-SHA256 Verification

Every request is sent as `POST` with `Content-Type: application/json`, `User-Agent: LoopForge-Webhook/1.0`, `X-LoopForge-Event`, `X-LoopForge-Delivery`, `X-LoopForge-Timestamp`, and `X-LoopForge-Signature: sha256=<hex(HMAC-SHA256(secret, timestamp + "." + raw_body))>`.

Node.js verification example:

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

Python verification example:

```python
import hashlib
import hmac

def verify_loopforge_signature(secret: str, timestamp: str, raw_body: bytes, header_sig: str) -> bool:
    msg = timestamp.encode("utf-8") + b"." + raw_body
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header_sig or "")
```

### 9.2 Go Template Fields & Functions

Custom templates (max 8,192 bytes; output must be valid JSON up to 65,536 bytes) receive:

| Field | Description |
| --- | --- |
| `.Event` | Event identifier. |
| `.DeliveryID` | Unique delivery ID matching `X-LoopForge-Delivery`. |
| `.Timestamp` | RFC3339 timestamp string in the JSON envelope (header `X-LoopForge-Timestamp` is Unix seconds). |
| `.Bot.ID`, `.Bot.Name` | Bot ID and display name. |
| `.Project.ID`, `.Project.Name` | Project ID and display name. |
| `.Run.ID`, `.Run.SourceType`, `.Run.SourceName` | Associated LOOP run or source metadata. |
| `.Text`, `.Markdown` | Rendered plain-text and markdown bodies. |
| `.DetailsURL` | Deep link into LoopForge (requires `AGENTFLOW_PUBLIC_URL`). |
| `.Mentions.UserIDs`, `.Mentions.All` | Mentioned user ID slice and mention-all boolean flag. |

Helpers: `toJson`, `truncate`, `join`, `default`, `upper`, `lower`.
