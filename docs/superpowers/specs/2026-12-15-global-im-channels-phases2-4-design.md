# Global IM Channels — Phases 2–4 Architecture & Implementation Summary

**Date:** 2026-12-15  
**Scope:** Phase 2 (`slack` Socket Mode), Phase 3 (`discord` Gateway v10), Phase 4 (`custom_bridge` bidirectional HTTP protocol)  
**Status:** Implemented

---

## 1. Shared Foundation Extensions

- **Channel Constants (`internal/domain/notification.go`, `internal/botinteraction/channel.go`):**
  - `BotChannelSlack = "slack"` (len 5)
  - `BotChannelDiscord = "discord"` (len 7)
  - `BotChannelCustomBridge = "custom_bridge"` (len 13)
  All fit inside the existing `VARCHAR(16)` `notification_bots.channel` column with no SQL migration.
- **`ChannelSpec` Capabilities (`internal/domain/channel_spec.go`):**
  - `slack` & `discord`: `SupportsInteraction: true`, `RequiresTenantLock: true`, `SupportsCards: true`, `SupportsGroupTargets: true`, `DefaultLocale: "en"`.
  - `custom_bridge`: `SupportsInteraction: true`, `RequiresTenantLock: false`, `SupportsCards: true`, `SupportsGroupTargets: true`, `DefaultLocale: "en"`.
- **Encrypted Multi-Secret Bundles:**
  - `domain.SlackCredential` (`internal/domain/slack_credential.go`): seals `botToken` (`xoxb-...`) + `appToken` (`xapp-...`) together via `credcrypt` and supports partial edits via `MergeSlackCredential`.
  - `domain.BridgeCredential` (`internal/domain/bridge_credential.go`): seals `outboundUrl`, `outboundSecret`, `inboundSecret`, and `headers`, projecting only non-secret `domain.BridgeSettings` (`outboundHost`, `*Configured`, `headerNames`, `inboundPath`) into `NotificationBot`.

---

## 2. Phase 2 — Slack Socket Mode (`slack`)

- **Adapter:** `internal/botinteraction/channel_slack.go`, `internal/botinteraction/channel_slack_cards.go`
- **Verification:** Calls `POST /auth.test` (`BotToken`) and `POST /apps.connections.open` (`AppToken`), resolving `team_id`, `team`, `user_id`/`bot_id`, and `user`.
- **Connection:** Opens an outbound WebSocket via `apps.connections.open` using `gorilla/websocket`. Handles `hello`, `disconnect`, `events_api` (DM + channel `@bot` + thread `parentId`), and `interactive` (`block_actions`). Envelopes are acknowledged **only** after `InboundSink` succeeds so transient persistence failures trigger Slack redelivery.
- **Messaging & Cards:** Resolves DM targets lazily via `conversations.open` (cached in memory). Renders Block Kit headers, markdown sections, key/value fields, `static_select` dropdowns, and styled `button` elements, updating settled cards in place via `chat.update` (or sending `chat.postEphemeral` toasts).

---

## 3. Phase 3 — Discord Gateway v10 (`discord`)

- **Adapter:** `internal/botinteraction/channel_discord.go`, `internal/botinteraction/channel_discord_cards.go`
- **Verification:** Checks `GET /users/@me` and `GET /gateway/bot`, plus optional `GET /guilds/{guildId}` when pre-locked.
- **Connection:** Connects to Discord Gateway v10 (`intents = 37377`: `GUILDS | GUILD_MESSAGES | DIRECT_MESSAGES | MESSAGE_CONTENT`), responds to `Op 10 Hello` with `Op 2 Identify` and `Op 1` / `Op 11` heartbeat ACK tracking, and handles `Op 7/9` reconnect signals.
- **Guild & DM Scoping:** Guild messages carry `guild_id` directly as `TenantKey`; DMs resolve membership against the configured/locked `guild_id` via cached `GET /guilds/{guild}/members/{user}` lookups before entering `tenantGate`.
- **Embeds & Components:** Maps `PushCard` to color-coded Discord Embeds (`0x5865F2` / `0xF59E0B` / `0xEF4444` / `0x22C55E`) and Action Rows containing String Selects (`type: 3`) and Buttons (`type: 2`), responding to `INTERACTION_CREATE` via `type: 7` (`UPDATE_MESSAGE`), `type: 4` ephemeral (`flags: 64`), or `type: 6`.

---

## 4. Phase 4 — Bidirectional Custom Bridge (`custom_bridge`)

- **Adapter & Protocol:** `internal/botinteraction/channel_bridge.go`, `internal/httpapi/bot_bridge.go`
- **Outbound (`verify` / `reply` / `push`):** Posts `BridgeOutboundPayload` (`protocolVersion: "1"`) over the SSRF-protected HTTP client (`ValidateGenericWebhookURL` + `newSSRFProtectedClient`), signed with `X-LoopForge-Timestamp` + `X-LoopForge-Signature` (`sha256=HMAC(secret, ts + "." + rawBody)`).
- **Inbound (`POST /api/bot-bridges/:id/inbound`):** Exempted from cookie/Basic auth middleware in `internal/httpapi/auth_tokens.go` and `internal/httpapi/server.go`; enforces a 256 KB limit, `±300s` timestamp skew check, and constant-time HMAC verification against sealed `InboundSecret` before calling `Service.accept` and returning `BridgeInboundResult` (including settled `card` state).

---

## 5. Web UI & Group Target Verification

- `internal/notification/push.go` (`VerifyGroupPushTarget`) validates channel ID formats per channel (`telegram`, `slack`, `discord`, `custom_bridge`).
- `web/ts/app/bots.ts` adds forms for `slack` (dual tokens + optional Team ID), `discord` (Bot Token + optional Guild ID), and `custom_bridge` (outbound URL/secret/headers, inbound secret generator, read-only inbound endpoint path), generalized `botTenantPaneHTML`, and generalized manual channel/group target verification.
