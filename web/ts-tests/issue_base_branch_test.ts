"use strict";
import assert = require("node:assert/strict");
import fs = require("node:fs");
import path = require("node:path");
import vm = require("node:vm");

const source = fs.readFileSync(process.argv[2], "utf8");
const page = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
assert.match(page, /<textarea id="importTAPDURL"[^>]*rows="3"/);
for (const id of ["reqBaseBranch", "importTAPDBaseBranch", "issueBaseBranch"]) {
  assert.ok(page.includes(`id="${id}"`), id);
}

interface FakeBranchEl {
  value: string;
  dataset: Record<string, string>;
  hidden: boolean;
  disabled: boolean;
  textContent: string;
  innerHTML: string;
  placeholder?: string;
  title?: string;
  classList: { contains: (v: string) => boolean; add: (v: string) => void; remove: (v: string) => void };
  querySelectorAll: () => Array<{ dataset: Record<string, string>; value: string }>;
  querySelector: () => null;
  focus: () => void;
}
interface BranchRequest {
  url: string;
  multipart?: boolean;
  body: {
    title?: string;
    description?: string;
    baseBranch?: string;
    executionRunnerId?: string;
    clarification?: unknown;
    url?: string;
    repositoryBranches?: Record<string, string>;
    [key: string]: unknown;
  };
}
interface FormDataMock {
  entries: Record<string, unknown>;
  issue?: string;
  append: (key: string, value: unknown) => void;
}
interface BaseBranchCtx extends vm.Context {
  state: {
    projectFilter: string;
    currentUser: { id: number };
    reqTarget?: string;
    reqCreating?: string;
    data: {
      repositories: Array<{ id: string; projectId: string; name: string; defaultBranch: string }>;
      issues: unknown[];
      tasks: unknown[];
    };
  };
  $: (selector: string) => FakeBranchEl;
  currentProject: () => { id: string; defaultRepositoryId: string };
  lfT: (zh: string) => string;
  FormData: new () => FormDataMock;
  loadProjectRunnerOptions: (select: FakeBranchEl, projectId: string, value: string) => void;
  escapeHTML: (s: unknown) => string;
  requirementComposerOpen: () => boolean;
  requirementComposerBusy: () => boolean;
  requirementComposerDirty: () => boolean;
  selectedReqWorkflowId: () => string;
  selectedReqPlaybookId: () => string;
  reqUsesSOP: () => boolean;
  sessionStorage: {
    getItem: (key: string) => string | undefined;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  };
  renderReqFooter: () => void;
  updateReqCharCount: () => void;
  renderReqTarget: () => void;
  renderReqDelivery: () => void;
  resetRequirementComposer: () => void;
  fillReqWorkflow: (value?: string) => void;
  renderReqContext: () => void;
  projectTAPDReady: () => boolean;
  renderIssues: () => void;
  invalidateIssueSnapshots: () => void;
  openIssueDetail: (id: string, tab?: string) => void;
  openIssueInChat: (issue: { id: string }, opts?: { intent?: string }) => void;
  toast: (message: string) => void;
  api: (url: string, init: { body: string | FormDataMock }) => Promise<Record<string, unknown>>;
  fillReqRunners: (draft?: { projectId?: string; executionRunnerId?: string }) => void;
  selectedReqRunnerId: () => string;
  renderReqRepositoryPicker: () => void;
  setReqRepositoryIds: (ids: string[]) => void;
  selectedReqRepositoryIds: () => string[];
  selectedReqRepositoryId: () => string;
  persistRequirementComposer: () => void;
  applyRequirementComposerDraft: (draft: Record<string, unknown>) => void;
  createIssueFromChat: (target?: string, mode?: string) => Promise<void>;
  renderImportTAPDRepositoryPicker: () => void;
  importTAPDStory: (e: { preventDefault: () => void }) => Promise<void>;
  setImportTAPDRepositoryIds: (ids: string[]) => void;
}

