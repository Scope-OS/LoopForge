import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

test('current-project shortcut reveals read-only permissions and separates direct runs from requirements', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.evaluate(`{
    state.currentView='projects';state.authRequired=true;state.currentUser={id:8};
    Object.assign(state.data.projects[0],{ownerId:2,members:[{userId:8,role:'viewer'}]});
    state.data.issues=[];state.data.runs=[{id:'run-direct',executionContext:{projectId:'project-1'}}];
    renderProjectAdmin();
  }`);
  app.document.querySelector<HTMLElement>('#currentProjectSettings')!.click();
  const head = app.document.querySelector('#projectAdminHead')!;
  assert.match(head.textContent, /项目配置只读/);
  assert.match(head.textContent, /0 个需求.*1 次 LOOP 运行/);
  assert.match(head.textContent, /平台需求和已同步的 Issue/);
  assert.equal(head.querySelector('[data-project-metric="issues"]')!.getAttribute('href'), '?projectId=project-1#/issues');
  assert.equal(head.querySelector('[data-project-metric="runs"]')!.getAttribute('href'), '?projectId=project-1#/runs');
  assert.equal(app.document.querySelector<HTMLInputElement>('#projectAdminForm [name="name"]')!.disabled, true);
  assert.equal(app.document.querySelector<HTMLElement>('[data-pa-ident-edit]')!.hidden, true);
  assert.equal(app.evaluate(`projectAdminDirty()`), false);
});

