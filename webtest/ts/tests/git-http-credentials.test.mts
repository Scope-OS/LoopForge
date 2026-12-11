import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

test('Git HTTPS credentials are managed per host with write-only tokens and verification', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  const endpoint = '/api/users/1/git-http-credentials';
  let creds = [
    { id: 'gh', name: 'GitHub', platform: 'github', host: 'github.com', username: 'x-access-token' },
    { id: 'managed-internal', name: '内部托管凭据', platform: 'gitlab', host: 'git.internal.example', username: 'oauth2', managed: true },
  ];
  app.router.get(endpoint, () => creds);
  app.router.put(endpoint, ({ body }) => {
    const data = body as { id?: string; name?: string; platform?: string; host?: string; username?: string };
    const cred = { id: data.id || 'corp', name: data.name ?? '', platform: data.platform ?? '', host: data.host ?? '', username: data.username ?? '' };
    creds = [...creds.filter(item => item.id !== cred.id), cred];
    return creds;
  });
  app.router.delete(`${endpoint}/corp`, () => {
    creds = creds.filter(item => item.id !== 'corp');
    return creds;
  });
  app.router.post(`${endpoint}/gh/verify`, { valid: true, login: 'octo' });
  app.evaluate(`
    state.currentUser={...state.data.users[0],id:1,isGuest:false,gitHttpCredentialsConfigured:true};
    state.data.users=[state.currentUser];
    renderPersonalSettings();
    openCredentialWizard();
  `);
  const wizard = app.document.querySelector('#credentialWizard')!;
  const option = wizard.querySelector<HTMLButtonElement>('[data-wizard-kind="gitHttpCredentials"]')!;
  assert.equal(option.disabled, false, 'more hosts can be added after the first credential');
  option.click();
  wizard.querySelector<HTMLElement>('[data-wizard-next]')!.click();
  await settle(6);

  const dialog = app.document.querySelector<HTMLDialogElement>('#gitHTTPCredentialDialog')!;
  const form = dialog.querySelector('form')!;
  const fields = form.elements as unknown as Record<string, HTMLInputElement>;
  assert.equal(fields.exposeToWorkspace, undefined, 'workspace credentials are always available');
  assert.match(dialog.textContent ?? '', /Git 认证用户名（选填）/);
  assert.equal(dialog.querySelectorAll('.git-ssh-key-row').length, 2);
  assert.equal(dialog.querySelector('[data-http-cred-edit="managed-internal"]'), null, 'the managed credential is read-only');
  assert.equal(dialog.querySelector('[data-http-cred-delete="managed-internal"]'), null);

  dialog.querySelector<HTMLElement>('[data-http-cred-verify="gh"]')!.click();
  await settle(6);
  assert.match(dialog.querySelector('.git-ssh-status')!.textContent ?? '', /octo/);

  dialog.querySelector<HTMLElement>('[data-http-cred-add]')!.click();
  assert.equal(fields.exposeToWorkspace, undefined);
  fields.host.value = 'https://gitlab.corp.example/';
  fields.host.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.equal(fields.platform.value, 'gitlab');
  assert.equal(fields.name.value, '');
  assert.equal(fields.name.placeholder, 'gitlab.corp.example');
  fields.token.value = 'glpat-test-only';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(6);
  const saves = () => app.router.calls.filter(call => call.method === 'PUT' && call.path === endpoint);
  assert.equal(app.evaluate('credentialUser().gitHubCredentialConfigured'), true, 'saving the host list refreshes the GitHub authorization row');
  assert.deepEqual(saves()[0].body, {
    host: 'https://gitlab.corp.example/', platform: 'gitlab', name: 'gitlab.corp.example',
    username: 'oauth2', token: 'glpat-test-only',
  });
  assert.equal(form.hidden, true);
  assert.equal(fields.token.value, '', 'saving clears the token input');
  assert.doesNotMatch(dialog.querySelector('.git-ssh-key-list')!.textContent ?? '', /仅控制面/);

  dialog.querySelector<HTMLElement>('[data-http-cred-edit="gh"]')!.click();
  assert.equal(fields.token.value, '', 'editing never reads back the stored token');
  assert.equal(fields.token.required, false);
  assert.equal(fields.host.readOnly, true);
  fields.name.value = 'GitHub personal';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(6);
  assert.deepEqual(saves()[1].body, {
    id: 'gh', host: 'github.com', platform: 'github', name: 'GitHub personal',
    username: 'x-access-token', token: '',
  });

  dialog.querySelector<HTMLElement>('[data-http-cred-delete="corp"]')!.click();
  assert.equal(app.router.calls.some(call => call.method === 'DELETE'), false);
  dialog.querySelector<HTMLElement>('[data-http-cred-remove="corp"]')!.click();
  await settle(6);
  assert.equal(dialog.querySelectorAll('.git-ssh-key-row').length, 2);
  dialog.querySelector<HTMLElement>('[data-http-cred-close]')!.click();
  assert.equal(app.document.querySelector('#gitHTTPCredentialDialog'), null);
  assert.equal(app.evaluate('state.currentUser.gitHttpCredentialsConfigured'), true);
});

