'use strict';

const vscode = require('vscode');

const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 } as const;
const BASE_SCHEME = 'agentflow-base';

interface WorkspaceError extends Error {
  workspaceGone?: boolean;
}

interface GitChangeEntry {
  path: string;
  repository?: string;
  index?: string;
  worktree?: string;
}

interface RepoChangesGroup {
  path: string;
  name: string;
  changes: GitChangeEntry[];
}

interface WorkspaceTreeEntry {
  path: string;
  name: string;
  type: string;
  size?: number;
  modifiedAt?: string;
}

interface WorkspaceLogCommit {
  id: string;
  parentIds?: string[];
  message?: string;
  author?: string;
  timestamp?: number;
}

interface WorkspaceSearchResultItem {
  path: string;
  line?: number;
  preview?: string;
}

interface WorkspaceApiPayload {
  error?: string;
  gitUnavailable?: boolean;
  available?: boolean;
  warning?: string;
  entries?: WorkspaceTreeEntry[];
  sha256?: string;
  content?: string;
  original?: string;
  branch?: string;
  commits?: WorkspaceLogCommit[];
  files?: Array<{ path: string }>;
  reason?: string;
  unavailableStatus?: number;
  restorable?: boolean;
  changes?: GitChangeEntry[];
  results?: WorkspaceSearchResultItem[];
  truncated?: boolean;
}

interface WorkspaceInfoResponse extends WorkspaceApiPayload {
  available?: boolean;
  reason?: string;
  unavailableStatus?: number;
  restorable?: boolean;
  changes?: GitChangeEntry[];
  gitUnavailable?: boolean;
  warning?: string;
}

interface WorkspaceLogResponse {
  branch?: string;
  commits?: WorkspaceLogCommit[];
}

interface RepoControl {
  name: string;
  scm: VscodeApi.SourceControl;
  history: AgentFlowHistoryProvider | null;
  index: VscodeApi.SourceControlResourceGroup | null;
  workingTree: VscodeApi.SourceControlResourceGroup | null;
  untracked: VscodeApi.SourceControlResourceGroup | null;
}

interface RefreshWorkspaceOptions {
  force?: boolean;
  history?: boolean;
}

interface TerminalRpcExtra {
  cols?: number;
  rows?: number;
  data?: string;
}

interface TerminalRpcResponse {
  id?: string;
  data?: string;
  exited?: boolean;
  code?: string;
  error?: string;
}

function origin(): string {
  try { return self.location.origin; } catch (_e) { return ''; }
}

async function fetchJSON(path: string): Promise<WorkspaceApiPayload> {
  const signal = globalThis.AbortSignal?.timeout?.(18000);
  const res = await fetch(`${origin()}${path}`, { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal });
  const body = (await res.json().catch(() => ({}))) as WorkspaceApiPayload;
  if (res.status === 401) throw vscode.FileSystemError.Unavailable(workspaceText('请先登录平台后再打开工作区', 'Sign in to open the workspace.'));
  if (res.status === 404) throw vscode.FileSystemError.FileNotFound();
  if (!res.ok) throw vscode.FileSystemError.Unavailable(body.error || `HTTP ${res.status}`);
  if (body?.gitUnavailable && !body.available) throw vscode.FileSystemError.Unavailable(body.warning);
  return body;
}

function uriQuery(uri: VscodeApi.Uri | undefined): URLSearchParams {
  const raw = String(uri && uri.query || '');
  if (!raw) return new URLSearchParams();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(parsed)) {
        if (value != null) params.set(key, String(value));
      }
      return params;
    }
  } catch (_err) {}
  return new URLSearchParams(raw);
}

function workspaceText(zh: string, en: string): string {
  return uriQuery(vscode.workspace?.workspaceFolders?.[0]?.uri).get('lang') === 'en' ? en : zh;
}

function gitRefQuery(ref: string): string {
  return JSON.stringify({ ref: String(ref || '') });
}

