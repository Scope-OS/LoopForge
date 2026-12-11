import assert = require('node:assert/strict');
import path = require('node:path');
import { createDOM, type FakeElement, type FakeWindow } from './hui_fake_dom';

interface EvoSopItem {
  workflowId: string;
  workflowName: string;
  description?: string;
  currentVersion: string;
  enabled: boolean;
  preferences: string[];
  batchSize: number;
  model?: string;
  stage: string;
  pendingRuns: number;
  lastRunNote: string;
  latestMetrics: Record<string, unknown>;
  activeProposalId?: string;
}
interface EvoWindow extends FakeWindow {
  $: (s: string) => FakeElement | null;
  $$: (s: string) => FakeElement[];
  escapeHTML: (v: unknown) => string;
  state: { projectFilter: string };
  relativeTime: () => string;
  toast: () => void;
  kbBadge: (text: string, tone?: string) => string;
  lfT: (zh: string) => string;
  kbCaption: (text: string) => string;
  kbPanel: (head: string, body: string) => string;
  kbPanelTitle: (title: string, meta?: string) => string;
  kbText: (t: string, d?: string) => string;
  kbValue: (v: unknown) => string;
  kbRow: (l: string, r?: string) => string;
  kbDrawerIsOpen: () => boolean;
  kbDrawerClose: () => void;
  afConfirm: () => Promise<boolean>;
  afPrompt: () => Promise<string>;
  history: { state: null; pushState: () => void; replaceState: () => void; back: () => void };
  location: { hash: string };
  AgentFlowAssistantModels: {
    featurePickerHTML: (name?: string) => string;
    bindFeaturePicker: (host: unknown, opts: { model?: string }) => Promise<void>;
  };
  api?: (url: string, options?: { method?: string; body?: string }) => Promise<unknown>;
}
interface EvoSopApi {
  evo: {
    projectId: string;
    tab?: string;
    overview: {
      health: unknown[];
      sopDetection: { enabled: boolean; model: string };
      sops: EvoSopItem[];
    };
  };
  evoSOPState: {
    prefTarget: { preferences: string[] };
    view?: Record<string, unknown>;
    assertTarget: {
      candidates: Array<{ assertion: Record<string, unknown> }>;
      assertions: Array<Record<string, unknown>>;
    };
  };
  evoHomeHTML: () => string;
  evoSOPDetailHTML: (opts: Record<string, unknown>) => string;
  evoSOPAssertDialogHTML: () => string;
  evoSOPOpenAssertDialog: (wfId: string) => void;
  evoSOPGenerateAssertions: (prompt: string) => Promise<void>;
  evoSOPSaveAssertions: () => Promise<{ autoReleaseAllowed: boolean }>;
  evoSOPOpenPrefDialog: (wfId: string) => void;
  evoSOPPrefMove: (key: string, dir: number) => void;
  evoSOPPrefToggle: (key: string, on: boolean) => void;
  evoSOPPrefApplyPreset: (preset: string) => void;
  evoSOPSavePolicy: (wfId: string, policy: Record<string, unknown>) => Promise<{ batchSize: number; model: string }>;
}

const escMap: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

