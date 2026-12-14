import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

const HAN = /[\u3400-\u9fff]/;

test('English subscription login UI supports Codex polling, Claude PKCE, Antigravity error handling, and mode switching without CJK', async (t) => {
  const app = await loadApp({ lang: 'en' });
  t.after(app.close);

  let pollCount = 0;
  app.router.post('/api/me/executor-logins/codex/start', () => ({
    flow: 'device_code',
    userCode: 'WXYZ-1234',
    verificationUrl: 'https://auth.openai.com/codex/device',
    pollIntervalSeconds: 0.01,
    sessionToken: 'tok-codex',
  }));
  app.router.post('/api/me/executor-logins/codex/poll', () => {
    pollCount++;
    if (pollCount === 1) return { status: 'pending' };
    return {
      status: 'connected',
      login: { connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: 'subscription' },
      user: {
        ...(app.evaluate('state.currentUser') as Record<string, unknown>),
        executorLogins: { codex: { connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: 'subscription' } },
      },
    };
  });
  app.router.patch('/api/me/executor-logins/codex/mode', ({ body }) => ({
    login: { connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: (body as { mode?: string })?.mode },
    user: {
      ...(app.evaluate('state.currentUser') as Record<string, unknown>),
      executorLogins: { codex: { connected: true, accountLabel: 'dev@openai.test', authSource: 'oauth_device', activeMode: (body as { mode?: string })?.mode } },
    },
  }));
  app.router.post('/api/me/executor-logins/claude-code/start', () => ({
    flow: 'pkce_paste',
    authorizeUrl: 'https://claude.ai/oauth/authorize?state=s1',
    sessionToken: 'tok-claude',
  }));
  app.router.post('/api/me/executor-logins/claude-code/complete', () => ({
    status: 'connected',
    login: { connected: true, accountLabel: 'dev@anthropic.test', authSource: 'oauth_pkce', activeMode: 'subscription' },
    user: {
      ...(app.evaluate('state.currentUser') as Record<string, unknown>),
      executorLogins: { 'claude-code': { connected: true, accountLabel: 'dev@anthropic.test', authSource: 'oauth_pkce', activeMode: 'subscription' } },
    },
  }));
  app.router.post('/api/me/executor-logins/agy/start', () => ({
    status: 409,
    body: { code: 'executor_cli_missing', error: 'agy not installed' },
  }));

  app.evaluate(`
    state.currentUser = { id: 1, loginName: 'alice', isGuest: false, codexApiKeyConfigured: false, executorLogins: {} };
    state.data.users = [state.currentUser];
    renderPersonalSettings();
    openCredentialWizard('codexApiKey');
  `);
  await settle(3);

  const dialog = () => app.document.querySelector('#credentialWizard')!;
  assert.ok(dialog().querySelector('[data-sub-tab="subscription"][aria-selected="true"]'), 'Subscription tab should be default');
  assert.doesNotMatch(dialog().textContent ?? '', HAN, 'Subscription wizard must have zero CJK in English mode');

  dialog().querySelector<HTMLButtonElement>('[data-sub-action="start-codex"]')!.click();
  for (let i = 0; i < 50 && !/dev@openai\.test/.test(dialog().textContent ?? ''); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await settle(2);
  }
  assert.match(dialog().textContent ?? '', /dev@openai\.test/, 'Codex polling should transition to Connected state');
  assert.ok(app.router.calls.some((c) => c.path === '/api/me/executor-logins/codex/poll'));

  // Close wizard, simulate having both subscription + backup API key, and verify coexistence mode toggle on the row.
  app.evaluate(`
    closeCredentialWizard(true);
    state.currentUser = { ...state.currentUser, codexApiKeyConfigured: true };
    state.data.users = [state.currentUser];
    renderPersonalSettings();
  `);
  await settle(2);
  const row = app.document.querySelector('[data-credential-row="codexApiKey"]')!;
  row.querySelector<HTMLElement>('.credential-row-main')!.click();
  await settle(2);
  const toggle = row.querySelector<HTMLButtonElement>('[data-sub-mode="api_key"]');
  assert.ok(toggle, 'Coexistence mode switcher should render when both subscription and API key exist');
  toggle!.click();
  await settle(3);
  assert.ok(app.router.calls.some((c) => c.path === '/api/me/executor-logins/codex/mode' && (c.body as { mode?: string })?.mode === 'api_key'));

  // Claude PKCE flow via setup wizard.
  app.evaluate("openCredentialWizard('claudeCodeApiKey')");
  await settle(2);
  dialog().querySelector<HTMLButtonElement>('[data-sub-action="start-claude"]')!.click();
  await settle(3);
  const codeInput = dialog().querySelector<HTMLInputElement>('[data-sub-input="code"]')!;
  codeInput.value = 'code-abc#s1';
  codeInput.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  dialog().querySelector<HTMLButtonElement>('[data-sub-action="complete-claude"]')!.click();
  await settle(4);
  assert.match(dialog().textContent ?? '', /dev@anthropic\.test/);

  // Antigravity 409 executor_cli_missing shows banner and lets user switch to API Key tab.
  app.evaluate("closeCredentialWizard(true); openCredentialWizard('agentCli.agy')");
  await settle(2);
  dialog().querySelector<HTMLButtonElement>('[data-sub-action="start-agy"]')!.click();
  await settle(4);
  assert.match(dialog().textContent ?? '', /Antigravity CLI.*not installed|API Key/i);
  dialog().querySelector<HTMLButtonElement>('[data-sub-banner-api]')!.click();
  await settle(2);
  assert.ok(dialog().querySelector('[data-sub-tab="api_key"][aria-selected="true"]'));
});
