import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, settle } from '../lib/load-app.mjs';

test('the owner can grant a subset without accidentally widening a grant', async (t) => {
  const app = await loadApp();
  t.after(app.close);
  app.router.put('/api/runners/mine/shared-projects', { ok: true });
  app.evaluate(`
    state.currentUser={id:1};
    state.data.users=[{id:2,loginName:'writer'},{id:3,loginName:'viewer'},{id:4,loginName:'second'}];
    state.data.projects=[{id:'one',name:'One',ownerId:1,members:[{userId:2,role:'member'},{userId:3,role:'viewer'},{userId:4,role:'maintainer'}]}];
    window.__sharing=editRunnerSharing({id:'mine',name:'Laptop',ownerUserId:1,sharedProjectMembers:{one:[2]}});
  `);
  await settle();
  const get = <T extends Element = Element>(query: string): T | null => app.document.querySelector<T>(query);
  assert.ok(get<HTMLInputElement>('[data-share-project]')!.checked);
  assert.equal(get<HTMLSelectElement>('.runner-grant select')!.value, 'members');
  assert.ok(get<HTMLInputElement>('[data-member="2"]')!.checked);
  assert.equal(get('[data-member="3"]'), null);
  get<HTMLElement>('[data-member="2"]')!.click();
  assert.ok(get<HTMLButtonElement>('#confirmOkBtn')!.disabled);
  get<HTMLElement>('[data-member="4"]')!.click();
  assert.equal(get<HTMLButtonElement>('#confirmOkBtn')!.disabled, false);
  get<HTMLElement>('#confirmOkBtn')!.click();
  await settle(6);
  const call = app.router.calls.find((c) => c.path === '/api/runners/mine/shared-projects')!;
  assert.deepEqual(call.body, { projectIds: [], projectMembers: { one: [4] } });
});
