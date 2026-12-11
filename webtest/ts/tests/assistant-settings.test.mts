import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle, type LoadedApp } from '../lib/load-app.mjs';

function setupCatalog(app: LoadedApp) {
  app.evaluate(`
    window.AgentFlowAssistantModels = {
      familyOf(id) {
        const v = String(id || '').toLowerCase();
        if (v.startsWith('claude')) return 'claude';
        if (v.startsWith('gpt')) return 'gpt';
        if (v.startsWith('glm')) return 'glm';
        if (v.startsWith('gemini')) return 'gemini';
        if (v.startsWith('kimi')) return 'kimi';
        if (v.startsWith('deepseek')) return 'deepseek';
        if (v.startsWith('minimax')) return 'minimax';
        if (v.startsWith('hy')) return 'hunyuan';
        if (v.startsWith('mimo')) return 'mimo';
        if (v.startsWith('echo')) return 'echo';
        return 'other';
      },
      async load() { return this.catalog(); },
      catalog() {
        return {
          engines: [
            { id: 'claude-code', name: 'Claude Code', configured: true },
            { id: 'codex', name: 'Codex', configured: true },
            { id: 'empty-cli', name: 'Custom CLI', configured: true },
            { id: 'codebuddy', name: 'CodeBuddy', configured: false },
          ],
          models: [
            { id: 'claude-code:claude-haiku-4-5', name: 'Claude Haiku 4.5', engine: 'claude-code' },
            { id: 'claude-code:claude-sonnet-4-5', name: 'Claude Sonnet 4.5', engine: 'claude-code', credits: '1x' },
            { id: 'codex:gpt-4.1-mini', name: 'GPT-4.1 Mini', engine: 'codex' },
            { id: 'codex:glm-4.5', name: 'GLM 4.5', engine: 'codex' },
            { id: 'codex:gemini-2.5-flash', name: 'Gemini 2.5 Flash', engine: 'codex' },
            { id: 'codex:kimi-k2', name: 'Kimi K2', engine: 'codex' },
            { id: 'codex:deepseek-chat', name: 'DeepSeek Chat', engine: 'codex' },
            { id: 'codex:minimax-m1', name: 'MiniMax M1', engine: 'codex' },
            { id: 'codex:hy-turbo', name: 'Hunyuan Turbo', engine: 'codex' },
            { id: 'codex:mimo-7b', name: 'MiMo 7B', engine: 'codex' },
            { id: 'codex:echo-1', name: 'Echo 1', engine: 'codex' },
            { id: 'codex:custom-xyz', name: 'Other Model', engine: 'codex' },
          ],
        };
      },
    };
  `);
}