function uriPath(uri: VscodeApi.Uri): string {
  return String(uri.path || '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function File(name: string, size: number, mtime: number): VscodeApi.FileStat {
  return { type: FileType.File, ctime: mtime, mtime, size, name };
}

function Dir(name: string, mtime: number): VscodeApi.FileStat {
  return { type: FileType.Directory, ctime: mtime, mtime, size: 0, name };
}

function changeCode(change: GitChangeEntry | null | undefined): string {
  const index = String(change?.index || ' ');
  const worktree = String(change?.worktree || ' ');
  if (index === 'R' || worktree === 'R' || index === 'C' || worktree === 'C') return 'R';
  if (index === 'D' || worktree === 'D') return 'D';
  if (index === 'A' || worktree === 'A') return 'A';
  if (index === '?' || worktree === '?') return 'U';
  return 'M';
}

function changeDecoration(code: string): { strikeThrough?: boolean; tooltip: string; color: VscodeApi.ThemeColor } {
  switch (code) {
    case 'D':
      return { strikeThrough: true, tooltip: 'Deleted', color: new vscode.ThemeColor('gitDecoration.deletedResourceForeground') };
    case 'A':
      return { tooltip: 'Added', color: new vscode.ThemeColor('gitDecoration.addedResourceForeground') };
    case 'U':
      return { tooltip: 'Untracked', color: new vscode.ThemeColor('gitDecoration.untrackedResourceForeground') };
    case 'R':
      return { tooltip: 'Renamed', color: new vscode.ThemeColor('gitDecoration.renamedResourceForeground') };
    default:
      return { tooltip: 'Modified', color: new vscode.ThemeColor('gitDecoration.modifiedResourceForeground') };
  }
}

function workspaceRepoName(name: string | undefined): string {
  const key = String(name || '').trim();
  if (!key || key === '.') return 'workspace';
  return key;
}

function changeRepositoryName(change: GitChangeEntry | null | undefined): string {
  return workspaceRepoName(change ? change.repository : undefined);
}

function sourceControlRootPath(name: string | undefined): string {
  const key = workspaceRepoName(name);
  return key === 'workspace' ? '/' : '/' + key;
}

function repositoriesFromChanges(
  changes: GitChangeEntry[] | null | undefined,
  _tree?: unknown,
  names?: string[] | null
): RepoChangesGroup[] {
  const byRepo = new Map<string, RepoChangesGroup>();
  const ensure = (path: string): RepoChangesGroup => {
    const key = workspaceRepoName(path);
    const existing = byRepo.get(key);
    if (existing) return existing;
    const created: RepoChangesGroup = { path: key === 'workspace' ? '' : key, name: key, changes: [] };
    byRepo.set(key, created);
    return created;
  };
  for (const name of names || []) ensure(name);
  for (const change of changes || []) {
    ensure(changeRepositoryName(change)).changes.push(change);
  }
  if (!byRepo.size) ensure('workspace');
  return [...byRepo.values()];
}

// workspaceGone marks an error for a workspace the platform reports as
// unavailable (cleaned after the run, runner uninstalled): a final state,
// not a failure to retry.
function workspaceGone(err: WorkspaceError): WorkspaceError {
  err.workspaceGone = true;
  return err;
}

class AgentFlowFS implements VscodeApi.FileSystemProvider {
  runId: string;
  _tree: WorkspaceTreeEntry[] | null;
  _versions: Map<string, string>;
  _changes: GitChangeEntry[];
  _gitUnavailable?: boolean;
  _pending?: Promise<WorkspaceTreeEntry[]> | null;
  _emitter: VscodeApi.EventEmitter<VscodeApi.FileChangeEvent[]>;
  onDidChangeFile: VscodeApi.Event<VscodeApi.FileChangeEvent[]>;

  constructor(runId: string) {
    this.runId = runId;
    this._tree = null;
    this._versions = new Map();
    this._changes = [];
    this._emitter = new vscode.EventEmitter<VscodeApi.FileChangeEvent[]>();
    this.onDidChangeFile = this._emitter.event;
  }

  watch(): VscodeApi.Disposable {
    return new vscode.Disposable(() => {});
  }

  async _api(path: string): Promise<WorkspaceApiPayload> {
    return fetchJSON(path);
  }

  async _entries(): Promise<WorkspaceTreeEntry[]> {
    if (this._tree) return this._tree;
    if (this._pending) return this._pending;
    this._pending = (async () => {
      const tree = await this._api(`/api/runs/${encodeURIComponent(this.runId)}/workspace/tree`);
      this._tree = Array.isArray(tree.entries) ? tree.entries : [];
      return this._tree;
    })();
    try {
      return await this._pending;
    } catch (err) {
      this._pending = null;
      throw err;
    }
  }

  changeFor(path: string): GitChangeEntry | undefined {
    return (this._changes || []).find(item => item.path === path);
  }

  invalidate(): void {
    this._tree = null;
    this._pending = null;
  }

  async stat(uri: VscodeApi.Uri): Promise<VscodeApi.FileStat> {
    const path = uriPath(uri);
    const ref = uriQuery(uri).get('ref');
    const now = Date.now();
    if (ref) {
      const content = await this.readFile(uri);
      return File(path.split('/').pop() || path, content.length, now);
    }
    if (!path) return Dir('', now);
    const entries = await this._entries();
    const exact = entries.find(item => item.path === path);
    if (exact) {
      const mtime = exact.modifiedAt ? Date.parse(exact.modifiedAt) || now : now;
      return exact.type === 'directory' ? Dir(exact.name, mtime) : File(exact.name, exact.size || 0, mtime);
    }
    if (entries.some(item => item.path.startsWith(path + '/'))) return Dir(path.split('/').pop() || path, now);
    throw vscode.FileSystemError.FileNotFound(uri);
  }

  async readDirectory(uri: VscodeApi.Uri): Promise<Array<[string, number]>> {
    const path = uriPath(uri);
    const prefix = path ? path + '/' : '';
    const entries = await this._entries();
    const seen = new Map<string, number>();
    for (const entry of entries) {
      if (prefix && !entry.path.startsWith(prefix)) continue;
      if (!prefix && entry.path === '') continue;
      const rest = prefix ? entry.path.slice(prefix.length) : entry.path;
      if (!rest) continue;
      const slash = rest.indexOf('/');
      const name = slash === -1 ? rest : rest.slice(0, slash);
      const type = slash === -1 && entry.type !== 'directory' ? FileType.File : FileType.Directory;
      if (!seen.has(name) || type === FileType.Directory) seen.set(name, type);
    }
    return [...seen.entries()];
  }

  async readFile(uri: VscodeApi.Uri): Promise<Uint8Array> {
    const path = uriPath(uri);
    if (!path) throw vscode.FileSystemError.FileIsADirectory(uri);
    const ref = uriQuery(uri).get('ref');
    if (ref === 'empty') return new TextEncoder().encode('');
    const q = ref ? `&ref=${encodeURIComponent(ref)}` : '';
    const file = await this._api(`/api/runs/${encodeURIComponent(this.runId)}/workspace/file?path=${encodeURIComponent(path)}${q}`);
    if (!ref && file.sha256) this._versions.set(path, file.sha256);
    return new TextEncoder().encode(file.content || '');
  }

  async writeFile(uri: VscodeApi.Uri, content: Uint8Array, options?: { create?: boolean; overwrite?: boolean }): Promise<void> {
    if (uriQuery(uri).get('ref')) throw vscode.FileSystemError.NoPermissions();
    const path = uriPath(uri), expected = this._versions.get(path);
    if (!expected && !options?.create) throw vscode.FileSystemError.Unavailable(workspaceText('请先读取文件后保存', 'Read the file before saving.'));
    const res = await fetch(`${origin()}/api/runs/${encodeURIComponent(this.runId)}/workspace/file`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, content: new TextDecoder().decode(content), expectedSha256: expected || 'missing' })
    });
    const body = (await res.json().catch(() => ({}))) as WorkspaceApiPayload;
    if (!res.ok) throw vscode.FileSystemError.Unavailable(body.error || workspaceText('保存失败', 'Could not save the file.'));
    if (body.sha256) this._versions.set(path, body.sha256);
    else this._versions.delete(path);
    this.invalidate();
    this._emitter.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  }

  createDirectory(): void { throw vscode.FileSystemError.NoPermissions(); }
  delete(): void { throw vscode.FileSystemError.NoPermissions(); }
  rename(): void { throw vscode.FileSystemError.NoPermissions(); }
}

