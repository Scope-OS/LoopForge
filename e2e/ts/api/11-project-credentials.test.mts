import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cleanup, del, ensureProject, get, post, put, track } from '../lib/api.mjs';
import { cfg, uid } from '../lib/env.mjs';

interface ProjectCredentialItem {
  id: string;
  projectId?: string;
  name?: string;
  kind?: string;
  disabled?: boolean;
  variables?: string[];
}
interface ProjectCredentialsList {
  canManage: boolean;
  credentials: ProjectCredentialItem[];
}

after(cleanup);

test('project credential creation, renaming, and deletion expose only metadata', async () => {
  await ensureProject();
  const path = `/api/projects/${encodeURIComponent(cfg.projectId)}/credentials`;
  const secret = `test-only-${randomUUID()}`;
  const input = {
    name: uid('credential'),
    kind: 'token',
    fields: [{ name: 'ARTIFACT_TOKEN', value: secret }],
  };
  const created = await post(path, input, { expect: 201, raw: true });
  const createdData = created.data as ProjectCredentialItem;
  const { id } = createdData;
  assert.ok(id);
  const itemPath = `${path}/${encodeURIComponent(id)}`;
  track(`credential ${id}`, () => del(itemPath));
  assert.equal(createdData.projectId, cfg.projectId);
  assert.deepEqual(createdData.variables, ['ARTIFACT_TOKEN']);

  const renamed = await put(itemPath, {
    name: input.name,
    kind: input.kind,
    disabled: true,
    fields: [{ name: 'RELEASE_TOKEN', previousName: 'ARTIFACT_TOKEN' }],
  }, { expect: 200, raw: true });
  const renamedData = renamed.data as ProjectCredentialItem;
  assert.deepEqual(renamedData.variables, ['RELEASE_TOKEN']);
  assert.equal(renamedData.disabled, true);

  const listed = await get(path, { expect: 200, raw: true });
  const listedData = listed.data as ProjectCredentialsList;
  assert.equal(listedData.canManage, true);
  const metadata = listedData.credentials.find(item => item.id === id)!;
  assert.equal(metadata?.name, input.name);
  assert.equal(metadata.kind, input.kind);
  assert.deepEqual(metadata.variables, ['RELEASE_TOKEN']);
  assert.equal(metadata.disabled, true);
  for (const response of [created, renamed, listed]) {
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.ok(!response.text.includes(secret), 'credential values must stay write-only');
  }

  await del(itemPath, { expect: 204 });
  assert.ok(!(await get<ProjectCredentialsList>(path)).credentials.some(item => item.id === id));
});