test('assistant settings signed-out, error retry, CLI/model pickers, skills, and save flow', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setupCatalog(app);

  // 1. Signed-out state renders empty prompt.
  app.evaluate(`
    state.currentUser = null;
    loadAssistantSettings();
  `);
  await settle();
  assert.match(app.document.querySelector('#assistantContent')!.textContent ?? '', /登录后可以设置 AI 助手/);

  // 2. Signed-in initial load failure shows retry button and retries cleanly.
  app.evaluate(`state.currentUser = { id: 'u-1', name: 'Alice' };`);
  app.router.get('/api/assistant/preferences', { error: 'Prefs unavailable' }, 500);
  app.router.get('/api/assistant/preferences/skills', [
    { id: 'skill-1', name: 'Code Review', description: 'Check diffs', shared: false, projectName: 'Alpha' },
    { id: 'skill-2', name: 'Shared Lint', description: 'Lint rules', shared: true },
  ]);
  await app.evaluate(`loadAssistantSettings()`);
  const retryBtn = app.document.querySelector<HTMLButtonElement>('[data-assistant-prefs-retry]')!;
  assert.ok(retryBtn);

  app.router.get('/api/assistant/preferences', {
    proactiveRoles: false,
    proactiveSops: true,
    steerOnSend: false,
    workspaceDriver: '',
    approvalReviewMode: 'cli',
    approvalReviewModel: 'claude-code:claude-haiku-4-5',
    instructions: '先给结论',
    memoryEnabled: true,
    memory: 'Remember Go style',
    skills: ['skill-1'],
  });
  await retryBtn.onclick?.(new app.window.MouseEvent('click') as unknown as PointerEvent);
  await settle();

  const form = app.document.querySelector<HTMLFormElement>('#assistantPrefsForm')!;
  assert.ok(form);
  assert.equal(app.document.querySelector('#assistantPrefsCount')!.textContent, '4 / 4000');
  assert.equal(app.document.querySelector('#assistantPrefsMemoryCount')!.textContent, '17 / 4000');
  assert.match(app.document.querySelector('#assistantPrefsSkillsCount')!.textContent ?? '', /1 \/ 20/);

  // 3. CLI & Model custom pickers open, search, handle Enter and __custom__, and close on Escape/pointerdown.
  const cliBtn = form.querySelector<HTMLElement>('#assistantPrefsReviewCliBtn')!;
  const cliMenu = form.querySelector<HTMLElement>('#assistantPrefsReviewCliMenu')!;
  cliBtn.click();
  assert.equal(cliMenu.hidden, false);
  app.document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(cliMenu.hidden, true);

  cliBtn.click();
  cliMenu.querySelector<HTMLElement>('[data-pick-cli="codex"]')!.click();
  assert.equal(cliBtn.dataset.activeCli, 'codex');

  const modelBtn = form.querySelector<HTMLElement>('#assistantPrefsReviewModelBtn')!;
  const modelMenu = form.querySelector<HTMLElement>('#assistantPrefsReviewModelMenu')!;
  modelBtn.click();
  assert.equal(modelMenu.hidden, false);
  const search = modelMenu.querySelector<HTMLInputElement>('#assistantPrefsReviewModelSearch')!;
  search.value = 'deepseek';
  search.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  assert.equal(modelMenu.querySelector<HTMLElement>('[data-pick-model="codex:deepseek-chat"]')!.hidden, false);
  assert.equal(modelMenu.querySelector<HTMLElement>('[data-pick-model="codex:gpt-4.1-mini"]')!.hidden, true);
  search.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(form.querySelector<HTMLInputElement>('#assistantPrefsReviewModel')!.value, 'codex:deepseek-chat');

  modelBtn.click();
  modelMenu.querySelector<HTMLElement>('[data-pick-model="__custom__"]')!.click();
  const customWrap = form.querySelector<HTMLElement>('#assistantPrefsReviewCustomWrap')!;
  const customInput = form.querySelector<HTMLInputElement>('#assistantPrefsReviewModelCustom')!;
  assert.equal(customWrap.hidden, false);
  customInput.value = 'o4-mini';
  customInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  assert.equal(form.querySelector<HTMLInputElement>('#assistantPrefsReviewModel')!.value, 'codex:o4-mini');

  // Empty custom CLI triggers validation toast.
  customInput.value = '';
  customInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  await form.onsubmit?.(new app.window.Event('submit', { cancelable: true }) as unknown as SubmitEvent);
  assert.match(app.document.body.textContent ?? '', /请选择或填写自定义审查模型 ID/);

  // Empty-model CLI sets custom mode directly.
  cliBtn.click();
  cliMenu.querySelector<HTMLElement>('[data-pick-cli="empty-cli"]')!.click();
  assert.equal(customWrap.hidden, false);
  customInput.value = 'local-model';
  customInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));

  // Refresh CLI list preserves draft snapshot.
  await app.evaluate(`document.querySelector('#assistantPrefsRefreshCli').click()`);
  await settle();
  assert.match(app.document.querySelector('#assistantPrefsForm')!.textContent ?? '', /CLI/);

  // Outside pointerdown closes pickers cleanly.
  app.document.body.dispatchEvent(new app.window.Event('pointerdown', { bubbles: true }));

  // Update toggles, textareas, skills, and submit PUT successfully.
  const f2 = app.document.querySelector<HTMLFormElement>('#assistantPrefsForm')!;
  f2.querySelector<HTMLInputElement>('[name="proactiveRoles"]')!.checked = true;
  f2.querySelector<HTMLInputElement>('[name="proactiveRoles"]')!.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  f2.querySelector<HTMLTextAreaElement>('[name="instructions"]')!.value = 'Be concise';
  f2.querySelector<HTMLTextAreaElement>('[name="instructions"]')!.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  f2.querySelector<HTMLInputElement>('input[value="skill-2"]')!.checked = true;
  f2.querySelector<HTMLInputElement>('input[value="skill-2"]')!.dispatchEvent(new app.window.Event('change', { bubbles: true }));

  let savedBody: { proactiveRoles?: boolean; instructions?: string; skills?: string[] } | null = null;
  app.router.put('/api/assistant/preferences', (req) => {
    savedBody = req.body as { proactiveRoles?: boolean; instructions?: string; skills?: string[] };
    return req.body;
  });
  await f2.onsubmit?.(new app.window.Event('submit', { cancelable: true }) as unknown as SubmitEvent);
  assert.equal(savedBody!.proactiveRoles, true);
  assert.equal(savedBody!.instructions, 'Be concise');
  assert.deepEqual(savedBody!.skills, ['skill-1', 'skill-2']);
});

