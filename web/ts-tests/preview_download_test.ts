import assert = require('node:assert/strict');
import fs = require('node:fs');
import path = require('node:path');
import vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, 'app/runs.js'), 'utf8');
function extract(name: string): string {
  const start = code.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const end = code.indexOf('\n}', start) + 2;
  return (code.slice(start - 6, start) === 'async ' ? 'async ' : '') + code.slice(start, end);
}

const previewBackendLogic = ['previewSiteLink', 'activePreviewSite', 'previewBackendState'].map(extract).join('\n');
const previewBindings = [previewBackendLogic, ...['bindPreviewPane', 'syncPreviewPickerTheme', 'bindDesignReference'].map(extract)].join('\n');

interface DownloadButton {
  disabled: boolean;
  querySelector: () => { textContent: string };
}
interface DownloadCtx extends vm.Context {
  fetch: (p: string) => Promise<{
    ok: boolean;
    status: number;
    headers: { get: () => string };
    json: () => Promise<{ error: string }>;
    blob: () => Promise<string>;
  }>;
  document: { createElement: () => { href?: string; download?: string; click: () => void; remove: () => void }; body: { appendChild: () => void } };
  URL: { createObjectURL: (blob: string) => string; revokeObjectURL: (url: string) => void };
  toast: (...args: string[]) => void;
  setTimeout: (cb: () => void) => void;
  downloadRunPreview: (id: string, btn: DownloadButton) => Promise<void>;
}

async function testDownload({status = 200, type = 'application/zip', message = ''} = {}): Promise<{ calls: Array<[string, ...string[]]>; notifications: string[][] }> {
  const calls: Array<[string, ...string[]]> = [], notifications: string[][] = [], timers: Array<() => void> = [];
  const caption = {textContent: '下载静态文件'};
  const button: DownloadButton = {disabled: false, querySelector: () => caption};
  const anchor: { href?: string; download?: string; click: () => void; remove: () => void } = {
    click() { calls.push(['click', String(this.href), String(this.download)]); },
    remove() { calls.push(['remove']); },
  };
  let release: () => void = () => {};
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const context: DownloadCtx = {
    fetch: async (p: string) => {
      calls.push(['fetch', p]);
      await waiting;
      return {
        ok: status === 200, status,
        headers: {get: () => type},
        json: async () => ({error: message}),
        blob: async () => 'zip-content'
      };
    },
    document: {createElement: () => anchor, body: {appendChild() {}}},
    URL: {
      createObjectURL(blob: string) { assert.equal(blob, 'zip-content'); return 'blob:download'; },
      revokeObjectURL(url: string) { calls.push(['revoke', url]); }
    },
    toast: (...args: string[]) => { notifications.push(args); },
    setTimeout: (callback: () => void) => { timers.push(callback); },
    downloadRunPreview: async () => {},
  };
  vm.createContext(context);
  vm.runInContext(extract('downloadRunPreview'), context);
  const task = context.downloadRunPreview('run?test', button);
  assert.equal(button.disabled, true);
  assert.equal(caption.textContent, '正在打包…');
  await context.downloadRunPreview('run?test', button);
  assert.equal(calls.length, 1, 'repeated click must not start another request');
  release();
  await task;
  assert.equal(button.disabled, false);
  assert.equal(caption.textContent, '下载静态文件');
  assert.deepEqual(calls[0], ['fetch', '/api/runs/run%3Ftest/preview/download']);
  timers.forEach((callback) => callback());
  return {calls, notifications};
}

