'use strict';
import assert = require('node:assert/strict');
import fs = require('node:fs');
import path = require('node:path');
import vm = require('node:vm');

// ---------- 极简 DOM ----------
class FakeClassList {
  el: FakeNode;
  set: Set<string>;
  constructor(el: FakeNode) { this.el = el; this.set = new Set(); }
  add(...c: string[]) { c.forEach((x) => this.set.add(x)); }
  remove(...c: string[]) { c.forEach((x) => this.set.delete(x)); }
  contains(c: string) { return this.set.has(c); }
  toggle(c: string, on?: boolean) { if (on === undefined) on = !this.set.has(c); on ? this.set.add(c) : this.set.delete(c); return on; }
}
function camel(name: string): string { return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()); }
function matches(el: FakeElement, sel: string): boolean {
  return sel.split(',').some((part) => {
    part = part.trim();
    const re = /(#[\w-]+)|(\.[\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|^([a-z]+)/g;
    let m: RegExpExecArray | null, ok = true, any = false;
    while ((m = re.exec(part))) {
      any = true;
      if (m[1]) ok = ok && el.id === m[1].slice(1);
      else if (m[2]) ok = ok && el.classList.contains(m[2].slice(1));
      else if (m[3]) {
        const key = camel(m[3].replace(/^data-/, ''));
        const val = m[3].startsWith('data-') ? el.dataset[key] : el.attrs[m[3]];
        ok = ok && val !== undefined && (m[4] === undefined || String(val) === m[4]);
      } else if (m[5]) ok = ok && el.tagName === m[5].toUpperCase();
    }
    return any && ok;
  });
}
class FakeNode {
  ownerDocument: FakeDocument;
  parentNode: FakeNode | null;
  children: FakeNode[];
  onerror?: () => void;
  constructor(doc: FakeDocument) { this.ownerDocument = doc; this.parentNode = null; this.children = []; }
  get isConnected(): boolean { let n: FakeNode = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.root; }
  remove() { if (this.parentNode) { const list = this.parentNode.children; list.splice(list.indexOf(this), 1); this.parentNode = null; } }
  before(node: FakeNode) { node.remove(); const list = this.parentNode!.children; list.splice(list.indexOf(this), 0, node); node.parentNode = this.parentNode; }
  replaceWith(node: FakeNode) { this.before(node); this.remove(); }
  appendChild<T extends FakeNode>(node: T): T { node.remove(); this.children.push(node); node.parentNode = this; return node; }
}
class FakeComment extends FakeNode {}
class FakeElement extends FakeNode {
  tagName: string;
  dataset: Record<string, string>;
  attrs: Record<string, string>;
  style: Record<string, string>;
  id: string;
  classList: FakeClassList;
  _text: string;
  clientWidth: number;
  hidden: boolean;
  listeners: Record<string, Array<(e?: unknown) => void>>;
  src?: string;
  constructor(doc: FakeDocument, tag?: string) {
    super(doc);
    this.tagName = String(tag || 'div').toUpperCase();
    this.dataset = {}; this.attrs = {}; this.style = {}; this.id = '';
    this.classList = new FakeClassList(this);
    this._text = ''; this.clientWidth = 400; this.hidden = false; this.listeners = {};
  }
  set innerHTML(v: string) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this._text = String(v); }
  get innerHTML() { return this._text; }
  set textContent(v: string) { this._text = String(v); }
  get textContent() { return this._text; }
  get elementChildren(): FakeElement[] { return this.children.filter((c): c is FakeElement => c instanceof FakeElement); }
  setAttribute(k: string, v: string) { this.attrs[k] = String(v); }
  getAttribute(k: string) { return this.attrs[k]; }
  addEventListener(type: string, fn: (e?: unknown) => void) { (this.listeners[type] ||= []).push(fn); }
  insertAdjacentHTML(_pos: string, html: string) { this._text += html; }
  focus() {}
  scrollIntoView() {}
  contains(node: FakeNode | null) { for (let n: FakeNode | null = node; n; n = n.parentNode) if (n === this) return true; return false; }
  closest(sel: string): FakeElement | null { for (let n: FakeNode | null = this; n instanceof FakeElement; n = n.parentNode) if (matches(n, sel)) return n; return null; }
  querySelectorAll(sel: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (n: FakeElement) => n.elementChildren.forEach((c) => { if (matches(c, sel)) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  querySelector(sel: string) { return this.querySelectorAll(sel)[0] || null; }
}
interface FakeDocument {
  root: FakeElement;
  documentElement: FakeElement;
  head: FakeElement;
  body: FakeElement;
  listeners: Record<string, Array<(e?: unknown) => void>>;
  createElement: (tag: string) => FakeElement;
  createComment: () => FakeComment;
  getElementById: (id: string) => FakeElement | null;
  querySelector: (sel: string) => FakeElement | null;
  querySelectorAll: (sel: string) => FakeElement[];
  addEventListener: (type: string, fn: (e?: unknown) => void) => void;
}
function makeDocument(): FakeDocument {
  const doc = {} as FakeDocument;
  doc.root = new FakeElement(doc, 'html');
  doc.documentElement = doc.root;
  doc.documentElement.dataset.theme = 'dark';
  doc.head = doc.root.appendChild(new FakeElement(doc, 'head'));
  doc.body = doc.root.appendChild(new FakeElement(doc, 'body'));
  doc.listeners = {};
  doc.createElement = (tag: string) => new FakeElement(doc, tag);
  doc.createComment = () => new FakeComment(doc);
  doc.getElementById = (id: string) => doc.root.querySelectorAll('#' + id)[0] || null;
  doc.querySelector = (sel: string) => doc.root.querySelector(sel);
  doc.querySelectorAll = (sel: string) => doc.root.querySelectorAll(sel);
  doc.addEventListener = (type: string, fn: (e?: unknown) => void) => { (doc.listeners[type] ||= []).push(fn); };
  return doc;
}
function el(doc: FakeDocument, tag: string, opts?: { data?: Record<string, string>; id?: string; cls?: string[]; text?: string }): FakeElement {
  const node = doc.createElement(tag);
  Object.assign(node.dataset, opts?.data || {});
  if (opts?.id) node.id = opts.id;
  (opts?.cls || []).forEach((c) => node.classList.add(c));
  if (opts?.text != null) node.textContent = opts.text;
  return node;
}

// ---------- 假 echarts / 观察者 ----------
interface ChartInstance {
  node: FakeElement;
  options: Array<{ o: unknown; notMerge?: boolean }>;
  disposed: boolean;
  setOption: (o: unknown, notMerge?: boolean) => void;
  on: (name: string, fn: (p: unknown) => void) => void;
  emit: (name: string, p: unknown) => void;
  getZr: () => { on: (n: string, fn: (e: { offsetX: number; offsetY: number }) => void) => void };
  zrClick: (x: number) => void;
  containPixel: () => boolean;
  convertFromPixel: (_g: unknown, p: [number, number]) => [number];
  dispatchAction: (a: unknown) => void;
  resize: () => void;
  clear: () => void;
  dispose: () => void;
  isDisposed: () => boolean;
}
function makeEcharts() {
  const stats = { init: 0, dispose: 0, setOption: 0, clear: 0, actions: [] as unknown[] };
  const live = new Set<ChartInstance>();
  return {
    stats, live,
    init(node: FakeElement, _theme: unknown, opts: { renderer: string }) {
      stats.init++;
      assert.equal(opts.renderer, 'svg');
      const handlers: Record<string, Array<(p: unknown) => void>> = {}, zr: Record<string, (e: { offsetX: number; offsetY: number }) => void> = {};
      const chart: ChartInstance = {
        node, options: [], disposed: false,
        setOption(o: unknown, notMerge?: boolean) { stats.setOption++; this.options.push({ o, notMerge }); },
        on(name: string, fn: (p: unknown) => void) { (handlers[name] ||= []).push(fn); },
        emit(name: string, p: unknown) { (handlers[name] || []).forEach((fn) => fn(p)); },
        getZr() { return { on: (n: string, fn: (e: { offsetX: number; offsetY: number }) => void) => { zr[n] = fn; } }; },
        zrClick(x: number) { zr.click && zr.click({ offsetX: x, offsetY: 1 }); },
        containPixel() { return true; },
        convertFromPixel(_g: unknown, p: [number, number]) { return [p[0]]; },
        dispatchAction(a: unknown) { stats.actions.push(a); },
        resize() {}, clear() { stats.clear++; },
        dispose() { stats.dispose++; this.disposed = true; live.delete(this); },
        isDisposed() { return this.disposed; },
      };
      live.add(chart);
      return chart;
    },
  };
}
function makeIO() {
  const observed = new Set<FakeNode>();
  class IO {
    cb: (entries: Array<{ target: FakeNode; isIntersecting: boolean }>) => void;
    static instances: IO[] = [];
    static observed = observed;
    constructor(cb: (entries: Array<{ target: FakeNode; isIntersecting: boolean }>) => void) { this.cb = cb; IO.instances.push(this); }
    observe(t: FakeNode) { observed.add(t); }
    unobserve(t: FakeNode) { observed.delete(t); }
    disconnect() { observed.clear(); }
    fire(targets: FakeNode[]) { this.cb(targets.map((target) => ({ target, isIntersecting: true }))); }
  }
  return IO;
}

interface TrendPoint {
  date: string;
  label?: string;
  tokens?: number;
  costUsd?: number;
  costCny?: number;
  runs?: number;
  issues?: number;
  succeeded?: number;
  failed?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}
interface EChartsSeries {
  name?: string;
  type?: string;
  stack?: string;
  connectNulls?: boolean;
  lineStyle?: { type?: string };
  itemStyle?: { color?: string };
  areaStyle?: unknown;
  data: Array<number | null | { name?: string; value: number | number[]; itemStyle?: { color?: string } }>;
  markPoint?: { data: Array<{ coord: [number, number] }> };
  label: { show?: boolean; formatter: (p: { dataIndex: number; value?: number }) => string };
}
interface ChartOption {
  series: EChartsSeries[];
  aria: { enabled: boolean };
  animation?: boolean;
  animationDuration?: number;
  title?: { text: string; subtext: string };
  legend: { data: string[] };
  yAxis: { min?: number; max?: number; interval?: number; minInterval?: number; axisLabel: { formatter: (v: number) => string } };
  tooltip: { formatter: (p: unknown) => string };
}
interface DetailTable { title: string; headers: string[]; pageKey?: string; rows: Array<{ cells: unknown[] }> }
interface DetailGroup { items: Array<{ key: string; tables?: DetailTable[] }> }
interface ObsChartsCtx extends vm.Context {
  document: FakeDocument;
  __frames: Array<(t: number) => void>;
  __now?: number;
  __IO: ReturnType<typeof makeIO>;
  state: {
    obsTab: string;
    obsTrendGrain?: string;
    obsScope?: string;
    analytics: Record<string, unknown>;
    data: { users: unknown[]; runs: unknown[]; issues: unknown[] };
  };
  relativeTime?: () => string;
  runStatus?: (s: string) => string;
  obsTrendOption: (pts: TrendPoint[], mode: string, active: string, prev: Array<TrendPoint | null> | null, opts: Record<string, unknown>) => ChartOption;
  obsTrendModeValue: (p: TrendPoint, mode: string) => number;
  obsTrendPrevPoints: (all: TrendPoint[], slice: TrendPoint[], grain: string) => TrendPoint[] | null;
  obsBreakdownOption: (rows: unknown[], mode: string, opts: Record<string, unknown>) => ChartOption;
  obsBreakdownTotal: (rows: unknown[], mode: string) => number;
  obsHeatOption: (cells: unknown[], mode: string, opts: Record<string, unknown>) => ChartOption;
  obsHeatPeak: (cells: unknown[], mode: string) => { hour: number };
  obsFunnelOption: (stages: unknown[], opts: Record<string, unknown>) => ChartOption;
  obsOwnersOption: (owners: unknown[], opts: Record<string, unknown>) => ChartOption;
  obsPhaseStackOption: (phase: unknown[], opts: Record<string, unknown>) => ChartOption;
  obsPhaseSums: (phase: unknown[]) => Array<number | null>;
  obsDurationAxis: (v: number) => { interval?: number; max?: number };
  obsMetricTrendOption: (trend: unknown[], cfg: Record<string, unknown>, opts: Record<string, unknown>) => ChartOption;
  obsSliceDonutOption: (slices: unknown[], opts: Record<string, unknown>) => ChartOption;
  obsBreakdownPalette: (theme: unknown) => string[];
  obsDisposeCharts: (host?: FakeElement) => void;
  obsChartSlot: (key: string, spec: Record<string, unknown>, height: number) => void;
  obsMountCharts: (host: FakeElement) => void;
  obsChartCount: () => number;
  obsReplayChart: (key: string) => boolean;
  obsChartEntry: (key: string) => { chart: ChartInstance } | null;
  obsTrendChart: (pts: unknown[], mode: string) => string;
  obsEnsureECharts: () => Promise<unknown>;
  obsCountUp: (node: FakeElement) => void;
  obsExpand: (card: FakeElement) => void;
  obsRow: (cells: unknown[]) => unknown;
  obsCsvContent: (sheets: Array<{ headers: string[]; rows: unknown[] }>) => string;
  obsCsvFileName: (name: string) => string;
  obsScopedView: () => unknown;
  obsUsageDetailGroups: (view: unknown) => DetailGroup[];
  obsDeliveryTableDef: (all?: boolean) => { tables: DetailTable[] };
  obsInsights: (view: unknown, tab: string) => string;
}

const escMap: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function makeContext({ echarts, reduced }: { echarts?: ReturnType<typeof makeEcharts>; reduced?: boolean } = {}): ObsChartsCtx {
  const document = makeDocument();
  const IO = makeIO();
  const frames: Array<(t: number) => void> = [];
  const ctx: ObsChartsCtx = {
    console, document, Map, Set, WeakMap, Promise, Math, Date, Number, String, Object, Array, JSON, Intl, URLSearchParams,
    setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout() {},
    requestAnimationFrame: (fn: (t: number) => void) => { frames.push(fn); return frames.length; },
    performance: { now: () => ctx.__now || 0 },
    matchMedia: () => ({ matches: !!reduced }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    IntersectionObserver: IO,
    ResizeObserver: class { observe() {} unobserve() {} },
    MutationObserver: class { observe() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    state: { obsTab: 'overview', analytics: { summary: {}, trend: [] }, data: { users: [], runs: [], issues: [] } },
    escapeHTML: (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => escMap[c] || c),
    safeURL: (v: unknown) => String(v || ''),
    formatTokens: (v: unknown) => String(Math.round(Number(v) || 0)),
    percent: (v: unknown) => (Number(v) || 0).toFixed(1) + '%',
    duration: (v: unknown) => `${Math.round((Number(v) || 0) / 1000)}s`,
    projectQuery: () => '', currentProject: () => ({ id: 'p', name: 'P' }),
    toast() {}, userById() { return null; }, userDisplay: (u: { id?: unknown } | null) => String(u?.id || ''),
    paginateList: (_key: string, items: unknown[]) => ({ items, total: items.length, size: 20, page: 1, pages: 1, start: 0, end: items.length }),
    pagerHTML: () => '', bindPager() {}, resetListPage() {}, resetListPages() {}, listPageSize: () => 20,
    // i18n.js loads before the app and defines lfT; Chinese mode returns the Chinese copy.
    lfT: (zh: string) => zh,
    __frames: frames,
    __IO: IO,
    obsTrendOption: () => ({} as ChartOption),
    obsTrendModeValue: () => 0,
    obsTrendPrevPoints: () => null,
    obsBreakdownOption: () => ({} as ChartOption),
    obsBreakdownTotal: () => 0,
    obsHeatOption: () => ({} as ChartOption),
    obsHeatPeak: () => ({ hour: 0 }),
    obsFunnelOption: () => ({} as ChartOption),
    obsOwnersOption: () => ({} as ChartOption),
    obsPhaseStackOption: () => ({} as ChartOption),
    obsPhaseSums: () => [],
    obsDurationAxis: () => ({}),
    obsMetricTrendOption: () => ({} as ChartOption),
    obsSliceDonutOption: () => ({} as ChartOption),
    obsBreakdownPalette: () => [],
    obsDisposeCharts() {},
    obsChartSlot() {},
    obsMountCharts() {},
    obsChartCount: () => 0,
    obsReplayChart: () => false,
    obsChartEntry: () => null,
    obsTrendChart: () => '',
    obsEnsureECharts: async () => null,
    obsCountUp() {},
    obsExpand() {},
    obsRow: (cells: unknown[]) => cells,
    obsCsvContent: () => '',
    obsCsvFileName: () => '',
    obsScopedView: () => ({}),
    obsUsageDetailGroups: () => [],
    obsDeliveryTableDef: () => ({ tables: [] }),
    obsInsights: () => '',
  };
  ctx.window = ctx;
  if (echarts) ctx.echarts = echarts;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('app/obs-charts.js', 'utf8'), ctx, { filename: path.resolve('app/obs-charts.js') });
  vm.runInContext(fs.readFileSync('app/observability.js', 'utf8'), ctx, { filename: path.resolve('app/observability.js') });
  return ctx;
}
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v));
function same(a: unknown, b: unknown, msg?: string): void { assert.deepEqual(plain(a), plain(b), msg); }
async function flush(): Promise<void> { for (let i = 0; i < 5; i++) await Promise.resolve(); }
function fireVisible(ctx: ObsChartsCtx): void {
  const io = ctx.__IO.instances[0];
  if (io) io.fire([...ctx.__IO.observed]);
}

// ---------- option 纯函数 ----------
(() => {
  const ctx = makeContext();
  const theme = vm.runInContext('OBS_THEME_PRESETS.dark', ctx);
  const points = [
    { date: '2026-08', tokens: 100, costUsd: 1, costCny: 7, runs: 2, issues: 1, succeeded: 2, failed: 0, inputTokens: 60, outputTokens: 20, cacheReadTokens: 15, cacheWriteTokens: 5 },
    { date: '2026-09', tokens: 300, costUsd: 3, costCny: 21, runs: 5, issues: 2, succeeded: 3, failed: 1, inputTokens: 200, outputTokens: 60, cacheReadTokens: 30, cacheWriteTokens: 10 },
    { date: '2026-10', tokens: 200, costUsd: 2, costCny: 14, runs: 4, issues: 2, succeeded: 4, failed: 0, inputTokens: 100, outputTokens: 60, cacheReadTokens: 30, cacheWriteTokens: 10 },
  ];
  const opts = { theme, reduced: false, fmtTokens: (v: unknown) => String(v) };
  const prev: Array<TrendPoint | null> = [null, { date: '2026-05', tokens: 40, costUsd: 0.4, costCny: 2.8, runs: 1, issues: 1, succeeded: 1, failed: 1 }, { date: '2026-06', tokens: 0, costUsd: 0, costCny: 0, runs: 0, issues: 0, succeeded: 0, failed: 0 }];
  for (const mode of ['tokens', 'cost', 'runs', 'issues', 'rate']) {
    const o = ctx.obsTrendOption(points, mode, '2026-09', prev, opts);
    assert.equal(o.series.length, 2, mode);
    assert.equal(o.series[0].name, '上一周期');
    assert.equal(o.series[0].lineStyle!.type, 'dashed', 'previous period is dashed');
    same(o.series[0].data, prev.map((p) => p ? ctx.obsTrendModeValue(p, mode) : null), 'dashed line comes from prev');
    assert.equal(o.series[1].data.length, points.length);
    assert.ok(o.series[1].markPoint, 'selected point marked');
    assert.equal(o.series[1].markPoint!.data[0].coord[0], 1);
    assert.equal(o.aria.enabled, true);
    const bare = ctx.obsTrendOption(points, mode, '2026-09', null, opts);
    assert.equal(bare.series.length, 1, 'no prev → no dashed line');
    assert.equal(bare.series[0].name, '本期');
  }
  assert.equal(ctx.obsTrendOption(points, 'tokens', '', [null, null, null], opts).series.length, 1, 'all-null prev → no dashed line');
  const prevTip = ctx.obsTrendOption(points, 'tokens', '', prev, { ...opts, label: (p: TrendPoint) => p.date }).tooltip.formatter([{ dataIndex: 1 }]);
  assert.ok(prevTip.includes('上一周期 2026-05') && prevTip.includes('>40<'), 'tooltip shows previous-period value');
  assert.ok(!ctx.obsTrendOption(points, 'tokens', '', prev, opts).tooltip.formatter([{ dataIndex: 0 }]).includes('上一周期'));
  same(ctx.obsTrendOption(points, 'tokens', '', null, opts).series[0].data, [100, 300, 200]);
  same(ctx.obsTrendOption(points, 'rate', '', null, opts).series[0].data, [100, 75, 100]);
  const costs = ctx.obsTrendOption(points, 'cost', '', prev, opts);
  same(costs.series[0].data, [null, 2.8, 0], 'previous costs use CNY');
  same(costs.series[1].data, [7, 21, 14], 'current costs use CNY, not legacy USD equivalents');
  assert.equal(costs.yAxis.axisLabel.formatter(21), '¥21.00');
  assert.match(costs.tooltip.formatter([{ dataIndex: 1 }]), /¥21\.00/);

  // 上一周期按日期回退窗口跨度对齐；trend 稀疏时区间内缺失记 0，早于首个周期记 null
  ctx.state.obsTrendGrain = 'day';
  const days = ['2026-10-01', '2026-10-02', '2026-10-04', '2026-10-05', '2026-10-06'].map((date, i) => ({ date, tokens: (i + 1) * 10, runs: 1 }));
  const dayPrev = ctx.obsTrendPrevPoints(days, days.slice(3), 'day')!;
  same(dayPrev.map((p) => p && p.date), ['2026-10-03', '2026-10-04']);
  same(dayPrev.map((p) => p.tokens), [0, 30]);
  same(ctx.obsTrendPrevPoints(days, days.slice(1), 'day')!.map((p) => p && p.date), [null, null, null, '2026-10-01'], 'span=5 days');
  assert.equal(ctx.obsTrendPrevPoints(days, days, 'day'), null, 'nothing before first period');
  const weeks = ['2026-W40', '2026-W41', '2026-W42', '2026-W43'].map((date, i) => ({ date, tokens: i + 1 }));
  same(ctx.obsTrendPrevPoints(weeks, weeks.slice(2), 'week')!.map((p) => p.date), ['2026-W40', '2026-W41']);
  assert.equal(ctx.obsTrendPrevPoints(points, points, 'month'), null, 'month window covers whole trend');
  assert.equal(ctx.obsTrendPrevPoints(points, points, 'all'), null);
  const yearEdge = [{ date: '2025-12-30', tokens: 5 }, { date: '2025-12-31', tokens: 6 }, { date: '2026-01-01', tokens: 7 }, { date: '2026-01-02', tokens: 8 }];
  same(ctx.obsTrendPrevPoints(yearEdge, yearEdge.slice(2), 'day')!.map((p) => p.tokens), [5, 6], 'crosses year boundary');
  const comp = ctx.obsTrendOption(points, 'comp', '', null, opts);
  assert.equal(comp.series.length, 4);
  assert.ok(comp.series.every((s) => s.stack === 'tokens'));
  same(comp.series.map((s) => s.data[1]), [200, 60, 30, 10]);
  const tip = ctx.obsTrendOption([{ date: 'x', label: '<script>alert(1)</script>', tokens: 1 }], 'tokens', '', null, { theme, label: (p: TrendPoint) => p.label || '' }).tooltip.formatter([{ dataIndex: 0 }]);
  assert.ok(!tip.includes('<script>'), 'tooltip escapes labels');
  assert.ok(tip.includes('&lt;script&gt;'));

  const reduced = ctx.obsTrendOption(points, 'tokens', '', null, { theme, reduced: true });
  assert.equal(reduced.animation, false);
  assert.equal(reduced.animationDuration, 0);
  assert.equal(ctx.obsTrendOption(points, 'tokens', '', null, opts).animation, true);

  const rows = [{ name: 'a', tokens: 70, costUsd: 0, costCny: 0 }, { name: '<b>', tokens: 30, costUsd: 2, costCny: 14 }];
  const pie = ctx.obsBreakdownOption(rows, 'tokens', opts);
  assert.equal((pie.series[0].data as Array<{ value: number }>).reduce((n, d) => n + d.value, 0), ctx.obsBreakdownTotal(rows, 'tokens'));
  assert.equal((pie.series[0].data[0] as { value: number }).value !== undefined ? (ctx.obsBreakdownOption(rows, 'cost', opts).series[0].data[0] as { value: number }).value : -1, 0, 'unknown cost stays 0');
  assert.equal((ctx.obsBreakdownOption(rows, 'cost', opts).series[0].data[1] as { value: number }).value, 14, 'pie uses CNY amounts');
  assert.ok(!pie.tooltip.formatter({ name: '<b>', value: 30 }).includes('<b><'), 'pie tooltip escapes');
  assert.equal(ctx.obsBreakdownOption(rows, 'tokens', { theme, reduced: true }).animation, false);

  const cells = [{ weekday: 0, hour: 9, runs: 2, tokens: 50 }, { weekday: 6, hour: 23, runs: 1, tokens: 10 }, { weekday: 9, hour: 1, runs: 5, tokens: 5 }];
  const heat = ctx.obsHeatOption(cells, 'tokens', opts);
  assert.equal(heat.series[0].data.length, 7 * 24);
  assert.equal((heat.series[0].data as Array<{ value: [number, number, number] }>).reduce((n, d) => n + d.value[2], 0), 60, 'invalid weekday dropped, total kept');
  assert.equal(ctx.obsHeatPeak(cells, 'runs').hour, 9);

  const stages = [{ name: 'A', value: 10 }, { name: 'B', value: 8 }, { name: 'C', value: 2 }, { name: 'D', value: 2 }];
  const funnel = ctx.obsFunnelOption(stages, opts);
  same((funnel.series[0].data as Array<{ value: number }>).map((stage) => stage.value), [10, 8, 2, 2]);
  const label = (index: number) => funnel.series[0].label.formatter({ dataIndex: index });
  assert.equal(label(0), '10');
  assert.match(label(1), /20%/);
  assert.match(label(2), /75% · 最大阶段降幅/);
  assert.equal(label(3), '2');
  const growing = ctx.obsFunnelOption([{ name: 'A', value: 2 }, { name: 'B', value: 4 }], opts);
  assert.equal(growing.series[0].label.formatter({ dataIndex: 1 }), '4');

  const owners = ctx.obsOwnersOption([{ name: 'u', delivered: 2, active: 1, undelivered: 3 }], opts);
  same(owners.series.map(s => s.data[0]), [2, 1, 3]);
})();

// ---------- 研发效能 option ----------
(() => {
  const ctx = makeContext();
  const theme = vm.runInContext('OBS_THEME_PRESETS.light', ctx);
  const fmtDuration = (v: number) => `${Math.round(v / 60000)}m`;
  const opts = { theme, fmtDuration };
  const phase = [
    { label: '10/28', clarification: null, development: null, testing: null, total: null, deliveries: 0 },
    { label: '10/29', clarification: 6 * 60000, development: 3 * 60000, testing: 4 * 60000, total: 10 * 60000, deliveries: 2, samples: { clarification: 1, development: 2, testing: 2 } },
    { label: '10/30', clarification: null, development: 5 * 60000, testing: 0, total: 5 * 60000, deliveries: 1 },
  ];
  const stack = ctx.obsPhaseStackOption(phase, opts);
  const bars = stack.series.filter((s) => s.name !== '合计');
  same(bars.map((s) => s.name), ['澄清', '研发', '测试']);
  same(bars.map((s) => s.itemStyle!.color), [theme.c1, theme.c2, theme.c3], 'phases use c1/c2/c3');
  assert.ok(stack.series.every((s) => s.stack === 'phase'));
  same(bars.map((s) => s.data[0]), [null, null, null], 'day without samples has no bar');
  same(bars.map((s) => s.data[1]), [360000, 180000, 240000]);
  same(bars.map((s) => s.data[2]), [0, 300000, 0], 'missing phase on a sampled day is 0 height');
  same(ctx.obsPhaseSums(phase), [null, 13 * 60000, 5 * 60000]);
  const top = stack.series.find((s) => s.name === '合计')!;
  assert.equal(top.label.show, true);
  assert.equal(top.label.formatter({ dataIndex: 1 }), '13m', 'bar top shows sum of phase averages');
  assert.equal(top.label.formatter({ dataIndex: 0 }), '');
  same(stack.legend.data, ['澄清', '研发', '测试'], 'legend toggles phases only');
  same([stack.yAxis.interval, stack.yAxis.max], [5 * 60000, 15 * 60000], 'duration axis snaps to whole minutes');
  same(ctx.obsDurationAxis(100 * 60000), { interval: 30 * 60000, max: 120 * 60000 });
  same(ctx.obsDurationAxis(0), {});
  const tip = stack.tooltip.formatter([{ dataIndex: 1 }]);
  assert.ok(tip.includes('三阶段均值之和') && tip.includes('>13m<'));
  assert.ok(tip.includes('已采集耗时（按条平均）') && tip.includes('>10m<'), 'collected total comes from point.total');
  assert.ok(tip.includes('完成项样本') && tip.includes('>2<') && tip.includes('6m (1)'));
  const partial = stack.tooltip.formatter([{ dataIndex: 2 }]);
  assert.ok(partial.includes('未采集'), 'missing phase is marked unrecorded');
  assert.ok(partial.includes('>0m<'), 'observed zero is not 待采集');
  assert.ok(stack.tooltip.formatter([{ dataIndex: 0 }]).includes('没有完成项样本'));
  const missingTimings=ctx.obsPhaseStackOption([{...phase[0],deliveries:1}],opts);
  assert.ok(missingTimings.tooltip.formatter([{dataIndex:0}]).includes('完成项未采集阶段耗时'));
  const year = Array.from({ length: 46 }, (_, i) => ({ label: String(i), development: 60000, deliveries: 1 }));
  assert.equal(ctx.obsPhaseStackOption(year, opts).series.find((s) => s.name === '合计')!.label.show, false, '>45 days hides bar-top labels');
  assert.equal(ctx.obsPhaseStackOption(year.slice(0, 45), opts).series.find((s) => s.name === '合计')!.label.show, true);
  assert.equal(ctx.obsPhaseStackOption(phase, { theme, reduced: true }).animation, false);

  interface DeliveryTrendRow { label: string; deliveries: number; firstPass: number }
  const trend: DeliveryTrendRow[] = [{ label: 'a', deliveries: 0, firstPass: 0 }, { label: 'b', deliveries: 2, firstPass: 50 }, { label: 'c', deliveries: 1, firstPass: 100 }];
  const bar = ctx.obsMetricTrendOption(trend, { name: '交付', kind: 'bar', integer: true, get: (p: DeliveryTrendRow) => p.deliveries, format: (v: unknown) => String(v) }, opts);
  assert.equal(bar.series[0].type, 'bar');
  same(bar.series[0].data, [0, 2, 1]);
  assert.equal(bar.yAxis.minInterval, 1);
  assert.equal(bar.series[0].label.formatter({ dataIndex: 0, value: 0 }), '', 'zero bars carry no label');
  const line = ctx.obsMetricTrendOption(trend, { name: '一次通过率', kind: 'line', percent: true, get: (p: DeliveryTrendRow) => p.deliveries ? p.firstPass : null, format: (v: unknown) => String(v) + '%', rows: (p: DeliveryTrendRow) => [['完成项', String(p.deliveries)]] }, opts);
  assert.equal(line.series[0].type, 'line');
  assert.ok(line.series[0].areaStyle, 'line has light area');
  same(line.series[0].data, [null, 50, 100]);
  assert.equal(line.yAxis.min, 0);
  assert.equal(line.yAxis.max, 100, 'percent axis is 0–100');
  assert.equal(line.series[0].connectNulls, false, 'days without completions break the line');
  const lineTip = line.tooltip.formatter([{ dataIndex: 0 }]);
  assert.ok(lineTip.includes('—') && lineTip.includes('完成项'));
  assert.equal(ctx.obsMetricTrendOption([], {}, opts).series[0].data.length, 0);

  const slices = [{ label: '一次通过', value: 2 }, { label: '返工后完成', value: 0 }, { label: '<进行中>', value: 1 }];
  const donut = ctx.obsSliceDonutOption(slices, { ...opts, center: { value: 3, unit: '需求' } });
  same((donut.series[0].data as Array<{ name: string; value: number }>).map((d) => [d.name, d.value]), [['一次通过', 2], ['<进行中>', 1]], 'zero slices are not drawn');
  assert.equal((donut.series[0].data[1] as { itemStyle: { color: string } }).itemStyle.color, ctx.obsBreakdownPalette(theme)[2], 'color follows the original slice index');
  assert.equal(donut.title!.text, '3');
  assert.equal(donut.title!.subtext, '需求');
  const donutTip = donut.tooltip.formatter({ name: '<进行中>', value: 1 });
  assert.ok(donutTip.includes('33.3%') && !donutTip.includes('<进行中>'), 'tooltip shows share and escapes names');
  assert.equal(ctx.obsSliceDonutOption([], opts).title, undefined);
})();

// ---------- 挂载 / 释放 / 泄漏 ----------
(async () => {
  const ec = makeEcharts();
  const ctx = makeContext({ echarts: ec });
  const doc = ctx.document;
  const host = doc.body.appendChild(el(doc, 'div', { id: 'obsBody' }));
  const render = (n: number) => {
    ctx.obsDisposeCharts(host);
    host.innerHTML = '';
    for (let i = 0; i < n; i++) {
      ctx.obsChartSlot('c' + i, { option: () => ({ series: [] }), on: { click: () => {} } }, 200);
      host.appendChild(el(doc, 'div', { data: { obsChart: 'c' + i } }));
    }
    ctx.obsMountCharts(host);
  };
  render(3);
  assert.equal(ec.stats.init, 0, 'charts wait until visible');
  fireVisible(ctx);
  await flush();
  assert.equal(ctx.obsChartCount(), 3);
  assert.equal(ec.stats.init, 3);
  ctx.obsMountCharts(host);
  fireVisible(ctx);
  await flush();
  assert.equal(ec.stats.init, 3, 'repeat mount does not re-init');
  ctx.obsDisposeCharts();
  assert.equal(ctx.obsChartCount(), 0);
  assert.equal(ec.live.size, 0);
  for (let i = 0; i < 50; i++) { render(3); fireVisible(ctx); await flush(); }
  assert.equal(ctx.obsChartCount(), 3, 'no leaked instances after 50 renders');
  assert.equal(ec.live.size, 3);
  assert.equal(ctx.__IO.observed.size, 0, 'no stale observers');
  assert.ok(ctx.obsReplayChart('c0'));
  assert.equal(ec.stats.clear, 1);
  assert.equal(ctx.obsReplayChart('missing'), false);

  // axisClick 走 zr 点击 → 下标
  let clicked = -1;
  ctx.obsDisposeCharts(host); host.innerHTML = '';
  ctx.obsChartSlot('axis', { option: () => ({}), axisClick: (idx: number) => { clicked = idx; } }, 200);
  host.appendChild(el(doc, 'div', { data: { obsChart: 'axis' } }));
  ctx.obsMountCharts(host); fireVisible(ctx); await flush();
  ctx.obsChartEntry('axis')!.chart.zrClick(2.2);
  assert.equal(clicked, 2);
  ctx.obsDisposeCharts();

  // 空数据不 init
  ctx.obsChartSlot('empty', { empty: true, option: () => ({}) }, 100);
  const emptyEl = host.appendChild(el(doc, 'div', { data: { obsChart: 'empty', empty: '1' } }));
  ctx.obsMountCharts(host); fireVisible(ctx); await flush();
  assert.equal(ctx.obsChartEntry('empty'), null);
  emptyEl.remove();
})().then(async () => {
  // ---------- 加载失败 → SVG 兜底 ----------
  const ctx = makeContext();
  const doc = ctx.document;
  const origCreate = doc.createElement;
  let inserted: FakeElement | null = null;
  doc.createElement = (tag: string) => { const n = origCreate(tag); if (tag === 'script') inserted = n; return n; };
  doc.head.appendChild = <T extends FakeNode>(n: T): T => { if (n instanceof FakeElement && n.tagName === 'SCRIPT') setImmediate(() => n.onerror && n.onerror()); return n; };
  const card = doc.body.appendChild(el(doc, 'section', { data: { obsCard: 'trend' } }));
  const head = card.appendChild(el(doc, 'header', { cls: ['obs-card-head'] }));
  head.appendChild(el(doc, 'div', { cls: ['obs-card-tools'] }));
  const points = [{ date: '2026-09', tokens: 10 }, { date: '2026-10', tokens: 20 }];
  ctx.state.analytics.trend = points;
  ctx.obsChartSlot('trend', { option: () => ({}), fallback: () => ctx.obsTrendChart(points, 'tokens') }, 200);
  const slot = card.appendChild(el(doc, 'div', { data: { obsChart: 'trend' } }));
  ctx.obsMountCharts(card); fireVisible(ctx);
  await new Promise((r) => setImmediate(r)); await flush();
  const insertedScript = inserted as FakeElement | null;
  assert.ok(insertedScript && insertedScript.src!.startsWith('/vendor/echarts/echarts.min.js?v=6.1.0'), 'loads same-origin echarts');
  assert.ok(slot.innerHTML.includes('obs-chart-line'), 'falls back to SVG trend');
  assert.ok(slot.classList.contains('is-fallback'));
  assert.ok(head.querySelector('.obs-card-tools')!.innerHTML.includes('简版图表'));
  assert.equal(ctx.obsChartCount(), 0);
  const firstScript = inserted;
  ctx.obsMountCharts(card);
  const retry = ctx.obsEnsureECharts();
  assert.notEqual(inserted, firstScript, 'next mount retries loading after a failure');
  await new Promise((r) => setImmediate(r));
  assert.equal(await retry, null);
}).then(() => {
  // ---------- 数字滚动 ----------
  const ctx = makeContext();
  const doc = ctx.document;
  const num = doc.body.appendChild(el(doc, 'b', { text: '1,234.5k' }));
  ctx.obsCountUp(num);
  assert.equal(num.textContent, '0.0k');
  ctx.__now = 350; ctx.__frames.shift()!(350);
  assert.notEqual(num.textContent, '1,234.5k');
  ctx.__now = 900; ctx.__frames.shift()!(900);
  assert.equal(num.textContent, '1,234.5k', 'ends on original text');
  const dur = doc.body.appendChild(el(doc, 'b', { text: '3m 12s' }));
  ctx.obsCountUp(dur);
  assert.equal(dur.textContent, '3m 12s', 'multi-number values are left alone');
  const rctx = makeContext({ reduced: true });
  const still = rctx.document.body.appendChild(el(rctx.document, 'b', { text: '42' }));
  rctx.obsCountUp(still);
  assert.equal(still.textContent, '42');
  assert.equal(rctx.__frames.length, 0, 'reduced motion skips animation');
}).then(() => {
  // ---------- 放大窗口 ----------
  const ctx = makeContext({ echarts: makeEcharts() });
  const doc = ctx.document;
  const view = doc.body.appendChild(el(doc, 'section', { id: 'observabilityView' }));
  const grid = view.appendChild(el(doc, 'div'));
  const before = grid.appendChild(el(doc, 'div'));
  const card = grid.appendChild(el(doc, 'section', { data: { obsCard: 'heat' } }));
  const btn = card.appendChild(el(doc, 'button', { data: { obsExpand: 'heat' } }));
  const after = grid.appendChild(el(doc, 'div'));
  const modal = view.appendChild(el(doc, 'div', { id: 'obsExpand' }));
  modal.hidden = true;
  const box = modal.appendChild(el(doc, 'div', { cls: ['obs-expand-box'] }));
  ctx.obsExpand(card);
  assert.equal(card.parentNode, box);
  assert.equal(modal.hidden, false);
  assert.ok(doc.body.classList.contains('obs-expand-open'));
  assert.ok(card.classList.contains('is-expanded'));
  assert.equal(btn.attrs['aria-label'], '关闭放大窗口');
  doc.listeners.keydown.forEach((fn) => fn({ key: 'Escape' }));
  assert.equal(card.parentNode, grid);
  assert.ok(grid.children.length === 3 && grid.children[0] === before && grid.children[1] === card && grid.children[2] === after, 'card returns to its slot');
  assert.equal(modal.hidden, true);
  assert.ok(!doc.body.classList.contains('obs-expand-open'));
  assert.ok(!card.classList.contains('is-expanded'));
  assert.equal(btn.attrs['aria-label'], '放大查看');
}).then(() => {
  // ---------- CSV ----------
  const ctx = makeContext();
  const csv = ctx.obsCsvContent([{ headers: ['名称', '值'], rows: [ctx.obsRow(['<b>=SUM(A1)</b>', '1,2']), ctx.obsRow(['a &amp; b', '"q"'])] }]);
  assert.ok(csv.startsWith('\ufeff'), 'BOM for Excel');
  assert.ok(csv.includes("'=SUM(A1)"), 'formula injection guarded');
  assert.ok(csv.includes('"1,2"'));
  assert.ok(csv.includes('a & b'));
  assert.ok(csv.includes('"""q"""'));
  assert.match(ctx.obsCsvFileName('LOOP 一览'), /^LOOP_一览-P-\d{4}-\d{2}-\d{2}\.csv$/);
}).then(() => {
  // ---------- 改版不丢统计：原表头全部仍在明细中 ----------
  const ctx = makeContext();
  ctx.state.obsScope = 'project';
  ctx.state.analytics = {
    summary: { totalRuns: 1, failedRuns: 1 }, trend: [{ date: '2026-10', runs: 1, tokens: 5 }],
    runTraces: [{ runId: 'r1', status: 'failed', tokens: 5, createdAt: '2026-10-01T00:00:00Z', errorMessage: 'boom' }],
    workflows: [{ key: 'w', name: 'W', runs: 1, tokens: 5, nodeCount: 2, nodeTypes: { agent: 2 } }], models: [{ key: 'm', runs: 1, tokens: 5 }],
    userUsage: [{ date: '2026-10-01', userId: 'u', runs: 1, tokens: 5 }], issueSources: [{ key: 'local', runs: 1 }], categories: [{ key: 'other', runs: 1 }],
    workflowVersions: [{ workflowId: 'w', version: 1, runs: 1 }], nodes: [{ key: 'n', runs: 1, nodeStatuses: { pending: 1 }, startedNodes: 0, averageExecutionDurationMs: 10 }], failures: [{ nodeId: 'n', code: 'boom', count: 1 }],
    deliveries: [{ issueId: 'i', source: 'tapd', delivered: true, mrState: 'merged' }], delivery: { issues: 1, delivered: 1 },
  };
  ctx.relativeTime = () => '';
  ctx.runStatus = (s: string) => s;
  const groups = ctx.obsUsageDetailGroups(ctx.obsScopedView());
  const tables = groups.flatMap((g) => g.items).flatMap((i) => i.tables || []);
  const has = (headers: string[]) => tables.some((t) => headers.every((h, i) => t.headers[i] === h));
  const legacy: Record<string, string[]> = {
    '关联与追溯': ['TAPD / 需求', 'workflow_task_id', 'Run / Trace', '状态', '耗时', 'Tokens', '成本', '工具', '人工', '错误位置'],
    '最近运行': ['需求 / 流程', '状态', '耗时', 'Tokens', '成本'],
    '趋势': ['月', '运行', '需求', '成功', '失败', 'Tokens', '输入 / 输出', '成本', '执行耗时'],
    'LOOP 一览': ['LOOP', '运行', '成功率', '返工率', '取消率', 'Tokens', '输入 / 输出', 'Token 占比', '成本', '成本占比', '均执行'],
    '各模型用量': ['模型', '调用', 'Tokens', '输入 / 输出', 'Token 占比', '成本', '成本占比', '成功率', '均执行'],
    '成员汇总': ['成员', '运行', '成功', '失败', 'Tokens', '输入 / 输出', '成本', '执行耗时'],
    '每人每日用量': ['日期', '成员', '运行', 'Tokens', '输入 / 输出', '成本', '执行耗时'],
    '需求类型分布': ['来源', '关联执行', 'LOOP 成功', '完成需求', 'Tokens', '成本', '平均执行'],
    '编排类型分布': ['统计标签', '执行', '成功', '完成需求', 'Tokens', '成本'],
    'LOOP 版本对比': ['LOOP', '版本', '运行', '成功率', '均执行耗时', 'Tokens', '成本', '提示'],
    'LOOP 编排画像': ['LOOP', '节点数', '节点类型构成', '统计标签', '使用频次'],
    '节点质量明细': ['节点', '节点状态', '已启动', '返工', '重试率', '均执行耗时', 'Tokens', '工具调用'],
    '失败原因': ['节点', '错误', '次数'],
    '慢节点': ['节点', '状态', '已启动', '均耗时', 'P95', '成功率', 'Tokens'],
  };
  for (const [name, headers] of Object.entries(legacy)) assert.ok(has(headers), `detail keeps ${name}`);
  const pendingNode = tables.find((t) => t.title === '节点质量明细')!.rows[0];
  assert.deepEqual(Array.from(pendingNode.cells.slice(1, 3)), ['未启动 1', '0']);
  assert.equal(tables.find((t) => t.title === '慢节点')!.rows[0].cells[5], '—');
  assert.equal(tables.find((t) => t.title === 'LOOP 版本对比')!.rows[0].cells[3], '—');
  const keys = groups.flatMap((g) => g.items).map((i) => i.key);
  for (const key of ['traces', 'recent', 'trend', 'sops', 'models', 'users', 'dist', 'nodes', 'fails', 'versions']) assert.ok(keys.includes(key), key);
  const delivery = ctx.obsDeliveryTableDef();
  assert.equal(delivery.tables[0].headers.length, 13);
  assert.equal(delivery.tables[0].pageKey, 'obs-deliveries');
  assert.equal(ctx.obsDeliveryTableDef(true).tables[0].pageKey, '', 'CSV exports all rows');
  const insights = ctx.obsInsights(ctx.obsScopedView(), 'usage');
  assert.ok(insights.includes('1 次失败'));
  ctx.state.analytics.failures = [{ nodeId: 'n', code: 'max tokens exceeded', count: 1 }];
  assert.ok(!ctx.obsInsights(ctx.obsScopedView(), 'usage').includes('配置凭据'), 'token-limit errors are not credential errors');
  ctx.state.analytics.failures = [{ nodeId: 'n', code: '401 Unauthorized: invalid api key', count: 1 }];
  assert.ok(ctx.obsInsights(ctx.obsScopedView(), 'usage').includes('配置凭据'));
  ctx.state.analytics.delivery = { issues: 2, delivered: 1, averageDurationMs: 7 * 60000, averageExecutionDurationMs: 21 * 60000 };
  const deliveryInsights = ctx.obsInsights(ctx.obsScopedView(), 'delivery');
  assert.ok(!deliveryInsights.includes('其中') && !deliveryInsights.includes('等待'), 'per-issue and per-run averages are not nested');
  assert.ok(deliveryInsights.includes('需求平均端到端'));
  ctx.state.analytics = { summary: {}, trend: [] };
  assert.equal(ctx.obsInsights(ctx.obsScopedView(), 'usage'), '', 'no data, no insights');
  console.log('obs charts ok');
}).catch((err: unknown) => { console.error(err); process.exit(1); });
