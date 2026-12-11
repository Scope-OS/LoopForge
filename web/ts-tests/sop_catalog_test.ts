import assert = require('assert');
import fs = require('fs');
import path = require('node:path');
import vm = require('vm');

// argv[2]: app/sops.js, argv[3]: app/dashboards.js
const sopsSrc = fs.readFileSync(process.argv[2], 'utf8');
const issueModelSrc = fs.readFileSync(path.join(path.dirname(process.argv[2]), 'issue-model.js'), 'utf8');
const dashboardsSrc = fs.readFileSync(process.argv[3], 'utf8');
const metricHealthStart = dashboardsSrc.indexOf('function metricHealth(');
assert.ok(metricHealthStart >= 0, 'metricHealth not found');
const metricHealthSrc = dashboardsSrc.slice(metricHealthStart);

interface WorkflowItem {
  id: string;
  name: string;
  projectId?: string;
  shared?: boolean;
  status?: string;
  owner?: string;
  version?: number;
  generic?: boolean;
  nodes?: Array<{ type: string }>;
  tags?: string[];
  sharing?: { by: string; at: string };
}
interface SopCtx extends vm.Context {
  state: {
    projectFilter: string;
    authRequired?: boolean;
    currentUser?: { id: number };
    data: {
      projects: Array<{ id: string; name: string; ownerId?: number; members?: Array<{ userId: number; role: string }> }>;
      workflows: WorkflowItem[];
    };
  };
  admin: boolean;
  window: Record<string, unknown>;
  escapeHTML: (v: unknown) => string;
  huiIcon: (name: string, cls?: string) => string;
  percent: (n: number) => string;
  formatTimestamp: (v: unknown) => string;
  catalogGeneric: (item?: WorkflowItem) => boolean;
  isPreviewBuildNode: (id: string) => boolean;
  workflowPreviewExecutor: (wf?: { preview?: { executorId?: string } }) => string;
  catalogOwned: (projectId?: string) => boolean;
  isPlatformAdmin: () => boolean;
  projectMemberRole: (role: string) => string;
  lfT: (zh: string) => string;
  userById: () => Record<string, unknown>;
  runMatchesFilter: (run: { status?: string; failing?: boolean }, filter: string) => boolean;
  runLiveState: (run: { status?: string; failing?: boolean }) => string;
  requestAnimationFrame: (fn: () => void) => number;
  setTimeout: () => number;
  clock: number;
  performance: { now: () => number };
  projectSOPCard: (wf: WorkflowItem, metrics: Record<string, unknown>) => string;
  sopRunKpis: (wf: WorkflowItem, metrics: Record<string, unknown>, live: Record<string, number>) => string;
  sopCatalogCard: (wf: WorkflowItem, map: Map<string, unknown>, runs: Array<Record<string, unknown>>) => string;
  sharedSOPCard: (wf: WorkflowItem) => string;
  sopCardMenuItems: (wf: WorkflowItem) => unknown[];
  genericSOPCard: (wf: WorkflowItem) => string;
  sopCatalogEmptyMessage: (scope: string, canWrite: boolean, hasGeneric: boolean) => string;
  sopCardMenuHTML: (wf: WorkflowItem) => string;
  sopHealthTone: (h: { key: string; tone: string }) => { tone: string };
  metricHealth: (m: Record<string, unknown>, live?: number, waiting?: number, failing?: number) => { key: string; tone: string };
  sopHealthBadge: (h: { key: string; tone: string }) => string;
  sopStatusBadge: (wf: { status: string }) => string;
  bindSOPCatalogEvents: (el: FakeEl) => void;
  hideSOPCardMenu: () => void;
}