test('project identity, filtering, payload validation, and project form behavior are deterministic', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.put('/api/projects', (call) => call.body);
  const values = app.evaluate<{
    identity: { id: string; key: string };
    chinese: { id: string; key: string };
    route: { id: string; tab: string };
    hash: string;
    people: number[];
    filtered: string[];
  }>(`({
    identity:generateProjectIdentity('Web Console',[{id:'web-console',key:'WC'}],'seed'),
    chinese:generateProjectIdentity('控制台',[],'a1b2'),
    route:parseProjectAdminRoute('#/projects/project%201/members'),
    hash:projectAdminHash('project 1','repos'),
    people:projectPeopleIds({ownerId:1,members:[{userId:1},{userId:2},{userId:2}]}),
    filtered:filterAdminProjects(
      [{id:'p1',name:'Alpha',ownerId:1,members:[]},{id:'p2',name:'Beta',ownerId:2,members:[]}],
      [{id:'r1',projectId:'p1',name:'frontend'}],'front','all',1).map(p=>p.id)
  })`);
  assert.equal(JSON.stringify(values.identity), JSON.stringify({ id: 'web-console-2', key: 'WCA' }));
  assert.equal(JSON.stringify(values.chinese), JSON.stringify({ id: 'proj-a1b2', key: 'PRJ' }));
  assert.equal(JSON.stringify(values.route), JSON.stringify({ id: 'project 1', tab: 'members' }));
  assert.equal(values.hash, '#/projects/project%201/repos');
  assert.equal(JSON.stringify(values.people), JSON.stringify([1, 2]));
  assert.equal(JSON.stringify(values.filtered), JSON.stringify(['p1']));

  app.evaluate(`
    state.currentUser={id:1,loginName:'owner'};
    state.data.users=[state.currentUser,{id:2,loginName:'member'}];
    state.data.workflows.push({id:'generic-backend-delivery',name:'Generic',generic:true});
    state.projectAdminDetailId='new';state.projectAdminTab='basic';state.projectDraft=null;
    renderProjectDetail({force:true});
  `);
  const form = app.document.querySelector<HTMLFormElement>('#projectAdminForm')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  field('name').value = 'Payments API';
  field('name').dispatchEvent(new app.window.Event('input', { bubbles: true }));
  assert.equal(field('id').value, 'payments-api');
  assert.equal(field('key').value, 'PA');
  form.querySelector<HTMLElement>('[data-pa-color="#10b981"]')!.click();
  assert.equal(app.evaluate(`state.projectDraft.color`), '#10b981');
  assert.equal(app.evaluate(`setProjectAdminTab('repos')`), false);
  const payloadResult = app.evaluate<{
    payload: { name: string; key: string; members: unknown[] };
    valid: unknown;
    duplicate: { message: string };
    slash: { field: string; message: string };
    long: { message: string };
    legacy: unknown;
    longName: string;
  }>(`
    (() => {
      state.data.repositories=[{id:'repo-x',projectId:'payments-api'}];
      const payload=buildProjectPayload({id:'payments-api',name:' Payments ',key:'pay',ownerId:1,
        workflowId:'generic-backend-delivery',members:[{userId:1},{userId:2}],defaultRepositoryId:'repo-x'});
      const valid=validateProjectPayload(payload,{creating:true,projects:[],workflows:state.data.workflows});
      const duplicate=validateProjectPayload({...payload,members:[{userId:2},{userId:2}]},
        {creating:true,projects:[],workflows:state.data.workflows});
      // The id is a path segment of /api/projects/:id: a slash or an over-long
      // id would create a project nobody can open or delete.
      const slash=validateProjectPayload({...payload,id:'wa bad/id?x'},{creating:true,projects:[],workflows:state.data.workflows});
      const long=validateProjectPayload({...payload,id:'p'.repeat(65)},{creating:true,projects:[],workflows:state.data.workflows});
      const legacy=validateProjectPayload({...payload,id:'old id'},{creating:false,saved:true,projects:[],workflows:state.data.workflows});
      const longName=generateProjectIdentity('Alpha '.repeat(20),[],'seed').id;
      return {payload,valid,duplicate,slash,long,legacy,longName};
    })()
  `);
  assert.equal(payloadResult.payload.name, 'Payments');
  assert.equal(payloadResult.payload.key, 'PAY');
  assert.equal(payloadResult.payload.members.length, 1);
  assert.equal(payloadResult.valid, null);
  assert.match(payloadResult.duplicate.message, /不能重复/);
  assert.equal(payloadResult.slash.field, 'id');
  assert.match(payloadResult.slash.message, /不能包含空格/);
  assert.match(payloadResult.long.message, /64/);
  assert.equal(payloadResult.legacy, null);
  assert.ok(payloadResult.longName.length <= 56 && !payloadResult.longName.endsWith('-'), payloadResult.longName);

  app.evaluate(`
    resetProjectAdminDetail();
    state.data.projects[0].ownerId=1;state.data.projects[0].key='ATL';state.data.projects[0].workflowId='flow-1';
    state.projectAdminDetailId='project-1';state.projectAdminTab='basic';
    renderProjectDetail({force:true});
  `);
  const edit = app.document.querySelector<HTMLFormElement>('#projectAdminForm')!;
  edit.querySelector<HTMLElement>('[data-pa-ident-edit]')!.click();
  assert.equal(app.evaluate(`state.projectIdentCustom`), true);
  edit.querySelector<HTMLElement>('[data-pa-ident-collapse]')!.click();
  const editDesc = edit.elements.namedItem('description') as HTMLTextAreaElement;
  editDesc.value = 'Updated project scope';
  editDesc.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  edit.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const update = app.router.calls.find(c => c.method === 'PUT' && c.path === '/api/projects')!;
  assert.equal((update.body as { description: string }).description, 'Updated project scope');
  assert.equal(app.evaluate(`state.data.projects[0].description`), 'Updated project scope');
});

test('switching the active project retargets the open settings form and its actions', async t => {
  const app = await loadApp();
  t.after(app.close);
  app.evaluate(`
    state.data.projects.push({...state.data.projects[0], id:'second', name:'Second project'});
    state.projectFilter='project-1';
    switchView('projects');
    openProjectAdminDetail('project-1','members');
  `);
  const form = app.document.querySelector<HTMLFormElement>('#projectAdminForm')!;
  assert.equal(await app.evaluate("selectProject('second')"), true);
  assert.equal(app.window.location.hash, '#/projects/second/members');
  assert.equal(form.dataset.projectFor, 'second');
  assert.equal(form.querySelector<HTMLElement>('[data-project-delete]')!.dataset.projectDelete, 'second');

  const desc = form.elements.namedItem('description') as HTMLTextAreaElement;
  desc.value = 'Unsaved description';
  desc.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  app.evaluate('afConfirm=async()=>false');
  assert.equal(await app.evaluate("selectProject('project-1')"), false);
  assert.equal(app.evaluate('state.projectFilter'), 'second');
  assert.equal(desc.value, 'Unsaved description');
  app.evaluate('afConfirm=async()=>true');
  assert.equal(await app.evaluate("selectProject('')"), true);
  assert.equal(app.window.location.hash, '#/projects');
  assert.equal(app.document.querySelector<HTMLElement>('#projectDetailView')!.hidden, true);
});

