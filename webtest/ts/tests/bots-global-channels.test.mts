import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

test('bot editor supports telegram token, group target verification, and generic webhook config', async (t) => {
  const app = await loadApp();
  t.after(app.close);

  app.router.post('/api/notification-bots', (call) => {
    const body = call.body as Record<string, unknown>;
    return {
      id: body.channel === 'telegram' ? 'bot-tg' : 'bot-wh',
      projectId: 'project-1',
      ownerId: 'user-1',
      name: body.name,
      channel: body.channel,
      botId: body.channel === 'telegram' ? '123456' : 'webhook-abcd',
      botUsername: body.channel === 'telegram' ? 'loopforge_bot' : '',
      enabled: true,
      interactionEnabled: body.channel === 'telegram',
      secretConfigured: true,
      configVersion: 1,
      webhook: body.channel === 'webhook'
        ? { displayHost: 'https://hooks.example.com/ingest', signingSecretConfigured: true, headerNames: ['X-Api-Key'], bodyTemplate: '{"text":{{toJson .Text}}}' }
        : undefined,
      target: body.channel === 'webhook' ? { id: 'webhook', name: 'https://hooks.example.com/ingest', type: 'group' } : null,
    };
  });
  app.router.get('/api/notification-bots/bot-tg/sessions', { sessions: [], total: 0 });
  app.router.put('/api/notification-bots/bot-tg', (call) => {
    const body = call.body as Record<string, unknown>;
    return {
      id: 'bot-tg',
      projectId: 'project-1',
      name: 'TG Bot',
      channel: 'telegram',
      botId: '123456',
      botUsername: 'loopforge_bot',
      enabled: true,
      interactionEnabled: true,
      configVersion: 2,
      target: { id: body.targetId, name: body.targetName || 'Release Group', type: 'group', verifiedAt: '2026-12-14T20:00:00Z' },
    };
  });
  app.router.get('/api/notification-deliveries', []);

  app.evaluate(`botUI.projectId=state.projectFilter;botUI.items=[];botUI.loading=false;renderBots();botOpenEditor(null)`);
  const host = () => app.document.querySelector('#botsContent')!;

  // Switch to Telegram: Bot ID input is hidden, Step 2 skips tenant lock.
  let form = host().querySelector<HTMLFormElement>('#botForm')!;
  const chSelect = form.elements.namedItem('channel') as HTMLSelectElement;
  assert.ok(chSelect.querySelector('option[value="telegram"]'));
  assert.ok(chSelect.querySelector('option[value="slack_webhook"]'));
  assert.ok(chSelect.querySelector('option[value="discord_webhook"]'));
  assert.ok(chSelect.querySelector('option[value="webhook"]'));
  chSelect.value = 'telegram';
  chSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(4);

  form = host().querySelector<HTMLFormElement>('#botForm')!;
  assert.equal(form.elements.namedItem('botId'), null);
  (form.elements.namedItem('name') as HTMLInputElement).value = 'TG Bot';
  (form.elements.namedItem('secret') as HTMLInputElement).value = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef';
  form.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);

  assert.equal(app.evaluate('botUI.step'), 2);
  const groupInput = host().querySelector<HTMLInputElement>('#botManualGroupId')!;
  assert.ok(groupInput);
  groupInput.value = '-1001234567890';
  host().querySelector<HTMLButtonElement>('#botVerifyManualGroup')!.click();
  await settle(8);
  const put = app.router.calls.find(c => c.method === 'PUT' && c.path.endsWith('/bot-tg'))!;
  const putBody = put.body as Record<string, unknown>;
  assert.equal(putBody.targetId, '-1001234567890');
  assert.equal(putBody.targetType, 'group');

  // Open new Generic Webhook editor and verify URL/Signing Secret/Headers/Template fields submit cleanly.
  app.evaluate(`botOpenEditor(null)`);
  await settle(4);
  form = host().querySelector<HTMLFormElement>('#botForm')!;
  const whSelect = form.elements.namedItem('channel') as HTMLSelectElement;
  whSelect.value = 'webhook';
  whSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(4);

  form = host().querySelector<HTMLFormElement>('#botForm')!;
  (form.elements.namedItem('name') as HTMLInputElement).value = 'Relay Hook';
  (form.elements.namedItem('webhookUrl') as HTMLInputElement).value = 'https://hooks.example.com/ingest';
  (form.elements.namedItem('webhookSigningSecret') as HTMLInputElement).value = 'sig-1';
  (form.elements.namedItem('webhookBodyTemplate') as HTMLTextAreaElement).value = '{"text":{{toJson .Text}}}';
  form.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const whPost = app.router.calls.find(c => c.method === 'POST' && c.path === '/api/notification-bots' && (c.body as Record<string, unknown>).channel === 'webhook')!;
  const whPayload = (whPost.body as { webhook: Record<string, unknown> }).webhook;
  assert.equal(whPayload.url, 'https://hooks.example.com/ingest');
  assert.equal(whPayload.signingSecret, 'sig-1');
});

