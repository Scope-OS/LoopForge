# WeKnora knowledge base connector integration guide

This guide explains how to connect an existing WeKnora knowledge base service in LoopForge **「我的知识库」 (My knowledge bases)**, and how to retrieve and cite documents read-only in AI conversations and SOP flows.

---

## 1. Prepare the knowledge base and API Key in WeKnora

1. Log in to your WeKnora console, create a knowledge base, and complete Embedding model binding and document upload (make sure the document status is **已解析 (Parsed)**).
2. In the WeKnora console, create or obtain the **`API Key`** needed for access (used for `X-API-Key` request-header authentication).

---

## 2. Add a WeKnora connector in LoopForge

1. Log in to the LoopForge console and open **「我的知识库」 (My knowledge bases)** in the left sidebar.
2. Click **「新建连接器」 (New connector)** and choose **`WeKnora`** in the type drop-down.
3. Fill in the connection configuration:
   - **名称 (Name)**: for example `研发团队 WeKnora`
   - **服务地址（Endpoint） (Service address (Endpoint))**: the WeKnora service address reachable from the LoopForge server (for example `https://weknora.example.com` or an intranet service address)
   - **API Key**: paste WeKnora's `X-API-Key`
4. Click **「测试连接」 (Test connection)**; once the probe succeeds and lists the visible knowledge bases, you can optionally restrict the allowlist of accessible knowledge bases (`sourceScope`) and the read-only tool list (`list_knowledge_bases`, `search_knowledge`, `list_documents`, `read_document`).
5. Click **「保存」 (Save)** to finish adding it.

---

## 3. Bind and use it in conversations and SOPs

1. **AI workbench conversations**: click the **「知识库」 (Knowledge base)** button below the conversation input box and check the WeKnora connector you just created (you can select all knowledge bases or check only specific ones); after you send a question, the model automatically retrieves and generates an answer with `[1]` citation markers.
2. **SOP flow nodes**: in the flow designer, select the target **Agent node**, click **「关联知识库」 (Link knowledge base)** to bind that WeKnora connector; when the SOP runs, the node securely retrieves WeKnora documents through the platform's read-only MCP proxy and records citation statistics.