test('assistant settings custom API mode validates, probes models, and handles clear-key & errors', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setupCatalog(app);

  app.evaluate(`state.currentUser = { id: 'u-1', name: 'Alice' };`);
  app.router.get('/api/assistant/preferences/skills', []);
  app.router.get('/api/assistant/preferences', {
    approvalReviewMode: 'api',
    approvalReviewApi: {
      protocol: 'chat',
      baseUrl: 'https://gateway.example.com/v1',
      model: 'gpt-4.1-mini',
      apiKeyConfigured: true,
    },
  });
  await app.evaluate(`loadAssistantSettings()`);

  const form = app.document.querySelector<HTMLFormElement>('#assistantPrefsForm')!;
  const protoSel = form.querySelector<HTMLSelectElement>('#assistantPrefsReviewApiProtocol')!;
  const baseInput = form.querySelector<HTMLInputElement>('#assistantPrefsReviewApiBaseUrl')!;
  const modelInput = form.querySelector<HTMLInputElement>('#assistantPrefsReviewApiModel')!;
  const keyInput = form.querySelector<HTMLInputElement>('#assistantPrefsReviewApiKey')!;
  const clearBtn = form.querySelector<HTMLElement>('#assistantPrefsApiKeyClearBtn')!;
  const probeBtn = form.querySelector<HTMLElement>('#assistantPrefsApiProbeBtn')!;
  const probePanel = form.querySelector<HTMLElement>('#assistantPrefsApiProbePanel')!;

  // Switch protocols & test cross-origin API key reuse warning.
  protoSel.value = 'messages';
  protoSel.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.match(modelInput.placeholder, /claude-haiku/);

  baseInput.value = 'https://other-origin.example.com/v1';
  baseInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  baseInput.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.match(keyInput.placeholder, /API 地址已变更/);

  // Bad URL blocks probe.
  baseInput.value = 'ftp://invalid';
  await app.evaluate(`document.querySelector('#assistantPrefsApiProbeBtn').click()`);
  assert.match(app.document.body.textContent ?? '', /http:\/\/ 或 https:\/\//);

  // Restore valid URL, clear key toggle, then undo clear by typing key.
  baseInput.value = 'https://gateway.example.com/v1';
  baseInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  clearBtn.click();
  assert.equal(clearBtn.dataset.clearState, '1');
  keyInput.value = 'sk-test-123';
  keyInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  assert.equal(clearBtn.dataset.clearState, '0');

  // Probe failure renders error + retry -> retry succeeds -> search & select model -> close panel.
  app.router.post('/api/assistant/approval-review/probe', { error: 'Upstream 502' }, 502);
  probeBtn.click();
  await settle();
  assert.match(probePanel.textContent ?? '', /Upstream 502/);

  app.router.post('/api/assistant/approval-review/probe', {
    models: [
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini' },
      { id: 'claude-3-5-haiku', name: 'Claude 3.5 Haiku' },
    ],
  });
  probePanel.querySelector<HTMLElement>('[data-api-probe-retry]')!.click();
  await settle();

  const probeSearch = probePanel.querySelector<HTMLInputElement>('#assistantPrefsApiProbeSearch')!;
  probeSearch.value = 'claude';
  probeSearch.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  assert.match(probePanel.querySelector('#assistantPrefsApiProbeCount')!.textContent ?? '', /1 \/ 2/);
  probePanel.querySelector<HTMLElement>('[data-api-model="claude-3-5-haiku"]')!.click();
  assert.equal(modelInput.value, 'claude-3-5-haiku');
  probePanel.querySelector<HTMLElement>('[data-api-probe-close]')!.click();
  assert.equal(probePanel.hidden, true);

  // Mode switching & validation errors.
  const modeSel = form.querySelector<HTMLSelectElement>('#assistantPrefsReviewMode')!;
  modeSel.value = 'follow';
  modeSel.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.equal(form.querySelector<HTMLElement>('#assistantPrefsReviewApiBox')!.hidden, true);
  modeSel.value = 'api';
  modeSel.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  modelInput.value = '';
  modelInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  await form.onsubmit?.(new app.window.Event('submit', { cancelable: true }) as unknown as SubmitEvent);
  assert.match(app.document.body.textContent ?? '', /请填写自定义审查模型 ID/);

  // PUT failure leaves save button re-enabled.
  modelInput.value = 'gpt-4.1-mini';
  modelInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  app.router.put('/api/assistant/preferences', { error: 'Save failed' }, 500);
  await form.onsubmit?.(new app.window.Event('submit', { cancelable: true }) as unknown as SubmitEvent);
  assert.equal(form.querySelector<HTMLButtonElement>('#assistantPrefsSave')!.disabled, false);

  // Too many bound skills triggers validation error.
  const tooMany = Array.from({ length: 21 }, (_, i) => `s-${i}`);
  const checkRes = app.evaluate<{ message: string }>(`validateAssistantPrefsDraft(${JSON.stringify({ skills: tooMany, approvalReviewMode: 'follow' })}, null)`);
  assert.match(checkRes.message, /20/);
});