class AgentFlowBaseFS implements VscodeApi.FileSystemProvider {
  runId: string;
  _originals: Map<string, string>;
  _emitter: VscodeApi.EventEmitter<VscodeApi.FileChangeEvent[]>;
  onDidChangeFile: VscodeApi.Event<VscodeApi.FileChangeEvent[]>;

  constructor(runId: string) {
    this.runId = runId;
    this._originals = new Map();
    this._emitter = new vscode.EventEmitter<VscodeApi.FileChangeEvent[]>();
    this.onDidChangeFile = this._emitter.event;
  }

  watch(): VscodeApi.Disposable {
    return new vscode.Disposable(() => {});
  }

  async _load(path: string): Promise<string> {
    const cached = this._originals.get(path);
    if (cached !== undefined) return cached;
    const body = await fetchJSON(`/api/runs/${encodeURIComponent(this.runId)}/workspace/diff?path=${encodeURIComponent(path)}`);
    const content = typeof body.original === 'string' ? body.original : '';
    this._originals.set(path, content);
    return content;
  }

  invalidate(): void {
    this._originals.clear();
  }

  async stat(uri: VscodeApi.Uri): Promise<VscodeApi.FileStat> {
    const path = uriPath(uri);
    if (!path) return Dir('', Date.now());
    const content = await this._load(path);
    return File(path.split('/').pop() || path, new TextEncoder().encode(content).length, Date.now());
  }

  async readFile(uri: VscodeApi.Uri): Promise<Uint8Array> {
    const path = uriPath(uri);
    if (!path) throw vscode.FileSystemError.FileIsADirectory(uri);
    return new TextEncoder().encode(await this._load(path));
  }

  async readDirectory(): Promise<Array<[string, number]>> { return []; }
  writeFile(): void { throw vscode.FileSystemError.NoPermissions(); }
  createDirectory(): void { throw vscode.FileSystemError.NoPermissions(); }
  delete(): void { throw vscode.FileSystemError.NoPermissions(); }
  rename(): void { throw vscode.FileSystemError.NoPermissions(); }
}

