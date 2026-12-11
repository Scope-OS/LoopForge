import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle, type LoadedApp } from '../lib/load-app.mjs';

interface LegacyKnowledgeElement extends HTMLElement {
  onclick: ((ev?: unknown) => Promise<void> | void) | null;
  onsubmit: ((ev?: Event) => Promise<void> | void) | null;
  onchange: ((ev?: Event) => Promise<void> | void) | null;
}

function mountLegacyKnowledgeDom(app: LoadedApp): void {
  app.evaluate(`
    const kv = document.getElementById('knowledgeView');
    if (kv && !document.getElementById('knowledgeBody')) {
      const m = document.createElement('section');
      m.id = 'kbMetrics';
      const link = document.createElement('a');
      link.id = 'kbConsoleLink';
      const body = document.createElement('div');
      body.id = 'knowledgeBody';
      kv.prepend(m, link, body);
    }
    state.data.projects = [{ id: 'p-1', name: 'Alpha' }];
    state.data.agents = [
      { id: 'a-1', name: 'Reviewer', projectId: 'p-1', shared: false },
      { id: 'a-2', name: 'Coder', projectId: 'p-1', shared: true },
    ];
    state.data.workflows = [
      { id: 'wf-1', name: 'Main LOOP', nodes: [{ id: 'n1', agentId: 'a-2' }] },
    ];
    state.projectFilter = 'p-1';
  `);
}

test('knowledge center renders setup, connection check, project scope, agent toggles, and inject drawer', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  mountLegacyKnowledgeDom(app);

  let currentSettings = {
    enabled: true,
    ready: true,
    canManage: true,
    writeEnabled: true,
    url: 'https://kb.example.com/mcp',
    tokenConfigured: true,
    updatedAt: Date.now() - 60000,
    updatedBy: 'Alice',
    usageRule: 'Always cite sources.',
    defaultSources: ['eng'],
    projectSources: {},
  };

  app.router.get('/api/knowledge/settings', () => currentSettings);
  app.router.put('/api/knowledge/settings', (req) => {
    currentSettings = { ...currentSettings, ...(req.body as Record<string, unknown>), ready: true, canManage: true };
    return currentSettings;
  });
  app.router.get('/api/knowledge/sources', [
    { id: 'eng', name: 'Engineering Docs', allowed: true, status: 'ready', doc_count: 120 },
    { id: 'ops', name: 'Ops Runbooks', allowed: true, status: 'indexing', doc_count: 15 },
  ]);
  app.router.get('/api/knowledge/usage', {
    agents: [{ id: 'a-1', name: 'Reviewer', workflows: ['Main LOOP'] }],
    activity: [
      { ok: true, tool: 'kb_search', hits: 3, agentId: 'a-1', query: 'deploy steps', at: Date.now() },
      { ok: false, tool: 'kb_fetch', error: 'timeout', agentId: 'a-1', at: Date.now() },
    ],
  });
  app.router.get('/api/knowledge/submissions', []);
  app.router.get('/api/knowledge/candidates', []);

  await app.evaluate(`renderKnowledgeView()`);
  assert.match(app.document.querySelector('#kbMetrics')!.textContent, /120/);
  assert.match(app.document.querySelector('#knowledgeBody')!.textContent, /Engineering Docs|eng/);

  // Test connection check ok + failed
  app.router.post('/api/knowledge/check', { ok: true, latencyMs: 24, sources: ['eng'], tools: ['kb_search'] });
  await app.document.querySelector<LegacyKnowledgeElement>('#kbCheckBtn')!.onclick!();
  assert.match(app.document.querySelector('#kbCheckResult')!.textContent, /24ms/);

  app.router.post('/api/knowledge/check', { ok: false, error: 'Auth denied' });
  await app.document.querySelector<LegacyKnowledgeElement>('#kbCheckBtn')!.onclick!();
  assert.match(app.document.querySelector('#kbCheckResult')!.textContent, /Auth denied/);

  // Save settings form
  const form = app.document.querySelector<LegacyKnowledgeElement>('#kbSettingsForm')!;
  form.querySelector<HTMLElement>('[data-kb-field="writeEnabled"]')!.click();
  await form.onsubmit!(new app.window.Event('submit', { cancelable: true }));
  await settle();

  // Switch project scope to custom, guard unchecking last source, switch back to all
  app.document.querySelector<HTMLElement>('[data-kb-scope="custom"]')!.click();
  await settle();
  const engSwitch = app.document.querySelector<HTMLElement>('[data-kb-source="eng"]');
  assert.ok(engSwitch);
  engSwitch.click(); // Cannot remove last allowed source -> toast
  assert.match(app.document.body.textContent, /至少保留一个来源/);
  app.document.querySelector<HTMLElement>('[data-kb-scope="all"]')!.click();
  await settle();

  // Switch to usage tab, toggle agent a-2, open inject drawer & close on Escape
  app.document.querySelector<HTMLElement>('#kbTab-usage')!.click();
  app.router.get('/api/agents/a-2', { id: 'a-2', name: 'Coder', version: 2, knowledgeBase: false });
  app.router.put('/api/agents', (req) => req.body);
  const a2Btn = app.document.querySelector<LegacyKnowledgeElement>('[data-kb-agent="a-2"]')!;
  await a2Btn.onclick!();
  await settle();

  app.document.querySelector<HTMLElement>('[data-kb-inject]')!.click();
  assert.equal(app.document.querySelector('#kbDrawer')!.classList.contains('open'), true);
  assert.match(app.document.querySelector('#kbDrawerBody')!.textContent, /Always cite sources/);
  app.document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(app.document.querySelector('#kbDrawer')!.classList.contains('open'), false);
});