test('Back after switching the project on the settings page stays consistent', async t => {
  const app = await loadApp();
  t.after(app.close);
  app.evaluate(`
    state.currentUser={id:1,loginName:'owner',isPlatformAdmin:true};
    state.data.projects.push({...state.data.projects[0], id:'second', name:'Second project'});
    state.currentView='projects';
    openProjectAdminDetail('project-1','members');
  `);
  await settle(2);
  assert.equal(app.evaluate('state.projectAdminDetailId'), 'project-1');
  assert.equal(await app.evaluate(`selectProject('second')`), true);
  await settle(2);
  assert.equal(app.window.location.hash, '#/projects/second/members');
  assert.equal(app.evaluate('state.projectAdminDetailId'), 'second');
  // 按浏览器「返回」后不允许出现表单/删除按钮仍指旧项目、切换器却显示新项目的错位。
  app.window.history.back();
  await settle(6);
  const detail = app.evaluate('state.projectAdminDetailId');
  const filter = app.evaluate('state.projectFilter');
  assert.equal(filter, 'second', 'the switcher keeps the new project');
  if (detail) assert.equal(detail, 'second', 'an open settings detail always follows the switcher');
  const route = app.evaluate<{ id?: string } | null>('parseProjectAdminRoute(location.hash)');
  if (route && route.id) assert.equal(route.id, 'second', 'a projects-route hash always matches the switcher');
  assert.notEqual(detail, 'project-1', 'no stale project-1 detail after Back');
});

test('a LOOP link to another project opens that LOOP from the open settings page', async t => {
  const app = await loadApp();
  t.after(app.close);
  app.evaluate(`
    state.currentUser={id:1,loginName:'owner',isPlatformAdmin:true};
    state.data.projects.push({...state.data.projects[0], id:'second', name:'Second project'});
    state.data.workflows.push({id:'flow-2',projectId:'second',name:'Second Flow',description:'',nodes:[],edges:[]});
    state.currentView='projects';
    openProjectAdminDetail('project-1','members');
  `);
  await settle(2);
  assert.equal(app.evaluate('state.projectAdminDetailId'), 'project-1');
  assert.equal(app.evaluate('activeViewName()'), 'projects');
  app.window.location.hash = '#/flow/flow-2';
  await settle(6);
  assert.equal(app.evaluate('state.currentView'), 'flow', 'the LOOP view opens');
  assert.equal(app.evaluate('state.workflow?.id'), 'flow-2', 'the linked LOOP is open');
  assert.equal(app.evaluate('state.projectFilter'), 'second', 'the project switched with the link');
  assert.equal(app.window.location.hash, '#/flow/flow-2', 'the flow route survives the switch');
  assert.equal(app.evaluate('state.projectAdminDetailId'), 'second', 'the settings page follows for later');
});