(async () => {
  const dom = createDOM();
  const w = dom.window as EvoWindow;
  w.$ = (s: string) => dom.document.querySelector(s);
  w.$$ = (s: string) => [...dom.document.querySelectorAll(s)];
  w.escapeHTML = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => escMap[c] || c);
  w.state = { projectFilter: 'p' };
  w.relativeTime = () => '刚刚';
  w.toast = () => {};
  w.kbBadge = (text, tone) => `<span class="hui-badge" data-tone="${tone || ''}">${text}</span>`;
  // lfT falls back to the Chinese copy in its absence; the fake DOM has no i18n scripts.
  w.lfT = (zh: string) => zh;
  w.kbCaption = (text: string) => `<p class="kb-caption">${text}</p>`;
  w.kbPanel = (head: string, body: string) => `<section class="kb-panel">${head}${body}</section>`;
  w.kbPanelTitle = (title: string, meta?: string) => `<h3>${title}${meta ? ` <span>${meta}</span>` : ''}</h3>`;
  w.kbText = (t: string, d?: string) => `<div><strong>${t}</strong><p>${d || ''}</p></div>`;
  w.kbValue = (v: unknown) => `<span>${v}</span>`;
  w.kbRow = (l: string, r?: string) => `<div class="kb-row">${l}${r || ''}</div>`;
  w.kbDrawerIsOpen = () => false;
  w.kbDrawerClose = () => {};
  w.afConfirm = async () => true;
  w.afPrompt = async () => 'ok';
  w.history = { state: null, pushState() {}, replaceState() {}, back() {} };
  w.location = { hash: '#/evolution' };

  let boundModel: { model?: string } | null = null;
  w.AgentFlowAssistantModels = {
    featurePickerHTML: (name?: string) => `<select data-feature-executor></select><select data-feature-model name="${name || ''}"><option value="claude-code:sonnet-4" selected>Sonnet 4</option></select>`,
    bindFeaturePicker: (_host: unknown, opts: { model?: string }) => { boundModel = opts; return Promise.resolve(); },
  };

  for (const file of [
    'evolution.js',
    'app/evolution-simple.js',
    'app/evolution-review.js',
    'app/evolution-story.js',
    'app/evolution-home.js',
    'app/evolution-sop.js',
  ]) {
    dom.load(path.join(__dirname, file));
  }

  const api = dom.run<EvoSopApi>('({evo, evoSOPState, evoHomeHTML, evoSOPDetailHTML, evoSOPAssertDialogHTML, evoSOPOpenAssertDialog, evoSOPGenerateAssertions, evoSOPSaveAssertions, evoSOPOpenPrefDialog, evoSOPPrefMove, evoSOPPrefToggle, evoSOPPrefApplyPreset, evoSOPSyncPrefModelUI, evoSOPSavePolicy})');
  const { evo } = api;
  evo.projectId = 'p';
  evo.overview = {
    health: [],
    sopDetection: { enabled: true, model: 'claude-sonnet-4' },
    sops: [
      {
        workflowId: 'wf-bug',
        workflowName: 'Bug 自动修复',
        description: '定位并修复线上缺陷',
        currentVersion: 'v3',
        enabled: true,
        preferences: ['tokens', 'tools'],
        batchSize: 10,
        model: 'codex:gpt-5',
        stage: 'gray',
        pendingRuns: 4,
        lastRunNote: '最近 1 次 · 一次成功，未发现异常',
        latestMetrics: { runs: 10, totalTokens: 480000, avgTokens: 48000, totalTools: 110, avgTools: 11, avgDuration: 72, cleanCount: 9, cleanRate: 0.9, score: 88, scoredRuns: 10, scoreSource: 'eval' },
        activeProposalId: 'evp-gray',
      },
      {
        workflowId: 'wf-feat',
        workflowName: '需求研发交付',
        currentVersion: 'v2',
        enabled: true,
        preferences: ['tokens', 'clean'],
        batchSize: 15,
        stage: 'optimize',
        pendingRuns: 15,
        lastRunNote: '最近 1 次 · LOOP 轨迹效率异常',
        latestMetrics: { runs: 15, totalTokens: 1200000, avgTokens: 80000, totalTools: 300, avgTools: 20, avgDuration: 140, cleanCount: 11, cleanRate: 0.7333, score: 74, scoredRuns: 15, scoreSource: 'heuristic' },
        activeProposalId: 'evp-opt',
      },
      {
        workflowId: 'wf-doc',
        workflowName: '发布说明整理',
        currentVersion: 'v1',
        enabled: false,
        preferences: ['duration'],
        batchSize: 5,
        stage: 'monitor',
        pendingRuns: 2,
        lastRunNote: '最近 1 次 · 一次成功，未发现异常',
        latestMetrics: { runs: 5, totalTokens: 150000, avgTokens: 30000, totalTools: 30, avgTools: 6, avgDuration: 35, cleanCount: 5, cleanRate: 1, score: 94, scoredRuns: 5, scoreSource: 'heuristic' },
      },
    ],
  };

  // 1. Home view has NO top auto-detection bar and NO round-progress column.
  const homeHTML = api.evoHomeHTML();
  assert.match(homeHTML, /evo-sop-home/);
  assert.doesNotMatch(homeHTML, /evo-sop-detect-bar/, 'home must not show redundant auto-detection banner');
  assert.match(homeHTML, /Bug 自动修复/);
  assert.match(homeHTML, /需求研发交付/);
  assert.match(homeHTML, /省 Token › 省工具/);
  assert.match(homeHTML, /每 15 次/);
  assert.match(homeHTML, /监测中/);
  assert.match(homeHTML, /优化中/);
  assert.match(homeHTML, /灰度中/);
  assert.doesNotMatch(homeHTML, /本轮进度/, 'home table must not show current round progress column');
  assert.match(homeHTML, /evo-sop-dialog-close/, 'preference dialog uses dedicated neutral close icon button');

  // 2. Detail view has NO config bar, renders 5 core metrics, lifecycle callout, version & gray tabs, and side-by-side split diff.
  const detailPayload = {
    ...evo.overview.sops[0],
    versions: [
      { version: 'v2', current: false, metrics: { runs: 10, totalTokens: 760000, avgTokens: 76000, totalTools: 210, avgTools: 21, avgDuration: 110, cleanCount: 7, cleanRate: 0.7, score: 72, scoredRuns: 10, scoreSource: 'eval' } },
      { version: 'v3', current: true, metrics: { runs: 10, totalTokens: 480000, avgTokens: 48000, totalTools: 110, avgTools: 11, avgDuration: 72, cleanCount: 9, cleanRate: 0.9, score: 88, scoredRuns: 10, scoreSource: 'eval' } },
    ],
    grayRounds: [
      {
        proposalId: 'evp-gray',
        baseVersion: 'v3',
        target: 'v4',
        status: 'passed',
        percent: 50,
        minRuns: 5,
        control: { runs: 5, avgTokens: 48000, avgTools: 11, avgDuration: 72, cleanRate: 0.8, score: 86 },
        candidate: { runs: 5, avgTokens: 35000, avgTools: 8, avgDuration: 55, cleanRate: 1, score: 93 },
        recentRuns: [{ runId: 'run-gray-1', group: 'candidate', tokens: 34000, tools: 7, duration: 52, clean: true, score: 94 }],
      },
    ],
    activeProposal: {
      id: 'evp-gray',
      status: 'canary',
      title: '压缩上下文减少重复检索',
      canary: { percent: 50, minRuns: 5, status: 'passed', control: { runs: 5 }, canary: { runs: 5 } },
    },
    batchMetrics: { runs: 10, totalTokens: 480000, avgTokens: 48000, totalTools: 110, avgTools: 11, avgDuration: 72, cleanCount: 9, cleanRate: 0.9, score: 88 },
    problems: [{ key: 'tools', title: '工具反复调用 grep', detail: '单节点连续调用 7 次', fix: '先读索引再精准检索', hits: 7, runs: 4 }],
    changeFiles: [{ path: 'roles/coder.md', assetName: '开发工程师', lines: [['ctx', '步骤 1'], ['del', '全局 grep'], ['add', '优先查索引']] }],
  };

  const trendHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', fileIndex: 0, diffMode: 'split', detail: detailPayload });
  assert.doesNotMatch(trendHTML, /evo-sop-config-bar/, 'detail view must not show redundant config bar');
  assert.match(trendHTML, /v3 生效中/);
  assert.match(trendHTML, /LOOP 评分/);
  assert.match(trendHTML, /平均 Token/);
  assert.match(trendHTML, /平均工具调用/);
  assert.match(trendHTML, /平均执行耗时/);
  assert.match(trendHTML, /一次成功率/);
  assert.match(trendHTML, /近 10 次运行评测均分/);
  assert.match(trendHTML, /P1 主目标/, 'detail view must badge the P1 preference KPI card');
  assert.match(trendHTML, /发布 v4/);

  const grayHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'gray', metric: 'score', fileIndex: 0, expandedGray: 'evp-gray', detail: detailPayload });
  assert.match(grayHTML, /v3 → v4/);
  assert.match(grayHTML, /run-gray-1/);
  assert.match(grayHTML, /候选版/);

  // A rolled-back round must say 已回滚 in the table, not a raw status token.
  const rolledDetail = { ...detailPayload, grayRounds: [{ ...detailPayload.grayRounds[0], status: 'rolled_back' }] };
  const rolledHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'gray', metric: 'score', detail: rolledDetail });
  assert.match(rolledHTML, /已回滚/, 'rolled-back gray round must render 已回滚');
  assert.doesNotMatch(rolledHTML, />rolled_back</, 'rolled-back round must not leak the raw status token');

  const changeHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'change', scope: 'versions', metric: 'score', fileIndex: 0, diffMode: 'split', detail: detailPayload });
  assert.match(changeHTML, /工具反复调用 grep/);
  assert.match(changeHTML, /roles\/coder\.md/);
  assert.match(changeHTML, /evo-sop-split-diff/, 'change tab defaults to side-by-side split diff');
  assert.match(changeHTML, /修改前（原版）/);
  assert.match(changeHTML, /修改后（候选版）/);
  assert.match(changeHTML, /全局 grep/);
  assert.match(changeHTML, /优先查索引/);

  // 2b. External Chatbot edit renders badge on version table and split diff when no RSI proposal is active.
  const chatbotDetail = {
    ...detailPayload,
    stage: 'monitor',
    activeProposal: null,
    lastProposal: null,
    changeFiles: [],
    versions: [
      { version: 'v3', current: false, assetKind: 'agent', assetId: 'coder', assetName: '开发工程师', rollbackVersion: 1, metrics: { runs: 5, avgTokens: 70000, avgTools: 18, avgDuration: 95, cleanRate: 0.6, score: 68 } },
      { version: 'v3 · Chatbot', current: true, source: 'chatbot', changeNote: 'Chatbot 修改「开发工程师」', metrics: { runs: 3, avgTokens: 42000, avgTools: 9, avgDuration: 55, cleanRate: 1, score: 92 } },
    ],
    assets: [{ kind: 'agent', id: 'coder', name: '开发工程师', currentVersion: 2, versionCount: 2 }],
    recentEdits: [{
      id: 'agent:coder:v2',
      assetKind: 'agent',
      assetId: 'coder',
      assetName: '开发工程师',
      version: 2,
      source: 'chatbot',
      createdAt: new Date().toISOString(),
      diff: { path: 'roles/coder.md', lines: [['del', '旧指令'], ['add', 'Chatbot 修复后的新指令']] },
    }],
  };
  const chatTrendHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', detail: chatbotDetail });
  assert.match(chatTrendHTML, /v3 · Chatbot/);
  assert.match(chatTrendHTML, /Chatbot 修改/);
  assert.match(chatTrendHTML, /版本与回滚 · v2/, 'detail header must expose version & rollback entry');
  assert.match(chatTrendHTML, /回滚「<span data-i18n-skip>开发工程师<\/span>」到 v1/, 'historical version table must label rollback with asset name');

  // Read-only asset must NOT expose direct rollback button.
  const readOnlyDetail = { ...chatbotDetail, assets: [{ kind: 'agent', id: 'coder', name: '开发工程师', currentVersion: 2, versionCount: 2, readOnly: true }] };
  const roTrendHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', detail: readOnlyDetail });
  assert.doesNotMatch(roTrendHTML, /data-evo-rollback=/, 'read-only asset must not render direct rollback button');

  // Unpassed gray round must disable publish button (P2-5).
  const runningGrayDetail = {
    ...detailPayload,
    activeProposal: { ...detailPayload.activeProposal, canary: { percent: 50, minRuns: 5, status: 'running', control: { runs: 2 }, canary: { runs: 2 } } },
  };
  const runningGrayHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', detail: runningGrayDetail });
  assert.match(runningGrayHTML, /data-evo-sop-publish="evp-gray"[^>]*disabled/, 'unpassed gray round must disable publish button');

  const chatChangeHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'change', scope: 'versions', metric: 'score', diffMode: 'split', detail: chatbotDetail });
  assert.match(chatChangeHTML, /Chatbot 修复后的新指令/);
  assert.match(chatChangeHTML, /evo-sop-split-diff/);

  // 2c. Failed last proposal surfaces error reason & retry action on detail callout instead of silent monitor state.
  const failedDetail = {
    ...detailPayload,
    stage: 'monitor',
    activeProposal: null,
    lastProposal: { id: 'evp-fail-1', status: 'failed', error: '改进器调用失败：模型未配置' },
  };
  const failHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', detail: failedDetail });
  assert.match(failHTML, /上次优化未通过/);
  assert.match(failHTML, /改进器调用失败：模型未配置/);
  assert.match(failHTML, /重试优化/);

  // 3. Preference dialog renders P1/P2 priority badges, supports up/down reorder & presets, and binds real model picker.
  dom.html(`<section id="evolutionView" class="active"><header id="evoPageHead"><button data-evo-tab="assets">进化设置</button><button id="evoRefresh">刷新</button><button id="evoDiagnose">发起诊断</button></header><div id="evoMetrics"></div><div id="evolutionBody">${homeHTML}</div></section>`);
  api.evoSOPOpenPrefDialog('wf-bug');
  assert.equal((boundModel as { model?: string } | null)?.model, 'codex:gpt-5', 'custom model must initialize feature picker');
  assert.equal(w.$('#evoSopModelPickerHost')!.hidden, false);
  assert.deepEqual([...api.evoSOPState.prefTarget.preferences], ['tokens', 'tools']);
  assert.match(w.$('#evoSopPrefOptions')!.textContent, /P1 主目标/);
  assert.equal(w.$('#evoSopPrefOptions [data-pref-key]')!.dataset.prefKey, 'tokens');
  api.evoSOPPrefMove('tools', -1);
  assert.deepEqual([...api.evoSOPState.prefTarget.preferences], ['tools', 'tokens'], 'moving tools up must promote it to P1');
  assert.equal(w.$('#evoSopPrefOptions [data-pref-key]')!.dataset.prefKey, 'tools', 'reordered P1 option must render first');
  api.evoSOPPrefToggle('duration', true);
  assert.deepEqual([...api.evoSOPState.prefTarget.preferences], ['tools', 'tokens', 'duration'], 'checking new preference appends as P3');
  api.evoSOPPrefApplyPreset('quality');
  assert.deepEqual([...api.evoSOPState.prefTarget.preferences], ['clean', 'tokens'], 'preset must set ordered priority chain');

  // 4. Policy save hits PUT /api/evolution/sops/:workflowId/policy with preferences, batchSize, and standalone model.
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
  w.api = async (url: string, options: { method?: string; body?: string } = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body ? (JSON.parse(options.body) as Record<string, unknown>) : null });
    if (url.includes('/policy')) return { workflowId: 'wf-bug', projectId: 'p', enabled: false, preferences: ['tokens', 'duration'], batchSize: 20, model: 'claude-code:sonnet-4' };
    return detailPayload;
  };
  const saved = await api.evoSOPSavePolicy('wf-bug', { enabled: false, preferences: ['tokens', 'duration'], batchSize: 20, model: 'claude-code:sonnet-4' });
  assert.equal(saved.batchSize, 20);
  assert.equal(saved.model, 'claude-code:sonnet-4');
  assert.equal(calls[0].method, 'PUT');
  assert.match(calls[0].url, /\/api\/evolution\/sops\/wf-bug\/policy$/);
  assert.deepEqual(calls[0].body!.preferences, ['tokens', 'duration']);
  assert.equal(calls[0].body!.model, 'claude-code:sonnet-4');
  assert.equal(w.$('[data-evo-sop-pref-open="wf-bug"]')!.disabled, false, 'preference button must re-enable after policy save');
  assert.equal(w.$('[data-evo-sop-toggle="wf-bug"]')!.disabled, false, 'switch must re-enable after policy save');

  // 5. SOP workbench hides diagnose button, keeps settings accessible for L0-L3/samples, and shows legacy detection only if already enabled (P2-8).
  evo.tab = 'assets';
  evo.overview.sopDetection = { enabled: false, model: '' };
  dom.run('evoRender()');
  assert.equal(w.$('#evoPageHead [data-evo-tab="assets"]')!.hidden, false, 'settings button must stay accessible for L0-L3 and samples');
  assert.equal(w.$('#evoDiagnose')!.hidden, true, 'diagnose button must be hidden in SOP workbench');
  assert.equal(w.$('#evoSOPDetection'), null, 'must hide legacy global SOP detection card when disabled');
  assert.ok(w.$('.evo-settings-title'), 'settings page must remain accessible');

  evo.overview.sopDetection = { enabled: true, model: 'claude-sonnet-4' };
  dom.run('evoRender()');
  assert.ok(w.$('#evoSOPDetection'), 'must allow turning off already-enabled legacy project SOP detection');

  // 6. Three-layer scorer UI: default-hidden assertion entry, process_v1 trace, and one-sentence generate+save dialog.
  const staticDetail = {
    ...detailPayload,
    assertionCount: 0,
    autoReleaseAllowed: false,
    assertions: [],
    latestMetrics: { ...detailPayload.latestMetrics, score: 86, scoreSource: 'process_v1', scorerVersion: 'v1.0', baselineReady: true, baselineScore: 77 },
    versions: [
      { version: 'v3', current: true, metrics: { ...detailPayload.latestMetrics, score: 86, scoreSource: 'process_v1', scorerVersion: 'v1.0', baselineReady: true, baselineScore: 77 } },
    ],
    latestScoreTrace: [
      { dimension: 'tokens', label: '省 Token', delta: 6, reason: 'Token 140k（较基线 200k 降 30%），加 6 分' },
      { dimension: 'tools', label: '重复调用', delta: -2, reason: '重复工具调用（read_file ×3），扣 2 分' },
    ],
  };
  const staticHTML = api.evoSOPDetailHTML({ workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', traceOpen: true, detail: staticDetail });
  assert.match(staticHTML, /结果验收 · 未配置/, 'header shows compact assertion entry closed by default');
  assert.doesNotMatch(staticHTML, /id="evoSopAssertPrompt"/, 'assertion form must stay hidden from default SOP detail view');
  assert.match(staticHTML, /纯规则 v1\.0 · 基线 77/);
  assert.match(staticHTML, /evo-sop-trace-strip/);
  assert.match(staticHTML, /重复工具调用（read_file ×3），扣 2 分/);

  api.evoSOPState.view = { workflowId: 'wf-bug', tab: 'trend', scope: 'versions', metric: 'score', detail: staticDetail, seq: 1 };
  dom.html(`<section id="evolutionView" class="active"><div id="evolutionBody">${staticHTML}${api.evoSOPAssertDialogHTML()}</div></section>`);
  api.evoSOPOpenAssertDialog('wf-bug');
  const assertCalls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
  w.api = async (url: string, options: { method?: string; body?: string } = {}) => {
    assertCalls.push({ url, method: options.method || 'GET', body: options.body ? (JSON.parse(options.body) as Record<string, unknown>) : null });
    if (url.includes('/assertions/generate')) {
      return {
        source: 'rule',
        candidates: [{
          assertion: { id: 'eva-1', kind: 'json_valid', name: '必须产出合法 triage.json', enabled: true, path: 'triage.json', expression: 'artifact("triage.json").isValidJSON()' },
          expression: 'artifact("triage.json").isValidJSON()',
          testedRuns: 3,
          passedRuns: 3,
          allPassed: true,
        }],
      };
    }
    if (url.includes('/assertions')) {
      return { assertions: [{ id: 'eva-1', kind: 'json_valid', enabled: true }], assertionCount: 1, autoReleaseAllowed: true };
    }
    return staticDetail;
  };
  await api.evoSOPGenerateAssertions('必须生成 triage.json');
  assert.equal(api.evoSOPState.assertTarget.candidates.length, 1);
  assert.match(w.$('#evoSopAssertCandidates')!.textContent, /历史回测 3\/3 ✓/);
  api.evoSOPState.assertTarget.assertions.push(api.evoSOPState.assertTarget.candidates[0].assertion);
  const savedAssert = await api.evoSOPSaveAssertions();
  assert.equal(savedAssert.autoReleaseAllowed, true);
  assert.match(assertCalls.find((c) => c.method === 'PUT')!.url, /\/api\/evolution\/sops\/wf-bug\/assertions$/);

  console.log('evolution sop: clean home/detail, fixed switch scope, side-by-side diff, close icon, standalone model picker, and three-layer scorer passed');
})().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