function workspaceUri(runId: string, path: string, scheme?: string): VscodeApi.Uri {
  return vscode.Uri.from({
    scheme: scheme || 'agentflow',
    authority: runId,
    path: '/' + String(path || '').replace(/^\/+/, '')
  });
}

function changeResourceDecorations(code: string): VscodeApi.SourceControlResourceDecorations {
  switch (code) {
    case 'D':
      return { strikeThrough: true, faded: true, tooltip: 'Deleted' };
    case 'A':
      return { tooltip: 'Added' };
    case 'U':
      return { tooltip: 'Untracked' };
    case 'R':
      return { tooltip: 'Renamed' };
    default:
      return { tooltip: 'Modified' };
  }
}

function shouldDiffChange(change: GitChangeEntry | null | undefined): boolean {
  return changeCode(change) !== 'U';
}

function changeResourceState(runId: string, change: GitChangeEntry): VscodeApi.SourceControlResourceState {
  const code = changeCode(change);
  return {
    resourceUri: workspaceUri(runId, change.path, 'agentflow'),
    decorations: changeResourceDecorations(code),
    command: {
      command: 'agentflow.openChange',
      title: 'Open',
      arguments: [String(change.path || ''), code]
    }
  };
}

async function openChange(path?: string, code?: string): Promise<void> {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const runId = folder && folder.uri.authority ? decodeURIComponent(folder.uri.authority) : '';
  if (!runId || !path) return;
  const uri = workspaceUri(runId, path, 'agentflow');
  try {
    if (code === 'U') {
      await vscode.commands.executeCommand('vscode.open', uri, { preview: true });
      return;
    }
    const original = workspaceUri(runId, path, BASE_SCHEME);
    const title = `${String(path).split('/').pop()} (Working Tree)`;
    await vscode.commands.executeCommand('vscode.diff', original, uri, title, { preview: true });
  } catch (err) {
    console.error('[agentflow] failed to open change', path, err);
    await vscode.commands.executeCommand('vscode.open', uri, { preview: true });
  }
}

function folderQueryValue(key: string): unknown {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const query = folder && folder.uri && folder.uri.query ? String(folder.uri.query) : '';
  if (!query) return null;
  try {
    const parsed: unknown = JSON.parse(new URLSearchParams(query).get(key) || 'null');
    return parsed;
  } catch (_err) {
    return null;
  }
}

function repositoryNames(context: VscodeApi.ExtensionContext): string[] {
  const configured = vscode.workspace.getConfiguration('agentflow').get<unknown>('repositories');
  if (Array.isArray(configured) && configured.length) {
    return configured.map(name => String(name || '').trim()).filter(Boolean);
  }
  const parsed = folderQueryValue('repos');
  if (Array.isArray(parsed) && parsed.length) {
    return parsed.map(name => String(name || '').trim()).filter(Boolean);
  }
  const uri = (context.extension && context.extension.extensionUri) || context.extensionUri;
  const fragment = uri && uri.fragment ? String(uri.fragment) : '';
  if (!fragment) return [];
  try {
    const fragParsed: unknown = JSON.parse(decodeURIComponent(fragment));
    return Array.isArray(fragParsed) ? fragParsed.map(name => String(name || '').trim()).filter(Boolean) : [];
  } catch (_err) {
    return [];
  }
}

class AgentFlowHistoryProvider implements VscodeApi.SourceControlHistoryProvider {
  runId: string;
  repoName: string;
  _log: WorkspaceLogResponse | null;
  _emitter: VscodeApi.EventEmitter<void>;
  onDidChangeCurrentHistoryItemGroup: VscodeApi.Event<void>;
  currentHistoryItemGroup: VscodeApi.SourceControlHistoryItemGroup;

  constructor(runId: string, repoName: string) {
    this.runId = runId;
    this.repoName = repoName;
    this._log = null;
    this._emitter = new vscode.EventEmitter<void>();
    this.onDidChangeCurrentHistoryItemGroup = this._emitter.event;
    this.currentHistoryItemGroup = {
      id: 'refs/heads/' + (repoName || 'HEAD'),
      name: repoName || 'HEAD'
    };
  }

  invalidate(): void {
    this._log = null;
    this._emitter.fire();
  }

  async load(): Promise<WorkspaceLogResponse> {
    if (this._log) return this._log;
    const q = this.repoName && this.repoName !== 'workspace' ? `?repository=${encodeURIComponent(this.repoName)}` : '';
    try {
      this._log = await fetchJSON(`/api/runs/${encodeURIComponent(this.runId)}/workspace/log${q}`);
    } catch (err) {
      console.error('[agentflow] failed to load git log', this.repoName, err);
      this._log = { branch: this.repoName, commits: [] };
    }
    const branch = this._log.branch || this.repoName || 'HEAD';
    this.currentHistoryItemGroup = { id: 'refs/heads/' + branch, name: branch };
    return this._log;
  }

