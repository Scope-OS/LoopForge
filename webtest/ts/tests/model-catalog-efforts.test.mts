import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle, type LoadedApp } from '../lib/load-app.mjs';

const levels = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const catalogs = {
  codebuddy: { models: [], efforts: levels.map(value => ({ value, label: value })) },
  codex: { models: [], efforts: levels.map(value => ({ value, label: value })) },
  claude: { models: [], efforts: levels.map(value => ({ value, label: value })) },
  cursor: { models: [], efforts: levels.map(value => ({ value, label: value })) },
};

interface CatalogEditorResult {
  app: LoadedApp;
  row: HTMLElement;
  catalog: HTMLElement;
}

type CatalogReplyMap = Record<string, { models: unknown[]; efforts: Array<{ value: string; label: string }> }>;

async function editor(
  t: test.TestContext,
  models: unknown[],
  engine = 'codex',
  catalogReply: CatalogReplyMap | (() => Promise<CatalogReplyMap>) = catalogs,
): Promise<CatalogEditorResult> {
  const app = await loadApp();
  t.after(app.close);
  app.router.get('/api/executor-models?builtin=1', catalogReply);
  const credential = engine==='cursor'
    ? {agentCliCredentials:{cursor:{apiKeyConfigured:true,models,modelsCustomized:true}}}
    : {codexApiKeyConfigured:true,codexModels:models};
  app.evaluate(`
    state.currentUser={...state.data.users[0],id:1,isGuest:false,...${JSON.stringify(credential)}};
    state.data.users[0]=state.currentUser;
  `);
  app.router.put('/api/users/1/credentials', ({body}) => ({ id:1, codexApiKeyConfigured:true, ...(body as Record<string, unknown>) }));
  await app.evaluate('renderPersonalSettings()');
  await settle();
  const kind=engine==='cursor'?'agentCli.cursor':'codexApiKey';
  app.evaluate(`toggleCredentialRow(${JSON.stringify(kind)},true)`);
  const row = app.document.querySelector<HTMLElement>(`[data-credential-row="${kind}"]`)!;
  return { app, row, catalog: row.querySelector<HTMLElement>('[data-credential-catalog]')! };
}

function input(app: LoadedApp, element: HTMLInputElement | HTMLSelectElement, value: boolean | string): void {
  if (element instanceof app.window.HTMLInputElement && element.type === 'checkbox') element.checked = Boolean(value);
  else element.value = String(value);
  element.dispatchEvent(new app.window.Event('input', { bubbles:true }));
}

test('model effort edits save independently of ID and name, and automatic differs from default-only', async t => {
  const {app,row,catalog} = await editor(t, [{id:'gateway',reasoningEfforts:['high','low']}, {id:'legacy'}]);
  const save = () => row.querySelector<HTMLButtonElement>('[data-credential-act="save"]')!;
  assert.equal(save().disabled, true, 'opening a stored catalog never reorders it into a dirty state');
  const model = catalog.querySelector('[data-catalog-row]')!;
  model.querySelector<HTMLDetailsElement>('details')!.open = true;
  input(app, model.querySelector<HTMLInputElement>('[data-catalog-effort="high"]')!, false);
  assert.equal(save().disabled, false, 'capability-only edits enable save');
  assert.equal(model.querySelector('[data-catalog-effort-summary]')!.textContent, 'low');
  save().click();
  await settle();
  const saved = app.router.calls.find(call => call.method === 'PUT')!.body as { codexModels: unknown[] };
  assert.deepEqual(saved.codexModels, [{id:'gateway',reasoningEfforts:['low']}, {id:'legacy'}]);

  app.evaluate(`toggleCredentialRow('codexApiKey',true)`);
  const fresh = app.document.querySelector('[data-credential-row="codexApiKey"] [data-catalog-row]')!;
  input(app, fresh.querySelector<HTMLInputElement>('[data-catalog-effort="low"]')!, false);
  assert.deepEqual((JSON.parse(app.evaluate<string>(`JSON.stringify(readCredentialCatalog(document.querySelector('[data-credential-row="codexApiKey"] [data-credential-catalog]')))`)) as Array<{ reasoningEfforts?: string[] }>)[0].reasoningEfforts, []);
  input(app, fresh.querySelector<HTMLSelectElement>('[data-catalog-effort-mode]')!, 'auto');
  const automatic = JSON.parse(app.evaluate<string>(`JSON.stringify(readCredentialCatalog(document.querySelector('[data-credential-row="codexApiKey"] [data-credential-catalog]')))`)) as Array<Record<string, unknown>>;
  assert.equal(Object.hasOwn(automatic[0], 'reasoningEfforts'), false);
  assert.equal(fresh.querySelector<HTMLElement>('[data-catalog-effort-levels]')!.hidden, true);
});