test('knowledge center handles distill workflow (candidate, create, save, reject, publish, delete) and search/doc viewer', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  mountLegacyKnowledgeDom(app);

  let submissions: Array<Record<string, unknown>> = [
    { id: 'sub-1', title: 'Draft Guide', source: 'eng', path: 'guides/draft.md', content: '# Draft', status: 'pending', runId: 'run-42', createdBy: 'Alice', updatedAt: Date.now() },
    { id: 'sub-2', title: 'Done Guide', source: 'eng', path: 'guides/done.md', content: '# Done', status: 'published', commit: 'abcdef123456', updatedAt: Date.now() },
  ];

  app.router.get('/api/knowledge/settings', {
    enabled: true, ready: true, canManage: true, writeEnabled: true, url: 'https://kb.example.com/mcp',
  });
  app.router.get('/api/knowledge/sources', [{ id: 'eng', allowed: true, status: 'ready', doc_count: 5 }]);
  app.router.get('/api/knowledge/usage', {
    agents: [],
    activity: [{ ok: true, tool: 'kb_search', hits: 1, agentId: 'a-1', query: 'deploy steps', at: Date.now() }],
  });
  app.router.get('/api/knowledge/submissions', () => submissions);
  app.router.get('/api/knowledge/candidates', [
    { artifact: { id: 'art-1', path: 'docs/knowledge.md', runId: 'run-42', nodeId: 'summarize', createdAt: Date.now() } },
  ]);
  app.router.get('/api/knowledge/submissions/sub-1', () => submissions[0]);

  await app.evaluate(`renderKnowledgeView()`);

  // 1. Distill tab: queue candidate, inspect submission, save, reject, delete, create, publish
  app.document.querySelector<HTMLElement>('#kbTab-distill')!.click();
  app.document.querySelector<HTMLElement>('[data-kb-cand="art-1"]')!.click();
  assert.match(app.document.querySelector('#kbDrawerBody')!.textContent, /加入审核/);

  app.router.post('/api/knowledge/submissions', (req) => {
    const body = req.body as { title?: string; path?: string; content?: string };
    const item = { id: 'sub-new', title: body.title || 'From Cand', source: 'eng', path: body.path || 'guides/cand.md', content: body.content || '# Hi', status: 'pending', updatedAt: Date.now() };
    submissions = [item, ...submissions];
    return item;
  });
  app.router.get('/api/knowledge/submissions/sub-new', () => submissions[0]);
  const queueBtn = app.document.querySelector<LegacyKnowledgeElement>('#kbQueueBtn')!;
  await queueBtn.onclick!({ currentTarget: queueBtn });
  await settle();
  assert.equal(app.document.querySelector('#kbDrawer')!.classList.contains('open'), true);

  app.router.put('/api/knowledge/submissions/sub-new', (req) => ({ ...submissions[0], ...(req.body as Record<string, unknown>) }));
  app.router.post('/api/knowledge/submissions/sub-new/reject', {});
  app.router.post('/api/knowledge/submissions/sub-new/publish', { commit: 'deadbeef1234' });
  app.router.delete('/api/knowledge/submissions/sub-new', {});

  await app.document.querySelector<LegacyKnowledgeElement>('[data-kb-act="save"]')!.onclick!();
  await settle();

  app.evaluate(`window.afConfirm = async () => true`);
  // Invalid .md path warns before publish confirm
  app.document.querySelector<HTMLInputElement>('#kbEditorForm [name="path"]')!.value = 'bad.txt';
  await app.document.querySelector<LegacyKnowledgeElement>('[data-kb-act="publish"]')!.onclick!();
  assert.match(app.document.body.textContent, /\.md/);

  app.document.querySelector<HTMLInputElement>('#kbEditorForm [name="path"]')!.value = 'guides/cand.md';
  await app.document.querySelector<LegacyKnowledgeElement>('[data-kb-act="publish"]')!.onclick!();
  await settle();
  assert.equal(app.document.querySelector('#kbDrawer')!.classList.contains('open'), false);

  // New submission & create, then open sub-1 and delete
  app.document.querySelector<HTMLElement>('#kbNewSub')!.click();
  app.document.querySelector<HTMLInputElement>('#kbEditorForm [name="title"]')!.value = 'Manual Note';
  await app.document.querySelector<LegacyKnowledgeElement>('[data-kb-act="create"]')!.onclick!();
  await settle();

  await app.document.querySelector<LegacyKnowledgeElement>('[data-kb-act="delete"]')!.onclick!();
  await settle();

  // Filter status tabs
  app.document.querySelector<HTMLElement>('[data-kb-status="published"]')!.click();
  assert.match(app.document.querySelector('#kbTabBody')!.textContent, /Done Guide/);
  app.document.querySelector<HTMLElement>('[data-kb-status="todo"]')!.click();

  // 2. Search tab: run search, open document, rerun from recent, switch source filter
  app.document.querySelector<HTMLElement>('#kbTab-search')!.click();
  app.router.post('/api/knowledge/search', {
    latencyMs: 14,
    result: {
      degraded: true,
      degrade_reason: 'lexical fallback',
      results: [{ source: 'eng', path: 'guides/run.md', title: 'Runbook', heading: 'Deploy', snippet: 'run step', start_line: 2, end_line: 3 }],
    },
  });
  app.router.get('/api/knowledge/document', {
    lines: [
      { number: 1, text: '# Runbook' },
      { number: 2, text: 'step 1' },
      { number: 3, text: 'step 2' },
    ],
  });

  const searchForm = app.document.querySelector<LegacyKnowledgeElement>('#kbSearchForm')!;
  searchForm.querySelector<HTMLInputElement>('[name="q"]')!.value = 'deploy steps';
  await searchForm.onsubmit!(new app.window.Event('submit', { cancelable: true }));
  await settle();
  assert.match(app.document.querySelector('#kbHits')!.textContent, /Runbook/);

  await app.document.querySelector<LegacyKnowledgeElement>('[data-kb-hit="0"]')!.onclick!();
  await settle();
  assert.match(app.document.querySelector('#kbDrawerBody')!.textContent, /step 1/);

  // Close drawer via scrim click
  app.document.querySelector<HTMLElement>('#kbScrim')!.click();
  assert.equal(app.document.querySelector('#kbDrawer')!.classList.contains('open'), false);

  // Switch source selector triggers search again
  const sourceSel = app.document.querySelector<HTMLSelectElement & LegacyKnowledgeElement>('#kbSearchForm [name="source"]')!;
  sourceSel.value = 'eng';
  sourceSel.onchange!();
  await settle();

  // Clear query shows recent searches, and clicking recent re-runs search
  searchForm.querySelector<HTMLInputElement>('[name="q"]')!.value = '';
  await searchForm.onsubmit!(new app.window.Event('submit', { cancelable: true }));
  assert.match(app.document.querySelector('#kbHits')!.textContent, /deploy steps/);
  app.document.querySelector<HTMLElement>('[data-kb-recent="0"]')!.click();
  await settle();
});