  toHistoryItem(commit: WorkspaceLogCommit): VscodeApi.SourceControlHistoryItem {
    return {
      id: commit.id,
      parentIds: Array.isArray(commit.parentIds) ? commit.parentIds : [],
      message: String(commit.message || ''),
      author: String(commit.author || ''),
      timestamp: Number(commit.timestamp) || 0
    };
  }

  async provideHistoryItems(): Promise<VscodeApi.SourceControlHistoryItem[]> {
    const log = await this.load();
    return (log.commits || []).map(commit => this.toHistoryItem(commit));
  }

  async provideHistoryItems2(): Promise<VscodeApi.SourceControlHistoryItem[]> {
    return this.provideHistoryItems();
  }

  async provideHistoryItemChanges(historyItemId: string, historyItemParentId: string | undefined): Promise<VscodeApi.SourceControlHistoryItemChange[]> {
    const q = [
      this.repoName && this.repoName !== 'workspace' ? `repository=${encodeURIComponent(this.repoName)}` : '',
      `id=${encodeURIComponent(historyItemId)}`
    ].filter(Boolean).join('&');
    let files: Array<{ path: string }> = [];
    try {
      const body = await fetchJSON(`/api/runs/${encodeURIComponent(this.runId)}/workspace/commit?${q}`);
      files = Array.isArray(body.files) ? body.files : [];
    } catch (err) {
      console.error('[agentflow] failed to load commit files', historyItemId, err);
    }
    return files.map(file => {
      const modified = workspaceUri(this.runId, file.path, 'agentflow').with({ query: gitRefQuery(historyItemId) });
      const original = workspaceUri(this.runId, file.path, 'agentflow').with({
        query: gitRefQuery(historyItemParentId || 'empty')
      });
      return { uri: modified, originalUri: original, modifiedUri: modified };
    });
  }

  async resolveHistoryItemGroupCommonAncestor(): Promise<{ id: string; ahead: number; behind: number }> {
    const log = await this.load();
    const commits = Array.isArray(log.commits) ? log.commits : [];
    if (!commits.length) {
      return { id: 'HEAD', ahead: 0, behind: 0 };
    }
    return {
      id: commits[commits.length - 1].id,
      ahead: commits.length,
      behind: 0
    };
  }
}

function hideInput(scm: VscodeApi.SourceControl): void {
  if (!scm.inputBox) return;
  scm.inputBox.enabled = false;
  scm.inputBox.placeholder = '';
  if ('visible' in scm.inputBox) scm.inputBox.visible = false;
}

function createRepoSourceControl(context: VscodeApi.ExtensionContext, runId: string, name: string): RepoControl {
  const key = workspaceRepoName(name);
  const id = 'agentflow-' + key.replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '');
  const root = vscode.Uri.from({ scheme: 'agentflow', authority: runId, path: sourceControlRootPath(key) });
  const scm = vscode.scm.createSourceControl(id, 'Git', root);
  hideInput(scm);
  scm.quickDiffProvider = {
    provideOriginalResource(uri: VscodeApi.Uri): VscodeApi.Uri | undefined {
      if (!uri || uri.scheme !== 'agentflow') return;
      return uri.with({ scheme: BASE_SCHEME, query: '' });
    }
  };
  let history: AgentFlowHistoryProvider | null = null;
  try {
    history = new AgentFlowHistoryProvider(runId, key);
    scm.historyProvider = history;
    history.invalidate();
  } catch (err) {
    console.error('[agentflow] history provider unavailable for', key, err);
  }
  context.subscriptions.push(scm);
  return { name: key, scm, history, index: null, workingTree: null, untracked: null };
}

function attachRepoGroups(control: RepoControl): RepoControl {
  if (control.index && control.workingTree && control.untracked) return control;
  control.index = control.scm.createResourceGroup('index', 'Staged Changes');
  control.workingTree = control.scm.createResourceGroup('workingTree', 'Changes');
  control.untracked = control.scm.createResourceGroup('untracked', 'Untracked Files');
  control.index.hideWhenEmpty = false;
  control.workingTree.hideWhenEmpty = false;
  control.untracked.hideWhenEmpty = false;
  return control;
}

function changesForRepo(changes: GitChangeEntry[] | null | undefined, name: string): GitChangeEntry[] {
  const key = workspaceRepoName(name);
  return (changes || []).filter(item => changeRepositoryName(item) === key);
}

function changesSignature(changes: GitChangeEntry[] | null | undefined): string {
  return (changes || []).map(item => [
    String(item.path || ''),
    String(item.repository || ''),
    String(item.index || ' '),
    String(item.worktree || ' ')
  ].join('\t')).sort().join('\n');
}

