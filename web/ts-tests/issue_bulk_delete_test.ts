import fs = require('fs');
import path = require('path');
import vm = require('vm');
import assert = require('assert/strict');

const source = fs.readFileSync(process.argv[2], 'utf8');
const model = fs.readFileSync(path.join(path.dirname(process.argv[2]), 'issue-model.js'), 'utf8');
const helpers = model.slice(model.indexOf('function issueDeletePath('), model.indexOf('function issueDeletionContextHTML('));

interface BulkIssue {
  id: string;
  title: string;
  deletionAllowed: boolean;
  projectId?: string;
  source?: string;
  deletionRequiresForce?: boolean;
  clarification?: { status?: string };
  deletionBlock?: { reason: string };
}
interface ButtonMock {
  hidden?: boolean;
  onclick: (e?: { stopPropagation?: () => void }) => unknown;
}
interface CheckboxMock {
  dataset: { issueSelect: string };
  closest: () => null;
  disabled?: boolean;
  checked?: boolean;
  onchange: () => void;
}
interface PageBoxMock {
  disabled?: boolean;
  checked?: boolean;
  indeterminate?: boolean;
  onchange: () => void;
}
interface HostMock {
  innerHTML: string;
  hidden?: boolean;
  querySelector: (s: string) => ButtonMock;
}
interface RootMock {
  inputs: CheckboxMock[];
  pages: PageBoxMock[];
  labels: Array<{ onclick: (e: { stopPropagation: () => void }) => void }>;
  querySelectorAll: (s: string) => unknown[];
}
interface BulkState {
  projectFilter?: string;
  issueQuery?: string;
  issueDetailData?: { issue: BulkIssue } | null;
  selectedIssue?: string | null;
  data: { issues: BulkIssue[]; tasks: Array<{ id: string; issueId: string }> };
  issueSelectionMode: boolean;
  issueSelection: Set<string>;
  issueBulkDeleting: boolean;
  issueBulkDeleteProgress?: unknown;
  issueBulkDeleteResult?: { deleted: number; failures: Array<{ id: string }> };
  issueView: string;
}
interface ConfirmOpts {
  message?: string;
  confirmText?: string;
}
type CallEntry = ['confirm', ConfirmOpts] | ['refresh'] | ['close'] | [string, string];
interface BulkCtx extends vm.Context {
  state: BulkState;
  Set: typeof Set;
  escapeHTML: (v: unknown) => string;
  $: (s: string) => unknown;
  issueCanDelete: (i: BulkIssue | undefined) => boolean;
  issueDeletionBlock: (i: BulkIssue) => { reason: string };
  issueDeletionContextHTML: () => string;
  bindIssueDeletionContext: () => void;
  filteredIssues: () => BulkIssue[];
  toast: (...args: unknown[]) => void;
  afConfirm: (opts: ConfirmOpts) => Promise<boolean>;
  api: (path: string, opts: { method: string }) => Promise<void>;
  refreshRuns: () => Promise<void>;
  invalidateIssueSnapshots: () => void;
  closeIssueDrawer: () => void;
  renderIssues: () => void;
  syncIssueSelection: (items: BulkIssue[]) => void;
  renderIssueBulkActions: (items: BulkIssue[]) => void;
  issueSelectionCheckbox: (item: BulkIssue) => string;
  issueSelectAllCheckbox: (label: string) => string;
  deleteSelectedIssues: () => Promise<void>;
  setIssueSelectionMode: (on: boolean) => void;
  bindIssueSelection: (items: BulkIssue[]) => void;
}
interface SetupResult {
  c: BulkCtx;
  state: BulkState;
  calls: CallEntry[];
  notices: string[][];
  host: HostMock;
  root: RootMock;
  buttons: Record<string, ButtonMock>;
}