test('an authorized IPv6 HTTPS instance needs only a personal token', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  const endpoint = '/api/users/1/git-http-credentials';
  const instance = { host: '[fd00::2]:8443', platform: 'gitlab' };
  assert.equal(app.evaluate("LoopForgeGitHTTPSHost('FD00::0443')"), '[fd00::443]');
  assert.equal(app.evaluate("LoopForgeGitHTTPRepository('https://[FD00:0::2]:8443/team/app.git').host"), instance.host);
  assert.equal(app.evaluate("LoopForgeGitHTTPRepository('https://[::ffff:10.0.0.1]/team/app.git')"), null);
  app.router.get('/api/git-https-hosts', [instance]);
  app.router.get(endpoint, []);
  app.router.put(endpoint, [{ ...instance, id: 'instance-token', name: instance.host }]);
  app.evaluate(`
    state.currentUser={...state.data.users[0],id:1,isGuest:false};
    openGitHTTPCredentials({add:true});
  `);
  await settle(6);

  const dialog = app.document.querySelector<HTMLDialogElement>('#gitHTTPCredentialDialog')!;
  const form = dialog.querySelector('form')!;
  const fields = form.elements as unknown as Record<string, HTMLInputElement>;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  assert.equal(submit.disabled, true);
  fields.instance.value = instance.host;
  fields.instance.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  for (const key of ['host', 'platform', 'name', 'username']) {
    assert.equal(fields[key].closest<HTMLElement>('.credential-field')!.hidden, true);
  }
  assert.equal(submit.disabled, false);
  fields.token.value = 'test-only-token';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(6);
  const save = app.router.calls.find(call => call.method === 'PUT' && call.path === endpoint)!;
  assert.deepEqual(save.body, { ...instance, name: instance.host, token: 'test-only-token' });
  assert.equal(form.hidden, true);
  assert.equal(fields.token.value, '');
});

test('generic HTTP credentials select the authorized endpoint and check a repository URL', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  const endpoint = '/api/users/1/git-http-credentials';
  const instance = {host:'http://192.0.2.13:8080', platform:'other'};
  const remote = instance.host + '/team/app.git';
  assert.equal(app.evaluate(`LoopForgeGitHTTPRepository(${JSON.stringify(remote)}).host`), instance.host);
  assert.equal(app.evaluate("parseGongfengRepoURL('http://github.com/team/app.git').provider"), 'github');
  assert.equal(app.evaluate("parseGongfengRepoURL('git clone http://github.com/team/app.git').provider"), 'http');
  assert.equal(app.evaluate("LoopForgeGitHTTPRepository('http://0x7f000001/team/app.git')"), null);
  app.router.get('/api/git-http-hosts', [instance]);
  app.router.get(endpoint, []);
  app.router.put(endpoint, [{...instance, id:'plain-token', name:'HTTP instance', username:'git-user'}]);
  app.router.post(`${endpoint}/plain-token/verify`, {valid:false, repositoryReadable:true});
  app.evaluate(`
    state.currentUser={...state.data.users[0],id:1,isGuest:false};
    openGitHTTPCredentials({add:true});
  `);
  await settle(6);
  const dialog = app.document.querySelector<HTMLDialogElement>('#gitHTTPCredentialDialog')!;
  const form = dialog.querySelector('form')!;
  const fields = form.elements as unknown as Record<string, HTMLInputElement>;
  fields.instance.value = instance.host;
  fields.instance.dispatchEvent(new app.window.Event('change', {bubbles:true}));
  assert.equal(fields.username.closest<HTMLElement>('.credential-field')!.hidden, false);
  fields.username.value = 'git-user';
  fields.token.value = 'fixture-token';
  form.dispatchEvent(new app.window.Event('submit', {bubbles:true, cancelable:true}));
  await settle(6);
  assert.deepEqual(app.router.calls.find(call => call.method === 'PUT' && call.path === endpoint)!.body,
    {...instance, name:instance.host, username:'git-user', token:'fixture-token'});
  const row = app.evaluate<string>(`credentialGitRowsHTML([${JSON.stringify({...instance,id:'plain-token',name:'HTTP instance'})}], [], false)`);
  assert.match(row, / · http:\/\/192\.0\.2\.13:8080/);

  const verify = dialog.querySelector<HTMLElement>('[data-http-cred-verify="plain-token"]')!;
  const repoCheck = dialog.querySelector<HTMLFormElement>('[data-http-repo-check]')!;
  const repoUrl = (repoCheck.elements as unknown as Record<string, HTMLInputElement>).repoUrl;
  verify.click();
  assert.equal(repoCheck.hidden, false);
  assert.equal(app.document.activeElement, repoUrl, 'the native credential dialog owns the focused URL field');
  repoCheck.querySelector<HTMLElement>('[data-http-repo-check-cancel]')!.click();
  assert.equal(repoCheck.hidden, true);
  assert.equal(app.document.activeElement, verify);
  assert.equal(app.router.calls.some(call => call.path === `${endpoint}/plain-token/verify`), false);

  verify.click();
  repoUrl.value = remote;
  repoCheck.querySelector<HTMLElement>('button[type="submit"]')!.click();
  await settle(6);
  assert.equal(dialog.open, true);
  assert.equal(repoCheck.hidden, true);
  assert.deepEqual(app.router.calls.find(call => call.path === `${endpoint}/plain-token/verify`)!.body, {repoUrl:remote});
  assert.match(dialog.querySelector('.git-ssh-status')!.textContent ?? '', /仓库可读/);
});