interface SiteItem {
  id: string;
  name: string;
  dir?: string;
  href: string;
}
interface RunPreviewState {
  runId: string;
  info: {
    id?: string;
    status: string;
    fileCount?: number;
    expandedSize?: number;
    repositorySites?: boolean;
    siteBackends?: Record<string, string>;
  };
  session: { url: string; backendUrl?: string };
  sites?: SiteItem[];
  activeSiteHref?: string;
  activeSiteName?: string;
}
interface RunObj {
  id: string;
  nodes?: Record<string, { status: string; error?: string }>;
}
interface PreviewCtx extends vm.Context {
  state: { runPreview: RunPreviewState };
  runPreviewDeclared: () => boolean;
  escapeHTML: (value: unknown) => string;
  window: { location: { protocol: string } };
  document?: { documentElement: { dataset: { theme: string } } };
  URL?: typeof URL;
  lfT?: (zh: string) => string;
  afPrompt?: (options: { title: string; defaultValue: string }) => Promise<string>;
  api?: (route: string, options: { method: string; body: string }) => Promise<{ preview: { siteBackends: Record<string, string> } }>;
  renderPreviewPane?: () => void;
  toast?: () => void;
  previewPaneHTML: (run: RunObj) => string;
  bindPreviewPane: (run: RunObj, host: { querySelector: (sel: string) => unknown }) => void;
  previewBackendState: (pv: RunPreviewState) => { url: string; disabled?: boolean };
  editPreviewBackend: (run: RunObj) => Promise<void>;
}