test('repository drawer detects Git SSH URLs and persists a default repository', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.post('/api/repositories', (call) => ({ ...(call.body as Record<string, unknown>), id: 'repo-new' }));
  app.router.put('/api/projects', (call) => call.body);
  app.router.delete('/api/repositories', { ok: true });
  app.evaluate(`
    state.projectAdminDetailId='project-1';
    state.projectDraftFor='project-1';
    state.projectDraft=projectDraftFrom(state.data.projects[0]);
    state.projectDraftBase=clone(state.projectDraft);
    state.data.repositories=[];
    openRepoDrawer('');
  `);
  const form = app.document.querySelector<HTMLFormElement>('#repoDrawerForm')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  field('repoUrl').value = 'git@gitlab.example.org:platform/payments.git';
  field('repoUrl').dispatchEvent(new app.window.Event('input', { bubbles: true }));
  await settle(6);
  assert.equal(app.document.querySelector<HTMLElement>('#repoDrawerSSHMissing')!.hidden, false);
  assert.match(app.document.querySelector('#repoDrawerSSHMissing')!.textContent, /可稍后/);
  assert.equal(app.document.querySelector<HTMLButtonElement>('#repoDrawerSave')!.disabled, false, 'a missing key is advisory and does not block saving');
  assert.equal(app.document.querySelector<HTMLElement>('#repoDrawerDetect')!.hidden, false);
  assert.equal(field('name').value, 'payments');
  assert.equal(app.document.querySelector<HTMLElement>('#repoDrawerSSH')!.hidden, false);
  field('webUrl').value = 'https://gitlab.example.org/platform/payments';
  field('defaultBranch').value = 'main';
  field('integrateBranch').value = 'release';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const create = app.router.calls.find(c => c.method === 'POST' && c.path === '/api/repositories')!;
  const createBody = create.body as { provider: string; gongfengProjectId: string; cloneUrl: string; webUrl: string; defaultBranch: string };
  assert.equal(createBody.provider, 'ssh');
  assert.equal(createBody.gongfengProjectId, '');
  assert.equal(createBody.cloneUrl, 'git@gitlab.example.org:platform/payments.git');
  assert.equal(createBody.webUrl, 'https://gitlab.example.org/platform/payments');
  assert.equal(createBody.defaultBranch, 'main');
  assert.equal(app.evaluate(`state.data.repositories[0].id`), 'repo-new');
  assert.equal(app.evaluate(`state.data.projects[0].defaultRepositoryId`), 'repo-new');
  assert.equal(app.document.querySelector('#repoDrawer')!.classList.contains('open'), false);
  app.evaluate(`window.__deleteRepo=deleteProjectRepository('repo-new')`);
  await settle(2);
  app.document.querySelector<HTMLElement>('#confirmOkBtn')!.click();
  await app.evaluate(`window.__deleteRepo`);
  assert.equal(app.evaluate(`state.data.repositories.length`), 0);
  assert.ok(app.router.calls.some(c => c.method === 'DELETE' && c.path === '/api/repositories'));
});