const issue = (id: string, extra: Partial<BulkIssue> = {}): BulkIssue => ({id, title: `需求 ${id}`, deletionAllowed: true, ...extra});
const ids = (items: Iterable<string | { id: string }>): string[] => Array.from(items, (i) => typeof i === 'string' ? i : i.id);
const escMap: Record<string, string> = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escapeHTML = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => escMap[c] || c);

function setup(items: BulkIssue[], options: { confirm?: boolean; fail?: (p: string) => boolean } = {}): SetupResult {
  const calls: CallEntry[] = [], notices: string[][] = [], buttons: Record<string, ButtonMock> = {};
  const host: HostMock = {innerHTML:'', querySelector: (s: string) => buttons[s] ||= { onclick: () => {} }};
  const root: RootMock = {inputs: [], pages: [], labels: [], querySelectorAll(s: string) {
    if(s === '[data-issue-select]') return this.inputs;
    if(s === '[data-issue-select-page]') return this.pages;
    return this.labels;
  }};
  const state: BulkState = {data:{issues:items, tasks:items.map((i) => ({id:`task-${i.id}`, issueId:i.id}))},
    issueSelectionMode:false, issueSelection:new Set(), issueBulkDeleting:false, issueView:'table'};
  const c: BulkCtx = {state, Set, escapeHTML, $: (s: string) => s === '#issueBulkActions' ? host : s === '#startIssueSelection' ? (buttons[s] ||= { onclick: () => {} }) : root,
    issueCanDelete: (i: BulkIssue | undefined) => i?.deletionAllowed === true && i.clarification?.status !== 'analyzing',
    issueDeletionBlock: (i: BulkIssue) => i.deletionBlock || {reason:'暂时无法确认删除条件，请刷新后重试'},
    issueDeletionContextHTML:() => '', bindIssueDeletionContext:() => {},
    filteredIssues:() => state.data.issues.filter((i) => !state.projectFilter || i.projectId === state.projectFilter),
    toast:(...args: unknown[]) => notices.push(args.map((a) => String(a))),
    afConfirm:async (opts: ConfirmOpts) => {calls.push(['confirm',opts]);return options.confirm !== false;},
    api:async (p: string, opts: { method: string }) => {calls.push([p,opts.method]);if(options.fail?.(p)) throw new Error('<conflict>');},
    refreshRuns:async () => { calls.push(['refresh']); }, invalidateIssueSnapshots:() => {}, closeIssueDrawer:() => calls.push(['close']),
    renderIssues: () => {},
    syncIssueSelection: () => {},
    renderIssueBulkActions: () => {},
    issueSelectionCheckbox: () => '',
    issueSelectAllCheckbox: () => '',
    deleteSelectedIssues: async () => {},
    setIssueSelectionMode: () => {},
    bindIssueSelection: () => {},
  };
  vm.createContext(c);
  vm.runInContext(helpers+'\n'+source,c);
  c.renderIssues = () => {c.syncIssueSelection(c.filteredIssues()); c.renderIssueBulkActions(c.filteredIssues());};
  c.renderIssues();
  return {c,state,calls,notices,host,root,buttons};
}

function select(f: SetupResult, ...selected: string[]): void {if(!f.state.issueSelectionMode)f.c.setIssueSelectionMode(true);selected.forEach((id) => f.state.issueSelection.add(id));}
const deletes = (f: SetupResult) => f.calls.filter((call) => call[1] === 'DELETE');