(async () => {
  const context: PreviewCtx = {
    state: {runPreview: {runId: 'run-1', info: {status: 'ready', fileCount: 3}, session: {url: 'https://preview.test/'}}},
    runPreviewDeclared: () => true,
    escapeHTML: (value: unknown) => String(value),
    window: {location: {protocol: 'http:'}},
    previewPaneHTML: () => '',
    bindPreviewPane: () => {},
    previewBackendState: () => ({ url: '' }),
    editPreviewBackend: async () => {},
  };
  vm.createContext(context);
  vm.runInContext(previewBackendLogic + '\n' + extract('previewPaneHTML'), context);
  const run: RunObj = {id: 'run-1'};
  assert.match(context.previewPaneHTML(run), /data-preview-download/);
  assert.match(context.previewPaneHTML(run), /下载静态文件/);
  assert.doesNotMatch(context.previewPaneHTML(run), /data-preview-site-menu/);
  assert.match(context.previewPaneHTML(run), /aria-label="前端预览"/);
  assert.doesNotMatch(context.previewPaneHTML(run), /<iframe[^>]*title=/);
  context.state.runPreview.info.repositorySites = true;
  assert.match(context.previewPaneHTML(run), /data-preview-site-menu/);
  assert.match(context.previewPaneHTML(run), /data-preview-open aria-label="独立窗口"/);
  assert.match(context.previewPaneHTML(run), /data-icon="download"/);
  const sent: Array<[string, string, string]> = [];
  const siteFrame: {
    src: string;
    onload?: () => void;
    getAttribute: () => string;
    contentWindow: { postMessage: (msg: { type: string; theme: string }, origin: string) => void };
  } = {
    src: 'https://preview.test/',
    getAttribute: () => 'https://preview.test/',
    contentWindow: {postMessage: ({type, theme}: { type: string; theme: string }, origin: string) => sent.push([type, theme, origin])}
  };
  context.document = {documentElement: {dataset: {theme: 'dark'}}};
  context.URL = URL;
  vm.runInContext(previewBindings, context);
  const frameMap: Record<string, unknown> = { '[data-preview-frame]': siteFrame };
  context.bindPreviewPane(run, {querySelector: (selector: string) => frameMap[selector]});
  assert.equal(siteFrame.src, 'https://preview.test/');
  siteFrame.onload!();
  assert.deepEqual(sent, [['loopforge:preview-theme', 'dark', 'https://preview.test']]);
  context.document.documentElement.dataset.theme = 'light';
  siteFrame.onload!();
  assert.deepEqual(sent[1], ['loopforge:preview-theme', 'light', 'https://preview.test']);
  for (const status of ['pending', 'archiving', 'failed', 'expired', 'deleted']) {
    context.state.runPreview.info.status = status;
    assert.doesNotMatch(context.previewPaneHTML(run), /data-preview-download/, status);
  }
  context.state.runPreview.info = {status: 'pending'};
  run.nodes = {'af-preview-build': {status: 'failed', error: 'admin 缺少预览入口'}};
  assert.match(context.previewPaneHTML(run), /admin 缺少预览入口/);
  let result = await testDownload();
  assert.deepEqual(result.calls.slice(1), [
    ['click', 'blob:download', 'preview-run?test.zip'], ['remove'], ['revoke', 'blob:download']
  ]);
  assert.equal(result.notifications[0][1], 'ok');
  for (const status of [401, 404, 409, 410, 500]) {
    result = await testDownload({status, message: '下载不可用'});
    assert.equal(result.calls.length, 1, 'failed requests must not download an error body');
    assert.deepEqual(result.notifications, [['下载不可用', 'err']]);
  }
  result = await testDownload({type: 'text/html'});
  assert.equal(result.calls.length, 1, 'a redirected login page is not a ZIP');
  assert.equal(result.notifications[0][1], 'err');

  // Toolbar upgrades: file size display, configured backend chip, and unified dropdown site selector.
  const toolbarRun: RunObj = {id: 'run-1'};
  context.state.runPreview = {
    runId: 'run-1',
    info: {id: 'pv-1', status: 'ready', fileCount: 12, expandedSize: 131072, repositorySites: true},
    session: {url: 'https://preview.test/p/run-1/index.html', backendUrl: 'https://api.example.com'},
    sites: [
      {id: '1', name: 'Storefront', dir: 'apps/storefront', href: 'https://preview.test/p/run-1/_loopforge-sites/1/index.html'},
      {id: '2', name: 'Admin', dir: 'apps/admin', href: 'https://preview.test/p/run-1/_loopforge-sites/2/index.html'}
    ],
    activeSiteHref: 'https://preview.test/p/run-1/_loopforge-sites/2/index.html',
    activeSiteName: 'Admin'
  };
  const twoSiteHtml = context.previewPaneHTML(toolbarRun);
  assert.match(twoSiteHtml, /role="toolbar"/);
  assert.match(twoSiteHtml, /12 个文件 · 128 KB/);
  assert.match(twoSiteHtml, /run-preview-backend-btn is-configured/);
  assert.match(twoSiteHtml, /run-preview-site-select[^>]*data-preview-site-menu/);
  assert.match(twoSiteHtml, /<span class="run-preview-site-label" data-i18n-data>Admin<\/span>/);
  assert.doesNotMatch(twoSiteHtml, /data-preview-site-href/);

  context.state.runPreview.activeSiteHref = '';
  context.state.runPreview.activeSiteName = '';
  const defaultFirstHtml = context.previewPaneHTML(toolbarRun);
  assert.match(defaultFirstHtml, /<span class="run-preview-site-label" data-i18n-data>Storefront<\/span>/);

  const sites = context.state.runPreview.sites!;
  context.state.runPreview.sites = [];
  const loadingSitesHtml = context.previewPaneHTML(toolbarRun);
  assert.match(loadingSitesHtml, /run-preview-site-select is-loading/);
  assert.match(loadingSitesHtml, /<span class="run-preview-site-label">站点列表<\/span>/);
  assert.match(loadingSitesHtml, /data-preview-backend-edit[^>]* disabled/);

  const backendPreview = context.state.runPreview;
  backendPreview.sites = [...sites, {id: '3', name: 'Other', href: 'https://preview.test/p/run-1/_loopforge-sites/3/'}];
  backendPreview.info.siteBackends = {
    '_loopforge-sites/1': 'https://shop-api.example.com',
    '_loopforge-sites/2': ''
  };
  backendPreview.activeSiteHref = sites[0].href;
  assert.equal(context.previewBackendState(backendPreview).url, 'https://shop-api.example.com');
  backendPreview.activeSiteHref = sites[1].href;
  assert.equal(context.previewBackendState(backendPreview).url, '');
  backendPreview.activeSiteHref = 'https://preview.test/p/run-1/_loopforge-sites/3/';
  assert.equal(context.previewBackendState(backendPreview).url, 'https://api.example.com');
  backendPreview.activeSiteHref = 'https://preview.test/p/another/_loopforge-sites/1/';
  assert.equal(context.previewBackendState(backendPreview).disabled, true);

  backendPreview.activeSiteHref = sites[1].href;
  backendPreview.activeSiteName = 'Admin';
  context.lfT = (zh: string) => zh;
  context.afPrompt = async (options: { title: string; defaultValue: string }) => {
    assert.equal(options.title, '站点后端 · Admin');
    assert.equal(options.defaultValue, '');
    return 'https://admin-api.example.com';
  };
  let backendRequest: [string, string, unknown] | undefined;
  context.api = async (route: string, options: { method: string; body: string }) => {
    backendRequest = [route, options.method, JSON.parse(options.body)];
    return {preview:{siteBackends:{'_loopforge-sites/2':'https://admin-api.example.com'}}};
  };
  context.renderPreviewPane = () => {};
  context.toast = () => {};
  vm.runInContext(extract('editPreviewBackend'), context);
  await context.editPreviewBackend(toolbarRun);
  assert.deepEqual(backendRequest, ['/api/runs/run-1/preview/sites/2/backend','PUT',{backendUrl:'https://admin-api.example.com'}]);
  assert.equal(backendPreview.info.siteBackends['_loopforge-sites/1'], 'https://shop-api.example.com');
  assert.equal(context.previewBackendState(backendPreview).url, 'https://admin-api.example.com');
  assert.equal(backendPreview.activeSiteName, 'Admin');

  // Unified selector default-first selection, site selection sync, and cross-origin postMessage filtering.
  type MessageHandler = (e: { origin: string; source: unknown; data: unknown }) => void;
  const listeners = new Map<string, MessageHandler>();
  const opened: Array<[string, string, string]> = [];
  const docEl = {dataset: {theme: 'light', lang: 'en'}};
  const subBtnHandlers: Record<string, () => void> = {};
  const labelNode = {
    textContent: '站点列表',
    attrs: {} as Record<string, string>,
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    removeAttribute(k: string) { delete this.attrs[k]; }
  };
  const leadIconNode = {
    attrs: {'data-icon': 'layers'} as Record<string, string>,
    getAttribute(k: string) { return this.attrs[k] || ''; },
    setAttribute(k: string, v: string) { this.attrs[k] = v; }
  };
  const makeBtn = (attrs: Record<string, string> = {}) => {
    const classes = new Set<string>();
    const store: Record<string, string> = {...attrs};
    return {
      attributes: store,
      classList: {toggle: (cls: string, force?: boolean) => (force ? classes.add(cls) : classes.delete(cls)), add: (cls: string) => classes.add(cls), remove: (cls: string) => classes.delete(cls), has: (cls: string) => classes.has(cls)},
      getAttribute: (k: string) => store[k] || '',
      setAttribute: (k: string, v: string) => { store[k] = v; },
      removeAttribute: (k: string) => { delete store[k]; },
      querySelector: (sel: string) => (sel === '.run-preview-site-label' ? labelNode : sel === '.agent-icon[data-icon]' ? leadIconNode : null),
      addEventListener: (ev: string, fn: () => void) => { subBtnHandlers[store['data-test-id'] || ev] = fn; }
    };
  };
  const menuBtn = makeBtn({'data-test-id': 'menu'});
  const openBtn = makeBtn({'data-test-id': 'open'});
  const previewURL = 'https://preview.test/preview/0123456789abcdef0123456789abcdef/';
  const multiFrameAttrMap: Record<string, string> = {'data-run-id': 'run-1', 'data-session-url': previewURL, src: previewURL};
  const multiFrame = {
    src: previewURL,
    getAttribute: (k: string) => multiFrameAttrMap[k] || '',
    contentWindow: {postMessage: () => {}}
  };
  const activePaneSelMap: Record<string, unknown> = {
    '[data-preview-frame]': multiFrame,
    'iframe[data-preview-frame]': multiFrame,
    '[data-preview-site-menu]': menuBtn,
    '[data-preview-open]': openBtn
  };
  const activePane = {
    querySelector: (sel: string) => activePaneSelMap[sel] || null,
    querySelectorAll: () => []
  };
  interface MsgCtx extends vm.Context {
    state: { runPreview: RunPreviewState };
    document: { documentElement: typeof docEl; querySelector: (sel: string) => typeof activePane | null };
    window: {
      location: { href: string };
      addEventListener: (ev: string, fn: MessageHandler) => void;
      open: (u: string, t: string, f: string) => void;
    };
    URL: typeof URL;
    bindPreviewPane: (run: { id: string }, host: typeof activePane) => void;
  }
  const msgCtx: MsgCtx = {
    state: {runPreview: {runId: 'run-1', info: {status: 'ready', repositorySites: true}, session: {url: previewURL}, sites: [], activeSiteHref: '', activeSiteName: ''}},
    document: {documentElement: docEl, querySelector: (sel: string) => (sel === '#runDetail [data-run-pane="preview"]' ? activePane : null)},
    window: {
      location: {href: 'https://app.test/runs/run-1'},
      addEventListener: (ev: string, fn: MessageHandler) => { listeners.set(ev, fn); },
      open: (u: string, t: string, f: string) => { opened.push([u, t, f]); }
    },
    URL,
    bindPreviewPane: () => {},
  };
  vm.createContext(msgCtx);
  vm.runInContext(previewBindings, msgCtx);
  msgCtx.bindPreviewPane({id: 'run-1'}, activePane);
  const onMessage = listeners.get('message');
  assert.ok(onMessage);
  onMessage({
    origin: 'https://evil.test',
    source: multiFrame.contentWindow,
    data: {type: 'loopforge:preview-sites', sites: [{name: 'Evil', href: 'https://preview.test/p/run-1/a'}]}
  });
  assert.equal(msgCtx.state.runPreview.sites!.length, 0);
  onMessage({
    origin: 'https://preview.test',
    source: multiFrame.contentWindow,
    data: {
      type: 'loopforge:preview-sites',
      sites: [
        {name: 'Storefront', href: previewURL+'_loopforge-sites/1/', dir: 'apps/storefront'},
        {name: 'Admin', href: previewURL+'_loopforge-sites/2/', dir: 'apps/admin'},
        {name: 'Duplicate', href: previewURL+'_loopforge-sites/2/index.html', dir: 'apps/admin'},
        {name: 'Invalid prefix', href: 'preview/_loopforge-sites/3/', dir: 'bad'},
        {name: 'Escape', href: 'https://preview.test/other/index.html', dir: 'bad'},
        {name: 'XSS', href: 'javascript:alert(1)', dir: 'bad'}
      ]
    }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(msgCtx.state.runPreview.sites)), [
    {id: '1', name: 'Storefront', dir: 'apps/storefront', href: previewURL+'_loopforge-sites/1/'},
    {id: '2', name: 'Admin', dir: 'apps/admin', href: previewURL+'_loopforge-sites/2/'}
  ]);
  assert.equal(msgCtx.state.runPreview.activeSiteHref, previewURL+'_loopforge-sites/1/');
  assert.equal(msgCtx.state.runPreview.activeSiteName, 'Storefront');
  assert.equal(multiFrame.src, previewURL+'_loopforge-sites/1/');
  assert.equal(labelNode.textContent, 'Storefront');
  assert.equal(leadIconNode.getAttribute('data-icon'), 'globe');

  onMessage({
    origin: 'https://preview.test',
    source: multiFrame.contentWindow,
    data: {type: 'loopforge:preview-site-selected', href: previewURL+'_loopforge-sites/2/'}
  });
  assert.equal(msgCtx.state.runPreview.activeSiteHref, previewURL+'_loopforge-sites/2/');
  assert.equal(labelNode.textContent, 'Admin');
  subBtnHandlers['open']();
  assert.deepEqual(opened, [[previewURL+'_loopforge-sites/2/', '_blank', 'noopener']]);
})().catch((error: unknown) => { console.error(error); process.exit(1); });