test('repository drawer saves AI and prefix naming settings', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.put('/api/repositories', (call) => call.body);
  app.router.get('/api/executor-models', {
    codebuddy: { configured: true, models: [{ id: 'hy4std', name: 'Hy4' }] },
    codex: { configured: true, models: [{ id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' }] },
    claude: { models: [] },
  });
  app.evaluate(`
    state.projectAdminDetailId='project-1';
    state.projectDraftFor='project-1';
    state.data.executors=[{id:'codebuddy',kind:'codebuddy',name:'CodeBuddy'},{id:'codex',kind:'codex',name:'Codex'}];
    state.data.repositories=[{
      id:'branch-repo', projectId:'project-1', provider:'github',
      name:'payments', cloneUrl:'https://github.com/acme/payments.git', defaultBranch:'main',
      workBranchNaming:{mode:'ai',executorId:'codebuddy',model:'hy4std',prompt:'Use the team namespace'}
    }];
    state.data.projects[0].defaultRepositoryId='branch-repo';
    state.projectDraft=projectDraftFrom(state.data.projects[0]);
    state.projectDraftBase=clone(state.projectDraft);
    openRepoDrawer('branch-repo');
  `);
  const form = app.document.querySelector<HTMLFormElement>('#repoDrawerForm')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const selectField = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
  await settle(6);
  assert.equal(field('workBranchNamingMode').value, 'ai');
  assert.equal(field('workBranchExecutorId').value, 'codebuddy');
  assert.equal(field('workBranchModelChoice').value, 'hy4std');
  assert.equal(field('workBranchPrompt').value, 'Use the team namespace');
  assert.equal(form.querySelector<HTMLElement>('[data-work-branch-prefix]')!.hidden, true);
  assert.equal(form.querySelector<HTMLElement>('[data-work-branch-prompt]')!.hidden, false);
  field('workBranchExecutorId').value = 'codex';
  field('workBranchExecutorId').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.equal(field('workBranchModelChoice').value, '', 'changing CLI requires a fresh model selection');
  assert.ok(Array.from(selectField('workBranchModelChoice').options).some(option => option.value === 'gpt-5.6-sol'));
  field('workBranchModelChoice').value = '__custom__';
  field('workBranchModelChoice').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  field('workBranchCustomModel').value = '  team/payment-model  ';
  field('workBranchPrompt').value = '  Use TASK- followed by the issue number  ';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  const updates = () => app.router.calls.filter(c => c.method === 'PUT' && c.path === '/api/repositories');
  assert.deepEqual((updates().at(-1)!.body as { workBranchNaming: unknown }).workBranchNaming, {
    mode: 'ai', executorId: 'codex', model: 'team/payment-model', prompt: 'Use TASK- followed by the issue number',
  });

  app.evaluate(`openRepoDrawer('branch-repo')`);
  assert.equal(field('workBranchExecutorId').value, 'codex');
  assert.equal(field('workBranchCustomModel').value, 'team/payment-model');
  field('workBranchNamingMode').value = 'prefix';
  field('workBranchNamingMode').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.equal(form.querySelector<HTMLElement>('[data-work-branch-prefix]')!.hidden, false);
  assert.equal(form.querySelector<HTMLElement>('[data-work-branch-prompt]')!.hidden, true);
  assert.deepEqual(Array.from(selectField('workBranchPrefix').options, option => [option.value, option.text]), [
    ['feature/', 'feature/'], ['custom', '自定义'], ['', '无前缀'],
  ]);
  assert.equal(field('workBranchPrefix').value, 'feature/');
  field('workBranchPrefix').value = '';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  assert.deepEqual((updates().at(-1)!.body as { workBranchNaming: unknown }).workBranchNaming, { mode: 'prefix', prefix: '' });

  app.evaluate(`openRepoDrawer('branch-repo')`);
  assert.equal(field('workBranchNamingMode').value, 'prefix');
  assert.equal(field('workBranchPrefix').value, '');

  for (const prefix of ['feat/', 'fix/', 'bugfix/']) {
    app.evaluate(`
      state.data.repositories[0].workBranchNaming={mode:'prefix',prefix:${JSON.stringify(prefix)}};
      openRepoDrawer('branch-repo');
    `);
    assert.equal(field('workBranchPrefix').value, 'custom');
    assert.equal(field('workBranchCustomPrefix').value, prefix);
    assert.equal(form.querySelector<HTMLElement>('[data-work-branch-custom-prefix]')!.hidden, false);
  }
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  assert.deepEqual((updates().at(-1)!.body as { workBranchNaming: unknown }).workBranchNaming, { mode: 'prefix', prefix: 'bugfix/' });
});

test('AI branch naming offers only CLIs configured for the user', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.put('/api/repositories', (call) => call.body);
  app.router.get('/api/executor-models', {
    codebuddy: { configured: true, models: [{ id: 'hy4std', name: 'Hy4' }] },
    codex: { configured: false, models: [{ id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' }] },
    claude: { configured: false, models: [] },
  });
  app.evaluate(`
    state.projectAdminDetailId='project-1';
    state.projectDraftFor='project-1';
    state.data.executors=[{id:'codebuddy',kind:'codebuddy',name:'CodeBuddy'},{id:'codex',kind:'codex',name:'Codex'},{id:'claude',kind:'claude-code',name:'Claude Code'}];
    state.data.repositories=[{
      id:'branch-repo', projectId:'project-1', provider:'github',
      name:'payments', cloneUrl:'https://github.com/acme/payments.git', defaultBranch:'main',
      workBranchNaming:{mode:'prefix',prefix:'feature/'}
    }];
    state.data.projects[0].defaultRepositoryId='branch-repo';
    state.projectDraft=projectDraftFrom(state.data.projects[0]);
    state.projectDraftBase=clone(state.projectDraft);
    openRepoDrawer('branch-repo');
  `);
  const form = app.document.querySelector<HTMLFormElement>('#repoDrawerForm')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
  const executorSelect = () => form.elements.namedItem('workBranchExecutorId') as HTMLSelectElement;
  const options = () => Array.from(executorSelect().options, option => [option.value, option.text, option.disabled]);
  const updates = () => app.router.calls.filter(c => c.method === 'PUT' && c.path === '/api/repositories');
  field('workBranchNamingMode').value = 'ai';
  field('workBranchNamingMode').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(6);
  assert.deepEqual(options(), [['', '选择 CLI', false], ['codebuddy', 'CodeBuddy', false]],
    'CLIs the user cannot run are not offered, as in the role editor');

  // A CLI that is not usable cannot be saved as a new choice.
  executorSelect().add(new app.window.Option('Codex', 'codex'));
  field('workBranchExecutorId').value = 'codex';
  fieldsDispatchChange(app, field('workBranchExecutorId'));
  field('workBranchModelChoice').value = 'gpt-5.6-sol';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  assert.equal(updates().length, 0, 'an unconfigured CLI is rejected before saving');
  assert.match(app.document.body.textContent, /请选用已配置的 CLI/);

  // A stored CLI the current editor has not configured stays visible but
  // disabled, and saving other fields keeps it.
  app.evaluate(`
    state.data.repositories[0].workBranchNaming={mode:'ai',executorId:'codex',model:'gpt-5.6-sol',prompt:''};
    openRepoDrawer('branch-repo');
  `);
  await settle(6);
  assert.deepEqual(options(), [['', '选择 CLI', false], ['codex', 'Codex（未配置）', true], ['codebuddy', 'CodeBuddy', false]]);
  assert.equal(field('workBranchExecutorId').value, 'codex');
  field('defaultBranch').value = 'trunk';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(8);
  assert.equal(updates().length, 1);
  assert.equal((updates().at(-1)!.body as { defaultBranch: string }).defaultBranch, 'trunk');
  assert.deepEqual((updates().at(-1)!.body as { workBranchNaming: unknown }).workBranchNaming, { mode: 'ai', executorId: 'codex', model: 'gpt-5.6-sol', prompt: '' });
});

function fieldsDispatchChange(app: { window: { Event: typeof Event } }, el: Element): void {
  el.dispatchEvent(new app.window.Event('change', { bubbles: true }));
}

test('AI branch naming says the CLI list is loading instead of not configured', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  let release!: () => void;
  app.router.get('/api/executor-models', () => new Promise(resolve => {
    release = () => resolve({ codebuddy: { configured: true, models: [{ id: 'hy4std', name: 'Hy4' }] } });
  }));
  app.evaluate(`
    state.projectAdminDetailId='project-1';
    state.projectDraftFor='project-1';
    state.data.executors=[{id:'codebuddy',kind:'codebuddy',name:'CodeBuddy'},{id:'codex',kind:'codex',name:'Codex'}];
    state.data.repositories=[{
      id:'saved-ai', projectId:'project-1', provider:'github',
      name:'payments', cloneUrl:'https://github.com/acme/payments.git', defaultBranch:'main',
      workBranchNaming:{mode:'ai',executorId:'codebuddy',model:'hy4std',prompt:''}
    },{
      id:'prefix-repo', projectId:'project-1', provider:'github',
      name:'ledger', cloneUrl:'https://github.com/acme/ledger.git', defaultBranch:'main',
      workBranchNaming:{mode:'prefix',prefix:'feature/'}
    }];
    state.projectDraft=projectDraftFrom(state.data.projects[0]);
    state.projectDraftBase=clone(state.projectDraft);
    openRepoDrawer('saved-ai');
  `);
  const form = app.document.querySelector<HTMLFormElement>('#repoDrawerForm')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
  const options = () => Array.from(field('workBranchExecutorId').options, option => [option.value, option.text, option.disabled]);
  await settle(2);
  assert.deepEqual(options(), [['', '选择 CLI', false], ['codebuddy', 'CodeBuddy（检查配置中）', true]],
    'a saved CLI is not reported as unconfigured before the catalog answers');
  assert.equal(field('workBranchExecutorId').value, 'codebuddy');
  release();
  await settle(6);
  assert.deepEqual(options(), [['', '选择 CLI', false], ['codebuddy', 'CodeBuddy', false]]);
  assert.equal(field('workBranchExecutorId').value, 'codebuddy');

  // Switching a prefix repository to AI while the catalog reloads shows the
  // checking placeholder rather than "no configured CLI".
  app.evaluate(`closeRepoDrawer({restoreFocus:false});openRepoDrawer('prefix-repo');`);
  field('workBranchNamingMode').value = 'ai';
  field('workBranchNamingMode').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(2);
  assert.deepEqual(options(), [['', '检查配置中…', false]]);
  release();
  await settle(6);
  assert.deepEqual(options(), [['', '选择 CLI', false], ['codebuddy', 'CodeBuddy', false]]);
});

test('project owner deletes a project from its danger zone and the list moves on', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.delete('/api/projects/okr-system', (call) => ({ id: 'okr-system', archivedAt: '2026-11-01T00:00:00Z' }));
  app.evaluate(`
    afConfirm=async()=>true;
    state.authRequired=true;
    state.currentUser={id:7,loginName:'owner'};
    state.data.users=[state.currentUser];
    state.data.projects=[...state.data.projects,{id:'okr-system',name:'OKR系统',ownerId:7,members:[]}];
    state.projectFilter='okr-system';
  `);
  const values = app.evaluate<{
    owner: boolean;
    other: boolean;
    unsaved: boolean;
    row: boolean;
    hidden: string;
  }>(`({
    owner:canDeleteProject({id:'okr-system',ownerId:7}),
    other:canDeleteProject({id:'x',ownerId:8}),
    unsaved:canDeleteProject(null),
    row:projectDeleteRow({id:'okr-system',ownerId:7}).includes('data-project-delete="okr-system"'),
    hidden:projectDeleteRow({id:'x',ownerId:8})
  })`);
  assert.deepEqual({ ...values }, { owner: true, other: false, unsaved: false, row: true, hidden: '' });
  await app.evaluate(`deleteProjectAdmin('okr-system')`);
  await settle(4);
  assert.ok(app.router.calls.some(c => c.method === 'DELETE' && c.path === '/api/projects/okr-system'));
  assert.equal(app.evaluate(`state.data.projects.some(p=>p.id==='okr-system')`), false);
  assert.notEqual(app.evaluate(`state.projectFilter`), 'okr-system');
  assert.equal(app.evaluate(`localStorage.getItem('agentflow.activeProject')`), app.evaluate(`state.projectFilter`));
  assert.equal(app.evaluate(`state.projectAdminDetailId||''`), '');
});

test('switching the top-bar project moves an open project detail page to that project', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.evaluate(`
    state.currentUser={id:1,loginName:'owner',isPlatformAdmin:true};
    state.data.projects.push({id:'project-2',name:'TestForge',key:'TF',ownerId:1,members:[]});
    state.currentView='projects';
    openProjectAdminDetail('project-1','tapd');
  `);
  await settle(2);
  assert.equal(app.evaluate(`state.projectAdminDetailId`), 'project-1');
  const before = app.evaluate(`state.projectFilter`);
  app.evaluate(`state.projectDraft.name='改了一半'; afConfirm=async()=>false`);
  assert.equal(await app.evaluate(`selectProject('project-2')`), false, 'declining the unsaved-edit prompt stays put');
  assert.equal(app.evaluate(`state.projectAdminDetailId`), 'project-1');
  assert.equal(app.evaluate(`state.projectFilter`), before);
  assert.equal(app.evaluate(`state.projectDraft.name`), '改了一半', 'the unsaved name is kept');
  app.evaluate(`afConfirm=async()=>true`);
  assert.equal(await app.evaluate(`selectProject('project-2')`), true);
  await settle(2);
  assert.equal(app.evaluate(`state.projectAdminDetailId`), 'project-2', 'the detail page follows the switcher');
  assert.equal(app.evaluate(`state.projectAdminTab`), 'tapd', 'the open tab is kept');
  assert.equal(app.window.location.hash, '#/projects/project-2/advanced');
  assert.equal(app.evaluate(`parseProjectAdminRoute('#/projects/project-2/tapd').tab`), 'tapd', 'existing bookmarks still select Advanced settings');
  const deleteButton = app.document.querySelector<HTMLElement>('#projectAdminForm [data-project-delete]');
  assert.equal(deleteButton?.dataset.projectDelete, 'project-2', 'the danger zone targets the new project');
  assert.equal(app.window.history.state?.paDetail, true, '返回 still pops the detail entry instead of pushing another');

  assert.equal(await app.evaluate(`selectProject('')`), true);
  await settle(2);
  assert.equal(app.evaluate(`state.projectAdminDetailId`), null, 'clearing the project returns to the list');
});