(async () => {
  // Page selection excludes protected rows, preserves other pages, and has a mixed state.
  let f = setup([issue('a'),issue('blocked',{deletionAllowed:false}),issue('b')]);
  assert.equal(f.state.issueSelectionMode,false);
  assert.equal(f.host.hidden,true, 'batch controls are hidden during normal browsing');
  assert.equal(f.c.issueSelectionCheckbox(issue('a')),'');
  assert.equal(f.c.issueSelectAllCheckbox('全选'),'');
  await f.c.deleteSelectedIssues();
  assert.equal(f.calls.length,0, 'normal browsing cannot submit a batch');
  f.buttons['#startIssueSelection'].onclick();
  assert.equal(f.state.issueSelectionMode,true);
  assert.equal(f.host.hidden,false);
  assert.equal(f.buttons['#startIssueSelection'].hidden,true);
  select(f,'a');
  f.buttons['[data-issue-cancel-selection]'].onclick();
  assert.equal(f.state.issueSelectionMode,false);
  assert.equal(f.state.issueSelection.size,0);
  assert.equal(f.host.hidden,true);
  assert.equal(f.buttons['#startIssueSelection'].hidden,false);
  assert.equal(f.calls.length,0, 'exiting multi-select never deletes records');
  f.c.setIssueSelectionMode(true);
  f.root.pages = [{ onchange: () => {} }];
  f.root.labels = [{ onclick: () => {} }];
  f.root.inputs = f.state.data.issues.map((i) => ({dataset:{issueSelect:i.id},closest:() => null, onchange: () => {}}));
  f.c.bindIssueSelection(f.state.data.issues.slice(0,2));
  assert.equal(f.root.inputs[1].disabled,true);
  assert.equal(f.root.pages[0].disabled,false);
  let stopped = false;
  f.root.labels[0].onclick({stopPropagation:() => {stopped=true;}});
  assert.equal(stopped,true, 'selecting must not open the issue drawer');
  f.root.pages[0].checked = true;
  f.root.pages[0].onchange();
  assert.deepEqual(ids(f.state.issueSelection),['a']);
  f.c.bindIssueSelection([f.state.data.issues[2]]);
  f.root.pages[0].checked = true;
  f.root.pages[0].onchange();
  assert.deepEqual(ids(f.state.issueSelection),['a','b']);
  f.root.inputs[2].checked = false;
  f.root.inputs[2].onchange();
  f.c.bindIssueSelection(f.state.data.issues);
  assert.equal(f.root.pages[0].indeterminate,true);
  f.state.issueView = 'kanban';
  f.c.syncIssueSelection(f.state.data.issues);
  assert.deepEqual(ids(f.state.issueSelection),['a'], 'view changes preserve selections');
  f.state.issueQuery = 'new filter';
  f.c.syncIssueSelection(f.state.data.issues);
  assert.equal(f.state.issueSelection.size,0, 'filter changes clear hidden selections');
  select(f,'a','missing','blocked');
  f.state.data.issues[0].deletionAllowed = false;
  f.c.syncIssueSelection(f.state.data.issues);
  assert.equal(f.state.issueSelection.size,0, 'stale and newly protected rows cannot remain selected');

  // Cancellation preserves all records and selection.
  f = setup([issue('a')],{confirm:false});select(f,'a');
  await f.c.deleteSelectedIssues();
  assert.equal(deletes(f).length,0);
  assert.deepEqual(ids(f.state.data.issues),['a']);
  assert.deepEqual(ids(f.state.issueSelection),['a']);
  assert.equal(f.state.issueBulkDeleting,false);
  assert.equal(f.state.issueSelectionMode,true, 'cancelling confirmation preserves multi-select');

  // One confirmation deletes all selected items, encodes IDs, and refreshes history once.
  f = setup([issue('a/1',{source:'tapd',deletionRequiresForce:true}),issue('b'),issue('keep')]);select(f,'a/1','b');
  f.state.issueDetailData={issue:f.state.data.issues[0]};f.state.selectedIssue='a/1';
  await f.c.deleteSelectedIssues();
  assert.deepEqual(deletes(f),[['/api/issues/a%2F1?force=true','DELETE'],['/api/issues/b','DELETE']]);
  assert.equal(f.calls.filter((c) => c[0] === 'confirm').length,1);
  const confirmOpts = f.calls[0][1] as ConfirmOpts;
  assert.match(confirmOpts.message!,/后续同步可能重新导入/);
  assert.match(confirmOpts.message!,/其中 1 条.*工作区将一并清理/);
  assert.equal(confirmOpts.confirmText,'确认强制删除 2 条需求');
  assert.equal(f.calls.filter((c) => c[0] === 'refresh').length,1);
  assert.equal(f.calls.filter((c) => c[0] === 'close').length,1);
  assert.equal(f.state.issueDetailData,null);
  assert.equal(f.state.selectedIssue,null);
  assert.deepEqual(ids(f.state.data.issues),['keep']);
  assert.deepEqual(ids(f.state.data.tasks),['task-keep']);
  assert.equal(f.state.issueSelection.size,0);
  assert.equal(f.state.issueBulkDeleting,false);
  assert.equal(f.state.issueBulkDeleteProgress,null);
  assert.equal(f.state.issueSelectionMode,false, 'a successful batch returns to normal browsing');
  assert.equal(f.host.hidden,true);

  // Server conflicts do not abort later items; failed selections can be retried.
  f = setup([issue('a',{title:'<unsafe>'}),issue('b'),issue('keep')],{fail:(p: string) => p.endsWith('/a')});
  select(f,'a','b');await f.c.deleteSelectedIssues();
  assert.equal(deletes(f).length,2);
  assert.deepEqual(ids(f.state.data.issues),['a','keep']);
  assert.deepEqual(ids(f.state.issueSelection),['a']);
  assert.equal(f.state.issueBulkDeleteResult!.deleted,1);
  assert.equal(f.state.issueSelectionMode,true, 'partial failures stay available for retry');
  assert.equal(f.state.issueBulkDeleteResult!.failures[0].id,'a');
  assert.match(f.host.innerHTML,/&lt;unsafe&gt;/);
  assert.match(f.host.innerHTML,/&lt;conflict&gt;/);
  assert.doesNotMatch(f.host.innerHTML,/<unsafe>|<conflict>/);
  f.c.api=async (p: string, opts: { method: string }) => { f.calls.push([p,opts.method]); };
  await f.c.deleteSelectedIssues();
  assert.deepEqual(ids(f.state.data.issues),['keep']);
  assert.equal(f.state.issueBulkDeleteResult!.failures.length,0);

  f = setup([issue('a'),issue('b')],{fail:() => true});select(f,'a','b');
  await f.c.deleteSelectedIssues();
  assert.deepEqual(ids(f.state.data.issues),['a','b']);
  assert.deepEqual(ids(f.state.issueSelection),['a','b']);
  assert.equal(f.state.issueBulkDeleteResult!.deleted,0);
  assert.equal(f.state.issueBulkDeleteResult!.failures.length,2);
  assert.equal(f.calls.filter((c) => c[0] === 'refresh').length,1, 'refresh permissions even when every item fails');

  // Lock submission during confirmation; a changed scope requires a fresh selection.
  f = setup([issue('a')]);select(f,'a');
  let resolveConfirm: (v: boolean) => void = () => {};
  f.c.afConfirm = () => new Promise<boolean>((resolve) => {resolveConfirm=resolve;});
  const pending = f.c.deleteSelectedIssues();
  assert.equal(f.state.issueBulkDeleting,true);
  f.c.setIssueSelectionMode(false);
  assert.equal(f.state.issueSelectionMode,true, 'multi-select cannot exit during a pending batch');
  assert.equal(f.buttons['[data-issue-bulk-delete]'].onclick,f.c.deleteSelectedIssues);
  await f.c.deleteSelectedIssues();
  assert.equal(deletes(f).length,0);
  f.state.projectFilter = 'other';resolveConfirm(true);await pending;
  assert.equal(deletes(f).length,0);
  assert.equal(f.state.issueBulkDeleting,false);
  assert.match(f.notices[0][0],/筛选条件已变化/);

  f = setup([issue('protected',{deletionAllowed:false})]);select(f,'protected');
  await f.c.deleteSelectedIssues();
  assert.equal(f.calls.length,0, 'protected items never reach confirmation or deletion');
  console.log('bulk delete interactions passed');
})().catch((err: unknown) => {console.error(err);process.exit(1);});
