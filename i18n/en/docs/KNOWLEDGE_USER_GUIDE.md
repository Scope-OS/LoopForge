# LoopForge Knowledge Base User and Operations Guide

> This document is based on LoopForge's "我的知识库" (My knowledge bases) connector architecture and covers connecting, binding and troubleshooting the four native knowledge bases (Obsidian, Notion, SiYuan Note, Feishu knowledge base), WeKnora, and the generic MCP connector.

---

## 1. Opening "My knowledge bases" and adding a connector

1. Sign in to the LoopForge console and click **「我的知识库」 (My knowledge bases)** in the left sidebar (`data-view="knowledge"`).
2. The page offers quick cards for the four main native connectors, plus an entry for extension connectors:
   - **Obsidian**: connects to the local Obsidian Local REST API (default `https://127.0.0.1:27124`). Enter an API key to search and read notes read-only (hidden configuration directories such as `.obsidian` and `.git` are excluded automatically).
   - **Notion**: uses a Notion Internal Integration Token to connect to the Databases and Pages that have been shared with it (Notion Blocks are converted to Markdown automatically).
   - **SiYuan Note (思源笔记)**: connects to the local SiYuan kernel (default `http://127.0.0.1:6806`), authenticating with SiYuan's `api.token`.
   - **Feishu knowledge base (飞书知识库)**: uses the `App ID` and `App Secret` of a Feishu custom enterprise app to connect to the Wiki spaces and cloud documents authorized for that app.
   - **WeKnora / generic MCP**: in the new-connector dropdown, choose `WeKnora` (enter the service URL and `X-API-Key`) or `自定义 MCP` (Custom MCP; supports Bearer tokens, custom headers and OAuth 2.0 authorization).
3. After filling in the parameters, click **「测试连接」 (Test connection)** to probe connectivity and see the visible knowledge bases/tool list; once everything looks right, click **「保存」 (Save)**.

---

## 2. Using knowledge bases in the AI workspace and in SOP flows

1. **AI workspace (chat)**:
   - In the input box toolbar, click the **「知识库」 (Knowledge base)** picker and tick the connectors to enable for the current session and their source scope (all readable sources `all`, or an allowlist of specific sources `allowlist`).
   - When asking a question you can also use `@角色` (@role), `@SOP` or `@需求` (@requirement) to automatically merge in the personal connectors bound to roles or SOP nodes that have the knowledge base enabled.
   - After the model retrieves and cites knowledge, the answer body shows citation badges such as `[1]` and `[2]`. Clicking a badge expands the **「参考来源」 (Sources)** card at the bottom and jumps to the corresponding evidence excerpt and original link.
2. **SOP flow design**:
   - On the SOP canvas, select an **Agent node** and click **「关联知识库」 (Link knowledge base)** in the right-hand panel to choose the connector and source allowlist to bind; or, under **「角色定义」 (Role definition)**, turn on the role's **「接入知识库」 (Connect knowledge base)** switch.
   - The run details and artifact panels show, in real time, each knowledge base call trace, the matched documents, and the evidence finally cited by the artifact.
3. **Usage statistics and auditing**:
   - At the bottom of the **「我的知识库」 (My knowledge bases)** page you can view, per connector and for popular documents, the call count, hit count, cited count (`citedCount`) and recent call details.

---

## 3. Core environment variables and verification commands

| Environment variable | Purpose |
|---|---|
| `LOOPFORGE_KNOWLEDGE_SECRET` / `AGENTFLOW_SESSION_SECRET` | Key for AES-GCM encryption of connector credentials, OAuth State signing and issuing `afkb1.` proxy tokens (required in production) |
| `LOOPFORGE_PUBLIC_BASE_URL` | The platform's public base URL (used to generate a fixed, trusted OAuth callback address `redirect_uri`) |
| `AGENTFLOW_PLATFORM_MCP_URL` | The platform's internal/external base URL, used by remote or container Runners to reach `/runners/knowledge/mcp` |

### Local development and test commands

```bash
# Build and restart the local development containers
./start.sh dev

# Show the platform container's recent logs
docker compose logs --tail 80 platform
```
