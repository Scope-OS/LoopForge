import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

// A new requirement can name its parent and prerequisites in the creation
// wizard instead of only through a later edit.
const flow = { id: 'flow-1', projectId: 'project-1', name: 'Delivery Flow', status: 'published', publishedRevision: 1 };
const issues = [
  { id: 'sys', projectId: 'project-1', number: 1, title: '统一账号体系', status: 'backlog' },
  { id: 'api', projectId: 'project-1', number: 2, title: '后端：账号服务 API', status: 'done', parentId: 'sys' },
  { id: 'web', projectId: 'project-1', number: 3, title: '前端：登录页', status: 'todo', parentId: 'api' },
  { id: 'other', projectId: 'project-2', number: 1, title: '别的项目', status: 'todo' },
];

type LoadedApp = Awaited<ReturnType<typeof loadApp>>;

function setup(app: LoadedApp) {
  app.evaluate(`state.projectFilter='project-1';state.data.issues=${JSON.stringify(issues)};state.data.workflows=[${JSON.stringify(flow)}];state.data.tasks=[];state.data.runs=[]`);
}
const json = <T = unknown,>(app: LoadedApp, expr: string): T => JSON.parse(String(app.evaluate(`JSON.stringify(${expr})`)));

test('the creation wizard sets the parent, prerequisites and automatic start', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  const $ = <E extends Element = HTMLElement>(s: string) => app.document.querySelector<E>(s)!;
  $('#newIssue').click();
  assert.equal($<HTMLDetailsElement>('#reqBreakdown').open, false, 'the breakdown starts collapsed');
  assert.equal($('#reqBreakdownSummary').textContent, '');
  const options = [...$<HTMLSelectElement>('#reqParent').options].map((o) => o.value);
  assert.deepEqual(options, ['', 'sys', 'api', 'web'], 'only requirements of the current project');
  const deps = () => [...app.document.querySelectorAll<HTMLInputElement>('#reqDependsOn input')].map((i) => i.value);
  assert.deepEqual(deps(), ['sys', 'api', 'web']);
  assert.equal($('#reqDependsOn .repo-check').title, 'ISS-1 统一账号体系');

  // Under "web" the new requirement may not wait for "web" or its ancestors.
  $<HTMLInputElement>('#reqDependsOn input[value="sys"]').checked = true;
  $<HTMLSelectElement>('#reqParent').value = 'web';
  $<HTMLSelectElement>('#reqParent').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.deepEqual(deps(), []);
  $<HTMLSelectElement>('#reqParent').value = 'api';
  $<HTMLSelectElement>('#reqParent').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.deepEqual(deps(), ['web']);
  $<HTMLInputElement>('#reqDependsOn input[value="web"]').click();
  $('#reqAutoDispatch').click();
  assert.equal($('#reqBreakdownSummary').textContent, '父需求 ISS-2 · 前置 1 个 · 前置和子需求完成后自动启动');

  const input = $<HTMLTextAreaElement>('#chatInput');
  input.value = '个人中心接入账号服务';
  input.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  let body: Record<string, unknown> | null = null;
  app.router.post('/api/issues', (call) => {
    body = (call.body || {}) as Record<string, unknown>;
    return { status: 200, body: { id: 'child', ...body } };
  });
  $('#reqCreate').click();
  await settle(6);
  assert.equal(body!.parentId, 'api');
  assert.deepEqual(body!.dependsOn, ['web']);
  assert.equal(body!.autoDispatch, true);
});

test('without a LOOP there is no automatic start', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  const $ = (s: string) => app.document.querySelector<HTMLElement>(s)!;
  $('#newIssue').click();
  $('#reqAutoDispatch').click();
  $('[data-req-delivery="none"]').click();
  assert.equal($('#reqAutoDispatchRow').hidden, true);
  assert.equal(app.evaluate('selectedReqAutoDispatch()'), false);
});

