import assert from 'node:assert/strict';
import { cfg, defaultSandbox, requireToken } from './env.mjs';

export interface ApiOptions {
  expect?: number | number[];
  auth?: boolean;
  headers?: Record<string, string>;
  raw?: boolean;
  timeoutMs?: number;
  token?: string;
  cookie?: string;
}

export interface ApiRawResponse {
  status: number;
  headers: Headers;
  data: unknown;
  text: string;
}

export interface ApiNodeState {
  nodeId?: string;
  status?: string;
  error?: string;
  childRunId?: string;
  [key: string]: unknown;
}

export interface ApiRun {
  id: string;
  status: string;
  error?: string;
  workflowId?: string;
  workflowSnapshot?: { id?: string; [key: string]: unknown };
  executionContext?: { workspaceRunId?: string; [key: string]: unknown };
  repositories?: Array<{ repositoryId?: string; workspaceDir?: string; name?: string }>;
  repository?: { repositoryId?: string; workspaceDir?: string; name?: string };
  nodes?: Record<string, ApiNodeState>;
  [key: string]: unknown;
}

export interface ApiProject {
  id: string;
  key?: string;
  name?: string;
  ownerId?: number;
  members?: Array<{ userId: number; role?: string }>;
  [key: string]: unknown;
}

export interface ApiUser {
  id: number;
  loginName: string;
  platformRole?: string;
  isPlatformAdmin?: boolean;
  [key: string]: unknown;
}

export class HTTPError extends Error {
  status: number;
  body: unknown;
  constructor(method: string, path: string, status: number, body: unknown) {
    super(`${method} ${path} -> HTTP ${status}: ${typeof body === 'string' ? body.slice(0, 400) : JSON.stringify(body).slice(0, 400)}`);
    this.status = status;
    this.body = body;
  }
}

// api performs one request against the target deployment. `expect` lists the
// acceptable statuses; anything else throws with the response body so a
// failing assertion explains itself. `token` replaces the suite token (e.g.
// cfg.tokenB for a second user); `cookie` sends a browser session instead.
export function api(method: string, path: string, body: unknown, opts: ApiOptions & { raw: true }): Promise<ApiRawResponse>;
export function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown, opts?: ApiOptions): Promise<T>;
export async function api(method: string, path: string, body?: unknown, opts: ApiOptions = {}): Promise<unknown> {
  const { expect = [200, 201, 202, 204], auth = true, headers = {}, raw = false, timeoutMs = 60_000, token, cookie } = opts;
  const reqHeaders: Record<string, string> = { Accept: 'application/json', ...headers };
  const init: RequestInit = { method, headers: reqHeaders, signal: AbortSignal.timeout(timeoutMs) };
  if (cookie) reqHeaders.Cookie = cookie;
  else if (auth) reqHeaders.Authorization = `Bearer ${token || requireToken()}`;
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(cfg.base + path, init);
  const text = await res.text();
  let data: unknown = text;
  if ((res.headers.get('content-type') || '').includes('json') && text) {
    try { data = JSON.parse(text); } catch { /* keep text */ }
  }
  const expected = Array.isArray(expect) ? expect : [expect];
  if (!expected.includes(res.status)) throw new HTTPError(method, path, res.status, data);
  return raw ? { status: res.status, headers: res.headers, data, text } : data;
}

export function get(path: string, opts: ApiOptions & { raw: true }): Promise<ApiRawResponse>;
export function get<T = Record<string, unknown>>(path: string, opts?: ApiOptions): Promise<T>;
export function get(path: string, opts?: ApiOptions): Promise<unknown> { return api('GET', path, undefined, opts); }

export function post(path: string, body: unknown, opts: ApiOptions & { raw: true }): Promise<ApiRawResponse>;
export function post<T = Record<string, unknown>>(path: string, body?: unknown, opts?: ApiOptions): Promise<T>;
export function post(path: string, body?: unknown, opts?: ApiOptions): Promise<unknown> { return api('POST', path, body ?? {}, opts); }

