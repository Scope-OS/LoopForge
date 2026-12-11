import fs = require('node:fs');
import vm = require('node:vm');
import assert = require('node:assert/strict');
const bundle = fs.readFileSync(process.argv[2], 'utf8');
function source(name: string): string {
  const match = new RegExp('^(?:async )?function ' + name + '\\(', 'm').exec(bundle);
  assert(match, name);
  const tail = bundle.slice(match.index);
  const next = /\n(?:async )?function |\n(?:let|const) [A-Za-z]|\n\/\//.exec(tail);
  return next ? tail.slice(0, next.index) : tail;
}
interface ApproverUser {
  id: number;
  loginName?: string;
  chineseName?: string;
  isPlatformAdmin?: boolean;
}
interface RunApprovers {
  roles?: string[];
  userIds?: number[];
}
interface RunNode {
  status: string;
  approvers?: RunApprovers;
}
interface RunObj {
  id: string;
  status: string;
  workflowId: string;
  executionContext: { projectId: string; responsibleUserId: number };
  workflowSnapshot?: { nodes: Array<{ id: string; type: string; approvers: RunApprovers }> };
  nodes: Record<string, RunNode>;
}
interface ProjectObj {
  id: string;
  ownerId?: number;
  members?: Array<{ userId: number; role: string }>;
}
interface ApproverCtx extends vm.Context {
  state: {
    authRequired: boolean;
    currentUser: ApproverUser;
    data: { users: ApproverUser[]; projects: ProjectObj[]; runs: RunObj[] };
    workflow: { projectId: string };
  };
  lfT: (zh: string) => string;
  escapeHTML: (v: unknown) => string;
  scopedRuns: (r: RunObj[]) => RunObj[];
  turnsExhausted: () => boolean;
  clarificationEvidenceHTML: () => string;
  approverUserIds: (a: unknown) => number[];
  nodeApprovers: (r: RunObj, nodeId: string) => unknown;
  nodeDecisionBlock: (r: RunObj, nodeId: string) => string;
  nodeApproversHTML: (r: RunObj, nodeId: string) => string;
  approvalQuestionHTML: (node: RunNode, r: RunObj, unused: undefined, nodeId: string) => string;
  canDecideRun: (r: RunObj) => boolean;
  runReadOnlyHTML: (r: RunObj, nodeId: string) => string;
  approversText: (a: RunApprovers) => string;
  approversDesignated: (a: RunApprovers) => boolean;
  approvalItems: () => RunObj[];
  flowApproverCandidates: () => ApproverUser[];
}
const users: ApproverUser[] = [{id: 1, loginName: 'owner'}, {id: 2, loginName: 'pm', chineseName: '产品'}, {id: 3, loginName: 'dev'}, {id: 4, loginName: 'viewer'}];
const project: ProjectObj = {id: 'p', ownerId: 1, members: [{userId: 2, role: 'member'}, {userId: 3, role: 'maintainer'}, {userId: 4, role: 'viewer'}]};
function context(currentUser: ApproverUser): ApproverCtx {
  const ctx: ApproverCtx = {
    state: {authRequired: true, currentUser, data: {users, projects: [project], runs: []}, workflow: {projectId: 'p'}},
    lfT: (zh: string) => zh, escapeHTML: (v: unknown) => String(v), scopedRuns: (r: RunObj[]) => r,
    turnsExhausted: () => false, clarificationEvidenceHTML: () => '',
    approverUserIds: () => [],
    nodeApprovers: () => undefined,
    nodeDecisionBlock: () => '',
    nodeApproversHTML: () => '',
    approvalQuestionHTML: () => '',
    canDecideRun: () => false,
    runReadOnlyHTML: () => '',
    approversText: () => '',
    approversDesignated: () => false,
    approvalItems: () => [],
    flowApproverCandidates: () => [],
  };
  vm.createContext(ctx);
  for (const name of ['userById', 'userDisplay', 'approverRoleOptions', 'approverUserIds', 'approverRoles', 'approversDesignated',
    'approversText', 'approversAllow', 'waitingNodeId', 'runWriteProjectId', 'runDecisionBlock', 'canDecideRun', 'nodeApprovers',
    'nodeDecisionBlock', 'nodeApproversHTML', 'runReadOnlyHTML', 'approvalItems', 'approvalQuestionHTML',
    'flowApproverCandidates']) vm.runInContext(source(name), ctx);
  return ctx;
}
function run(id: string, approvers?: number[] | RunApprovers | null, responsibleUserId = 1): RunObj {
  const designated = Array.isArray(approvers) ? {userIds: approvers} : approvers;
  return {id, status: 'waiting', workflowId: 'wf', executionContext: {projectId: 'p', responsibleUserId},
    nodes: {gate: {status: 'waiting_approval', ...(designated ? {approvers: designated} : {})}}};
}