function applyRepoChanges(control: RepoControl, runId: string, changes: GitChangeEntry[]): void {
  if (!control.index || !control.workingTree || !control.untracked) attachRepoGroups(control);
  if (!control.index || !control.workingTree || !control.untracked) return;
  const indexStates: VscodeApi.SourceControlResourceState[] = [];
  const workStates: VscodeApi.SourceControlResourceState[] = [];
  const untrackedStates: VscodeApi.SourceControlResourceState[] = [];
  for (const change of changes || []) {
    const state = changeResourceState(runId, change);
    const idx = String(change.index || ' ');
    const wt = String(change.worktree || ' ');
    if (idx === '?' || wt === '?') {
      untrackedStates.push(state);
      continue;
    }
    if (idx !== ' ') indexStates.push(state);
    if (wt !== ' ' || idx === ' ') workStates.push(state);
  }
  control.index.resourceStates = indexStates;
  control.workingTree.resourceStates = workStates;
  control.untracked.resourceStates = untrackedStates;
  control.index.hideWhenEmpty = true;
  control.workingTree.hideWhenEmpty = true;
  control.untracked.hideWhenEmpty = true;
  control.scm.count = indexStates.length + workStates.length + untrackedStates.length;
}

async function refreshWorkspace(
  runId: string,
  fs: AgentFlowFS,
  baseFs: AgentFlowBaseFS,
  controls: RepoControl[],
  decorations: VscodeApi.EventEmitter<VscodeApi.Uri | VscodeApi.Uri[] | undefined>,
  options: RefreshWorkspaceOptions = {}
): Promise<WorkspaceInfoResponse> {
  const info: WorkspaceInfoResponse = await fetchJSON(`/api/runs/${encodeURIComponent(runId)}/workspace`);
  if (!info.available) {
    const err: WorkspaceError = new Error(info.reason || workspaceText('工作区不可用', 'Workspace unavailable'));
    throw info.unavailableStatus === 410 && !info.restorable ? workspaceGone(err) : err;
  }
  const changes = Array.isArray(info.changes) ? info.changes : [];
  const force = !!options.force;
  const gitUnavailable = Boolean(info.gitUnavailable);
  const gitStateChanged = Boolean(fs._gitUnavailable) !== gitUnavailable;
  if (gitStateChanged && gitUnavailable) vscode.window.setStatusBarMessage(info.warning || '', 8000);
  fs._gitUnavailable = gitUnavailable;
  const refreshHistory = force || options.history === true || gitStateChanged;
  if (!force && !gitStateChanged && changesSignature(changes) === changesSignature(fs._changes)) {
    return info;
  }
  fs.invalidate();
  if (baseFs && typeof baseFs.invalidate === 'function') baseFs.invalidate();
  fs._changes = changes;
  for (const control of controls) {
    applyRepoChanges(control, runId, changesForRepo(changes, control.name));
    if (refreshHistory && control.history && typeof control.history.invalidate === 'function') {
      control.history.invalidate();
    }
  }
  decorations.fire(undefined);
  return info;
}

function startStatusAutoRefresh(
  context: VscodeApi.ExtensionContext,
  runId: string,
  fs: AgentFlowFS,
  baseFs: AgentFlowBaseFS,
  controls: RepoControl[],
  decorations: VscodeApi.EventEmitter<VscodeApi.Uri | VscodeApi.Uri[] | undefined>
): void {
  let inflight: Promise<void> | null = null;
  let timer = 0;
  let disposed = false;
  let connected: boolean | undefined;
  const tick = (force?: boolean): Promise<void> => {
    if (inflight) return inflight;
    inflight = refreshWorkspace(runId, fs, baseFs, controls, decorations, { force: !!force || connected === false }).then(() => {
      if (connected === false) vscode.window.setStatusBarMessage(workspaceText('工作区已重新连接', 'Workspace reconnected'), 5000);
      connected = true;
    }).catch((err: WorkspaceError) => {
      if (connected) {
        const retry = workspaceText('刷新工作区', 'Refresh workspace');
        const message = workspaceText('工作区连接已断开。', 'Workspace disconnected.');
        vscode.window.showWarningMessage(`${message} ${err.message || ''}`, retry).then(choice => {
          if (choice === retry) tick(true);
        });
      }
      if (connected !== undefined) connected = false;
      if (err.workspaceGone) disposed = true;
    }).finally(() => {
      inflight = null;
    });
    return inflight;
  };
  const schedule = (): void => {
    if (disposed) return;
    timer = setTimeout(() => {
      Promise.resolve(tick(false)).finally(schedule);
    }, 3000);
  };
  tick(false).finally(schedule);
  context.subscriptions.push(new vscode.Disposable(() => {
    disposed = true;
    if (timer) clearTimeout(timer);
  }));
  if (vscode.window.onDidChangeWindowState) {
    context.subscriptions.push(vscode.window.onDidChangeWindowState(state => {
      if (state && state.focused) tick(false);
    }));
  }
}

