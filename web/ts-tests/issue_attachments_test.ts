import assert = require("node:assert/strict");
import fs = require("node:fs");
import path = require("node:path");
import vm = require("node:vm");

function loadScript(ctx: vm.Context, relPath: string): void {
  const code = fs.readFileSync(path.join(__dirname, relPath), "utf8");
  vm.runInContext(code, ctx, { filename: relPath });
}

class FakeFile {
  _body: string;
  name: string;
  type: string;
  size: number;
  constructor(parts: Array<string | number>, name: string, opts: { type?: string; size?: number } = {}) {
    this._body = parts.map((p) => (typeof p === "string" ? p : String(p))).join("");
    this.name = name;
    this.type = opts.type || "";
    this.size = opts.size !== undefined ? opts.size : Buffer.byteLength(this._body);
  }
  async text(): Promise<string> { return this._body; }
}

class FakeBlob {
  size: number;
  constructor(parts: string[]) { this.size = Buffer.byteLength(parts.join("")); }
}

interface AttachmentSpec {
  name: string;
  size?: number;
  type?: string;
  kind?: string;
  url?: string;
}

interface FrameMock {
  setAttribute: (k: string, v: string) => void;
  contentWindow?: { postMessage: (msg: { type?: string; source?: string }, target: string) => void };
  src?: string;
  onload?: () => void;
}

interface IssueAttachmentsCtx extends vm.Context {
  URL: { createObjectURL: (f: { name?: string }) => string; revokeObjectURL: () => void };
  File: typeof FakeFile;
  Blob: typeof FakeBlob;
  URLSearchParams: typeof URLSearchParams;
  escapeHTML: (s: unknown) => string;
  toast: () => void;
  document: { getElementById: () => null; addEventListener: () => void };
  window: Record<string, unknown>;
  classifyReqFile: (file: { name: string; type: string }) => string;
  reqAttachmentBadgeText: (name: string, kind: string) => string;
  formatAttachmentSize: (bytes: number) => string;
  validateReqAttachmentAddition: (existing: AttachmentSpec[], added: FakeFile[]) => { accepted: AttachmentSpec[]; error: string };
  mountSandboxedHtmlFrame: (frame: FrameMock, opts: { source?: string; url?: string }) => void;
  issueAttachmentURL: (issueId: string, attId: string, query?: Record<string, string>) => string;
  parseMarkdownHtmlBlockMeta: (info: string) => { lang: string; filename: string } | null;
  htmlBlockLooksInteractive: (html: string, filename: string) => boolean;
}

const htmlEscMap: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" };