const pm = context({id: 2});
const assigned = run('assigned', [2]);
assert.deepEqual([...pm.approverUserIds(pm.nodeApprovers(assigned, 'gate'))], [2]);
assert.equal(pm.nodeDecisionBlock(assigned, 'gate'), '', 'designated approver decides');
assert.match(pm.nodeApproversHTML(assigned, 'gate'), /pm\(产品\)/);
assert.equal(pm.nodeApproversHTML(run('open'), 'gate'), '', 'open gates show no assignee line');
assert.match(pm.approvalQuestionHTML(assigned.nodes.gate, assigned, undefined, 'gate'), /指定确认人[\s\S]*pm\(产品\)/,
  'list summaries carry no snapshot nodes, so cards name approvers by node id');

const owner = context({id: 1});
assert.equal(owner.canDecideRun(assigned), true, 'run controls stay with project writers');
assert.equal(owner.nodeDecisionBlock(assigned, 'gate'), 'approver');
assert.match(owner.runReadOnlyHTML(assigned, 'gate'), /只能由指定确认人处理：pm\(产品\)/);
assert.doesNotMatch(owner.runReadOnlyHTML(assigned, 'gate'), /只读成员/, 'a designated project writer is not called a read-only member');
assert.equal(owner.nodeDecisionBlock(run('open'), 'gate'), '', 'gates without approvers keep the project rule');

const admin = context({id: 3, isPlatformAdmin: true});
assert.equal(admin.nodeDecisionBlock(assigned, 'gate'), '', 'platform admins can always decide');

const snapshot: RunObj = {...run('snapshot'), workflowSnapshot: {nodes: [{id: 'gate', type: 'approval', approvers: {userIds: [3]}}]}};
delete snapshot.nodes.gate.approvers;
assert.deepEqual([...owner.approverUserIds(owner.nodeApprovers(snapshot, 'gate'))], [3], 'full run views read the frozen node');

// Roles resolve against the run's project (owner 1, maintainer 3, member 2,
// viewer 4) and its responsible user.
const byRole = (roles: string[], responsible: number): RunObj => run('roles', {roles}, responsible);
const roleCases: Array<[string[], number, number[]]> = [
  [['owner'], 0, [1]],
  [['maintainer'], 0, [3]],
  [['member'], 0, [2]],
  [['responsible'], 4, [4]],
  [['maintainer', 'responsible'], 2, [2, 3]],
];
for (const [roles, responsible, allowed] of roleCases) {
  for (const uid of [1, 2, 3, 4]) {
    const expected = allowed.includes(uid) && uid !== 4 ? '' : 'approver';
    const ctx = context({id: uid});
    if (uid === 4) assert.equal(ctx.nodeDecisionBlock(byRole(roles, responsible), 'gate'), 'viewer', 'viewers stay read-only even as run owner');
    else assert.equal(ctx.nodeDecisionBlock(byRole(roles, responsible), 'gate'), expected, `roles ${roles} user ${uid}`);
  }
}
assert.match(owner.runReadOnlyHTML(run('mixed', {roles: ['maintainer', 'responsible'], userIds: [2]}, 3), 'gate'),
  /只能由指定确认人处理：项目维护者、运行负责人（dev）、pm\(产品\)/);
assert.equal(owner.approversText({roles: ['responsible']}), '运行负责人', 'the editor has no run to resolve the run owner');
assert.equal(owner.approversDesignated({roles: ['viewer']}), false, 'unknown roles designate nobody');

const runs: RunObj[] = [assigned, run('mine-open'), run('assigned-to-dev', [3]), run('other-open', null, 3), run('maintainers', {roles: ['maintainer']}),
  run('run-owner', {roles: ['responsible']}, 2)];
const itemCases: Array<[number, string[]]> = [[1, ['mine-open']], [2, ['assigned', 'run-owner']], [3, ['assigned-to-dev', 'other-open', 'maintainers']]];
for (const [user, ids] of itemCases) {
  const ctx = context({id: user});
  ctx.state.data.runs = runs;
  assert.deepEqual(ctx.approvalItems().map((r) => r.id), ids, `approval items for user ${user}`);
}

assert.deepEqual(owner.flowApproverCandidates().map((u) => u.id), [1, 2, 3], 'read-only members are not offered as approvers');
owner.state.data.projects = [{id: 'p'}];
assert.equal(owner.flowApproverCandidates().length, users.length, 'open projects offer every user');