function configuredChanges(): GitChangeEntry[] {
  const parsed = folderQueryValue('changes');
  if (Array.isArray(parsed)) return parsed as GitChangeEntry[];
  const raw = vscode.workspace.getConfiguration('agentflow').get<unknown>('changes');
  return Array.isArray(raw) ? (raw as GitChangeEntry[]) : [];
}

// A VS Code Pseudoterminal backed by a real PTY on the workspace owner.
function registerWorkspaceTerminal(context: VscodeApi.ExtensionContext, runId: string): void {
  context.subscriptions.push(vscode.commands.registerCommand('agentflow.newTerminal', () => {
    let id = '', closed = false, timer: number | undefined, inputChain: Promise<void> = Promise.resolve(), queue: Promise<unknown> = Promise.resolve(), closeRequested = false;
    const write = new vscode.EventEmitter<string>(), exit = new vscode.EventEmitter<number | void>(), decoder = new TextDecoder();
    async function request(operation: string, extra?: TerminalRpcExtra): Promise<TerminalRpcResponse> {
      for (let attempt = 0; ; attempt++) {
        if (closed && operation !== 'close') throw new Error(workspaceText('终端已关闭', 'The terminal is closed.'));
        const res = await fetch(`${origin()}/api/runs/${encodeURIComponent(runId)}/workspace/terminal`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ operation, id, ...extra })
        });
        const body = (await res.json().catch(() => ({}))) as TerminalRpcResponse;
        if (res.ok) return body;
        // Only a refused lease is safe to replay, including input/open.
        // Network failures and all other errors may already have taken effect.
        if (res.status === 409 && body.code === 'workspace_busy' && attempt < 6) {
          await new Promise(resolve => setTimeout(resolve, Math.min(1000, 125 * 2 ** attempt)));
          continue;
        }
        throw new Error(body.error || workspaceText(`终端连接失败（HTTP ${res.status}）`, `Terminal connection failed (HTTP ${res.status}).`));
      }
    }
    function rpc(operation: string, extra: TerminalRpcExtra = {}): Promise<TerminalRpcResponse> {
      // Poll, resize, input and close all share one queue; window resizing
      // must not compete with the first read for the workspace-use lease.
      const pending = queue.then(() => request(operation, extra));
      queue = pending.catch(() => {});
      return pending;
    }
    function closeRemote(): void { if (id && !closeRequested) { closeRequested = true; rpc('close').catch(() => {}); } }
    function fail(err: unknown): void {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      const message = err instanceof Error ? err.message : String(err);
      write.fire('\r\n' + workspaceText('[终端连接失败]', '[Terminal connection failed]') + ' ' + message + '\r\n' + workspaceText('请关闭此终端后重新打开。', 'Close this terminal and open a new one.') + '\r\n');
      vscode.window.showErrorMessage(workspaceText('任务终端：', 'Task terminal: ') + message);
      closeRemote();
      // This was an API/connection error, not a shell exit. Keep its real
      // reason visible instead of replacing it with VS Code's exit-code toast.
    }
    async function poll(): Promise<void> {
      if (closed) return;
      try {
        const data = await rpc('read');
        if (closed) return;
        if (data.data) {
          const raw = atob(data.data), bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
          write.fire(decoder.decode(bytes, { stream: true }));
        }
        if (data.exited) {
          closed = true;
          write.fire(decoder.decode());
          exit.fire(0);
          return;
        }
        timer = setTimeout(poll, 150);
      } catch (err) { fail(err); }
    }
    const pty: VscodeApi.Pseudoterminal = {
      onDidWrite: write.event,
      onDidClose: exit.event,
      open: async (dimensions: VscodeApi.TerminalDimensions | undefined): Promise<void> => {
        try {
          const data = await rpc('open', { cols: dimensions?.columns, rows: dimensions?.rows });
          id = data.id || '';
          if (closed) { closeRemote(); return; }
          poll();
        } catch (err) { fail(err); }
      },
      close: (): void => { closed = true; clearTimeout(timer); closeRemote(); },
      handleInput: (data: string): void => {
        if (!id || closed) return;
        inputChain = inputChain.then(async () => {
          for (let i = 0; i < data.length; i += 4096) await rpc('input', { data: data.slice(i, i + 4096) });
        }).catch(fail);
      },
      setDimensions: (dimensions: VscodeApi.TerminalDimensions): void => {
        if (id && !closed) rpc('resize', { cols: dimensions.columns, rows: dimensions.rows }).catch(fail);
      }
    };
    const term = vscode.window.createTerminal({ name: workspaceText('任务终端', 'Task terminal'), pty });
    context.subscriptions.push(term, write, exit);
    term.show();
  }));
}