test('a draft keeps the breakdown across a reload of the wizard', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  const $ = <E extends Element = HTMLElement>(s: string) => app.document.querySelector<E>(s)!;
  $('#newIssue').click();
  $<HTMLSelectElement>('#reqParent').value = 'sys';
  $<HTMLSelectElement>('#reqParent').dispatchEvent(new app.window.Event('change', { bubbles: true }));
  $<HTMLInputElement>('#reqDependsOn input[value="web"]').click();
  const draft = json<{ parentId?: string; dependsOn?: string[] }>(app, 'readRequirementComposerDraft()');
  assert.equal(draft.parentId, 'sys');
  assert.deepEqual(draft.dependsOn, ['web']);
  app.evaluate('resetRequirementComposer()');
  assert.equal($<HTMLSelectElement>('#reqParent').value, '');
  app.evaluate(`applyRequirementComposerDraft(${JSON.stringify(draft)})`);
  assert.equal($<HTMLSelectElement>('#reqParent').value, 'sys');
  assert.equal($<HTMLDetailsElement>('#reqBreakdown').open, true);
  assert.deepEqual(json<string[]>(app, 'selectedReqDependsOn()'), ['web']);
});

test('"New child requirement" in the detail opens the wizard under that parent', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  app.router.get('/api/issues/sys', { issue: issues[0], comments: [] });
  await app.evaluate(`openIssueDetail('sys','overview')`);
  await settle(4);
  const button = app.document.querySelector<HTMLButtonElement>('#issueDetailBody [data-new-child-issue]')!;
  assert.equal(button.textContent, '新建子需求');
  button.click();
  await settle(2);
  const $ = <E extends Element = HTMLElement>(s: string) => app.document.querySelector<E>(s)!;
  assert.equal($('#requirementModal').classList.contains('open'), true);
  assert.equal($<HTMLSelectElement>('#reqParent').value, 'sys');
  assert.equal($<HTMLDetailsElement>('#reqBreakdown').open, true);
  assert.equal($('#reqBreakdownSummary').textContent, '父需求 ISS-1');
  assert.deepEqual([...app.document.querySelectorAll<HTMLInputElement>('#reqDependsOn input')].map((i) => i.value), ['api', 'web']);
});

test('a draft restored before the list loads keeps its parent and prerequisites', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  const draft = { open: true, projectId: 'project-1', title: '草稿', input: '', target: 'local', delivery: 'sop', parentId: 'sys', dependsOn: ['web'], autoDispatch: true };
  app.evaluate(`state.data.issues=[];applyRequirementComposerDraft(${JSON.stringify(draft)});$('#requirementModal').classList.add('open');persistRequirementComposer()`);
  const $ = <E extends Element = HTMLElement>(s: string) => app.document.querySelector<E>(s)!;
  assert.equal($<HTMLSelectElement>('#reqParent').value, 'sys', 'kept under a placeholder');
  assert.deepEqual(json<string[]>(app, 'selectedReqDependsOn()'), ['web']);
  assert.equal(json<{ parentId?: string }>(app, 'readRequirementComposerDraft()').parentId, 'sys', 'saving the draft keeps it');
  app.evaluate(`applyIssueSnapshot(issueSnapshotTicket(),{issues:${JSON.stringify(issues)}})`);
  assert.equal($<HTMLSelectElement>('#reqParent').value, 'sys');
  assert.match($<HTMLSelectElement>('#reqParent').selectedOptions[0].textContent || '', /统一账号体系/);
  assert.deepEqual(json<string[]>(app, 'selectedReqDependsOn()'), ['web']);
});

test('"New child requirement" works from a detail opened before the list', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  app.evaluate('state.data.issues=[]');
  app.router.get('/api/issues/sys', { issue: issues[0], comments: [] });
  await app.evaluate(`openIssueDetail('sys','overview')`);
  await settle(4);
  app.document.querySelector<HTMLButtonElement>('#issueDetailBody [data-new-child-issue]')!.click();
  await settle(2);
  const $ = <E extends Element = HTMLElement>(s: string) => app.document.querySelector<E>(s)!;
  assert.equal($('#requirementModal').classList.contains('open'), true);
  assert.equal($<HTMLSelectElement>('#reqParent').value, 'sys');
  assert.match($<HTMLSelectElement>('#reqParent').selectedOptions[0].textContent || '', /ISS-1 统一账号体系/);
});

test('the summary shows an automatic start without a parent or prerequisites', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  setup(app);
  const $ = (s: string) => app.document.querySelector<HTMLElement>(s)!;
  $('#newIssue').click();
  $('#reqAutoDispatch').click();
  assert.equal($('#reqBreakdownSummary').textContent, '子需求完成后自动启动');
});