test('notification mention editor shows for slack_webhook and discord_webhook without mobile numbers', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  const htmlSlack = app.evaluate(`notificationMentionsHTML({}, { id: 'b1', name: 'Slack', channel: 'slack_webhook' })`) as string;
  assert.match(htmlSlack, /data-mention-user-ids/);
  assert.doesNotMatch(htmlSlack, /data-mention-mobiles/);
  const htmlDiscord = app.evaluate(`notificationMentionsHTML({}, { id: 'b2', name: 'Discord', channel: 'discord_webhook' })`) as string;
  assert.match(htmlDiscord, /data-mention-user-ids/);
  assert.doesNotMatch(htmlDiscord, /data-mention-mobiles/);
  const htmlWeCom = app.evaluate(`notificationMentionsHTML({}, { id: 'b3', name: 'WeCom', channel: 'wecom_webhook' })`) as string;
  assert.match(htmlWeCom, /data-mention-mobiles/);
});

test('bot editor supports slack socket mode, discord gateway, and custom bridge channels', async (t) => {
  const app = await loadApp();
  t.after(app.close);

  app.router.post('/api/notification-bots', (call) => {
    const body = call.body as Record<string, unknown>;
    const ch = String(body.channel || '');
    if (ch === 'slack') {
      return {
        id: 'bot-slack',
        projectId: 'project-1',
        ownerId: 'user-1',
        name: body.name,
        channel: 'slack',
        botId: 'U_SLACK_1',
        botUsername: 'loopforge_slack',
        tenantState: 'awaiting_confirmation',
        tenantName: 'Acme Workspace',
        enabled: true,
        interactionEnabled: true,
        secretConfigured: true,
        configVersion: 1,
      };
    }
    if (ch === 'discord') {
      return {
        id: 'bot-dc',
        projectId: 'project-1',
        ownerId: 'user-1',
        name: body.name,
        channel: 'discord',
        botId: '111222333444555666',
        botUsername: 'loopforge_dc',
        tenantState: 'awaiting_confirmation',
        tenantExpected: body.tenantKey || '',
        enabled: true,
        interactionEnabled: true,
        secretConfigured: true,
        configVersion: 1,
      };
    }
    return {
      id: 'bot-bridge',
      projectId: 'project-1',
      ownerId: 'user-1',
      name: body.name,
      channel: 'custom_bridge',
      botId: 'bridge-1234',
      enabled: true,
      interactionEnabled: true,
      secretConfigured: true,
      configVersion: 1,
      bridge: {
        outboundHost: 'https://bridge.example.com/loopforge',
        outboundSecretConfigured: false,
        inboundSecretConfigured: true,
        inboundPath: '/api/bot-bridges/bot-bridge/inbound',
      },
    };
  });
  app.router.get('/api/notification-bots/bot-slack/tenant', {
    botId: 'bot-slack',
    tenantState: 'awaiting_confirmation',
    candidate: null,
    configVersion: 1,
  });
  app.router.get('/api/notification-bots/bot-dc/tenant', {
    botId: 'bot-dc',
    tenantState: 'awaiting_confirmation',
    candidate: null,
    configVersion: 1,
  });
  app.router.get('/api/notification-bots/bot-bridge/sessions', { sessions: [], total: 0 });
  app.router.put('/api/notification-bots/bot-bridge', (call) => {
    const body = call.body as Record<string, unknown>;
    return {
      id: 'bot-bridge',
      projectId: 'project-1',
      name: 'Matrix Bridge',
      channel: 'custom_bridge',
      botId: 'bridge-1234',
      enabled: true,
      interactionEnabled: true,
      configVersion: 2,
      target: { id: body.targetId, name: body.targetName || 'Room', type: 'group', verifiedAt: '2026-12-15T12:00:00Z' },
    };
  });
  app.router.get('/api/notification-deliveries', []);

  app.evaluate(`botUI.projectId=state.projectFilter;botUI.items=[];botUI.loading=false;renderBots();botOpenEditor(null)`);
  const host = () => app.document.querySelector('#botsContent')!;

  // 1) Slack Socket Mode dual-token form.
  let form = host().querySelector<HTMLFormElement>('#botForm')!;
  const chSelect = form.elements.namedItem('channel') as HTMLSelectElement;
  assert.ok(chSelect.querySelector('option[value="slack"]'));
  assert.ok(chSelect.querySelector('option[value="discord"]'));
  assert.ok(chSelect.querySelector('option[value="custom_bridge"]'));
  chSelect.value = 'slack';
  chSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(4);

  form = host().querySelector<HTMLFormElement>('#botForm')!;
  const slackBotTok = 'xoxb-' + '1234567890-' + '222222222222-' + 'abcdefghijklmnop';
  const slackAppTok = 'xapp-' + '1-A1234567890-' + '333333333333-' + 'uvwxyz0123456789ab';
  (form.elements.namedItem('name') as HTMLInputElement).value = 'Slack Ops';
  (form.elements.namedItem('slackBotToken') as HTMLInputElement).value = slackBotTok;
  (form.elements.namedItem('slackAppToken') as HTMLInputElement).value = slackAppTok;
  (form.elements.namedItem('tenantKey') as HTMLInputElement).value = 'T01234567';
  form.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const slackPost = app.router.calls.find(c => c.method === 'POST' && c.path === '/api/notification-bots' && (c.body as Record<string, unknown>).channel === 'slack')!;
  const slackBody = slackPost.body as { slack: Record<string, string>; tenantKey: string };
  assert.equal(slackBody.slack.botToken, slackBotTok);
  assert.equal(slackBody.slack.appToken, slackAppTok);
  assert.equal(slackBody.tenantKey, 'T01234567');
  assert.equal(app.evaluate('botUI.step'), 2);

  // 2) Discord Gateway form with optional Guild ID.
  app.evaluate(`botOpenEditor(null)`);
  await settle(4);
  form = host().querySelector<HTMLFormElement>('#botForm')!;
  const dcSelect = form.elements.namedItem('channel') as HTMLSelectElement;
  dcSelect.value = 'discord';
  dcSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(4);
  form = host().querySelector<HTMLFormElement>('#botForm')!;
  const dcTok = 'MTIzNDU2Nzg5MDEyMzQ1Njc4.' + 'AbCdEf.' + 'GhIjKlMnOpQrStUvWxYz0123456789';
  (form.elements.namedItem('name') as HTMLInputElement).value = 'Discord Dev';
  (form.elements.namedItem('secret') as HTMLInputElement).value = dcTok;
  (form.elements.namedItem('tenantKey') as HTMLInputElement).value = '999000111222333444';
  form.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const dcPost = app.router.calls.find(c => c.method === 'POST' && c.path === '/api/notification-bots' && (c.body as Record<string, unknown>).channel === 'discord')!;
  assert.equal((dcPost.body as Record<string, unknown>).secret, dcTok);
  assert.equal((dcPost.body as Record<string, unknown>).tenantKey, '999000111222333444');

  // 3) Custom Bridge creation, client secret generator, and Step 2 room target verification.
  app.evaluate(`botOpenEditor(null)`);
  await settle(4);
  form = host().querySelector<HTMLFormElement>('#botForm')!;
  const brSelect = form.elements.namedItem('channel') as HTMLSelectElement;
  brSelect.value = 'custom_bridge';
  brSelect.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(4);
  form = host().querySelector<HTMLFormElement>('#botForm')!;
  (form.elements.namedItem('name') as HTMLInputElement).value = 'Matrix Bridge';
  (form.elements.namedItem('bridgeOutboundUrl') as HTMLInputElement).value = 'https://bridge.example.com/loopforge';
  host().querySelector<HTMLButtonElement>('#botGenerateBridgeSecret')!.click();
  const generated = (form.elements.namedItem('bridgeInboundSecret') as HTMLInputElement).value;
  assert.ok(generated.length >= 16);
  form.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const brPost = app.router.calls.find(c => c.method === 'POST' && c.path === '/api/notification-bots' && (c.body as Record<string, unknown>).channel === 'custom_bridge')!;
  assert.equal((brPost.body as { bridge: Record<string, string> }).bridge.inboundSecret, generated);
  assert.equal(app.evaluate('botUI.step'), 2);
  host().querySelector<HTMLInputElement>('#botManualGroupId')!.value = '!room:matrix.org';
  host().querySelector<HTMLButtonElement>('#botVerifyManualGroup')!.click();
  await settle(8);
  const brPut = app.router.calls.find(c => c.method === 'PUT' && c.path.endsWith('/bot-bridge'))!;
  assert.equal((brPut.body as Record<string, unknown>).targetId, '!room:matrix.org');
  assert.equal((brPut.body as Record<string, unknown>).targetType, 'group');
});