function load(c: vm.Context, names: string[]): void {
  for (const name of names) {
    const start = source.search(new RegExp("^(?:async )?function " + name + "\\(", "m"));
    assert.ok(start >= 0, name);
    const rest = source.slice(start), next = /\n(?:async )?function \w+\(/.exec(rest);
    vm.runInContext(next ? rest.slice(0, next.index) : rest, c);
  }
}
function element(value = ""): FakeBranchEl {
  const classes = new Set<string>();
  return {
    value, dataset: {}, hidden: false, disabled: false, textContent: "", innerHTML: "",
    classList: {contains: (v: string) => classes.has(v), add: (v: string) => { classes.add(v); }, remove: (v: string) => { classes.delete(v); }},
    querySelectorAll: () => [], querySelector: () => null, focus() {},
  };
}
const elements: Record<string, FakeBranchEl> = {};
for (const id of [
  "reqRepository", "reqBaseBranch", "reqBaseBranchHint", "requirementModal", "reqRepoChip", "reqRepoChipLabel",
  "reqTitle", "chatInput", "reqComposerHint", "reqWorkflow", "reqExecutionRunner",
  "importTAPDModal", "importTAPDURL", "importTAPDWorkflow",
  "importTAPDRepository", "importTAPDBaseBranch", "importTAPDBaseBranchHint", "importTAPDRepositoryBranches", "confirmImportTAPD",
]) elements["#" + id] = element();
elements["#reqRepository"].dataset.ids = '["r1"]';
elements["#reqWorkflow"].value = "sop";
elements["#importTAPDWorkflow"].value = "sop";
const storage = new Map<string, string>();
const requests: BranchRequest[] = [];
const notices: string[] = [];
const opened: Array<[string, string]> = [];
const chats: Array<[string, string]> = [];
const escMap: Record<string, string> = {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"};
const ctx: BaseBranchCtx = {
  state: {
    projectFilter: "p", currentUser: {id: 1},
    data: {repositories: [
      {id: "r1", projectId: "p", name: "API", defaultBranch: "release/2026.10"},
      {id: "r2", projectId: "p", name: "Web", defaultBranch: "main"},
    ], issues: [], tasks: []},
  },
  $: (selector: string) => elements[selector],
  currentProject: () => ({id: "p", defaultRepositoryId: "r1"}),
  lfT: (zh: string) => zh,
  FormData: class FormDataMock implements FormDataMock {
    entries: Record<string, unknown> = {};
    issue?: string;
    append(key: string, value: unknown) {
      this.entries[key] = value;
      if (key === "issue" && typeof value === "string") this.issue = value;
    }
  },
  loadProjectRunnerOptions: (select: FakeBranchEl, projectId: string, value: string) => {
    assert.equal(projectId, "p");
    select.value = value;
  },
  escapeHTML: (s: unknown) => String(s).replace(/[&<>"]/g, (c) => escMap[c] || c),
  requirementComposerOpen: () => true, requirementComposerBusy: () => false, requirementComposerDirty: () => true,
  selectedReqWorkflowId: () => elements["#reqWorkflow"].value, selectedReqPlaybookId: () => "", reqUsesSOP: () => true,
  sessionStorage: {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  },
  renderReqFooter: () => {}, updateReqCharCount: () => {}, renderReqTarget: () => {}, renderReqDelivery: () => {}, resetRequirementComposer: () => {},
  fillReqWorkflow: (value?: string) => {elements["#reqWorkflow"].value = value || "sop"},
  renderReqContext: () => {
    elements["#reqRepository"].dataset.ids = '["r1","r2"]';
    ctx.renderReqRepositoryPicker();
  },
  projectTAPDReady: () => true,
  renderIssues: () => {}, invalidateIssueSnapshots: () => {}, openIssueDetail: (id: string, tab?: string) => opened.push([id, tab || ""]), openIssueInChat: (issue: { id: string }, opts?: { intent?: string }) => chats.push([issue.id, opts?.intent || ""]),
  toast: (message: string) => notices.push(message),
  api: async (url: string, init: { body: string | FormDataMock }) => {
    const rawBody = typeof init.body === "string" ? init.body : (init.body.issue || "");
    const body = JSON.parse(rawBody) as BranchRequest["body"];
    requests.push({url, body, multipart: typeof init.body !== "string"});
    return url.endsWith("/dispatch") ? {id: "task"} : {...body, id: "created", title: body.title || "TAPD 任务"};
  },
  fillReqRunners: () => {},
  selectedReqRunnerId: () => "",
  renderReqRepositoryPicker: () => {},
  setReqRepositoryIds: () => {},
  selectedReqRepositoryIds: () => [],
  selectedReqRepositoryId: () => "",
  persistRequirementComposer: () => {},
  applyRequirementComposerDraft: () => {},
  createIssueFromChat: async () => {},
  renderImportTAPDRepositoryPicker: () => {},
  importTAPDStory: async () => {},
  setImportTAPDRepositoryIds: () => {},
};
vm.createContext(ctx);
load(ctx, [
  "updateIssueBaseBranchInput", "reqProjectRepositories", "selectedReqRepositoryIds", "selectedReqRepositoryId", "selectedReqBaseBranch",
  "renderReqRepositoryPicker", "syncReqBaseBranch", "setReqRepositoryIds", "renderReqWorkflowPreview",
  "reqRepoNames", "renderReqRepoChip", "reqTitle", "reqDescription", "collectRequirementDraft",
  "persistRequirementComposer", "applyRequirementComposerDraft", "pushExistingIssueToTAPD",
  "fillReqRunners", "selectedReqRunnerId",
  "selectedReqParentId", "selectedReqDependsOn", "selectedReqAutoDispatch", "reqBreakdownPayload", "reqProjectIssues", "renderReqBreakdown", "renderReqBreakdownSummary",
  "createIssueFromChat", "rememberIssue", "clearRequirementComposer", "selectedImportTAPDRepositoryIds", "importTAPDStory",
  "selectedIssueRepositoryBranches", "renderIssueRepositoryBranchInputs", "renderImportTAPDRepositoryPicker", "setImportTAPDRepositoryIds",
]);
const input = elements["#reqBaseBranch"], hint = elements["#reqBaseBranchHint"];
ctx.renderReqRepositoryPicker();
assert.equal(input.disabled, false);
assert.match(input.placeholder!, /release\/2026\.10/);
assert.equal(hint.hidden, true, "a single repository needs no inline branch hint");
assert.match(input.title!, /继续该已有分支/, "the long branch explanation moves into the input title");
assert.match(elements["#reqRepoChipLabel"].innerHTML, /仓库 <b>API<\/b>/);
assert.ok(!elements["#reqRepository"].innerHTML.includes("data-remove-req-repo"), "a lone repository cannot be removed");
assert.ok(elements["#reqRepository"].innerHTML.includes("＋ 添加仓库"));
assert.ok(!elements["#reqRepository"].innerHTML.includes("已全部选择"));
input.value = "feature/continue";
ctx.renderReqRepositoryPicker();
assert.equal(input.value, "feature/continue", "rerendering the same repository must preserve an explicit branch");
assert.match(elements["#reqRepoChipLabel"].innerHTML, /API<\/b> · feature\/continue/);

ctx.setReqRepositoryIds(["r2"]);
assert.equal(input.value, "", "changing repository must clear a branch from the previous repository");
input.value = "feature/web";
ctx.setReqRepositoryIds(["r1", "r2"]);
assert.equal(input.disabled, true);
assert.equal(input.value, "");
assert.equal(hint.hidden, false);
assert.match(hint.textContent, /只选一个仓库时可指定分支/);
assert.match(input.title!, /请选择一个仓库/);
assert.match(elements["#reqRepoChipLabel"].innerHTML, /API 等 2 个/);
assert.ok(elements["#reqRepository"].innerHTML.includes("data-remove-req-repo"));
assert.ok(!elements["#reqRepository"].innerHTML.includes("＋ 添加仓库"), "no add control once every repository is picked");
ctx.setReqRepositoryIds([]);
assert.equal(ctx.selectedReqRepositoryIds().length, 0, "removing every repository must not silently restore the default");
assert.equal(input.disabled, true);
assert.match(elements["#reqRepoChipLabel"].innerHTML, /未选择/);

ctx.setReqRepositoryIds(["r1"]);
input.value = " feature/continue ";
elements["#chatInput"].value = "继续开发已有分支";
elements["#reqTitle"].value = "独立的标题";
ctx.state.reqTarget = "tapd";
const runner = elements["#reqExecutionRunner"];
ctx.fillReqRunners({projectId: "other", executionRunnerId: "foreign"});
assert.equal(runner.value, "", "a different project's machine must not be restored");
runner.value = "ios-mac";
ctx.persistRequirementComposer();
runner.value = "";
const draft = JSON.parse(storage.get("agentflow.requirementComposer")!) as Record<string, unknown>;
assert.equal(draft.baseBranch, "feature/continue");
assert.equal(draft.input, "继续开发已有分支");
assert.equal(draft.title, "独立的标题");
assert.equal(draft.target, "tapd");
assert.equal(draft.executionRunnerId, "ios-mac");
for (const gone of ["step", "history", "answers", "clarifyResult", "jobId"]) assert.ok(!(gone in draft), `the draft must not keep ${gone}`);
input.value = "";
elements["#chatInput"].value = "";
elements["#reqTitle"].value = "";
ctx.state.reqTarget = "local";
ctx.applyRequirementComposerDraft(draft);
assert.equal(runner.value, "ios-mac");
assert.equal(elements["#reqTitle"].value, "独立的标题");
assert.equal(input.value, "feature/continue");
assert.equal(ctx.selectedReqRepositoryId(), "r1");
assert.equal(ctx.state.reqTarget, "tapd");
assert.equal(elements["#chatInput"].value, "继续开发已有分支");

(async () => {
  elements["#reqTitle"].value = "";
  input.value = "feature/continue";
  elements["#chatInput"].value = "个人主页增加徽章\n兼容现有成就体系";
  ctx.state.reqTarget = "local";
  await ctx.createIssueFromChat();
  const created = requests.at(-1)!;
  assert.equal(created.url, "/api/issues");
  assert.equal(created.body.title, "个人主页增加徽章", "the title comes from the first line of the description");
  assert.equal(created.body.description, "个人主页增加徽章\n兼容现有成就体系");
  assert.equal(created.body.baseBranch, "feature/continue");
  assert.equal(created.body.executionRunnerId, "ios-mac");
  ctx.reqUsesSOP = () => false;
  assert.equal(ctx.selectedReqRunnerId(), "", "a hidden machine is ignored without a LOOP");
  ctx.reqUsesSOP = () => true;
  ctx.fillReqRunners();
  assert.equal(ctx.selectedReqRunnerId(), "", "a new requirement defaults to inherited scheduling");
  assert.equal(created.body.clarification, undefined, "creating no longer carries a clarification");
  assert.deepEqual(opened.at(-1), ["created", ""], "plain creation opens the issue detail without dispatching");
  assert.equal(chats.length, 0);

  const before = requests.length;
  elements["#chatInput"].value = "要和 AI 聊清楚的需求";
  await ctx.createIssueFromChat(undefined, "chat");
  assert.equal(requests.length, before + 1, "creating for the chat only creates the issue, it does not dispatch");
  assert.equal(requests.at(-1)!.url, "/api/issues");
  assert.deepEqual(chats, [["created", "clarify"]], "creating for the chat opens the issue in the chat with clarify intent");
  assert.equal(opened.length, 1, "creating for the chat does not open the issue detail");
  assert.equal(ctx.state.reqCreating, "");

  elements["#chatInput"].value = "   ";
  const blank = requests.length;
  await ctx.createIssueFromChat(undefined, "chat");
  assert.equal(requests.length, blank, "a blank description creates nothing");
  assert.equal(notices.at(-1), "请填写标题或描述");

  input.value = "";
  elements["#chatInput"].value = "空分支";
  await ctx.createIssueFromChat("local");
  assert.equal(requests.at(-1)!.body.baseBranch, "", "blank branch preserves server-side repository defaults");

  runner.value = "ios-mac";
  const attachments = vm.runInContext("reqAttachments", ctx) as Array<{ file: unknown; name: string }>;
  attachments.push({file: {}, name: "design.md"});
  await ctx.createIssueFromChat("local");
  assert.equal(requests.at(-1)!.body.executionRunnerId, "ios-mac", "the multipart issue carries its machine");
  assert.equal(requests.at(-1)!.multipart, true);
  attachments.length = 0;

  const share = "【关闭套餐后清理付费队列】\nhttps://tapd.example.com/tapd_fe/10000000/task/detail/1010000000100001554";
  elements["#importTAPDURL"].value = share;
  elements["#importTAPDRepository"].dataset.ids = '["r1"]';
  ctx.renderImportTAPDRepositoryPicker();
  elements["#importTAPDBaseBranch"].value = " feature/continue ";
  await ctx.importTAPDStory({preventDefault() {}});
  assert.equal(requests.at(-1)!.url, "/api/issues/import-tapd");
  assert.equal(requests.at(-1)!.body.url, share, "TAPD share text must reach the backend with its link intact");
  assert.equal(requests.at(-1)!.body.baseBranch, "feature/continue");
  assert.equal(requests.at(-1)!.body.repositoryBranches!.r1, "feature/continue");
  ctx.setImportTAPDRepositoryIds(["r1", "r2"]);
  assert.equal(elements["#importTAPDBaseBranch"].hidden, true);
  const branchHost = elements["#importTAPDRepositoryBranches"];
  assert.equal(branchHost.hidden, false);
  assert.match(branchHost.innerHTML, /data-repository-branch="r1"[^>]*value="feature\/continue"/);
  assert.match(branchHost.innerHTML, /data-repository-branch="r2"[^>]*value=""/);
  const branchInputs = [
    {dataset: {repositoryBranch: "r1"}, value: " feature/api "},
    {dataset: {repositoryBranch: "r2"}, value: " feature/web "},
  ];
  branchHost.querySelectorAll = () => branchInputs;
  await ctx.importTAPDStory({preventDefault() {}});
  assert.deepEqual(requests.at(-1)!.body.repositoryBranches, {r1: "feature/api", r2: "feature/web"});
  assert.equal(requests.at(-1)!.body.baseBranch, "");
  ctx.setImportTAPDRepositoryIds(["r2"]);
  assert.equal(elements["#importTAPDBaseBranch"].value, "feature/web", "removing another repository preserves this repository's branch");
  assert.equal(elements["#importTAPDBaseBranch"].hidden, false);
  assert.equal(branchHost.hidden, true);
  branchHost.querySelectorAll = () => [];
  ctx.setImportTAPDRepositoryIds(["r1", "r2"]);
  assert.match(branchHost.innerHTML, /data-repository-branch="r1"[^>]*value=""/, "readding a repository must not reuse its removed branch");
  assert.match(branchHost.innerHTML, /data-repository-branch="r2"[^>]*value="feature\/web"/);
  assert.equal(elements["#confirmImportTAPD"].disabled, false);
  assert.ok(!notices.some((message) => /not defined|is not a function/.test(message)), notices.join("\n"));
  console.log("issue base branch composer behavior passed");
})().catch((error: unknown) => {console.error(error); process.exitCode = 1;});
