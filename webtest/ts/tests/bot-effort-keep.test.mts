import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

interface PutRecord {
  name?: string;
  effort?: string;
  [key: string]: unknown;
}

// Renaming a Bot whose saved level the model catalog cannot show (a
// failed load, or a maintainer whose catalog lacks it) must not send an
// empty level and clear it; picking a level does send it.
for (const [name, catalog] of [
  ['the catalog fails to load', { status: 503, body: { error: 'down' } }],
  ['the catalog lacks the level', { engines: [{ id: 'codex', name: 'Codex', configured: true, personal: true }], models: [{ id: 'codex:gpt-x', engine: 'codex', efforts: ['low'] }] }],
] as const) {
  test(`renaming keeps the saved level when ${name}`, async (t) => {
    const app = await loadApp();
    t.after(app.close);
    app.router.get('/api/assistant/models', 'status' in catalog ? (() => catalog) : catalog);
    const bot = { id: 'b1', projectId: 'project-1', name: 'Bot', botId: 'wx', channel: 'wecom', model: 'codex:gpt-x', effort: 'xhigh', enabled: true, configVersion: 3 };
    const puts: PutRecord[] = [];
    app.router.put('/api/notification-bots/b1', (call) => {
      const body = (call.body || {}) as PutRecord;
      puts.push(body);
      return { ...bot, ...body };
    });
    app.router.get('/api/notification-deliveries', []);
    app.evaluate(`botUI.projectId=state.projectFilter;botUI.loading=false;botUI.items=[${JSON.stringify(bot)}];botOpenEditor(botUI.items[0])`);
    await settle(4);
    const form = app.document.querySelector<HTMLFormElement>('#botForm')!;
    const nameInput = form.elements.namedItem('name') as HTMLInputElement;
    nameInput.value = 'Renamed';
    nameInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
    form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    await settle(6);
    assert.equal(puts.length, 1);
    assert.equal(puts[0].name, 'Renamed');
    assert.equal('effort' in puts[0], false, 'an untouched level is not sent');
  });
}

test('picking a level sends it', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.get('/api/assistant/models', { engines: [{ id: 'codex', name: 'Codex', configured: true, personal: true }], models: [{ id: 'codex:gpt-x', engine: 'codex', efforts: ['low', 'high'] }] });
  const bot = { id: 'b1', projectId: 'project-1', name: 'Bot', botId: 'wx', channel: 'wecom', model: 'codex:gpt-x', enabled: true, configVersion: 3 };
  const puts: PutRecord[] = [];
  app.router.put('/api/notification-bots/b1', (call) => {
    const body = (call.body || {}) as PutRecord;
    puts.push(body);
    return { ...bot, ...body };
  });
  app.router.get('/api/notification-deliveries', []);
  app.evaluate(`botUI.projectId=state.projectFilter;botUI.loading=false;botUI.items=[${JSON.stringify(bot)}];botOpenEditor(botUI.items[0])`);
  await settle(4);
  const effort = app.document.querySelector<HTMLSelectElement>('#botModelPicker [data-feature-effort]')!;
  effort.value = 'high';
  effort.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  app.document.querySelector<HTMLFormElement>('#botForm')!.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(6);
  assert.equal(puts.at(-1)?.effort, 'high');
});