const escMap: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' };
const frames: Array<() => void> = [];
const ctx: SopCtx = {
  state: { projectFilter: '', data: { projects: [], workflows: [] } },
  admin: false,
  window: {},
  escapeHTML: (v: unknown) => String(v ?? '').replace(/[&<>'"]/g, (c) => escMap[c] || c),
  huiIcon: (name: string, cls = '') => `<svg class="agent-icon harness-icon${cls ? ` ${cls}` : ''}" data-icon="${name}"></svg>`,
  percent: (n: number) => `${Math.round(n || 0)}%`,
  formatTimestamp: (v: unknown) => (v ? 'T' : ''),
  catalogGeneric: (item?: WorkflowItem) => !!item?.generic,
  isPreviewBuildNode: (id: string) => id === 'af-preview-build',
  workflowPreviewExecutor: (wf?: { preview?: { executorId?: string } }) => wf?.preview?.executorId || 'codebuddy',
  catalogOwned: (projectId?: string) => !!ctx.state.projectFilter && projectId === ctx.state.projectFilter,
  isPlatformAdmin: () => ctx.admin,
  projectMemberRole: (role: string) => role,
  lfT: (zh: string) => zh,
  userById: () => ({}),
  runMatchesFilter: (run: { status?: string; failing?: boolean }, filter: string) => (filter === 'active' ? run.status === 'running' : run.status === filter),
  runLiveState: (run: { status?: string; failing?: boolean }) => (run.status === 'waiting' ? 'waiting' : run.failing ? 'failing' : run.status === 'running' ? 'active' : ''),
  requestAnimationFrame: (fn: () => void) => frames.push(fn),
  setTimeout: () => 0,
  clock: 1000,
  performance: { now: () => ctx.clock },
  projectSOPCard: () => '',
  sopRunKpis: () => '',
  sopCatalogCard: () => '',
  sharedSOPCard: () => '',
  sopCardMenuItems: () => [],
  genericSOPCard: () => '',
  sopCatalogEmptyMessage: () => '',
  sopCardMenuHTML: () => '',
  sopHealthTone: () => ({ tone: '' }),
  metricHealth: () => ({ key: '', tone: '' }),
  sopHealthBadge: () => '',
  sopStatusBadge: () => '',
  bindSOPCatalogEvents: () => {},
  hideSOPCardMenu: () => {},
};
vm.createContext(ctx);
vm.runInContext(issueModelSrc, ctx);
vm.runInContext(sopsSrc, ctx);
vm.runInContext(metricHealthSrc, ctx);

ctx.state = {
  projectFilter: 'p1',
  data: {
    projects: [{ id: 'p1', name: '本项目', ownerId: 1, members: [{ userId: 2, role: 'viewer' }] }, { id: 'p2', name: '平台基础设施' }],
    workflows: [
      { id: 'own', name: '研发交付', projectId: 'p1', shared: false, status: 'published', owner: 'example-owner', version: 7 },
      { id: 'own-shared', name: '已共享', projectId: 'p1', shared: true, status: 'draft' },
      { id: 'foreign', name: '接口评审', projectId: 'p2', shared: true, status: 'published', owner: 'platform', version: 5 },
      { id: 'gen', name: '通用研发交付', generic: true, version: 3, nodes: [{ type: 'agent' }, { type: 'approval' }], tags: ['研发'] },
      { id: 'gen2', name: '通用缺陷诊断', generic: true, version: 2, nodes: [] },
      { id: 'copy', name: '缺陷诊断', projectId: 'p1', tags: ['generic-source:gen2'] },
    ],
  },
};
const wf = (id: string): WorkflowItem => ctx.state.data.workflows.find((w) => w.id === id)!;
const count = (html: string, needle: string): number => html.split(needle).length - 1;

// ---------- One primary action per card ----------
const own = ctx.projectSOPCard(wf('own'), { totalRuns: 4, succeededRuns: 3, failedRuns: 1, successRate: 75, lastRunAt: 'x' });
assert.ok(own.includes('<article class="sop-card" data-sop="own" tabindex="0" role="button"'), own);
assert.strictEqual(count(own, 'class="sop-card-primary"'), 1, own);
assert.ok(own.includes('data-open-sop="own"') && own.includes('>打开</button>'), own);
assert.strictEqual(count(own, 'data-sop-menu="own"'), 1, own);
assert.ok(own.includes('aria-haspopup="menu" aria-expanded="false"'), own);
assert.ok(!/data-(share|delete)-workflow/.test(own), 'share and delete live in the ⋯ menu');
assert.ok(own.includes('<span class="is-bad"><b>1</b>失败</span>'), 'non-zero failures are red');
assert.ok(own.includes('example-owner · v7 · 最近 T'), own);

// ---------- A run with a failed step adds its own counter ----------
const failing = ctx.sopRunKpis(wf('own'), { totalRuns: 4, succeededRuns: 3, failedRuns: 1 }, { active: 1, waiting: 1, failing: 2 });
assert.ok(failing.includes('sop-run-kpis has-failing'), failing);
assert.ok(failing.includes('data-sop-failing="own"') && failing.includes('<b>2</b>有节点失败'), failing);
assert.ok(failing.endsWith('</button></div>'), 'the step-failed counter closes the strip');
assert.ok(!ctx.sopRunKpis(wf('own'), { totalRuns: 4, succeededRuns: 3, failedRuns: 1 }, { active: 1, waiting: 1 }).includes('has-failing'));
assert.strictEqual(count(own, 'data-hover-ink-control'), 2, 'primary and ⋯ carry hover ink');

const foreign = ctx.sopCatalogCard(wf('foreign'), new Map(), []);
assert.strictEqual(count(foreign, 'class="sop-card-primary"'), 1, foreign);
assert.ok(foreign.includes('data-clone-workflow="foreign"') && foreign.includes('复制到本项目'), foreign);
assert.ok(!foreign.includes('data-sop-menu'), 'shared cards have no ⋯');
assert.match(foreign, /class="sop-share-provenance"[^>]*>来自 平台基础设施 · 分享者未记录/);
const attributed = ctx.sharedSOPCard({...wf('foreign'),sharing:{by:'Example sharer',at:'2026-12-01'}});
assert.match(attributed, /来自 平台基础设施 · 由 Example sharer 分享 · T/);
assert.strictEqual(ctx.sopCardMenuItems(wf('foreign')).length, 0);

const generic = ctx.genericSOPCard(wf('gen'));
assert.ok(generic.includes('class="sop-card generic" data-generic-id="gen" tabindex="0" role="button"'), generic);
assert.strictEqual(count(generic, 'class="sop-card-primary"'), 1, generic);
assert.ok(generic.includes('data-adopt-generic="gen"'), generic);
assert.ok(generic.includes('data-sop-menu="gen"'), generic);
assert.ok(generic.includes('sop-badge tone-accent') && generic.includes('>通用<'), 'generic status is accent');
assert.ok(!/data-(run|edit)-generic/.test(generic), 'run / edit live in the ⋯ menu');
const adopted = ctx.genericSOPCard(wf('gen2'));
assert.ok(adopted.includes('data-open-sop="copy"') && adopted.includes('查看项目副本'), adopted);
assert.ok(!adopted.includes('data-adopt-generic'), adopted);
const initialState = ctx.state;
ctx.state = { ...initialState, authRequired: true, currentUser: { id: 2 } };
const viewerGeneric = ctx.genericSOPCard(wf('gen'));
assert.ok(viewerGeneric.includes('data-view-generic="gen"') && viewerGeneric.includes('查看模板'), viewerGeneric);
assert.ok(viewerGeneric.includes('aria-label="查看通用模板：通用研发交付"'), viewerGeneric);
assert.ok(!viewerGeneric.includes('data-adopt-generic') && !viewerGeneric.includes('data-sop-menu'), viewerGeneric);
const viewerCopy = ctx.genericSOPCard(wf('gen2'));
assert.ok(viewerCopy.includes('data-open-sop="copy"'), viewerCopy);
assert.match(ctx.sopCatalogEmptyMessage('project', false, true), /可以查看上方默认 LOOP/);
assert.doesNotMatch(ctx.sopCatalogEmptyMessage('project', false, true), /可以.*复制/);
assert.doesNotMatch(ctx.sopCatalogEmptyMessage('project', false, false), /新建|复制/);
assert.match(ctx.sopCatalogEmptyMessage('project', true, true), /可以复制一个模板/);
assert.match(ctx.sopCatalogEmptyMessage('project', true, false), /可以新建/);
assert.match(ctx.sopCatalogEmptyMessage('shared', false, true), /其他项目共享的模板会显示在这里/);
assert.doesNotMatch(ctx.sopCatalogEmptyMessage('shared', false, true), /把本项目模板设为共享/);
ctx.state = initialState;

// ---------- ⋯ menu items ----------
const ownMenu = ctx.sopCardMenuHTML(wf('own'));
assert.ok(ownMenu.includes('data-share-workflow="own"') && ownMenu.includes('共享给其他项目'), ownMenu);
assert.ok(ownMenu.includes('class="issue-popover-item danger" data-sop-action="delete" data-delete-workflow="own"'), ownMenu);
assert.strictEqual(count(ownMenu, 'role="menuitem"'), 4, ownMenu);
assert.ok(ownMenu.includes('data-archive-workflow="own"') && ownMenu.includes('data-workflow-dependencies="own"'));
assert.ok(ctx.sopCardMenuHTML(wf('own-shared')).includes('取消共享'));
ctx.admin = false;
let genMenu = ctx.sopCardMenuHTML(wf('gen'));
assert.ok(genMenu.includes('data-run-generic="gen"') && genMenu.includes('直接运行'), genMenu);
assert.ok(!genMenu.includes('data-edit-generic'), 'only platform admins edit generic templates');
ctx.admin = true;
genMenu = ctx.sopCardMenuHTML(wf('gen'));
assert.ok(genMenu.includes('data-edit-generic="gen"') && genMenu.includes('编辑模板'), genMenu);

// ---------- Badge tones ----------
const tone = (m: Record<string, unknown>, live = 0): string => ctx.sopHealthTone(ctx.metricHealth(m, live)).tone;
assert.strictEqual(tone({ totalRuns: 3 }, 1), 'info');
assert.ok(ctx.sopHealthBadge(ctx.metricHealth({}, 1)).includes('sop-lamp'), 'running breathes');
assert.strictEqual(tone({ totalRuns: 3, waitingRuns: 1 }), 'warn');
const withLive = ctx.sopCatalogCard(wf('own'), new Map(), [
  {workflowId:'own',status:'waiting'},
  {workflowId:'own',status:'running'},
  {workflowId:'foreign',status:'waiting'}
]);
assert.match(withLive, /<span><b>1<\/b>执行中<\/span>/);
assert.match(withLive, /data-sop-waiting="own"[^>]*><b>1<\/b>待确认/);
assert.ok(!withLive.includes('data-sop-failing'), 'no failed-step entry without such runs');
const withFailing = ctx.sopCatalogCard(wf('own'), new Map(), [
  {workflowId:'own',status:'running',failing:true},
  {workflowId:'own',status:'running'}
]);
assert.match(withFailing, /<span><b>1<\/b>执行中<\/span>/);
assert.match(withFailing, /data-sop-failing="own"[^>]*><b>1<\/b>有节点失败/);
assert.match(withFailing, /sop-badge tone-error[^"]*"[^>]*>.*有节点失败/);
assert.strictEqual(ctx.metricHealth({ totalRuns: 2 }, 1, 0, 1).key, 'failing');
assert.strictEqual(ctx.metricHealth({ totalRuns: 2 }, 1, 1, 1).key, 'failing', 'a failure is not hidden by a sibling wait');
assert.strictEqual(ctx.metricHealth({ totalRuns: 2 }, 0, 1, 0).key, 'waiting');
assert.ok(adopted.includes('平台版 v2') && adopted.includes('项目副本草稿'));
assert.strictEqual(tone({ totalRuns: 3, succeededRuns: 3 }), 'success');
assert.strictEqual(tone({ totalRuns: 3, failedRuns: 1, succeededRuns: 2, lastRunStatus: 'failed' }), 'error');
assert.strictEqual(tone({ totalRuns: 2, cancelledRuns: 2 }), 'error');
assert.strictEqual(tone({}), 'neutral');
assert.ok(ctx.sopStatusBadge({ status: 'published' }).includes('tone-success'));
assert.ok(ctx.sopStatusBadge({ status: 'draft' }).includes('tone-neutral') && ctx.sopStatusBadge({ status: 'draft' }).includes('data-icon="edit"'));
assert.ok(ctx.sopStatusBadge({ status: 'archived' }).includes('tone-neutral'));

// ---------- Motion: enter once, FLIP on move, no replay on refresh ----------
class FakeCard {
  dataset: { sop: string };
  rect: { left: number; top: number; width: number; height: number };
  classes: Set<string>;
  styles: Record<string, string>;
  listeners: Record<string, (e: { target: FakeCard }) => void>;
  attributes: Record<string, string>;
  isConnected: boolean;
  classList: { add: (c: string) => void; remove: (c: string) => void; contains: (c: string) => boolean };
  style: Record<string, string>;
  constructor(key: string, x: number, y: number) {
    this.dataset = { sop: key };
    this.rect = { left: x, top: y, width: 300, height: 280 };
    this.classes = new Set(['sop-card']);
    this.styles = {};
    this.listeners = {};
    this.attributes = {};
    this.isConnected = true;
    const card = this;
    this.classList = {
      add: (c: string) => { card.classes.add(c); },
      remove: (c: string) => { card.classes.delete(c); },
      contains: (c: string) => card.classes.has(c),
    };
    this.style = new Proxy<Record<string, string>>({}, {
      get: (_t, k: string | symbol) => {
        const keyStr = String(k);
        if (keyStr === 'setProperty') return (n: string, v: string) => { card.styles[n] = v; };
        if (keyStr === 'getPropertyValue') return (n: string) => card.styles[n] || '';
        return card.styles[keyStr] || '';
      },
      set: (_t, k: string | symbol, v: string) => { card.styles[String(k)] = v; return true; },
    });
  }
  getBoundingClientRect() { return this.rect; }
  addEventListener(type: string, fn: (e: { target: FakeCard }) => void) { this.listeners[type] = fn; }
  removeEventListener(type: string) { delete this.listeners[type]; }
  setAttribute(k: string, v: string) { this.attributes[k] = v; }
  removeAttribute(k: string) { delete this.attributes[k]; }
  remove() { this.isConnected = false; }
  end() { this.listeners.animationend?.({ target: this }); }
}
interface RootHost {
  cards: FakeCard[];
  getClientRects: () => number[];
  getBoundingClientRect: () => { left: number; top: number };
  querySelectorAll: () => FakeCard[];
  appendChild: (c: FakeCard) => void;
}
const root: RootHost = {
  cards: [],
  getClientRects: () => [1],
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
  querySelectorAll() { return this.cards.filter((c) => !c.classes.has('is-leaving')); },
  appendChild(c: FakeCard) { this.cards.push(c); },
};
const motion = vm.runInContext('sopCatalogMotion', ctx) as {
  snapshot: (r: RootHost) => unknown;
  play: (r: RootHost, before: unknown, ctxKey: string) => void;
  reset: () => void;
};
const render = (keys: string[], ctxKey: string, positions: Array<[number, number]> = keys.map((_, i) => [i * 320, 0])): FakeCard[] => {
  const before = motion.snapshot(root);
  root.cards = keys.map((k, i) => new FakeCard(k, positions[i][0], positions[i][1]));
  motion.play(root, before, ctxKey);
  return root.cards;
};

let cards = render(['a', 'b', 'c'], 'project|all|recent');
assert.deepStrictEqual(cards.map((c) => c.classes.has('is-entering')), [true, true, true], 'first reveal enters');
assert.deepStrictEqual(cards.map((c) => c.styles['--card-index']), ['0', '1', '2'], 'entrance is staggered');
cards.forEach((c) => c.end());

cards = render(['a', 'b', 'c'], 'project|all|recent');
assert.ok(cards.every((c) => !c.classes.has('is-entering') && !c.styles.transform), 'a refresh in the same context does not replay');

cards = render(['a', 'b', 'c'], 'project|all|runs', [[320, 0], [0, 0], [640, 0]]);
assert.ok(cards.every((c) => !c.classes.has('is-entering')), 'kept cards do not re-enter on sort');
assert.strictEqual(cards[0].styles.transform, 'translate(-320px, 0px)', 'moved cards FLIP from their old slot');
assert.strictEqual(cards[1].styles.transform, 'translate(320px, 0px)');
assert.ok(!cards[2].styles.transform, 'unmoved cards stay put');
frames.splice(0).forEach((f) => f());
frames.splice(0).forEach((f) => f());
assert.ok(!cards[0].styles.transform && cards[0].styles.transition.includes('transform .58s'), 'FLIP plays back to place');

cards = render(['a', 'd'], 'project|blocked|runs', [[320, 0], [0, 0]]);
assert.ok(!cards[0].classes.has('is-entering') && cards[1].classes.has('is-entering'), 'only new keys enter');
const ghosts = root.cards.filter((c) => c.classes.has('is-leaving'));
assert.deepStrictEqual(ghosts.map((c) => c.dataset.sop), ['b', 'c'], 'removed cards fade out as ghosts');
assert.strictEqual(ghosts[0].attributes.inert, '', 'ghosts are inert');
assert.strictEqual(ghosts[0].styles.left, '0px');

ctx.clock += 100;
const midway = render(['a', 'd'], 'project|blocked|runs', [[320, 0], [0, 0]]);
assert.ok(midway[1].classes.has('is-entering'), 'a refresh mid-entrance keeps the entrance running');
assert.strictEqual(midway[1].styles.animationDelay, '-100ms', 'and resumes it instead of restarting');
midway.forEach((c) => c.end());

motion.reset();
cards = render(['a', 'd'], 'project|blocked|runs', [[320, 0], [0, 0]]);
assert.ok(cards.every((c) => c.classes.has('is-entering')), 're-entering the view replays the entrance');

// ---------- ⋯ menu closes when another card button is used ----------
class FakeEl {
  tag: string;
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  listeners: Record<string, Array<(e: unknown) => void>>;
  parent: FakeEl | null;
  classes: Set<string>;
  isConnected: boolean;
  hidden: boolean;
  innerHTML: string;
  style: Record<string, string>;
  classList: { add: (c: string) => void; remove: (c: string) => void; contains: (c: string) => boolean };
  constructor(tag: string, attrs: Record<string, string> = {}, parent: FakeEl | null = null) {
    this.tag = tag; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.parent = parent;
    this.classes = new Set(); this.isConnected = true; this.hidden = false; this.innerHTML = ''; this.style = {};
    Object.entries(attrs).forEach(([k, v]) => this.setAttribute(k, v));
    const el = this;
    this.classList = {
      add: (c: string) => { el.classes.add(c); },
      remove: (c: string) => { el.classes.delete(c); },
      contains: (c: string) => el.classes.has(c),
    };
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = String(v);
    if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = String(v);
    if (k === 'class') String(v).split(' ').forEach((c) => this.classes.add(c));
  }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  addEventListener(type: string, fn: (e: unknown) => void) { (this.listeners[type] ||= []).push(fn); }
  closest(sel: string): FakeEl | null {
    for (let el: FakeEl | null = this; el; el = el.parent) {
      if (sel === 'button' ? el.tag === 'button' : sel === '.sop-card' ? el.classes.has('sop-card') : sel === '[data-sop-menu]' ? 'sopMenu' in el.dataset : sel === '[data-sop-action]' ? 'sopAction' in el.dataset : false) return el;
    }
    return null;
  }
  contains(el: FakeEl | null) { for (let cur: FakeEl | null = el; cur; cur = cur.parent) if (cur === this) return true; return false; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 40, bottom: 40 }; }
  focus() { (ctx.document as { activeElement?: FakeEl }).activeElement = this; }
}
const docListeners: Record<string, Array<(e: unknown) => void>> = {};
const switched: string[] = [];
Object.assign(ctx, {
  document: {
    body: { appendChild() {} },
    createElement: (tag: string) => new FakeEl(tag),
    addEventListener: (type: string, fn: (e: unknown) => void) => { (docListeners[type] ||= []).push(fn); },
  },
  clone: <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T,
  renderWorkflowMeta() {}, renderCanvas() {}, renderProperties() {},
  switchView: (name: string) => { switched.push(name); },
  toast() {},
});
Object.assign(ctx.window, { innerWidth: 1280, innerHeight: 800, addEventListener() {} });
// Mirrors the browser: a click bubbles from the target through the catalog root, then to document.
const catalog = new FakeEl('div');
const click = (target: FakeEl) => {
  let stopped = false;
  const e = { target, stopPropagation: () => { stopped = true; } };
  (catalog.listeners.click || []).forEach((fn) => fn(e));
  if (!stopped) (docListeners.click || []).forEach((fn) => fn(e));
};
ctx.bindSOPCatalogEvents(catalog);
const cardA = new FakeEl('article', { class: 'sop-card', 'data-sop': 'own' }, catalog);
const moreA = new FakeEl('button', { 'data-sop-menu': 'own' }, cardA);
const cardB = new FakeEl('article', { class: 'sop-card', 'data-sop': 'own-shared' }, catalog);
const openB = new FakeEl('button', { 'data-open-sop': 'own-shared' }, cardB);
const menuOpen = () => !(vm.runInContext('sopMenuPopover', ctx) as { hidden: boolean }).hidden;

click(moreA);
assert.ok(menuOpen() && moreA.attrs['aria-expanded'] === 'true', '⋯ opens the menu');
click(openB);
assert.ok(!menuOpen(), 'opening another card closes the menu');
assert.strictEqual(moreA.attrs['aria-expanded'], 'false');
assert.deepStrictEqual(switched, ['flow']);

click(moreA);
click(cardB);
assert.ok(!menuOpen(), 'clicking another card body closes the menu');

click(moreA);
ctx.hideSOPCardMenu();
assert.ok(!menuOpen());

console.log('sop catalog ok');