export function put(path: string, body: unknown, opts: ApiOptions & { raw: true }): Promise<ApiRawResponse>;
export function put<T = Record<string, unknown>>(path: string, body?: unknown, opts?: ApiOptions): Promise<T>;
export function put(path: string, body?: unknown, opts?: ApiOptions): Promise<unknown> { return api('PUT', path, body, opts); }

export function del<T = Record<string, unknown>>(path: string, opts?: ApiOptions): Promise<T> {
  return api<T>('DELETE', path, undefined, { expect: [200, 204, 404], ...opts });
}

export function list<T = Record<string, unknown>>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    for (const key of ['items', 'data', 'list']) if (Array.isArray(rec[key])) return rec[key] as T[];
  }
  return [];
}

export async function waitFor<T>(label: string, fn: () => Promise<T | null | undefined | false>, { timeoutMs = 120_000, intervalMs = 2_000 }: { timeoutMs?: number; intervalMs?: number } = {}): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | null | undefined | false;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${label}`);
}

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled', 'rejected']);

// waitRun polls a run until `predicate(run)` holds. It fails fast when the run
// reaches a terminal status the caller did not ask for.
export async function waitRun(id: string, predicate: (run: ApiRun) => unknown, { timeoutMs = 300_000, label = 'run condition' }: { timeoutMs?: number; label?: string } = {}): Promise<ApiRun> {
  let run: ApiRun;
  return waitFor<ApiRun>(`${id}: ${label}`, async () => {
    run = await get<ApiRun>(`/api/runs/${id}`);
    if (predicate(run)) return run;
    if (TERMINAL.has(run.status)) {
      const nodes = Object.values(run.nodes || {}).map((n) => `${n.nodeId}=${n.status}${n.error ? `(${String(n.error).slice(0, 160)})` : ''}`).join(', ');
      throw new Error(`${id} ended ${run.status} before ${label}; nodes: ${nodes}; error: ${run.error || ''}`);
    }
    return null;
  }, { timeoutMs, intervalMs: 3_000 });
}

export function nodeOf(run: ApiRun, nodeId: string): ApiNodeState {
  const node = run.nodes?.[nodeId];
  assert.ok(node, `run ${run.id} has no node ${nodeId}; nodes: ${Object.keys(run.nodes || {}).join(',')}`);
  return node;
}

export const nodeStatus = (run: ApiRun, nodeId: string): string | undefined => run.nodes?.[nodeId]?.status;

// Cleanup registry: every created resource registers its own teardown so a
// failing test still leaves the deployment clean.
const cleanups: Array<{ label: string; fn: () => Promise<unknown> | unknown }> = [];
export function track(label: string, fn: () => Promise<unknown> | unknown): void {
  cleanups.push({ label, fn });
}
export async function cleanup(): Promise<void> {
  if (cfg.keep) {
    console.log(`AGENTFLOW_E2E_KEEP=1: leaving ${cleanups.length} resources in place`);
    cleanups.length = 0;
    return;
  }
  const failures: string[] = [];
  while (cleanups.length) {
    const { label, fn } = cleanups.pop()!;
    try { await fn(); } catch (err: unknown) { failures.push(`${label}: ${err instanceof Error ? err.message : String(err)}`); }
  }
  if (failures.length) console.warn(`cleanup failures:\n  ${failures.join('\n  ')}`);
}

// ensureProject returns the long-lived e2e project. Projects have no delete
// endpoint, so the suite reuses one fixed project instead of leaking one per run.

export async function ensureProject(): Promise<ApiProject> {
  let project = await get<ApiProject>(`/api/projects/${cfg.projectId}`, { expect: [200, 404] });
  if (project?.id !== cfg.projectId) {
    project = await post<ApiProject>('/api/projects', {
      id: cfg.projectId,
      key: 'E2E',
      name: 'E2E 自动化测试（勿用）',
      description: 'e2e/ 目录下的实测套件专用项目，资源会被自动创建和清理。',
      color: '#8b5cf6',
    });
  }
  // AI analysis and dispatch need a responsible user; default to the token owner.
  const ownerId = project.ownerId || (await tokenOwner()).id;
  if (project.ownerId !== ownerId) {
    project = await put<ApiProject>('/api/projects', { ...project, ownerId });
  }
  await ensureSandbox();
  return project;
}

// ensureSandbox provisions the default LOOP sandbox in the e2e project: a
// native sandbox, so scripts run on the deployment host without an image
// build (bubblewrap on Linux, sandbox-exec on macOS). A sandbox chosen with
// AGENTFLOW_E2E_SANDBOX must already exist.
async function ensureSandbox(): Promise<void> {
  if (cfg.sandbox !== defaultSandbox) return;
  if (list<{ id?: string }>(await get('/api/sandboxes')).some((s) => s.id === defaultSandbox)) return;
  await put('/api/sandboxes', { id: defaultSandbox, name: 'E2E 轻量沙箱', projectId: cfg.projectId, driver: 'native' });
}

// tokenOwner resolves who the API token belongs to. There is no "whoami" for
// tokens, so a knowledge review item (stamped with the caller's login) is
// created and deleted at once; it never reaches the knowledge base. It has no
// project, so tokens that cannot write the e2e project can still probe.
const owners = new Map<string, ApiUser>();
export async function tokenOwner(token = cfg.token): Promise<ApiUser> {
  if (owners.has(token)) return owners.get(token)!;
  const probe = await post<{ id: string; createdBy: string }>('/api/knowledge/submissions', { title: 'e2e-auto whoami', content: 'noop' }, { token });
  await del(`/api/knowledge/submissions/${probe.id}`, { token });
  const user = list<ApiUser>(await get('/api/users')).find((u) => u.loginName === probe.createdBy);
  if (!user) throw new Error(`token owner ${probe.createdBy} not found in /api/users`);
  const admins = list<{ loginName: string }>(await get('/api/platform/admins'));
  user.isPlatformAdmin = user.platformRole === 'admin' || admins.some((a) => a.loginName === user.loginName);
  owners.set(token, user);
  return user;
}

export const tokenBSkip: string | false = cfg.tokenB ? false : 'AGENTFLOW_E2E_TOKEN_B not set (a second, non-admin user)';
export const asB = (opts: ApiOptions = {}): ApiOptions => ({ ...opts, token: cfg.tokenB });

// browserSession signs in through the loopback-only acceptance login and
// returns the session cookie, or null when the deployment does not enable it
// (only local.sh does). Session-only endpoints (personal API tokens, WeCom
// bindings) refuse Bearer tokens, so this is the only way to reach them.
export async function browserSession(): Promise<string | null> {
  const probe = await get<{ enabled?: boolean }>('/api/auth/local', { auth: false });
  if (!probe?.enabled) return null;
  const res = await api('POST', '/api/auth/local', {}, { auth: false, headers: { Origin: cfg.base }, raw: true });
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw new Error('acceptance login set no cookie');
  return cookie;
}

// withProjectMember temporarily makes user a member of the e2e project with
// role ('viewer', 'member', 'maintainer' or null to remove) and restores the
// original roster when the returned function runs (also on cleanup).
export async function withProjectMember(userId: number, role: string | null): Promise<() => Promise<void>> {
  const original = await get<ApiProject>(`/api/projects/${cfg.projectId}`);
  const members = (original.members || []).filter((m) => m.userId !== userId);
  if (role) members.push({ userId, role });
  await put('/api/projects', { ...original, members });
  let restored = false;
  const restore = async (): Promise<void> => {
    if (restored) return;
    restored = true;
    const now = await get<ApiProject>(`/api/projects/${cfg.projectId}`);
    await put('/api/projects', { ...now, members: original.members || [] });
  };
  track(`project members ${cfg.projectId}`, restore);
  return restore;
}