function activate(context: VscodeApi.ExtensionContext): void {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  const runId = folder && folder.uri.authority ? decodeURIComponent(folder.uri.authority) : '';
  if (!runId) {
    vscode.window.showErrorMessage(workspaceText('缺少 Run ID，无法打开 LOOP 工作区', 'No run ID was provided for the LOOP workspace.'));
    return;
  }
  registerWorkspaceTerminal(context, runId);
  const names = repositoryNames(context);
  const initialChanges = configuredChanges();
  const controls: RepoControl[] = [];
  context.subscriptions.push(vscode.commands.registerCommand('agentflow.openChange', openChange));
  context.subscriptions.push(vscode.commands.registerCommand('agentflow.refresh', async () => {
    try {
      await refreshWorkspace(runId, fs, baseFs, controls, decorations, { force: true });
    } catch (err) {
      console.error('[agentflow] refresh failed', err);
      vscode.window.showErrorMessage(workspaceText('刷新工作区失败', 'Could not refresh the workspace.'));
    }
  }));
  for (const name of (names.length ? names : ['workspace'])) {
    try {
      const control = attachRepoGroups(createRepoSourceControl(context, runId, name));
      applyRepoChanges(control, runId, changesForRepo(initialChanges, name));
      controls.push(control);
    } catch (err) {
      console.error('[agentflow] failed to register SCM for', name, err);
    }
  }
  const fs = new AgentFlowFS(runId);
  if (initialChanges.length) fs._changes = initialChanges;
  const baseFs = new AgentFlowBaseFS(runId);
  const decorations = new vscode.EventEmitter<VscodeApi.Uri | VscodeApi.Uri[] | undefined>();
  context.subscriptions.push(decorations);
  context.subscriptions.push(vscode.workspace.registerFileSystemProvider('agentflow', fs, { isCaseSensitive: true, isReadonly: uriQuery(folder?.uri).get('writable') !== '1' }));
  context.subscriptions.push(vscode.workspace.registerFileSystemProvider(BASE_SCHEME, baseFs, { isCaseSensitive: true, isReadonly: true }));
  context.subscriptions.push(vscode.commands.registerCommand('agentflow.workspaceReady', async () => { await fs._entries(); }));
  if (typeof vscode.workspace.registerFileSearchProvider === 'function') {
    context.subscriptions.push(vscode.workspace.registerFileSearchProvider('agentflow', {
      async provideFileSearchResults(query: VscodeApi.FileSearchQuery): Promise<VscodeApi.Uri[]> {
        const needle = String(query.pattern || '').toLowerCase();
        const entries = await fs._entries();
        return entries
          .filter(item => item.type === 'file' && (!needle || item.path.toLowerCase().includes(needle)))
          .map(item => vscode.Uri.from({ scheme: 'agentflow', authority: runId, path: '/' + item.path }));
      }
    }));
  }
  if (typeof vscode.workspace.registerTextSearchProvider === 'function') {
    context.subscriptions.push(vscode.workspace.registerTextSearchProvider('agentflow', {
      async provideTextSearchResults(
        query: VscodeApi.TextSearchQuery,
        _options: unknown,
        progress: VscodeApi.TextSearchProgress
      ): Promise<VscodeApi.TextSearchComplete> {
        const q = String(query.pattern || '').trim();
        if (q.length < 2) return { limitHit: false };
        const result = await fs._api(`/api/runs/${encodeURIComponent(runId)}/workspace/search?q=${encodeURIComponent(q)}`);
        for (const item of result.results || []) {
          progress.report({
            uri: vscode.Uri.from({ scheme: 'agentflow', authority: runId, path: '/' + item.path }),
            ranges: [new vscode.Range(Math.max(0, (item.line || 1) - 1), 0, Math.max(0, (item.line || 1) - 1), 1000)],
            preview: { text: item.preview || '', matches: [new vscode.Range(0, 0, 0, (item.preview || '').length)] }
          });
        }
        return { limitHit: !!result.truncated };
      }
    }));
  }
  context.subscriptions.push(vscode.window.registerFileDecorationProvider({
    onDidChangeFileDecorations: decorations.event,
    provideFileDecoration(uri: VscodeApi.Uri): VscodeApi.FileDecoration | undefined {
      if (uri.scheme !== 'agentflow') return;
      const path = uriPath(uri);
      const exact = fs.changeFor(path);
      if (exact) {
        const code = changeCode(exact);
        const deco = changeDecoration(code);
        return { badge: code, tooltip: deco.tooltip, color: deco.color, propagate: true };
      }
      if ((fs._changes || []).some(item => item.path.startsWith(path + '/'))) {
        return { badge: '•', tooltip: 'Contains Git changes', color: new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'), propagate: false };
      }
    }
  }));
  decorations.fire(undefined);
  startStatusAutoRefresh(context, runId, fs, baseFs, controls, decorations);
}

exports.activate = activate;
exports.deactivate = function (): void {};
exports.changeCode = changeCode;
exports.shouldDiffChange = shouldDiffChange;
exports.repositoriesFromChanges = repositoriesFromChanges;
exports.changesSignature = changesSignature;
