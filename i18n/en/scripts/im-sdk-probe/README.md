# IM SDK diagnostic module

This directory is a standalone Go module (`agentflow/scripts/im-sdk-probe`) used to pin and verify the third-party SDK versions evaluated for the enterprise IM proposal; see section 8 of `docs/proposals/enterprise-im.md`. It is not part of the main module's `go.mod`; the main module adds a dependency only when an adapter actually uses an SDK.

```bash
cd scripts/im-sdk-probe
go vet ./... && go test -count=1 -v ./...
go run golang.org/x/vuln/cmd/govulncheck@v1.9.0 ./...
```

When upgrading any SDK, change the version here first and re-run; when a conclusion changes, update section 8 of the proposal accordingly.

## Feishu `github.com/larksuite/oapi-sdk-go/v3@v3.13.0`

`TestFeishuStartStopsOnContextCancel`: `ws.Client.Start(ctx)` runs blocking and returns `context canceled` after the context is cancelled. `feishuSurface` in the same file confirms at compile time the interfaces stage E will use: the message-receive event header (`app_id`, `tenant_key`, `event_id`), the `uuid` of Message Reply/Create, and `Query` in `tenant/v2`.

## DingTalk `github.com/open-dingtalk/dingtalk-stream-sdk-go@v0.9.1`

Conclusion: **do not use `StreamClient`'s connection loop**; stage F implements a minimal connection layer itself in the main module. Only endpoint acquisition, `payload` frame encoding/decoding and the `chatbot.BotCallbackDataModel` event model are reused.

### Crash reproduction

`TestDingTalkPongTimeoutThenFrame` runs `TestDingTalkPongTimeoutChild` in a subprocess and asserts that the subprocess exits with that panic.

1. A local HTTP server mocks `POST /v1.0/gateway/connections/open` and returns an endpoint pointing to a local WebSocket.
2. Point `WithOpenApiHost` at the local server, use `WithKeepAlive(3s)` and `WithAutoReconnect(false)`, register the bot callback, then `Start`.
3. The server swallows pings and never replies with pong. After 3 seconds the SDK sends a ping; 5 seconds later it declares a pong timeout and `processLoop` returns.
4. At second 10 the server pushes a text message frame.
5. The process exits with `panic: send on closed channel` (exit status 2).

To view the stack trace on its own:

```bash
DT_CHILD=1 go test -count=1 -run TestDingTalkPongTimeoutChild -v ./...
```

```text
panic: send on closed channel

goroutine 20 [running]:
github.com/open-dingtalk/dingtalk-stream-sdk-go/client.(*StreamClient).processLoop.func6()
	$GOMODCACHE/github.com/open-dingtalk/dingtalk-stream-sdk-go@v0.9.1/client/client.go:165 +0x9b
created by github.com/open-dingtalk/dingtalk-stream-sdk-go/client.(*StreamClient).processLoop in goroutine 19
	$GOMODCACHE/github.com/open-dingtalk/dingtalk-stream-sdk-go@v0.9.1/client/client.go:156 +0x2c5
```

### Source locations (`client/client.go`)

| Lines | Content | Problem |
| --- | --- | --- |
| 147–149 | `defer close(closeChan)`, `close(pongChan)`, `close(readChan)` | Three channels are closed when `processLoop` returns |
| 156–168 | Reader goroutine `for { ReadMessage(); readChan <- message }` | No exit signal; keeps reading while the connection is not closed |
| 182–197 | After a ping, starts a goroutine that does `closeChan <- struct{}{}` if no pong arrives within 5 seconds | The timeout only makes the main loop return; it does not close `cli.conn` |
| 198–199 | `case <-closeChan: return` | The main loop returning triggers the closes on lines 147–149 |
| 165 | `readChan <- message` | The connection is still readable, so the next frame is written to a closed channel; the panic happens in an SDK goroutine, `processLoop`'s `recover` cannot catch it, and the process exits |

The same path also has: the pong handler on line 152 and the sends to closed channels on lines 161 and 194, which panic in the same way.

### Other reasons for not adopting it

| Location | Problem |
| --- | --- |
| `Start` (from line 74) | Calls `dialer.Dial` internally and does not accept a context; stopping can hang while connecting |
| `reconnect` (from line 275) | Retries forever with `context.Background()`; may still reconnect after `Close` |
| `chatbot/chatbot_replier.go` `ReplyMessage` | Default redirect policy, fixed 5-second timeout, body not closed on 200 responses |

### Requirements for stage F's own implementation

Cover the official Stream protocol: endpoint authentication (`connections/open` exchanges for an endpoint and ticket), replying to server `SYSTEM/ping` and client WebSocket heartbeats, context cancellation, `SYSTEM/disconnect` and backoff reconnection after disconnects, and an acknowledgement after each `CALLBACK` frame is persisted. Tests cover frames arriving late after a pong timeout, frames during shutdown, and connecting and reconnecting during cancellation; all require that the process does not exit, the connection loop ends on time, and it can recover.

Implementation: `internal/botinteraction/channel_dingtalk.go`. The single-process tests `TestDingTalkStream*` (3 consecutive rounds with `-race`) cover ping/pong, acknowledgement 200/500, persistence timeout, `disconnect`, late frames after a heartbeat timeout, frames during shutdown, and cancellation; D3 of the multi-process fault test `TestDingTalkFaultMySQL` reproduces "the gateway stops replying with pong and then pushes a late frame" in a real subprocess, and the receiving process does not exit and reconnects automatically.

This probe will fail once upstream fixes the bug (the panic no longer reproduces); at that point, re-evaluate whether to switch to `StreamClient`.