test('re-probing changes automatic capabilities and keeps explicit overrides', async t => {
  const {app,row,catalog} = await editor(t, [
    {id:'automatic',name:'My name',discoveredReasoningEfforts:['low']},
    {id:'custom',discoveredReasoningEfforts:['low'],reasoningEfforts:['low']},
    {id:'default-only',reasoningEfforts:[]},
  ]);
  app.router.post('/api/users/1/cli-models/probe', {
    source:'remote', models:[
      {id:'automatic',name:'Remote name',discoveredReasoningEfforts:['high','xhigh']},
      {id:'custom',discoveredReasoningEfforts:['high']},
      {id:'default-only',discoveredReasoningEfforts:['high']},
    ],
  });
  catalog.querySelector<HTMLElement>('[data-catalog-act="probe"]')!.click();
  await settle();
  catalog.querySelector<HTMLElement>('[data-catalog-act="probe-apply"]')!.click();
  const modes = [...catalog.querySelectorAll<HTMLSelectElement>('[data-catalog-effort-mode]')];
  assert.deepEqual(modes.map(mode=>mode.value), ['auto','custom','custom']);
  assert.equal(catalog.querySelector('[data-catalog-effort-summary]')!.textContent, '自动 · high / xhigh');
  const save = row.querySelector<HTMLButtonElement>('[data-credential-act="save"]')!;
  assert.equal(save.disabled, false);
  save.click();
  await settle();
  assert.deepEqual((app.router.calls.find(call => call.method === 'PUT')!.body as { codexModels: unknown[] }).codexModels, [
    {id:'automatic',name:'My name',discoveredReasoningEfforts:['high','xhigh']},
    {id:'custom',discoveredReasoningEfforts:['high'],reasoningEfforts:['low']},
    {id:'default-only',discoveredReasoningEfforts:['high'],reasoningEfforts:[]},
  ]);
});

test('metadata-only refresh is dirty and leaves Cursor model-ID mappings intact', async t => {
  const {app,catalog} = await editor(t, [{id:'family',efforts:{high:'family-high',low:'family-low'},defaultEffort:'low'}], 'cursor');
  const row = catalog.querySelector('[data-catalog-row]')!;
  input(app, row.querySelector<HTMLSelectElement>('[data-catalog-effort-mode]')!, 'custom');
  input(app, row.querySelector<HTMLInputElement>('[data-catalog-effort="high"]')!, true);
  const payload = JSON.parse(app.evaluate<string>(`JSON.stringify(credentialCatalogPayload(document.querySelector('[data-credential-row="agentCli.cursor"] [data-credential-catalog]')))`)) as Array<{
    efforts?: Record<string, string>;
    defaultEffort?: string;
    reasoningEfforts?: string[];
  }>;
  assert.deepEqual(payload[0].efforts, {high:'family-high',low:'family-low'});
  assert.equal(payload[0].defaultEffort, 'low');
  assert.deepEqual(payload[0].reasoningEfforts, ['high']);
});

test('late CLI capabilities fill in missing choices without replacing unsaved effort edits', async t => {
  let finish!: (value: CatalogReplyMap) => void;
  const pending = new Promise<CatalogReplyMap>(resolve => { finish = resolve; });
  const {app,catalog}=await editor(t,[{id:'slow-model',reasoningEfforts:['high']}],'codex',()=>pending);
  const high=catalog.querySelector<HTMLInputElement>('[data-catalog-effort="high"]')!;
  assert.ok(high);
  assert.equal(catalog.querySelector('[data-catalog-effort="xhigh"]'),null);
  input(app,high,false);
  high.focus();
  finish(catalogs);
  await settle();
  assert.ok(catalog.querySelector('[data-catalog-effort="xhigh"]'));
  assert.equal(high.checked,false);
  assert.equal(app.document.activeElement,high);
  const payload=JSON.parse(app.evaluate<string>(`JSON.stringify(credentialCatalogPayload(document.querySelector('[data-credential-row="codexApiKey"] [data-credential-catalog]')))`)) as Array<{ reasoningEfforts?: string[] }>;
  assert.deepEqual(payload[0].reasoningEfforts,[]);
});

test('IME Enter in a catalog display name does not save the half-typed name', async t => {
  const {app,row,catalog} = await editor(t, [{id:'glm-5.3-flash'}]);
  const name = catalog.querySelector<HTMLInputElement>('[data-catalog-row] [data-catalog-field="name"]')!;
  input(app, name, '智谱 kuai');
  assert.equal(row.querySelector<HTMLButtonElement>('[data-credential-act="save"]')!.disabled, false);
  name.dispatchEvent(new app.window.KeyboardEvent('keydown', { key:'Enter', isComposing:true, bubbles:true, cancelable:true }));
  name.dispatchEvent(new app.window.KeyboardEvent('keydown', { key:'Enter', keyCode:229, bubbles:true, cancelable:true }));
  await settle();
  assert.equal(app.router.calls.some(call => call.method === 'PUT'), false, 'choosing a candidate with Enter keeps editing');
  input(app, name, '智谱快速');
  name.dispatchEvent(new app.window.KeyboardEvent('keydown', { key:'Enter', bubbles:true, cancelable:true }));
  await settle();
  assert.deepEqual((app.router.calls.find(call => call.method === 'PUT')!.body as { codexModels: unknown[] }).codexModels, [{id:'glm-5.3-flash',name:'智谱快速'}]);
});