const ctx: IssueAttachmentsCtx = {
  URL: {
    createObjectURL: (f: { name?: string }) => `blob:mock/${encodeURIComponent(f.name || "file")}`,
    revokeObjectURL: () => {},
  },
  File: FakeFile,
  Blob: FakeBlob,
  URLSearchParams,
  escapeHTML: (s: unknown) => String(s || "").replace(/[&<>"]/g, (c) => htmlEscMap[c] || c),
  toast: () => {},
  document: { getElementById: () => null, addEventListener: () => {} },
  window: {},
  classifyReqFile: () => "",
  reqAttachmentBadgeText: () => "",
  formatAttachmentSize: () => "",
  validateReqAttachmentAddition: () => ({ accepted: [], error: "" }),
  mountSandboxedHtmlFrame: () => {},
  issueAttachmentURL: () => "",
  parseMarkdownHtmlBlockMeta: () => null,
  htmlBlockLooksInteractive: () => false,
};
vm.createContext(ctx);
loadScript(ctx, "app/issue-attachments.js");

// 1. File classification across image, Markdown, HTML prototype, and general attachments.
assert.equal(ctx.classifyReqFile({ name: "shot.png", type: "image/png" }), "image");
assert.equal(ctx.classifyReqFile({ name: "prd.md", type: "text/markdown" }), "markdown");
assert.equal(ctx.classifyReqFile({ name: "PRD.MARKDOWN", type: "" }), "markdown");
assert.equal(ctx.classifyReqFile({ name: "prototype.html", type: "text/html" }), "html");
assert.equal(ctx.classifyReqFile({ name: "mock.htm", type: "" }), "html");
assert.equal(ctx.classifyReqFile({ name: "design.pdf", type: "application/pdf" }), "file");
assert.equal(ctx.classifyReqFile({ name: "icon.svg", type: "image/svg+xml" }), "file");

// 2. Badges & human-readable sizes.
assert.equal(ctx.reqAttachmentBadgeText("proto.html", "html"), "HTML 原型");
assert.equal(ctx.reqAttachmentBadgeText("spec.md", "markdown"), "MD");
assert.equal(ctx.reqAttachmentBadgeText("report.pdf", "file"), "PDF");
assert.equal(ctx.formatAttachmentSize(512), "512 B");
assert.equal(ctx.formatAttachmentSize(2048), "2.0 KB");
assert.equal(ctx.formatAttachmentSize(2 * 1024 * 1024), "2.0 MB");

// 3. Validation enforces empty file, 10MB per-file, 30MB total, and 12-file count limits.
{
  const emptyRes = ctx.validateReqAttachmentAddition([], [new FakeFile([""], "empty.txt", { size: 0 })]);
  assert.equal(emptyRes.accepted.length, 0);
  assert.match(emptyRes.error, /空文件/);

  const hugeRes = ctx.validateReqAttachmentAddition([], [new FakeFile(["x"], "huge.zip", { size: 11 * 1024 * 1024 })]);
  assert.equal(hugeRes.accepted.length, 0);
  assert.match(hugeRes.error, /10 MB/);

  const existing = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.txt`, size: 100 }));
  const countRes = ctx.validateReqAttachmentAddition(existing, [new FakeFile(["ok"], "extra.txt")]);
  assert.equal(countRes.accepted.length, 0);
  assert.match(countRes.error, /12 个附件/);

  const existingBig = [
    { name: "a.bin", size: 9 * 1024 * 1024 },
    { name: "b.bin", size: 9 * 1024 * 1024 },
    { name: "c.bin", size: 9 * 1024 * 1024 },
  ];
  const totalRes = ctx.validateReqAttachmentAddition(existingBig, [new FakeFile(["x"], "d.bin", { size: 5 * 1024 * 1024 })]);
  assert.equal(totalRes.accepted.length, 0);
  assert.match(totalRes.error, /30 MB/);

  const okRes = ctx.validateReqAttachmentAddition([], [
    new FakeFile(["# Title"], "spec.md", { type: "text/markdown" }),
    new FakeFile(["<h1>Proto</h1>"], "page.html", { type: "text/html" }),
    new FakeFile(["png"], "ui.png", { type: "image/png" }),
  ]);
  assert.equal(okRes.error, "");
  assert.equal(okRes.accepted.length, 3);
  assert.deepEqual(Array.from(okRes.accepted, (a) => a.kind), ["markdown", "html", "image"]);
  assert.equal(okRes.accepted[2].url, "blob:mock/ui.png");
}

// 4. Sandboxed HTML frame never sets allow-same-origin.
{
  const attrs: Record<string, string> = {};
  let posted: { msg: { type?: string; source?: string }; target: string } | null = null;
  const frame: FrameMock = {
    setAttribute(k: string, v: string) { attrs[k] = v; },
    contentWindow: { postMessage(msg: { type?: string; source?: string }, target: string) { posted = { msg, target }; } },
  };
  ctx.mountSandboxedHtmlFrame(frame, { source: "<h1>Hello</h1>" });
  assert.equal(attrs.sandbox, "allow-scripts");
  assert.equal(frame.src, "/chatbot/preview.html");
  frame.onload!();
  assert.ok(posted !== null);
  const postedMsg = posted as { msg: { type?: string; source?: string }; target: string };
  assert.equal(postedMsg.target, "*");
  assert.equal(postedMsg.msg.type, "agentflow-html-preview");
  assert.equal(postedMsg.msg.source, "<h1>Hello</h1>");

  const serverAttrs: Record<string, string> = {};
  const serverFrame: FrameMock = { setAttribute(k: string, v: string) { serverAttrs[k] = v; } };
  ctx.mountSandboxedHtmlFrame(serverFrame, { url: "/api/issues/i1/attachments/a1?preview=1" });
  assert.equal(serverAttrs.sandbox, "allow-scripts allow-forms");
  assert.equal(serverFrame.src, "/api/issues/i1/attachments/a1?preview=1");
}

// 5. Attachment URL builder encodes issue & attachment IDs cleanly.
assert.equal(
  ctx.issueAttachmentURL("issue/1", "att 2", { preview: "1" }),
  "/api/issues/issue%2F1/attachments/att%202?preview=1",
);

// 6. Markdown HTML block metadata parser supports filename= and htm aliases.
assert.deepEqual({ ...ctx.parseMarkdownHtmlBlockMeta("html") }, { lang: "html", filename: "" });
assert.deepEqual({ ...ctx.parseMarkdownHtmlBlockMeta("htm") }, { lang: "htm", filename: "" });
assert.deepEqual({ ...ctx.parseMarkdownHtmlBlockMeta("html filename=checkout.html") }, { lang: "html", filename: "checkout.html" });
assert.equal(ctx.parseMarkdownHtmlBlockMeta("javascript"), null);
assert.equal(ctx.htmlBlockLooksInteractive("<button onclick='go()'>Go</button>", ""), true);
assert.equal(ctx.htmlBlockLooksInteractive("<span>plain</span>", "demo.html"), true);
assert.equal(ctx.htmlBlockLooksInteractive("<span>plain</span>", ""), false);

console.log("issue_attachments_test.js passed");
