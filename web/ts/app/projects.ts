interface ProjectCardContext {
  repos?: RepositoryRecord[];
  issues?: IssueRecord[];
  runs?: RunRecord[];
  currentId?: string;
  workflowName?: (id?: string) => string;
}

interface ProjectAdminTabItem {
  id: string;
  label: string;
}

interface ProjectJoinRefreshState {
  done?: Promise<boolean>;
  settle?: (ok: boolean) => void;
}

interface ProjectDirectoryRefreshToken {
  stale?: boolean;
}

function paField<T extends HTMLElement = HTMLInputElement>(
  form: HTMLFormElement | null | undefined,
  name: string
): T | null {
  const el = form?.elements as (HTMLFormControlsCollection & Record<string, unknown>) | undefined;
  if (!el) return null;
  const item = el[name] ?? (typeof el.namedItem === 'function' ? el.namedItem(name) : null);
  return (item as T | null | undefined) ?? null;
}

function renderProjectSwitcher(): void {
  const projects = state.data.projects || [];
  const switcher = $<HTMLSelectElement>('#projectSwitcher');
  if (!switcher) return;
  if (!projects.some((p) => p.id === state.projectFilter)) {
    state.projectFilter = defaultProjectId(projects, state.currentUser?.id);
  }
  const current = projects.find((p) => p.id === state.projectFilter);
  const ordered = current ? [current, ...projects.filter((p) => p !== current)] : projects;
  switcher.innerHTML =
    ordered
      .map(
        (p) =>
          `<option value="${escapeHTML(p.id)}" ${p.id === state.projectFilter ? 'selected' : ''} data-i18n-skip>${escapeHTML(p.key || 'PROJECT')} · ${escapeHTML(projectDisplayName(p))}</option>`
      )
      .join('') || '<option value="">暂无项目</option>';
  window.enhanceSelect?.(switcher);
}

function renderProjectContext(projectIssues: IssueRecord[], ready = true): void {
  const projects = state.data.projects || [];
  const project = projects.find((p) => p.id === state.projectFilter);
  renderProjectSwitcher();
  const mark = $('#projectContextMark');
  if (mark) {
    mark.textContent = (project?.key || project?.name || 'P').slice(0, 2).toUpperCase();
    mark.style.background = safeColor(project?.color);
  }
  const nameEl = $('#projectContextName');
  if (nameEl) nameEl.textContent = project ? projectDisplayName(project) : '暂无项目';
  const descEl = $('#projectContextDescription');
  if (descEl) descEl.textContent = project?.description || '工作台数据会按项目整体切换';
  const active = projectIssues.filter((i) => issueMatchesRunFilter(i, 'active')).length;
  const attention = projectIssues.filter(issueNeedsMe).length;
  const pendingMRs = projectIssues.reduce((n, i) => n + pendingDeliveryMRCount(i), 0);
  const repo = (state.data.repositories || []).find((r) => r.id === project?.defaultRepositoryId);
  const repoCount = (state.data.repositories || []).filter((r) => r.projectId === project?.id).length;
  const count = (value: number): number | string => (ready ? value : '—');
  const metrics = $('#projectContextMetrics');
  if (!metrics) return;
  metrics.innerHTML = `<button type="button" data-issue-filter="" class="${!state.issueRunFilter ? 'on' : ''}"><span>工作项</span><b>${count(projectIssues.length)}</b></button><button type="button" data-issue-filter="active" class="${state.issueRunFilter === 'active' ? 'on' : ''}"><span>正在推进</span><b>${count(active)}</b></button><button type="button" data-issue-filter="attention" class="${attention ? 'danger' : ''} ${state.issueRunFilter === 'attention' ? 'on' : ''}" title="点此只看待你审批、待确认澄清结论、运行失败或已中断的工作项"><span>需要介入</span><b>${count(attention)}</b></button><button type="button" data-issue-filter="mr" class="${state.issueRunFilter === 'mr' ? 'on' : ''}" title="已提 MR 但还没合入的 MR 数（按 MR 计，点击只看涉及的需求）"><span>待处理 MR</span><b>${count(pendingMRs)}</b></button><div class="project-default-sop"><span>代码仓库（${repoCount}）</span><b title="${escapeHTML(repo?.gongfengProjectId || '未绑定')}">默认：${escapeHTML(repo?.name || '未绑定')}</b></div>`;
  metrics.querySelectorAll<HTMLElement>('[data-issue-filter]').forEach((btn) => {
    btn.onclick = () => setIssueRunFilter(btn.dataset.issueFilter || '');
  });
}

function clarificationNeedsConfirm(i: IssueRecord | null | undefined): boolean {
  const c = (i?.clarification || {}) as { status?: string; writeBackStatus?: string };
  if (c.status !== 'ready') return false;
  if (c.writeBackStatus !== 'pending') return false;
  return (i?.source === 'tapd' || i?.source === 'gongfeng') && !!i.externalRef;
}

function userCombobox(
  name: string,
  selected: number | string | null | undefined,
  emptyLabel = '请选择用户',
  attributes = ''
): string {
  const current = selected != null && selected !== '' ? userById(selected) : undefined;
  const label = current ? userDisplay(current) : emptyLabel;
  const options = (state.data.users || [])
    .map(
      (u) =>
        `<button type="button" class="user-combobox-option${Number(u.id) === Number(selected) ? ' selected' : ''}" data-user-option="${u.id}" data-search="${escapeHTML(`${u.loginName || ''} ${u.chineseName || ''}`.toLowerCase())}"><span>${escapeHTML(userDisplay(u))}</span>${Number(u.id) === Number(selected) ? '<i>✓</i>' : ''}</button>`
    )
    .join('');
  return `<div class="user-combobox" data-user-combobox><input type="hidden" name="${escapeHTML(name)}" value="${selected ? escapeHTML(String(selected)) : ''}" ${attributes}><button type="button" class="user-combobox-trigger" data-user-combobox-trigger aria-haspopup="listbox" aria-expanded="false"><span>${escapeHTML(label)}</span><i>⌄</i></button><div class="user-combobox-panel" data-user-combobox-panel hidden><input type="search" data-user-combobox-search placeholder="搜索中文名 / 英文名" autocomplete="off"><div class="user-combobox-options" role="listbox">${options}</div><p class="user-combobox-empty" hidden>没有匹配的用户</p></div></div>`;
}

function bindUserSearches(root: ParentNode = document): void {
  if (!document.body.dataset.userComboboxBound) {
    document.body.dataset.userComboboxBound = 'true';
    document.addEventListener('click', () =>
      document.querySelectorAll<HTMLElement>('[data-user-combobox].is-open').forEach((box) => {
        box.classList.remove('is-open');
        const panel = box.querySelector<HTMLElement>('[data-user-combobox-panel]');
        const trigger = box.querySelector<HTMLElement>('[data-user-combobox-trigger]');
        if (panel) panel.hidden = true;
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
      })
    );
  }
  root.querySelectorAll<HTMLElement>('[data-user-combobox]').forEach((box) => {
    const value = box.querySelector<HTMLInputElement>('input[type="hidden"]');
    const trigger = box.querySelector<HTMLButtonElement>('[data-user-combobox-trigger]');
    const panel = box.querySelector<HTMLElement>('[data-user-combobox-panel]');
    const search = box.querySelector<HTMLInputElement>('[data-user-combobox-search]');
    const empty = box.querySelector<HTMLElement>('.user-combobox-empty');
    if (!value || !trigger || !panel || !search || !empty) return;
    const close = (): void => {
      panel.hidden = true;
      box.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
    };
    trigger.onclick = (e) => {
      e.stopPropagation();
      document.querySelectorAll<HTMLElement>('[data-user-combobox].is-open').forEach((other) => {
        if (other !== box) {
          other.classList.remove('is-open');
          const p = other.querySelector<HTMLElement>('[data-user-combobox-panel]');
          if (p) p.hidden = true;
          other.querySelector('[data-user-combobox-trigger]')?.setAttribute('aria-expanded', 'false');
        }
      });
      const opening = Boolean(panel.hidden);
      panel.hidden = !opening;
      box.classList.toggle('is-open', opening);
      trigger.setAttribute('aria-expanded', String(opening));
      if (opening) {
        search.value = '';
        box.querySelectorAll<HTMLElement>('[data-user-option]').forEach((o) => {
          o.hidden = false;
        });
        empty.hidden = true;
        setTimeout(() => search.focus(), 0);
      }
    };
    trigger.addEventListener('click', () => {
      if (panel.hidden) return;
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      const up = below < 240 && above > below;
      const height = Math.min(250, Math.max(100, up ? above : below));
      Object.assign(panel.style, {
        position: 'fixed',
        left: rect.left + 'px',
        right: 'auto',
        width: rect.width + 'px',
        top: up ? 'auto' : rect.bottom + 5 + 'px',
        bottom: up ? window.innerHeight - rect.top + 5 + 'px' : 'auto',
      });
      const optionsHost = box.querySelector<HTMLElement>('.user-combobox-options');
      if (optionsHost) optionsHost.style.maxHeight = Math.max(50, height - 55) + 'px';
    });
    panel.onclick = (e) => e.stopPropagation();
    search.onclick = (e) => e.stopPropagation();
    search.oninput = () => {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      box.querySelectorAll<HTMLElement>('[data-user-option]').forEach((option) => {
        option.hidden = Boolean(query && !String(option.dataset.search || '').includes(query));
        if (!option.hidden) visible++;
      });
      empty.hidden = visible > 0;
    };
    box.querySelectorAll<HTMLElement>('[data-user-option]').forEach((option) => {
      option.onclick = (e) => {
        e.stopPropagation();
        value.value = option.dataset.userOption || '';
        const trigSpan = trigger.querySelector('span');
        const optSpan = option.querySelector('span');
        if (trigSpan && optSpan) trigSpan.textContent = optSpan.textContent;
        box.querySelectorAll<HTMLElement>('[data-user-option]').forEach((o) => {
          const selected = o === option;
          o.classList.toggle('selected', selected);
          o.setAttribute('aria-selected', String(selected));
          o.querySelector('i')?.remove();
          if (selected) {
            const mark = document.createElement('i');
            mark.textContent = '✓';
            o.append(mark);
          }
        });
        const avatar = box.closest('.member-row')?.querySelector('.member-avatar');
        const user = userById(value.value);
        if (avatar) avatar.innerHTML = userAvatarHTML(user, 48);
        value.dispatchEvent(new Event('change', { bubbles: true }));
        close();
      };
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
    });
  });
}

// Project admin has two levels: #/projects lists cards, #/projects/<id>[/<tab>] edits one project.
const PROJECT_ADMIN_TABS: ProjectAdminTabItem[] = [
  { id: 'basic', label: '基本信息' },
  { id: 'repos', label: '代码仓库' },
  { id: 'members', label: '项目成员' },
  { id: 'tapd', label: '高级设置' },
];

// TAPD is a legacy tracker: its settings appear only once the platform has a TAPD integration or the project already uses one.
function tapdIntegrationAvailable(project?: ProjectRecord | null): boolean {
  if (project && (String(project.tapdWorkspaceId || '').trim() || String(project.tapdIterationId || '').trim())) {
    return true;
  }
  if (String(state.data?.syncConfig?.tapdMcpUrl || '').trim()) return true;
  return (state.data?.mcpServers || []).some((s) => ['70', 'tapd'].includes(String(s.marketId || '')));
}

const PROJECT_SWATCHES: string[] = [
  '#536dfe',
  '#5b8cff',
  '#7c3aed',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
];

const PA_ICON_PATHS: Record<string, string> = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  repo: '<circle cx="6" cy="6" r="2.3"/><circle cx="6" cy="18" r="2.3"/><circle cx="18" cy="8" r="2.3"/><path d="M6 8.3v7.4M18 10.3c0 3.4-4.5 3.6-9.8 6"/>',
  flow: '<rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="14" width="6" height="6" rx="1.5"/><path d="M9 7h4a2 2 0 0 1 2 2v5"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  tapd: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 4-6 4-11 8"/>',
  merge: '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="19" r="2"/><path d="M6 7v12M6 11c0 4 4 8 10 8"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M19 14v6H4V5h6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
};

function paIcon(name: string, size = 14): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PA_ICON_PATHS[name] || ''}</svg>`;
}

function projectIdentityWords(name: string): string[] {
  return (
    String(name || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .match(/[A-Za-z0-9]+/g) || []
  );
}

// Without a pinyin library a name with no latin letters falls back to proj-<seed> / PRJ.
function generateProjectIdentity(
  name: string,
  projects: ProjectRecord[] = [],
  seed = ''
): { id: string; key: string } {
  const words = projectIdentityWords(name);
  const alpha = words.map((w) => w.replace(/[^A-Za-z]/g, '')).filter(Boolean);
  const taken = new Set(['new', ...(projects || []).map((p) => String(p?.id || '').toLowerCase())]);
  const keys = new Set((projects || []).map((p) => String(p?.key || '').toUpperCase()));
  let id: string;
  let key: string;
  if (alpha.length) {
    // Leave room under the 64-character id column for a -N suffix.
    id = words.join('-').toLowerCase().slice(0, 56).replace(/-+$/, '');
    key = (
      alpha.length > 1 ? alpha.map((w) => w[0]).join('') : alpha[0].length <= 6 ? alpha[0] : alpha[0].slice(0, 3)
    )
      .toUpperCase()
      .slice(0, 6);
  } else {
    const s =
      String(seed || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 4) || Math.random().toString(36).slice(2, 6);
    id = 'proj-' + s;
    key = 'PRJ';
  }
  const baseId = id;
  for (let n = 2; taken.has(id); n++) id = `${baseId}-${n}`;
  const letter = (i: number): string => String.fromCharCode(65 + i);
  const baseKey = key.slice(0, 5);
  const longKey = key.slice(0, 4);
  for (let i = 0; keys.has(key) && i < 26; i++) key = baseKey + letter(i);
  for (let i = 0; keys.has(key) && i < 676; i++) key = longKey + letter(Math.floor(i / 26)) + letter(i % 26);
  return { id, key };
}

function filterAdminProjects(
  projects: ProjectRecord[],
  repos: RepositoryRecord[],
  query: string,
  filter: string,
  userId?: number | string
): ProjectRecord[] {
  const q = String(query || '').trim().toLowerCase();
  const uid = Number(userId) || 0;
  return (projects || []).filter((p) => {
    const own = (repos || []).filter((r) => r.projectId === p.id);
    if (filter === 'setup' && (p.restricted || own.length)) return false;
    if (
      filter === 'mine' &&
      (p.restricted || !(uid && (Number(p.ownerId) === uid || (p.members || []).some((m) => Number(m.userId) === uid))))
    ) {
      return false;
    }
    if (!q) return true;
    return [
      p.name,
      p.id,
      p.key,
      ...(p.restricted ? [] : own.flatMap((r) => [r.name, r.gongfengProjectId, r.webUrl])),
    ].some((v) => String(v || '').toLowerCase().includes(q));
  });
}

function parseProjectAdminRoute(hash: string): { id: string; tab: string } | null {
  const parts = String(hash || '')
    .replace(/^#\/?/, '')
    .split('?')[0]
    .split('/')
    .filter(Boolean);
  if (parts[0] !== 'projects') return null;
  let id = parts[1] || '';
  try {
    id = decodeURIComponent(id);
  } catch {}
  const requested = parts[2] === 'advanced' ? 'tapd' : parts[2];
  const tab = id !== 'new' && PROJECT_ADMIN_TABS.some((t) => t.id === requested) ? requested : 'basic';
  return { id, tab };
}

function projectAdminHash(id?: string | null, tab?: string): string {
  return id
    ? `#/projects/${encodeURIComponent(id)}${id !== 'new' && tab && tab !== 'basic' ? '/' + (tab === 'tapd' ? 'advanced' : tab) : ''}`
    : '#/projects';
}

function projectPeopleIds(p?: ProjectRecord | ProjectDraft | null): number[] {
  return [...new Set([p?.ownerId, ...(p?.members || []).map((m) => m.userId)].map(Number).filter(Boolean))];
}

function blankProjectDraft(): ProjectDraft {
  return {
    id: '',
    key: '',
    name: '',
    description: '',
    color: PROJECT_SWATCHES[0],
    ownerId: Number(state.currentUser?.id) || '',
    workflowId: 'generic-backend-delivery',
    defaultRepositoryId: '',
    businessDomainId: '',
    members: [],
    runEval: defaultRunEval(),
    tapdWorkspaceId: '',
    tapdIterationId: '',
    tapdClear: false,
  };
}

const PROJECT_MEMBER_ROLES: Array<{ id: string; label: string }> = [
  { id: 'maintainer', label: '维护者' },
  { id: 'member', label: '成员' },
  { id: 'viewer', label: '只读' },
];

function projectMemberRole(role?: unknown): string {
  const r = String(role || '').trim().toLowerCase();
  return PROJECT_MEMBER_ROLES.some((x) => x.id === r) ? r : 'member';
}

function projectDraftFrom(project: ProjectRecord | null | undefined): ProjectDraft {
  const d = (clone(project) || {}) as ProjectDraft;
  d.members = (d.members || [])
    .filter((m) => Number(m.userId) !== Number(d.ownerId))
    .map((m) => ({ userId: Number(m.userId) || 0, role: projectMemberRole(m.role) }));
  d.tapdClear = false;
  return d;
}

function projectDraftSignature(d?: Partial<ProjectDraft> | null): string {
  const rec = d || {};
  return JSON.stringify({
    id: String(rec.id || ''),
    key: String(rec.key || '').trim().toUpperCase(),
    name: String(rec.name || '').trim(),
    description: String(rec.description || ''),
    color: String(rec.color || '').toLowerCase(),
    ownerId: Number(rec.ownerId) || 0,
    workflowId: String(rec.workflowId || ''),
    defaultRepositoryId: String(rec.defaultRepositoryId || ''),
    businessDomainId: String(rec.businessDomainId || ''),
    tapdWorkspaceId: String(rec.tapdWorkspaceId || '').trim(),
    tapdIterationId: String(rec.tapdIterationId || '').trim(),
    tapdClear: !!rec.tapdClear,
    members: (rec.members || []).map((m) => [Number(m.userId) || 0, projectMemberRole(m.role)]),
  });
}

function projectDraftDirty(draft?: ProjectDraft | null, base?: ProjectDraft | null): boolean {
  return !!draft && !!base && projectDraftSignature(draft) !== projectDraftSignature(base);
}

function projectAdminDirty(): boolean {
  return (
    !!state.projectAdminDetailId &&
    state.projectDraftFor === state.projectAdminDetailId &&
    projectDraftDirty(state.projectDraft, state.projectDraftBase)
  );
}

function projectWorkflowName(id?: string): string {
  const w = (state.data?.workflows || []).find((x) => x.id === id);
  return w ? `${w.generic ? lfT('通用 · ', 'General · ') : ''}${w.name || ''}` : '';
}

function projectCounts(
  projectId: string | null,
  issues?: IssueRecord[],
  runs?: RunRecord[]
): { requirements: number | string; active: number; runs: number | string } {
  const items = issues?.filter((issue) => issue.projectId === projectId);
  return {
    requirements: items?.length ?? '—',
    active: items?.filter((issue) => issueRunHealth(issue) === 'active').length ?? 0,
    runs: runs?.filter((run) => isSOPRun(run) && runProjectId(run) === projectId).length ?? '—',
  };
}

function projectCountsHTML(
  counts: { requirements: number | string; active: number; runs: number | string },
  projectId = ''
): string {
  const requirementsHint = lfT(
    '本项目可见的工作项，包括平台需求和已同步的 Issue',
    'Visible work items in this project, including local requirements and synced issues'
  );
  const runsHint = lfT(
    '包含从流程设计或 API 直接启动的运行',
    'Includes runs started directly from the designer or API'
  );
  const metric = (view: string, value: number | string, label: string, hint: string): string => {
    const content = `<b>${value}</b> ${label}`;
    return projectId
      ? `<a href="?projectId=${encodeURIComponent(projectId)}#/${view}" data-project-metric="${view}" title="${escapeHTML(hint)}" data-i18n-skip>${content}</a>`
      : `<span title="${escapeHTML(hint)}" data-i18n-skip>${content}</span>`;
  };
  return (
    metric('issues', counts.requirements, lfT('个需求', counts.requirements === 1 ? 'requirement' : 'requirements'), requirementsHint) +
    metric('runs', counts.runs, lfT('次 LOOP 运行', counts.runs === 1 ? 'LOOP run' : 'LOOP runs'), runsHint) +
    (counts.active > 0
      ? `<span class="pa-live" data-i18n-skip><i></i><b>${counts.active}</b> ${lfT('个需求推进中', counts.active === 1 ? 'requirement in progress' : 'requirements in progress')}</span>`
      : '')
  );
}

function projectDisplayName(project: ProjectRecord): string {
  const name = project.name || project.id;
  return project.id === 'welcome' && name === 'LoopForge 体验项目' ? lfT(name, 'LoopForge demo project') : name;
}

function projectCardHTML(p: ProjectRecord, ctx: ProjectCardContext = {}): string {
  const name = projectDisplayName(p);
  const key = String(p.key || p.name || 'P');
  const join = projectJoinCardHTML(p);
  if (p.restricted) {
    const owner = p.ownerId ? userById(p.ownerId) : null;
    const ownerAvatar = p.ownerId
      ? `<span class="pa-av" title="${escapeHTML(owner ? userDisplay(owner) : String(p.ownerId))}">${userAvatarHTML(owner || (typeof p.ownerId === 'object' ? p.ownerId : { id: p.ownerId }), 48)}</span>`
      : '';
    return `<article class="pa-card is-restricted" data-project-restricted="${escapeHTML(p.id)}" data-i18n-skip-attrs="aria-label" aria-label="${escapeHTML(lfT('未加入的项目 ', 'Project you have not joined: ') + name)}">
    <div class="pa-card-top"><span class="pa-mark" style="background:${safeColor(p.color)}">${escapeHTML(key.slice(0, 2).toUpperCase())}</span><div class="pa-card-m"><h3><span data-i18n-skip title="${escapeHTML(name)}">${escapeHTML(name)}</span></h3><div class="pa-card-sub" title="${escapeHTML(p.id)} · ${escapeHTML(p.key || '')}">${escapeHTML(p.id)} · ${escapeHTML(p.key || '—')}</div></div></div>
    <p class="pa-card-desc none">仅项目成员可见项目详情</p>
    <div class="pa-facts"><span class="pa-fact"><span>未加入 · 申请通过后可见详情</span></span>${join.fact}</div>
    <div class="pa-card-foot"><div class="pa-avs">${ownerAvatar}</div>${join.action}</div>
  </article>`;
  }
  const repos = (ctx.repos || []).filter((r) => r.projectId === p.id);
  const counts = projectCounts(p.id, ctx.issues, ctx.runs);
  const people = projectPeopleIds(p);
  const def = repos.find((r) => r.id === p.defaultRepositoryId);
  const repoFact = repos.length
    ? `<span class="pa-fact" title="${def ? '默认仓库' : '已绑定仓库，未设默认'}">${paIcon('repo', 12)}<span>${escapeHTML((def || repos[0]).name || '仓库')}${repos.length > 1 ? ` +${repos.length - 1}` : ''}</span></span>`
    : `<span class="pa-fact warn">${paIcon('alert', 12)}<span>未绑定代码仓库</span></span>`;
  const sop = ctx.workflowName ? ctx.workflowName(p.workflowId) : '';
  const avatars =
    people
      .slice(0, 3)
      .map((id) => {
        const u = userById(id);
        return `<span class="pa-av" title="${escapeHTML(u ? userDisplay(u) : String(id))}">${userAvatarHTML(u || { id }, 48)}</span>`;
      })
      .join('') + (people.length > 3 ? `<span class="pa-av more">+${people.length - 3}</span>` : '');
  return `<article class="pa-card" tabindex="0" role="link" data-project-open="${escapeHTML(p.id)}" data-i18n-skip-attrs="aria-label" aria-label="${escapeHTML(lfT('打开项目 ', 'Open project ') + name)}">
    <div class="pa-card-top"><span class="pa-mark" style="background:${safeColor(p.color)}">${escapeHTML(key.slice(0, 2).toUpperCase())}</span><div class="pa-card-m"><h3><span data-i18n-skip title="${escapeHTML(name)}">${escapeHTML(name)}</span>${p.id === ctx.currentId ? '<span class="pa-chip cur">当前</span>' : ''}</h3><div class="pa-card-sub" title="${escapeHTML(p.id)} · ${escapeHTML(p.key || '')}">${escapeHTML(p.id)} · ${escapeHTML(p.key || '—')}</div></div><span class="pa-go">${paIcon('arrow', 16)}</span></div>
    <p class="pa-card-desc${p.description ? '' : ' none'}">${escapeHTML(p.description || '暂无项目说明')}</p>
    <div class="pa-facts">${repoFact}${sop ? `<span class="pa-fact" title="默认 LOOP">${paIcon('flow', 12)}<span>${escapeHTML(sop)}</span></span>` : ''}${p.tapdWorkspaceId ? `<span class="pa-fact" title="TAPD Workspace ${escapeHTML(p.tapdWorkspaceId)}">${paIcon('tapd', 12)}<span>TAPD</span></span>` : ''}${join.fact}</div>
    <div class="pa-card-foot"><div class="pa-avs">${avatars}</div><div class="pa-stats">${projectCountsHTML(counts)}</div>${join.action}</div>
  </article>`;
}

function projectAdminEmptyHTML(icon: string, title: string, text: string, action?: string): string {
  return `<div class="pa-empty"><div class="pa-empty-ic">${paIcon(icon, 22)}</div><b>${title}</b><p>${text}</p>${action || ''}</div>`;
}

function defaultProjectAdminFilter(): string {
  if (isPlatformAdmin()) return 'all';
  return state.currentUser?.id && !state.currentUser?.isGuest ? 'mine' : 'all';
}

let projectDirectoryRefresh: ProjectDirectoryRefreshToken | null = null;
async function loadProjectDirectory(force?: boolean): Promise<void> {
  if (!state.authRequired || isPlatformAdmin() || !state.currentUser || state.currentUser.isGuest) return;
  if (!force && state.projectDirectoryLoadedAt && Date.now() - state.projectDirectoryLoadedAt < 30000) return;
  state.projectDirectoryLoadedAt = Date.now();
  const refresh: ProjectDirectoryRefreshToken = {};
  projectDirectoryRefresh = refresh;
  try {
    const list = (await api('/api/projects?scope=all', { silent: true })) || [];
    if (projectDirectoryRefresh !== refresh) return;
    state.projectDirectory = Array.isArray(list) ? (list as ProjectRecord[]) : [];
  } catch {
    return;
  } finally {
    if (projectDirectoryRefresh === refresh) projectDirectoryRefresh = null;
  }
  if (activeViewName() === 'projects' && !state.projectAdminDetailId) renderProjectList();
}

function renderProjectList(): void {
  const host = $('#projectAdminList');
  if (!host) return;
  const filter = state.projectAdminFilter || defaultProjectAdminFilter();
  const query = state.projectAdminQuery || '';
  if (filter === 'all') void loadProjectDirectory();
  const projects = filter === 'all' && Array.isArray(state.projectDirectory) ? state.projectDirectory : state.data.projects || [];
  const repos = state.data.repositories || [];
  const current = (state.data.projects || []).find((project) => project.id === state.projectFilter && !project.restricted);
  const shortcut = $('#currentProjectSettings');
  if (shortcut) {
    shortcut.hidden = !current;
    shortcut.setAttribute('data-i18n-skip', '');
    shortcut.textContent = current ? lfT('配置当前项目 · ', 'Configure current project · ') + projectDisplayName(current) : '';
    shortcut.onclick = () => {
      if (current) openProjectAdminDetail(current.id);
    };
  }
  const list = filterAdminProjects(projects, repos, query, filter, state.currentUser?.id);
  list.sort((a, b) => Number(b.id === current?.id) - Number(a.id === current?.id));
  const countEl = $('#projectAdminCount');
  if (countEl) countEl.textContent = String(list.length);
  $$<HTMLElement>('#projectAdminFilters [data-project-filter]').forEach((b) => {
    const on = b.dataset.projectFilter === filter;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  const search = $<HTMLInputElement>('#projectAdminSearch');
  if (search && document.activeElement !== search && search.value !== query) search.value = query;
  if (!projects.length && filter !== 'mine') {
    host.innerHTML = projectAdminEmptyHTML(
      'repo',
      '还没有项目',
      '项目是需求、仓库与团队的统一边界，先创建第一个项目。',
      '<button type="button" class="button primary" data-project-new>＋ 新建项目</button>'
    );
  } else if (!list.length && filter === 'mine' && !query) {
    host.innerHTML = projectAdminEmptyHTML(
      'repo',
      '还没有加入任何项目',
      '你可以新建一个项目，或切换到「全部」申请加入已有项目。',
      '<div style="display:flex;gap:8px;justify-content:center"><button type="button" class="button primary" data-project-new>＋ 新建项目</button><button type="button" class="button ghost" data-project-browse-all>浏览全部项目</button></div>'
    );
  } else if (!list.length) {
    host.innerHTML = projectAdminEmptyHTML(
      'search',
      '没有匹配的项目',
      '换个关键词试试，或者新建一个项目。',
      '<button type="button" class="button ghost" data-project-clear>清除筛选</button>'
    );
  } else {
    host.innerHTML = `<div class="pa-grid">${list
      .map((p) =>
        projectCardHTML(p, {
          repos,
          issues: state.issueSnapshotReady ? state.data.issues : undefined,
          runs: state.issueSnapshotReady ? state.data.runs : undefined,
          currentId: state.projectFilter,
          workflowName: projectWorkflowName,
        })
      )
      .join('')}</div>`;
  }
  host.querySelectorAll<HTMLElement>('[data-project-open]').forEach((card) => {
    card.onclick = () => openProjectAdminDetail(card.dataset.projectOpen || '');
    card.onkeydown = (e) => {
      if (e.target === card && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openProjectAdminDetail(card.dataset.projectOpen || '');
      }
    };
  });
  host.querySelectorAll<HTMLElement>('[data-project-join]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      void applyProjectJoin(b.dataset.projectJoin || '');
    };
  });
  host.querySelectorAll<HTMLElement>('[data-project-join-withdraw]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      void withdrawProjectJoin(Number(b.dataset.projectJoinWithdraw));
    };
  });
  void loadProjectJoinRequests();
  host.querySelectorAll<HTMLElement>('[data-project-new]').forEach((b) => {
    b.onclick = () => openProjectWizard();
  });
  host.querySelectorAll<HTMLElement>('[data-project-browse-all]').forEach((b) => {
    b.onclick = () => {
      state.projectAdminFilter = 'all';
      renderProjectList();
    };
  });
  host.querySelectorAll<HTMLElement>('[data-project-clear]').forEach((b) => {
    b.onclick = () => {
      state.projectAdminQuery = '';
      state.projectAdminFilter = defaultProjectAdminFilter();
      if (search) search.value = '';
      renderProjectList();
    };
  });
}

function paRow(
  label: string,
  desc: string,
  control: string,
  opt: { stack?: boolean; attrs?: string; required?: boolean; descAttr?: string } = {}
): string {
  return `<div class="pa-row${opt.stack ? ' stack' : ''}"${opt.attrs || ''}><div class="pa-row-copy"><div class="pa-row-lbl">${label}${opt.required ? '<em>*</em>' : ''}</div>${desc ? `<div class="pa-row-desc"${opt.descAttr || ''}>${desc}</div>` : ''}</div><div class="pa-row-ctl">${control}</div></div>`;
}

function paSection(title: string, desc: string, body: string, action = ''): string {
  return `<div class="pa-sec"><div class="pa-sec-h"><div><h3>${title}</h3>${desc ? `<p>${desc}</p>` : ''}</div>${action}</div>${body}</div>`;
}

function projectIdentDesc(creating: boolean, custom: boolean): string {
  return creating
    ? custom
      ? '标识用于接口与链接，创建后不可修改；Key 是需求编号前缀与头像文字，最多 6 位。'
      : '根据项目名称自动生成，一般无需修改。'
    : '标识用于接口与链接，创建后不可修改。';
}

function projectIdentHTML(d: ProjectDraft, creating: boolean, custom: boolean): string {
  return `<div class="pa-ident" data-pa-ident-view${custom ? ' hidden' : ''}><code data-pa-ident-id class="${d.id ? '' : 'ph'}" title="${escapeHTML(d.id || '')}">${escapeHTML(d.id || '输入名称后生成')}</code><span class="pa-ident-sep">·</span><code data-pa-ident-key class="${d.key ? '' : 'ph'}">${escapeHTML(String(d.key || '—').toUpperCase())}</code><button type="button" class="pa-link" data-pa-ident-edit>${creating ? '自定义' : '修改 Key'}</button></div>
    <div class="pa-ident-edit" data-pa-ident-form${custom ? '' : ' hidden'}><label><span>标识</span><input class="pa-input mono" name="id" value="${escapeHTML(d.id || '')}" required ${creating ? '' : 'readonly'} spellcheck="false" placeholder="web-console"></label><label><span>Key</span><input class="pa-input mono" name="key" value="${escapeHTML(d.key || '')}" required maxlength="6" spellcheck="false" placeholder="DC"></label><button type="button" class="pa-link" ${creating ? `data-pa-ident-auto>${lfT('恢复自动', 'Reset to auto')}` : `data-pa-ident-collapse>${lfT('收起', 'Collapse')}`}</button></div>`;
}

function projectColorHTML(color?: string): string {
  const cur = safeColor(color);
  const preset = PROJECT_SWATCHES.includes(String(cur).toLowerCase());
  return `<div class="pa-swatches">${PROJECT_SWATCHES.map((c) => `<button type="button" class="pa-sw${c === String(cur).toLowerCase() ? ' on' : ''}" data-pa-color="${c}" style="background:${c};color:${c}" aria-label="品牌色 ${c}" aria-pressed="${c === String(cur).toLowerCase()}"></button>`).join('')}<label class="pa-sw pa-sw-custom${preset ? '' : ' on'}" title="自定义颜色" style="color:${cur}${preset ? '' : `;background:${cur}`}"><input type="color" data-pa-color-custom value="${cur.length === 7 ? cur : '#536dfe'}" aria-label="自定义品牌色"></label><code class="pa-sw-hex" data-pa-color-hex>${escapeHTML(String(cur).toUpperCase())}</code><input type="hidden" name="color" value="${escapeHTML(cur)}"></div>`;
}

function repoCardHTML(r: RepositoryRecord, isDefault: boolean): string {
  const info = parseGongfengRepoURL(globalThis.LoopForgeGitRepositoryReference(r));
  const path = info?.project || r.gongfengProjectId || '';
  const web = r.provider === 'ssh' ? r.webUrl || '' : info?.webUrl || '';
  const name = r.name || info?.name || path || r.id;
  const updated = typeof knownTime === 'function' ? knownTime(r.updatedAt) : null;
  return `<article class="pa-rc" data-repo-card="${escapeHTML(r.id)}">
    <div class="pa-rc-top"><span class="pa-rc-ic">${paIcon('repo', 15)}</span><div class="pa-rc-m"><h4 title="${escapeHTML(name)}" data-i18n-skip>${escapeHTML(name)}</h4><code title="${escapeHTML(repoDisplayPath(info, path))}" data-i18n-skip>${escapeHTML(repoDisplayPath(info, path))}</code></div><div class="pa-rc-acts"><button type="button" class="pa-icon-btn" data-repo-edit="${escapeHTML(r.id)}" title="${escapeHTML(lfT('编辑', 'Edit'))}" data-i18n-skip-attrs="aria-label" aria-label="${escapeHTML(lfT(`编辑仓库 ${name}`, `Edit repository ${name}`))}">${paIcon('edit')}</button><button type="button" class="pa-icon-btn danger" data-repo-delete="${escapeHTML(r.id)}" title="${escapeHTML(lfT('删除', 'Delete'))}" data-i18n-skip-attrs="aria-label" aria-label="${escapeHTML(lfT(`删除仓库 ${name}`, `Delete repository ${name}`))}">${paIcon('trash')}</button></div></div>
    <div class="pa-tags"><span class="pa-tag" title="主分支">${paIcon('branch', 11)}<span data-i18n-skip>${escapeHTML(r.defaultBranch || 'main')}</span></span>${r.integrateBranch ? `<span class="pa-tag" title="集成分支">${paIcon('merge', 11)}<span data-i18n-skip>${escapeHTML(r.integrateBranch)}</span></span>` : `<span class="pa-tag muted" data-i18n-skip>${lfT('未配置集成分支', 'No integration branch')}</span>`}${isDefault ? '<span class="pa-tag def">默认</span>' : ''}</div>
    <div class="pa-rc-foot"><small>${updated ? `更新于 ${relativeTime(updated)}` : '&nbsp;'}</small>${web ? `<a class="pa-link outline" href="${escapeHTML(web)}" target="_blank" rel="noopener noreferrer">${repoProviderLabel(info)} ${paIcon('ext', 11)}</a>` : ''}</div>
  </article>`;
}

function projectRepoListHTML(repos: RepositoryRecord[], defaultId: string): string {
  if (!repos.length) {
    return projectAdminEmptyHTML(
      'repo',
      '还没有绑定代码仓库',
      '绑定后，Agent 执行 LOOP 时会自动克隆仓库并在工作分支上提交。第一个仓库会自动设为默认。',
      `<ol class="pa-steps"><li><span>1</span>粘贴 Git HTTP(S) 链接或 Git SSH 地址</li><li><span>2</span>确认分支</li><li><span>3</span>保存即生效</li></ol><button type="button" class="button primary" data-repo-add>＋ 添加第一个仓库</button>`
    );
  }
  return `<div class="pa-rgrid">${repos.map((r) => repoCardHTML(r, r.id === defaultId)).join('')}<button type="button" class="pa-rc-add" data-repo-add><i>${paIcon('plus', 14)}</i><b>添加仓库</b></button></div>`;
}

function projectMembersPanelHTML(d: ProjectDraft, saved?: ProjectRecord | null): string {
  const owner = d.ownerId ? userById(d.ownerId) : undefined;
  const members = (d.members || [])
    .map((m, i) => {
      const u = m.userId ? userById(m.userId) : undefined;
      return `<div class="member-row pa-member-row" data-member-row="${i}"><span class="member-avatar">${userAvatarHTML(u, 48)}</span><select class="select member-role" data-m="role" aria-label="成员角色">${PROJECT_MEMBER_ROLES.map((r) => `<option value="${r.id}"${projectMemberRole(m.role) === r.id ? ' selected' : ''}>${r.label}</option>`).join('')}</select>${userCombobox(`member-${i}`, m.userId, '请选择项目成员', 'data-m="userId"')}<button type="button" data-remove-member="${i}" title="移除成员" aria-label="移除成员">×</button></div>`;
    })
    .join('');
  return (
    paSection(
      '负责人',
      'Owner 是项目的默认责任人，接收需要介入的通知。',
      `<div class="pa-rows"><div class="member-row owner-row pa-member-row"><span class="member-avatar owner">${userAvatarHTML(owner, 48)}</span><span class="member-kind owner">Owner</span>${userCombobox('ownerId', d.ownerId, '请选择项目 Owner')}<span></span></div></div>`
    ) +
    paSection(
      '成员',
      '维护者和成员可推进需求、修改项目内角色与 LOOP；维护者还能管理通知机器人和上报数据源；只读成员只能查看。',
      `<div class="pa-rows" id="memberRows">${members || '<div class="pa-rows-empty">还没有其他成员</div>'}</div>`,
      '<button id="addMember" type="button" class="button ghost small">＋ 添加成员</button>'
    ) +
    (saved && canReviewProjectJoin(saved)
      ? paSection(
          '加入申请',
          '通过后申请人立即成为项目成员；通过前可调整授予的角色。',
          `<div class="pa-rows" data-pa-join-box>${projectJoinRowsHTML(saved)}</div>`
        )
      : '')
  );
}

function projectAdminFormHTML(
  d: ProjectDraft,
  ctx: { creating: boolean; custom: boolean; repos: RepositoryRecord[]; saved?: ProjectRecord | null }
): string {
  const { creating, custom, repos, saved } = ctx;
  const defaultRepo = repos.some((r) => r.id === d.defaultRepositoryId) ? d.defaultRepositoryId || '' : '';
  const repoOptions = repos
    .map(
      (r) =>
        `<option value="${escapeHTML(r.id)}" ${r.id === defaultRepo ? 'selected' : ''} data-i18n-skip>${escapeHTML(r.name || r.gongfengProjectId || r.id)}</option>`
    )
    .join('');
  const repoDesc = creating
    ? '保存项目后，在「代码仓库」中添加。'
    : repos.length
      ? '只能从「代码仓库」中已绑定的仓库里选。'
      : '还没有仓库，可在「代码仓库」中添加。';
  const basic =
    paSection(
      '项目身份',
      '项目在工作台、需求和通知里的显示方式。',
      `<div class="pa-rows">
      ${paRow('项目名称', '显示在项目列表与工作台顶部。', `<input class="pa-input" name="name" value="${escapeHTML(d.name || '')}" required maxlength="80" placeholder="例如 Web Console">`, { required: true })}
      ${paRow('标识与 Key', projectIdentDesc(creating, custom), projectIdentHTML(d, creating, custom), { descAttr: ' data-pa-ident-desc' })}
      ${paRow('品牌色', '用于项目头像和标签。', projectColorHTML(d.color))}
      ${paRow('项目说明', '可选，简要说明项目范围，Agent 会把它作为上下文。', `<textarea class="pa-input" name="description" rows="3" placeholder="这个项目负责什么？">${escapeHTML(d.description || '')}</textarea>`, { stack: true })}
    </div>`
    ) +
    paSection(
      '默认设置',
      '新建需求时自动带上的流程与仓库。',
      `<div class="pa-rows">
      ${creating && !Number(state.currentUser?.id) ? paRow('项目 Owner', '项目的默认责任人，创建后可在「项目成员」中调整。', userCombobox('ownerId', d.ownerId, '请选择项目 Owner'), { required: true }) : ''}
      ${paRow('默认 LOOP', '用于新需求的默认流程；已关联 LOOP 的需求保留原绑定。', projectDefaultSOPField(d), { required: true })}
      ${paRow('默认代码仓库', repoDesc, `<select name="defaultRepositoryId" class="select" ${repos.length ? '' : 'disabled'}><option value="">暂未绑定</option>${repoOptions}</select>`)}
    </div>`
    );
  const configured = !!(saved?.tapdWorkspaceId || saved?.tapdIterationId);
  const tapdPanel =
    (tapdIntegrationAvailable(saved)
      ? paSection(
          'TAPD 需求池',
          '配置后可在需求页从 TAPD 导入需求，澄清结论会回写到 TAPD 单。',
          `<div class="pa-rows">
      ${paRow('Workspace ID', 'TAPD 项目 URL 中 /tapd_fe/ 后的数字。', `<input class="pa-input mono" name="tapdWorkspaceId" value="${escapeHTML(d.tapdWorkspaceId || '')}" placeholder="例如 20375341" spellcheck="false">`)}
      ${paRow('Iteration ID', '可选，只导入该迭代内的需求。', `<input class="pa-input mono" name="tapdIterationId" value="${escapeHTML(d.tapdIterationId || '')}" placeholder="留空导入全部" spellcheck="false">`)}
    </div>`
        )
      : '') +
    paSection(
      '危险操作',
      '',
      `<div class="pa-rows">${projectDeleteRow(saved)}${
        configured
          ? paRow(
              `清除已保存的 TAPD 配置${configured ? ' <span class="pa-chip">当前已配置</span>' : ''}`,
              '保存项目设置时同时清空 Workspace 与 Iteration，已导入的需求不受影响。',
              `<label class="pa-switch-wrap"><input type="checkbox" name="tapdClear" role="switch" ${d.tapdClear ? 'checked' : ''} aria-label="清除已保存的 TAPD 配置"><span class="pa-switch danger"></span></label>`,
              { attrs: ' data-pa-row-inline' }
            )
          : ''
      }</div>`
    );
  const panels: Record<string, string> = {
    basic,
    repos: paSection(
      '代码仓库',
      'Agent 执行 LOOP 时会克隆这些仓库。仓库保存后立即生效，无需点「保存项目设置」。',
      `<div data-pa-repo-box>${projectRepoListHTML(repos, saved?.defaultRepositoryId || '')}</div>`,
      repos.length ? '<button type="button" class="button ghost small" data-repo-add>＋ 添加仓库</button>' : ''
    ),
    members: projectMembersPanelHTML(d, saved),
    tapd: tapdPanel,
  };
  const tab = state.projectAdminTab || 'basic';
  return (
    PROJECT_ADMIN_TABS.map(
      (t) =>
        `<section class="pa-panel" data-pa-panel="${t.id}" id="paPanel-${t.id}" role="tabpanel" aria-labelledby="paTab-${t.id}"${t.id === tab ? '' : ' hidden'}>${creating && t.id !== 'basic' ? '' : panels[t.id] || ''}</section>`
    ).join('') +
    `<div class="pa-savebar-dock"><div class="pa-savebar" data-pa-savebar inert><span class="pa-savebar-tx"><i></i><span data-pa-savebar-text>有未保存的修改</span></span><button type="button" class="button ghost" data-pa-discard>放弃修改</button><button type="submit" class="button primary" data-pa-submit>保存项目设置</button></div></div>`
  );
}

function renderProjectAdminHead(): void {
  const d = (state.projectDraft || {}) as Partial<ProjectDraft>;
  const creating = state.projectAdminDetailId === 'new';
  const saved = (state.data.projects || []).find((p) => p.id === state.projectAdminDetailId);
  const name = String(d.name || '').trim() || (creating ? '新项目' : saved?.name || '');
  const key = String(d.key || '').trim().toUpperCase();
  const displayName = creating ? lfT('新项目', 'New project') : saved ? projectDisplayName({ ...saved, name }) : name;
  const crumb = $('#projectAdminCrumb');
  if (crumb) {
    crumb.setAttribute('data-i18n-skip', '');
    crumb.textContent = creating ? lfT('新建项目', 'New project') : displayName;
    crumb.title = crumb.textContent;
  }
  const head = $('#projectAdminHead');
  if (!head) return;
  const counts = projectCounts(
    state.projectAdminDetailId,
    state.issueSnapshotReady ? state.data.issues : undefined,
    state.issueSnapshotReady ? state.data.runs : undefined
  );
  const sop = projectWorkflowName(d.workflowId);
  const members = projectPeopleIds(d as ProjectDraft).length;
  const permission = canManageProjectSettings(saved) ? lfT('可修改项目配置', 'Can edit project settings') : lfT('项目配置只读', 'Read-only project settings');
  head.innerHTML = `<span class="pa-mark lg" style="background:${safeColor(d.color)}">${escapeHTML((key || (creating ? 'NEW' : name) || 'P').slice(0, 2).toUpperCase())}</span><div class="pa-dhd-m"><h1><span title="${escapeHTML(displayName)}" data-i18n-skip>${escapeHTML(displayName)}</span>${key ? `<span class="pa-chip" data-i18n-skip>${escapeHTML(key)}</span>` : ''}${!creating && saved?.id === state.projectFilter ? '<span class="pa-chip cur">当前工作台项目</span>' : ''}${creating ? '' : `<span class="pa-chip" data-i18n-skip>${permission}</span>`}</h1><p${creating ? '' : ' data-i18n-data'}>${escapeHTML(creating ? '填写项目名称并创建，之后即可绑定代码仓库、邀请成员。' : d.description || '')}</p>${creating ? '' : `<div class="pa-dmeta"><span data-i18n-skip>${paIcon('user', 12)}<b>${members}</b> ${lfT('位成员', members === 1 ? 'member' : 'members')}</span>${projectCountsHTML(counts, saved?.id)}${sop ? `<span data-i18n-data>${paIcon('flow', 12)}${escapeHTML(sop)}</span>` : ''}</div><p class="pa-count-scope" data-i18n-skip>${lfT('需求包含可见的平台需求和已同步的 Issue。LOOP 运行也包含从流程设计或 API 直接启动的记录。', 'Requirements include visible local work items and synced issues. LOOP runs include those started directly from the designer or API.')}</p>`}</div>`;
  head.querySelectorAll<HTMLElement>('[data-project-metric]').forEach((link) => {
    link.onclick = (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (saved?.id) void openProjectMetric(saved.id, link.dataset.projectMetric || '');
    };
  });
}

async function openProjectMetric(id: string, view: string): Promise<void> {
  if (!(await confirmDiscardProjectDraft())) return;
  if (projectAdminDirty()) resetProjectAdminDetail();
  if (id !== state.projectFilter && !(await selectProject(id))) return;
  if (view === 'runs') {
    openScopedRunList('');
    return;
  }
  clearIssueListFilters();
  switchView('issues');
}

function syncProjectAdminTabs(): void {
  const bar = $('#projectAdminTabs');
  if (!bar) return;
  const creating = state.projectAdminDetailId === 'new';
  const d = (state.projectDraft || {}) as ProjectDraft;
  const tab = state.projectAdminTab || 'basic';
  const errors = state.projectAdminErrors || {};
  const repoCount = creating ? 0 : (state.data.repositories || []).filter((r) => r.projectId === state.projectAdminDetailId).length;
  if (!bar.querySelector('.pa-tab-ind')) {
    bar.innerHTML =
      PROJECT_ADMIN_TABS.map(
        (t) =>
          `<button type="button" role="tab" class="pa-tab" id="paTab-${t.id}" data-pa-tab="${t.id}" aria-controls="paPanel-${t.id}">${t.label}<span class="pa-tab-n" hidden></span><span class="pa-tab-dot" hidden></span></button>`
      ).join('') + '<span class="pa-tab-ind" aria-hidden="true"></span>';
    bar.querySelectorAll<HTMLElement>('[data-pa-tab]').forEach((b) => {
      b.onclick = () => setProjectAdminTab(b.dataset.paTab || 'basic');
    });
    bar.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const ids = PROJECT_ADMIN_TABS.map((t) => t.id);
      const i = ids.indexOf(state.projectAdminTab || 'basic');
      const next = ids[(i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
      if (setProjectAdminTab(next) !== false) bar.querySelector<HTMLElement>(`[data-pa-tab="${next}"]`)?.focus();
    };
  }
  bar.querySelectorAll<HTMLElement>('[data-pa-tab]').forEach((b) => {
    const id = b.dataset.paTab || '';
    const on = id === tab;
    const locked = creating && id !== 'basic';
    const n = b.querySelector<HTMLElement>('.pa-tab-n');
    const dot = b.querySelector<HTMLElement>('.pa-tab-dot');
    b.classList.toggle('on', on);
    b.classList.toggle('locked', locked);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (locked) {
      b.setAttribute('aria-disabled', 'true');
      b.title = '保存项目后可用';
    } else {
      b.removeAttribute('aria-disabled');
      b.removeAttribute('title');
    }
    const count = id === 'repos' ? repoCount : id === 'members' ? projectPeopleIds(d).length : null;
    if (n) {
      n.hidden = creating || count == null;
      n.textContent = count == null ? '' : String(count);
    }
    if (dot) dot.hidden = !errors[id];
  });
  moveProjectAdminTabIndicator();
}

function moveProjectAdminTabIndicator(): void {
  const bar = $('#projectAdminTabs');
  const a = bar?.querySelector<HTMLElement>('.pa-tab.on');
  const ind = bar?.querySelector<HTMLElement>('.pa-tab-ind');
  if (!a || !ind || !a.offsetWidth) return;
  ind.style.width = Math.max(0, a.offsetWidth - 16) + 'px';
  ind.style.transform = `translateX(${a.offsetLeft + 8}px)`;
}

function setProjectAdminTab(tab: string, opt: { silent?: boolean } = {}): boolean {
  if (!PROJECT_ADMIN_TABS.some((t) => t.id === tab)) tab = 'basic';
  if (state.projectAdminDetailId === 'new' && tab !== 'basic') {
    if (!opt.silent) toast('保存项目后可用', 'warn');
    return false;
  }
  state.projectAdminTab = tab;
  $$<HTMLElement>('#projectAdminForm [data-pa-panel]').forEach((p) => {
    p.hidden = p.dataset.paPanel !== tab;
  });
  syncProjectAdminTabs();
  if (!opt.silent && activeViewName() === 'projects') {
    const next = projectAdminHash(state.projectAdminDetailId, tab);
    if (location.hash !== next) history.replaceState(history.state, '', next);
  }
  return true;
}

function syncProjectAdminSaveBar(): void {
  const bar = $('#projectAdminForm [data-pa-savebar]');
  if (!bar) return;
  const creating = state.projectAdminDetailId === 'new';
  const show = creating || (!bar.closest('.is-read-only') && projectAdminDirty());
  bar.classList.toggle('show', show);
  bar.inert = !show;
  const textEl = bar.querySelector('[data-pa-savebar-text]');
  if (textEl) textEl.textContent = creating ? '新项目尚未保存' : '有未保存的修改';
  const discardBtn = bar.querySelector('[data-pa-discard]');
  if (discardBtn) discardBtn.textContent = creating ? '取消' : '放弃修改';
  const submitBtn = bar.querySelector('[data-pa-submit]');
  if (submitBtn) submitBtn.textContent = creating ? '创建项目' : '保存项目设置';
}

function syncProjectIdentity(): void {
  const form = $<HTMLFormElement>('#projectAdminForm');
  const d = state.projectDraft;
  if (!form || !d) return;
  const creating = state.projectAdminDetailId === 'new';
  const custom = !!state.projectIdentCustom;
  if (creating && !custom) {
    const g = String(d.name || '').trim()
      ? generateProjectIdentity(d.name, state.data.projects || [], state.projectIdentSeed)
      : { id: '', key: '' };
    d.id = g.id;
    d.key = g.key;
    const idInput = paField<HTMLInputElement>(form, 'id');
    const keyInput = paField<HTMLInputElement>(form, 'key');
    if (idInput) idInput.value = g.id;
    if (keyInput) keyInput.value = g.key;
  }
  const idChip = form.querySelector<HTMLElement>('[data-pa-ident-id]');
  const keyChip = form.querySelector<HTMLElement>('[data-pa-ident-key]');
  if (idChip) {
    idChip.textContent = d.id || '输入名称后生成';
    idChip.title = d.id || '';
    idChip.classList.toggle('ph', !d.id);
  }
  if (keyChip) {
    keyChip.textContent = String(d.key || '—').toUpperCase();
    keyChip.classList.toggle('ph', !d.key);
  }
  const view = form.querySelector<HTMLElement>('[data-pa-ident-view]');
  const edit = form.querySelector<HTMLElement>('[data-pa-ident-form]');
  const desc = form.querySelector<HTMLElement>('[data-pa-ident-desc]');
  if (view) view.hidden = custom;
  if (edit) edit.hidden = !custom;
  if (desc) desc.textContent = projectIdentDesc(creating, custom);
}

function captureProjectAdminForm(): void {
  const form = $<HTMLFormElement>('#projectAdminForm');
  const d = state.projectDraft;
  if (!form || !d || form.dataset.projectFor !== state.projectDraftFor) return;
  if (form.classList.contains('is-read-only')) return;
  (['name', 'description', 'color', 'workflowId', 'defaultRepositoryId', 'tapdWorkspaceId', 'tapdIterationId', 'key'] as const).forEach(
    (n) => {
      const item = paField<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(form, n);
      if (item) d[n] = item.value;
    }
  );
  const idEl = paField<HTMLInputElement>(form, 'id');
  if (state.projectAdminDetailId === 'new' && idEl) d.id = idEl.value.trim();
  const tapdClearEl = paField<HTMLInputElement>(form, 'tapdClear');
  if (tapdClearEl) d.tapdClear = !!tapdClearEl.checked;
  const ownerEl = paField<HTMLInputElement>(form, 'ownerId');
  if (ownerEl) {
    d.ownerId = Number(ownerEl.value) || 0;
    d.members = [...form.querySelectorAll('[data-member-row]')].map((row) => ({
      userId: Number(row.querySelector<HTMLInputElement>('input[type="hidden"]')?.value) || 0,
      role: projectMemberRole(row.querySelector<HTMLSelectElement>('[data-m="role"]')?.value),
    }));
  }
}

let projectAdminInvalidPending = false;
function projectAdminRevealField(el: Element | null): void {
  const panel = el?.closest?.<HTMLElement>('[data-pa-panel]');
  if (!panel) return;
  const tab = panel.dataset.paPanel || '';
  state.projectAdminErrors = { ...(state.projectAdminErrors || {}), [tab]: true };
  const htmlEl = el as HTMLInputElement;
  const target =
    htmlEl.type === 'hidden'
      ? el?.closest('[data-user-combobox]')?.querySelector<HTMLElement>('[data-user-combobox-trigger]') || htmlEl
      : htmlEl;
  target.classList?.add('bad');
  if (projectAdminInvalidPending) {
    syncProjectAdminTabs();
    return;
  }
  projectAdminInvalidPending = true;
  setTimeout(() => {
    projectAdminInvalidPending = false;
  }, 0);
  if (el?.closest('[data-pa-ident-form]') && !state.projectIdentCustom) {
    state.projectIdentCustom = true;
    syncProjectIdentity();
  }
  if (state.projectAdminTab !== tab) setProjectAdminTab(tab);
  else syncProjectAdminTabs();
  if (target !== el) setTimeout(() => target.focus?.(), 0);
}

// Called by saveProjectAdmin for checks the browser cannot express with required.
function projectAdminFail(form: HTMLFormElement, name: string, message: string): false {
  const named = paField(form, name);
  const el =
    named ||
    (name === 'members' ? form?.querySelector?.('#memberRows [data-user-combobox-trigger]') : null);
  if (el) {
    projectAdminRevealField(el);
    setTimeout(() => ((el as HTMLInputElement).type === 'hidden' ? null : (el as HTMLElement))?.focus?.(), 0);
  }
  toast(message, 'err');
  return false;
}

function onProjectAdminInput(e: Event): void {
  const t = e.target as (HTMLInputElement & { dataset?: DOMStringMap }) | null;
  const form = $('#projectAdminForm');
  if (!form || (!t?.name && !t?.dataset)) return;
  if (t.matches?.('[data-join-role]')) {
    const id = t.closest<HTMLElement>('[data-join-row]')?.dataset.joinRow;
    if (id) (state.projectJoinRoles || (state.projectJoinRoles = {}))[id] = projectMemberRole(t.value);
    return;
  }
  if (t.matches?.('[data-pa-color-custom]')) {
    setProjectAdminColor(t.value);
    return;
  }
  t.classList?.remove('bad');
  t.closest?.('[data-user-combobox]')?.querySelector('[data-user-combobox-trigger]')?.classList.remove('bad');
  captureProjectAdminForm();
  if (t.name === 'name') syncProjectIdentity();
  if (t.name === 'key' || t.name === 'id') syncProjectIdentity();
  const panel = t.closest?.<HTMLElement>('[data-pa-panel]');
  const panelKey = panel?.dataset.paPanel || '';
  if (panel && panelKey && state.projectAdminErrors?.[panelKey] && !panel.querySelector('.bad')) {
    const next = { ...state.projectAdminErrors };
    delete next[panelKey];
    state.projectAdminErrors = next;
  }
  renderProjectAdminHead();
  syncProjectAdminTabs();
  syncProjectAdminSaveBar();
}

function setProjectAdminColor(color?: string): void {
  const form = $<HTMLFormElement>('#projectAdminForm');
  if (!form || !color || !/^#[0-9a-f]{6}$/i.test(color)) return;
  const colorInput = paField<HTMLInputElement>(form, 'color');
  if (colorInput) colorInput.value = color;
  const lower = color.toLowerCase();
  const preset = PROJECT_SWATCHES.includes(lower);
  form.querySelectorAll<HTMLElement>('[data-pa-color]').forEach((b) => {
    const on = b.dataset.paColor === lower;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const custom = form.querySelector<HTMLElement>('.pa-sw-custom');
  if (custom) {
    custom.classList.toggle('on', !preset);
    custom.style.background = preset ? '' : color;
    custom.style.color = color;
  }
  const hex = form.querySelector('[data-pa-color-hex]');
  if (hex) hex.textContent = color.toUpperCase();
  captureProjectAdminForm();
  renderProjectAdminHead();
  syncProjectAdminSaveBar();
}

function bindProjectAdminForm(form: HTMLFormElement): void {
  if (form.dataset.paBound) return;
  form.dataset.paBound = 'true';
  form.addEventListener('input', onProjectAdminInput);
  form.addEventListener('change', onProjectAdminInput);
  form.addEventListener('invalid', (e) => projectAdminRevealField(e.target instanceof Element ? e.target : null), true);
  form.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const sw = t.closest<HTMLElement>('[data-pa-color]');
    if (sw) {
      setProjectAdminColor(sw.dataset.paColor);
      return;
    }
    if (t.closest('[data-pa-ident-edit]')) {
      state.projectIdentCustom = true;
      syncProjectIdentity();
      const targetName = state.projectAdminDetailId === 'new' ? 'id' : 'key';
      paField(form, targetName)?.focus();
      return;
    }
    if (t.closest('[data-pa-ident-auto]')) {
      state.projectIdentCustom = false;
      paField(form, 'id')?.classList.remove('bad');
      paField(form, 'key')?.classList.remove('bad');
      syncProjectIdentity();
      renderProjectAdminHead();
      syncProjectAdminSaveBar();
      return;
    }
    if (t.closest('[data-pa-ident-collapse]')) {
      state.projectIdentCustom = false;
      syncProjectIdentity();
      return;
    }
    if (t.closest('[data-pa-discard]')) {
      discardProjectAdminDraft();
      return;
    }
    if (t.closest('[data-repo-add]')) {
      if (typeof openRepoDrawer === 'function') openRepoDrawer('');
      return;
    }
    const edit = t.closest<HTMLElement>('[data-repo-edit]');
    if (edit) {
      if (typeof openRepoDrawer === 'function') openRepoDrawer(edit.dataset.repoEdit);
      return;
    }
    const del = t.closest<HTMLElement>('[data-repo-delete]');
    if (del) {
      void deleteProjectRepository(del.dataset.repoDelete || '');
      return;
    }
    const pdel = t.closest<HTMLElement>('[data-project-delete]');
    if (pdel) {
      void deleteProjectAdmin(pdel.dataset.projectDelete || '');
      return;
    }
    const jok = t.closest<HTMLElement>('[data-join-approve]');
    if (jok) {
      const roleSelect = jok.closest('[data-join-row]')?.querySelector<HTMLSelectElement>('[data-join-role]');
      void reviewProjectJoin(Number(jok.dataset.joinApprove), true, roleSelect?.value);
      return;
    }
    const jno = t.closest<HTMLElement>('[data-join-reject]');
    if (jno) {
      void reviewProjectJoin(Number(jno.dataset.joinReject), false);
      return;
    }
    const rm = t.closest<HTMLElement>('[data-remove-member]');
    if (rm) {
      captureProjectAdminForm();
      state.projectDraft?.members.splice(+(rm.dataset.removeMember || 0), 1);
      renderProjectDetail({ force: true });
      return;
    }
    if (t.closest('#addMember')) {
      captureProjectAdminForm();
      state.projectDraft?.members.push({ userId: 0, role: 'member' });
      renderProjectDetail({ force: true });
      setTimeout(() => form.querySelector<HTMLElement>('#memberRows [data-member-row]:last-child [data-user-combobox-trigger]')?.click(), 0);
    }
  });
}

function protectProjectSettings(form: HTMLFormElement, writable: boolean): void {
  form.classList.toggle('is-read-only', !writable);
  if (writable) return;
  form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>('input, select, textarea, button').forEach(
    (control) => {
      if (!control.matches('[data-join-role],[data-join-approve],[data-join-reject]')) control.disabled = true;
    }
  );
  form
    .querySelectorAll<HTMLElement>('[data-pa-ident-edit],[data-repo-add],[data-repo-edit],[data-repo-delete],[data-remove-member],#addMember')
    .forEach((control) => {
      control.hidden = true;
    });
}

function renderProjectDetail(opt: { force?: boolean } = {}): void {
  const form = $<HTMLFormElement>('#projectAdminForm');
  if (!form) return;
  const id = state.projectAdminDetailId;
  const creating = id === 'new';
  const projects = state.data.projects || [];
  const saved = creating ? null : projects.find((p) => p.id === id);
  if (!creating && !saved) {
    toast('项目不存在或无权访问，已返回项目列表', 'warn');
    resetProjectAdminDetail();
    if (activeViewName() === 'projects' && parseProjectAdminRoute(location.hash)?.id) {
      history.replaceState(null, '', projectAdminHash(''));
    }
    renderProjectAdmin();
    return;
  }
  if (!id) return;
  if (!state.projectDraft || state.projectDraftFor !== id) {
    state.projectDraft = creating ? blankProjectDraft() : projectDraftFrom(saved);
    state.projectDraftFor = id;
    state.projectDraftBase = clone(state.projectDraft);
    state.projectIdentCustom = false;
    state.projectIdentSeed = Math.random().toString(36).slice(2, 6);
    state.projectAdminErrors = {};
    opt.force = true;
  }
  const writable = creating || canManageProjectSettings(saved);
  const mode = creating ? 'new' : writable ? 'edit' : 'read';
  const typing =
    form.dataset.projectFor === id &&
    form.dataset.mode === mode &&
    form.contains(document.activeElement) &&
    document.activeElement !== form;
  if (opt.force || !typing) {
    const repos = creating ? [] : (state.data.repositories || []).filter((r) => r.projectId === id);
    form.innerHTML = projectAdminFormHTML(state.projectDraft, {
      creating,
      custom: !!state.projectIdentCustom,
      repos,
      saved,
    });
    form.dataset.projectFor = id;
    form.dataset.mode = mode;
    protectProjectSettings(form, writable);
    bindProjectAdminForm(form);
    bindUserSearches(form);
  }
  syncProjectIdentity();
  renderProjectAdminHead();
  if (!creating) void loadProjectJoinRequests();
  if (!PROJECT_ADMIN_TABS.some((t) => t.id === state.projectAdminTab) || (creating && state.projectAdminTab !== 'basic')) {
    state.projectAdminTab = 'basic';
  }
  form.querySelectorAll<HTMLElement>('[data-pa-panel]').forEach((p) => {
    p.hidden = p.dataset.paPanel !== state.projectAdminTab;
  });
  syncProjectAdminTabs();
  syncProjectAdminSaveBar();
  requestAnimationFrame?.(moveProjectAdminTabIndicator);
}

function renderProjectAdmin(opt: { force?: boolean } = {}): void {
  const listView = $('#projectListView');
  const detailView = $('#projectDetailView');
  if (!listView || !detailView || !state.data) return;
  const detail = !!state.projectAdminDetailId;
  listView.hidden = detail;
  detailView.hidden = !detail;
  if (detail) renderProjectDetail(opt);
  else renderProjectList();
}

function resetProjectAdminDetail(): void {
  state.projectAdminDetailId = null;
  state.projectAdminTab = 'basic';
  state.projectDraft = null;
  state.projectDraftFor = '';
  state.projectDraftBase = null;
  state.projectIdentCustom = false;
  state.projectAdminErrors = {};
  if (typeof closeRepoDrawer === 'function') closeRepoDrawer();
}

function syncProjectAdminRouteState(): void {
  const route = parseProjectAdminRoute(location.hash);
  if (!route || !route.id) {
    if (state.projectAdminDetailId) resetProjectAdminDetail();
    return;
  }
  if (route.id === 'new') {
    if (state.projectAdminDetailId) resetProjectAdminDetail();
    openProjectWizard();
    return;
  }
  if (route.id !== state.projectAdminDetailId) {
    resetProjectAdminDetail();
    state.projectAdminDetailId = route.id;
  }
  state.projectAdminTab = route.tab;
}

async function confirmDiscardProjectDraft(): Promise<boolean> {
  if (!projectAdminDirty()) return true;
  const name = String(state.projectDraft?.name || '').trim() || lfT('新项目', 'New project');
  return afConfirm({
    title: lfT('放弃未保存的修改？', 'Discard unsaved changes?'),
    message: lfT(
      `「${name}」有未保存的修改，离开后这些修改会丢失。`,
      `“${name}” has unsaved changes that will be lost if you leave.`
    ),
    danger: true,
    confirmText: lfT('放弃修改', 'Discard'),
    cancelText: lfT('继续编辑', 'Keep editing'),
  });
}

let projectAdminListScroll = 0;
function openProjectAdminDetail(id: string, tab = 'basic'): void {
  if (id === 'new') {
    openProjectWizard();
    return;
  }
  if (!state.projectAdminDetailId) projectAdminListScroll = $('#projectsView')?.scrollTop || 0;
  resetProjectAdminDetail();
  state.projectAdminDetailId = id;
  state.projectAdminTab = id === 'new' ? 'basic' : tab;
  const next = projectAdminHash(id, state.projectAdminTab);
  if (location.hash !== next) history.pushState({ paDetail: true }, '', next);
  renderProjectAdmin({ force: true });
  $('#projectsView')?.scrollTo?.(0, 0);
  if (id === 'new') setTimeout(() => paField($<HTMLFormElement>('#projectAdminForm'), 'name')?.focus(), 60);
}

async function leaveProjectAdminDetail(): Promise<boolean> {
  if (!state.projectAdminDetailId) return true;
  if (!(await confirmDiscardProjectDraft())) return false;
  resetProjectAdminDetail();
  if ((history.state as { paDetail?: boolean } | null)?.paDetail) history.back();
  else if (location.hash !== projectAdminHash('')) history.pushState(null, '', projectAdminHash(''));
  renderProjectAdmin();
  const projectsView = $('#projectsView');
  if (projectsView) projectsView.scrollTop = projectAdminListScroll;
  return true;
}

// hashchange inside the projects view: back/forward between list and details.
async function applyProjectAdminRoute(): Promise<void> {
  const route = parseProjectAdminRoute(location.hash) || { id: '', tab: 'basic' };
  const cur = state.projectAdminDetailId || '';
  if (route.id === cur) {
    if (cur && route.tab !== state.projectAdminTab) setProjectAdminTab(route.tab, { silent: true });
    return;
  }
  if (cur && projectAdminDirty() && !(await confirmDiscardProjectDraft())) {
    history.pushState({ paDetail: true }, '', projectAdminHash(cur, state.projectAdminTab));
    return;
  }
  if (route.id === 'new') {
    if (cur) {
      resetProjectAdminDetail();
      renderProjectAdmin({ force: true });
    }
    openProjectWizard();
    return;
  }
  resetProjectAdminDetail();
  state.projectAdminDetailId = route.id || null;
  state.projectAdminTab = route.tab;
  renderProjectAdmin({ force: true });
  const projectsView = $('#projectsView');
  if (!route.id && projectsView) projectsView.scrollTop = projectAdminListScroll;
}

function discardProjectAdminDraft(): void {
  if (state.projectAdminDetailId === 'new') {
    resetProjectAdminDetail();
    if ((history.state as { paDetail?: boolean } | null)?.paDetail) history.back();
    else history.pushState(null, '', projectAdminHash(''));
    renderProjectAdmin();
    return;
  }
  state.projectDraft = clone(state.projectDraftBase);
  state.projectIdentCustom = false;
  state.projectAdminErrors = {};
  renderProjectDetail({ force: true });
  toast('已放弃未保存的修改');
}

// Repository writes are immediate; keep the open draft and its baseline in step so a later project save cannot restore a stale default.
function syncProjectDraftDefaultRepo(projectId: string, repoId: string, onlyIf?: string): void {
  if (state.projectDraftFor !== projectId) return;
  for (const d of [state.projectDraft, state.projectDraftBase]) {
    if (d && (onlyIf === undefined || d.defaultRepositoryId === onlyIf)) d.defaultRepositoryId = repoId;
  }
}

// Focus usually sits on a card button inside the form after a repo write, which the typing guard in renderProjectDetail would treat as editing.
function refreshProjectAdminRepos(focusRepoId?: string): void {
  const id = state.projectAdminDetailId;
  if (!id || id === 'new' || state.projectDraftFor !== id) return;
  renderProjectDetail({ force: true });
  const form = $('#projectAdminForm');
  if (!form) return;
  const btn =
    (focusRepoId && [...form.querySelectorAll<HTMLElement>('[data-repo-edit]')].find((b) => b.dataset.repoEdit === focusRepoId)) ||
    form.querySelector<HTMLElement>('[data-repo-add]');
  btn?.focus?.();
}

// Join requests: non-members apply from the project card; the owner, maintainers and platform admins review them in 项目成员.
function projectJoinOpen(p?: ProjectRecord | null): boolean {
  return !p?.restricted && !Number(p?.ownerId) && !(p?.members || []).length;
}

function projectHasUser(p: ProjectRecord | null | undefined, uidInput: number | string | undefined): boolean {
  const uid = Number(uidInput) || 0;
  return (
    !!uid &&
    !p?.restricted &&
    (Number(p?.ownerId) === uid || (p?.members || []).some((m) => Number(m.userId) === uid))
  );
}

function canReviewProjectJoin(p?: ProjectRecord | null): boolean {
  if (!p || !state.authRequired) return false;
  if (isPlatformAdmin()) return true;
  const uid = Number(state.currentUser?.id) || 0;
  return (
    !!uid &&
    (Number(p.ownerId) === uid ||
      (p.members || []).some((m) => Number(m.userId) === uid && projectMemberRole(m.role) === 'maintainer'))
  );
}

function canGrantProjectMaintainer(p?: ProjectRecord | null): boolean {
  return isPlatformAdmin() || Number(p?.ownerId) === Number(state.currentUser?.id);
}

function projectJoinRequestsFor(projectId: string, status?: string): ProjectJoinRequestItem[] {
  return ((state.projectJoinRequests as ProjectJoinRequestItem[] | undefined) || []).filter(
    (r) => r.projectId === projectId && (!status || r.status === status)
  );
}

function projectJoinCardHTML(p: ProjectRecord): { fact: string; action: string } {
  const uid = Number(state.currentUser?.id) || 0;
  if (!state.authRequired || !uid || state.currentUser?.isGuest) return { fact: '', action: '' };
  if (projectHasUser(p, uid) || isPlatformAdmin()) {
    const n = canReviewProjectJoin(p) ? projectJoinRequestsFor(p.id, 'pending').length : 0;
    return {
      fact: n
        ? `<span class="pa-fact warn" title="待审批的加入申请">${paIcon('user', 12)}<span>${lfT(`${n} 个加入申请`, `${n} join ${n === 1 ? 'request' : 'requests'}`)}</span></span>`
        : '',
      action: '',
    };
  }
  if (projectJoinOpen(p)) return { fact: '', action: '' };
  const mine = projectJoinRequestsFor(p.id, 'pending').find((r) => Number(r.userId) === uid);
  if (mine) {
    return {
      fact: '',
      action: `<span class="pa-join-state"><span class="pa-chip">申请中</span><button type="button" class="pa-link" data-project-join-withdraw="${mine.id}">撤回</button></span>`,
    };
  }
  return {
    fact: '',
    action: `<button type="button" class="button ghost small pa-join-btn" data-project-join="${escapeHTML(p.id)}">申请加入</button>`,
  };
}

function projectJoinRowsHTML(p: ProjectRecord): string {
  const rows = projectJoinRequestsFor(p.id, 'pending');
  if (!rows.length) return '<div class="pa-rows-empty">暂无待审批的申请</div>';
  const roles = PROJECT_MEMBER_ROLES.filter((r) => r.id !== 'maintainer' || canGrantProjectMaintainer(p));
  return rows
    .map((r) => {
      const u = r.userId != null ? userById(r.userId) : undefined;
      const selected = projectMemberRole(state.projectJoinRoles?.[r.id] ?? r.role);
      const role = roles.some((o) => o.id === selected) ? selected : 'member';
      return `<div class="pa-join-row" data-join-row="${r.id}"><span class="member-avatar">${userAvatarHTML(u || (r.userId != null ? { id: r.userId } : null), 48)}</span><select class="select member-role" data-join-role aria-label="授予角色">${roles.map((o) => `<option value="${o.id}"${o.id === role ? ' selected' : ''}>${o.label}</option>`).join('')}</select><div class="pa-join-m"><b>${escapeHTML(u ? userDisplay(u) : `用户 ${r.userId}`)}</b><small>${escapeHTML(r.reason || '未填写申请理由')} · ${escapeHTML(relativeTime(r.createdAt || ''))}</small></div><span class="pa-join-acts"><button type="button" class="button primary small" data-join-approve="${r.id}">通过</button><button type="button" class="button ghost small" data-join-reject="${r.id}">拒绝</button></span></div>`;
    })
    .join('');
}

function syncProjectJoinBox(): void {
  const box = $('#projectAdminForm [data-pa-join-box]');
  const p = (state.data.projects || []).find((x) => x.id === state.projectAdminDetailId);
  if (!box || !p) return;
  box.innerHTML = projectJoinRowsHTML(p);
}

let projectJoinRequestsRefresh: ProjectDirectoryRefreshToken | null = null;
function storeProjectJoinRequest(updated: ProjectJoinRequestItem): void {
  if (projectJoinRequestsRefresh) projectJoinRequestsRefresh.stale = true;
  const requests = (state.projectJoinRequests as ProjectJoinRequestItem[] | undefined) || [];
  state.projectJoinRequests = requests.some((r) => r.id === updated.id)
    ? requests.map((r) => (r.id === updated.id ? updated : r))
    : [updated, ...requests];
  if (updated.status !== 'pending') delete state.projectJoinRoles?.[updated.id];
}

async function loadProjectJoinRequests(force?: boolean): Promise<void> {
  if (!state.authRequired || !state.currentUser || state.currentUser.isGuest) return;
  if (!force && state.projectJoinLoadedAt && Date.now() - state.projectJoinLoadedAt < 30000) return;
  state.projectJoinLoadedAt = Date.now();
  const refresh: ProjectDirectoryRefreshToken = {};
  projectJoinRequestsRefresh = refresh;
  try {
    const previous = (state.projectJoinRequests as ProjectJoinRequestItem[] | undefined) || [];
    const requests = ((await api('/api/project-join-requests')) || []) as ProjectJoinRequestItem[];
    if (projectJoinRequestsRefresh !== refresh) return;
    if (refresh.stale) return loadProjectJoinRequests(true);
    const uid = Number(state.currentUser.id);
    const projects = new Map((state.data.projects || []).map((p) => [p.id, p]));
    const previousApproved = new Set(previous.filter((r) => r.status === 'approved').map((r) => r.id));
    const approved = new Set<string>();
    for (const r of requests) {
      if (!r.projectId) continue;
      const p = projects.get(r.projectId);
      if (
        r.status === 'approved' &&
        r.viewerIsProjectMember !== false &&
        Number(r.userId) === uid &&
        (!p || !previousApproved.has(r.id) || !projectHasUser(p, uid))
      ) {
        approved.add(r.projectId);
      }
    }
    // Fetch the authoritative roster: an old approval must not re-add a user who was later removed.
    await Promise.all([...approved].map((id) => refreshProjectJoinMembers(id, { allowAdd: true })));
    // A project the roster read just added was unreadable until this approval:
    // its repositories, LOOPs and requirements were never loaded either. An old
    // approval for a project the user was later removed from stays out of the
    // list (the read is refused), so it must not reload the shell on every visit.
    const listed = new Set((state.data.projects || []).map((p) => p.id));
    if ([...approved].some((id) => !projects.has(id) && listed.has(id))) await reloadMembershipScopedData();
    if (approved.size) {
      state.projectDirectoryLoadedAt = 0;
      renderProjectSwitcher();
    }
    if (projectJoinRequestsRefresh !== refresh) return;
    if (refresh.stale) return loadProjectJoinRequests(true);
    state.projectJoinRequests = requests;
    for (const id of Object.keys(state.projectJoinRoles || {})) {
      if (!requests.some((r) => String(r.id) === id && r.status === 'pending')) delete state.projectJoinRoles?.[id];
    }
  } catch {
    return;
  } finally {
    if (projectJoinRequestsRefresh === refresh) projectJoinRequestsRefresh = null;
  }
  if (activeViewName() !== 'projects') return;
  if (state.projectAdminDetailId) syncProjectJoinBox();
  else renderProjectList();
}

async function applyProjectJoin(projectId: string): Promise<void> {
  const p =
    (state.projectDirectory || []).find((x) => x.id === projectId) ||
    (state.data.projects || []).find((x) => x.id === projectId);
  if (!p) return;
  const name = projectDisplayName(p);
  const title = lfT(`申请加入「${name}」`, `Request to join “${name}”`);
  const message = lfT(
    '申请通过后，你将按审批人授予的角色访问该项目。',
    'After approval, you’ll have the project access granted by the reviewer.'
  );
  const reason = await afPrompt({
    title,
    titleData: true,
    message,
    label: '申请理由（可选）',
    multiline: true,
    placeholder: '例如：负责登录模块的前端开发',
    confirmText: '提交申请',
  });
  if (reason == null) return;
  try {
    const created = (await api('/api/projects/' + encodeURIComponent(p.id) + '/join-requests', {
      method: 'POST',
      body: JSON.stringify({ reason: String(reason).trim() }),
    })) as ProjectJoinRequestItem;
    storeProjectJoinRequest(created);
    renderProjectList();
    toast('已提交加入申请，等待项目 Owner 或维护者审批', 'ok');
  } catch (err) {
    toast((err as Error).message, 'err');
    void loadProjectJoinRequests(true);
  }
}

async function withdrawProjectJoin(id: number): Promise<void> {
  try {
    const updated = (await api(`/api/project-join-requests/${id}/withdraw`, {
      method: 'POST',
    })) as ProjectJoinRequestItem;
    storeProjectJoinRequest(updated);
    renderProjectList();
    toast('已撤回加入申请', 'ok');
  } catch (err) {
    toast((err as Error).message, 'err');
    void loadProjectJoinRequests(true);
  }
}

function projectMembershipSignature(p?: Partial<ProjectRecord | ProjectDraft> | null): string {
  return JSON.stringify([
    Number(p?.ownerId) || 0,
    (p?.members || [])
      .map((m) => [Number(m.userId), projectMemberRole(m.role)] as [number, string])
      .sort((a, b) => a[0] - b[0]),
  ]);
}

const projectJoinMemberRefreshes = new Map<string, ProjectJoinRefreshState>();
const projectCacheRevisions = new Map<string, number>();

function invalidateProjectJoinMembers(projectId: string): void {
  projectJoinMemberRefreshes.delete(projectId);
  projectCacheRevisions.set(projectId, (projectCacheRevisions.get(projectId) || 0) + 1);
}

// Resolves to false while no refreshed project has reached the page, so callers
// that depend on it can tell a stale page from a settled one. A refresh that was
// superseded reports the outcome of the request that replaced it instead of its
// own: only that one can still install a current snapshot.
async function refreshProjectJoinMembers(projectId: string, opt: { allowAdd?: boolean } = {}): Promise<boolean> {
  invalidateProjectJoinMembers(projectId);
  const refresh: ProjectJoinRefreshState = {};
  refresh.done = new Promise<boolean>((settle) => {
    refresh.settle = settle;
  });
  projectJoinMemberRefreshes.set(projectId, refresh);
  let fresh: (ProjectRecord & { archivedAt?: string }) | null = null;
  let failed = false;
  try {
    fresh = (await api('/api/projects/' + encodeURIComponent(projectId))) as (ProjectRecord & { archivedAt?: string }) | null;
  } catch {
    failed = true;
  }
  // A later refresh supersedes this snapshot, even if its response arrived first.
  // A missing entry means a project write or delete already settled the page.
  const latest = projectJoinMemberRefreshes.get(projectId);
  if (latest !== refresh) {
    const ok = latest?.done ? await latest.done : true;
    refresh.settle?.(ok);
    return ok;
  }
  // Keep this refresh in the map once it is done: a slower predecessor still has
  // to learn whether the page ended up current.
  if (!failed && fresh?.id && !fresh.archivedAt && (opt.allowAdd || (state.data.projects || []).some((p) => p.id === projectId))) {
    adoptProjectRoster(fresh);
  }
  refresh.settle?.(!failed);
  return !failed;
}

// Installs a freshly read project and, when its settings page is open, the roster
// that goes with it.
function adoptProjectRoster(fresh: ProjectRecord): void {
  storeSavedProject(fresh, fresh);
  if (state.projectDraftFor !== fresh.id) return;
  captureProjectAdminForm();
  // Adopt the entire roster and token together. Local member edits keep their
  // old token so the server can reject a conflicting replacement.
  if (projectMembershipSignature(state.projectDraft) !== projectMembershipSignature(state.projectDraftBase)) return;
  const members = projectDraftFrom(fresh).members;
  for (const d of [state.projectDraft, state.projectDraftBase]) {
    if (d) {
      d.members = clone(members);
      d.ownerId = fresh.ownerId ?? 0;
      d.membersVersion = fresh.membersVersion;
    }
  }
  // The hidden members panel is read on every settings input. Replace its
  // controls together with the token, while leaving other settings in place.
  const form = $<HTMLFormElement>('#projectAdminForm');
  const panel = form?.querySelector('[data-pa-panel="members"]');
  if (form?.dataset.projectFor === fresh.id && panel && state.projectDraft) {
    panel.innerHTML = projectMembersPanelHTML(state.projectDraft, fresh);
    protectProjectSettings(form, canManageProjectSettings(fresh));
    bindUserSearches(panel);
    renderProjectAdminHead();
    syncProjectAdminTabs();
    syncProjectAdminSaveBar();
  }
}

// Approval refreshes the roster without discarding unsaved project settings.
async function reviewProjectJoin(id: number, approve: boolean, role?: string): Promise<void> {
  try {
    const updated = (await api(`/api/project-join-requests/${id}/${approve ? 'approve' : 'reject'}`, {
      method: 'POST',
      body: JSON.stringify(approve ? { role: projectMemberRole(role) } : {}),
    })) as ProjectJoinRequestItem;
    storeProjectJoinRequest(updated);
    if (approve && updated.projectId) await refreshProjectJoinMembers(updated.projectId);
    syncProjectJoinBox();
    const u = updated.userId != null ? userById(updated.userId) : undefined;
    const name = u ? userDisplay(u) : lfT('申请人', 'The applicant');
    const message = approve
      ? lfT(`已通过，${name}已加入项目`, `${name} has joined the project.`)
      : lfT('已拒绝该申请', 'The request was declined.');
    toast(message, 'ok', 2600, { data: true });
  } catch (err) {
    toast((err as Error).message, 'err');
    void loadProjectJoinRequests(true);
  }
}

function canManageProjectSettings(project?: ProjectRecord | null): boolean {
  if (!project?.id) return false;
  if (!state.authRequired || isPlatformAdmin()) return true;
  return Number(project.ownerId) > 0 && Number(project.ownerId) === Number(state.currentUser?.id);
}

function canDeleteProject(project?: ProjectRecord | null): boolean {
  return canManageProjectSettings(project);
}

function projectDeleteRow(project?: ProjectRecord | null): string {
  if (!canDeleteProject(project) || !project) return '';
  return paRow(
    '删除项目',
    '项目从列表中移除，需求、运行记录和设置保留，平台管理员可以恢复。有未结束的运行或启用中的定时任务时不能删除。',
    `<button type="button" class="button danger-outline small" data-project-delete="${escapeHTML(project.id)}">删除项目</button>`,
    { attrs: ' data-pa-row-inline' }
  );
}

async function deleteProjectAdmin(projectId: string): Promise<void> {
  const project = (state.data.projects || []).find((p) => p.id === projectId);
  if (!project) return;
  const ok = await afConfirm({
    title: lfT('删除项目', 'Delete project'),
    message: lfT(
      `确定删除项目「${project.name || project.id}」吗？\n\n项目会从列表中移除，需求、运行记录和设置保留，可以恢复；标识 ${project.id} 仍被占用。`,
      `Delete project “${project.name || project.id}”?\n\nIt will be hidden from the list while requirements, runs, and settings are kept and can be restored; ID ${project.id} remains reserved.`
    ),
    danger: true,
    confirmText: lfT('确定删除', 'Delete'),
  });
  if (!ok) return;
  try {
    await api('/api/projects/' + encodeURIComponent(project.id), { method: 'DELETE' });
    invalidateProjectJoinMembers(project.id);
    state.data.projects = (state.data.projects || []).filter((p) => p.id !== project.id);
    if (state.projectFilter === project.id) {
      state.projectFilter = defaultProjectId(state.data.projects, state.currentUser?.id) || '';
      state.selectedIssue = null;
      rememberActiveProject(state.projectFilter);
      $<HTMLIFrameElement>('#chatNextFrame')?.contentWindow?.postMessage(
        { type: 'agentflow-project-context', projectId: state.projectFilter },
        location.origin
      );
    }
    resetProjectAdminDetail();
    history.replaceState(null, '', projectAdminHash(''));
    renderAll();
    renderProjectAdmin();
    toast(lfT(`已删除项目「${project.name || project.id}」`, `Deleted project “${project.name || project.id}”`), 'ok');
  } catch (err) {
    toast((err as Error).message, 'err');
  }
}

async function deleteProjectRepository(repoId: string): Promise<void> {
  const repo = (state.data.repositories || []).find((r) => r.id === repoId);
  if (!repo) return;
  const project = (state.data.projects || []).find((p) => p.id === repo.projectId);
  const isDefault = project?.defaultRepositoryId === repo.id;
  const ok = await afConfirm({
    title: lfT('删除关联仓库', 'Delete linked repository'),
    message: lfT(
      `确定删除仓库「${repo.name || repo.gongfengProjectId || repo.id}」吗？已在执行中的 LOOP 不受影响，该操作不可恢复。${isDefault ? '\n\n这是当前的默认仓库，删除后默认仓库将变为「暂未绑定」。' : ''}`,
      `Delete repository “${repo.name || repo.gongfengProjectId || repo.id}”? Running LOOPs are unaffected, and this cannot be undone.${isDefault ? '\n\nThis is the default repository; removing it resets the default to Unbound.' : ''}`
    ),
    danger: true,
    confirmText: lfT('确定删除', 'Delete'),
  });
  if (!ok) return;
  try {
    captureProjectAdminForm();
    await api('/api/repositories?id=' + encodeURIComponent(repo.id), { method: 'DELETE' });
    state.data.repositories = (state.data.repositories || []).filter((r) => r.id !== repo.id);
    if (isDefault && project) project.defaultRepositoryId = '';
    if (repo.projectId) syncProjectDraftDefaultRepo(repo.projectId, '', repo.id);
    renderAll();
    refreshProjectAdminRepos();
    toast(lfT(`已删除仓库「${repo.name || repo.id}」`, `Deleted repository “${repo.name || repo.id}”`), 'ok');
  } catch (err) {
    toast((err as Error).message, 'err');
  }
}

function bindProjectAdmin(): void {
  const newBtn = $('#newProject');
  if (newBtn) newBtn.onclick = () => openProjectWizard();
  const backBtn = $('#projectAdminBack');
  if (backBtn) backBtn.onclick = () => { void leaveProjectAdminDetail(); };
  const search = $<HTMLInputElement>('#projectAdminSearch');
  if (search) {
    search.oninput = () => {
      state.projectAdminQuery = search.value;
      renderProjectList();
    };
  }
  $$<HTMLElement>('#projectAdminFilters [data-project-filter]').forEach((b) => {
    b.onclick = () => {
      state.projectAdminFilter = b.dataset.projectFilter || '';
      renderProjectList();
    };
  });
  const form = $<HTMLFormElement>('#projectAdminForm');
  if (form) form.onsubmit = saveProjectAdmin;
  window.addEventListener('resize', moveProjectAdminTabIndicator);
}

function projectAdminAfterSave(projectId: string, creating: boolean): void {
  state.projectDraft = null;
  state.projectDraftFor = '';
  state.projectDraftBase = null;
  state.projectAdminErrors = {};
  if (!creating) return;
  state.projectAdminDetailId = projectId;
  state.projectAdminTab = 'repos';
  if (activeViewName() === 'projects') {
    history.replaceState(history.state, '', projectAdminHash(projectId, 'repos'));
  }
}

function workflowDisplayName(workflow: WorkflowDefinition): string {
  const name = workflow.name || workflow.id;
  return workflow.id === 'welcome-workflow' && name === '平台验收 · 脚本与审批'
    ? lfT(name, 'Platform check · script & approval')
    : name;
}

function workflowStepDisplayName(workflow: WorkflowDefinition | null | undefined, node: WorkflowNode | null | undefined): string {
  const name = node?.name || node?.id || '';
  if (workflow?.id !== 'welcome-workflow') return name;
  const map: Record<string, [string, string]> = {
    prepare: ['生成验收报告', 'Generate acceptance report'],
    approve: ['请确认验收报告', 'Please confirm the acceptance report'],
    finish: ['完成验收', 'Finish acceptance'],
  };
  const [builtinName, englishName] = (node?.id ? map[node.id] : undefined) || ['', ''];
  return builtinName && name === builtinName ? lfT(name, englishName) : name;
}

function projectDefaultSOPField(project: ProjectRecord | ProjectDraft): string {
  const current = String(project.workflowId || (!project.id ? 'generic-backend-delivery' : '')).trim();
  const choices = (state.data.workflows || []).filter(
    (w) => w.generic || !w.projectId || w.projectId === project.id || w.shared
  );
  const missing = current && !choices.some((w) => w.id === current);
  const options = choices
    .map((w) => {
      const name = workflowDisplayName(w);
      return `<option value="${escapeHTML(w.id)}" ${w.id === current ? 'selected' : ''} data-i18n-skip>${w.generic ? lfT('通用 · ', 'General · ') : ''}${escapeHTML(name)}</option>`;
    })
    .join('');
  return `<select name="workflowId" class="select" required><option value="">请选择默认 LOOP</option>${missing ? `<option value="${escapeHTML(current)}" selected disabled>已失效：${escapeHTML(current)}（请重新选择）</option>` : ''}${options}</select>`;
}

function applyProjectDefaultSOP(project: ProjectRecord, workflowId: string): void {
  project.workflowId = workflowId;
  if (Array.isArray(project.sopPlaybooks) && project.sopPlaybooks.length) {
    const book = project.sopPlaybooks.find((b) => b.default) || project.sopPlaybooks[0];
    const binding = (book.bindings || []).slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))[0];
    if (binding) binding.workflowId = workflowId;
  } else if (Array.isArray(project.sopBindings) && project.sopBindings.length) {
    const binding = project.sopBindings.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))[0];
    binding.workflowId = workflowId;
  }
}

// Shared by the edit page and the new-project wizard. Fields left undefined fall back to base.
// members and membersVersion describe one roster snapshot: a caller that brings its own roster
// must bring the token it read with it, so the server can reject a replacement built on an
// outdated list instead of silently dropping members approved meanwhile.
function buildProjectPayload(
  base: Partial<ProjectRecord | ProjectDraft> | null | undefined,
  fields: Record<string, unknown> = {}
): ProjectRecord & { membersVersion?: number } {
  const src = base || {};
  const ownerId = Number(fields.ownerId ?? src.ownerId) || 0;
  const id = String(fields.id ?? src.id ?? '').trim();
  const rawDefault = String(fields.defaultRepositoryId ?? src.defaultRepositoryId ?? '');
  const rawMembers = (fields.members ?? src.members ?? []) as Array<{ userId?: number | string; role?: string }>;
  const value: ProjectRecord & { membersVersion?: number; [key: string]: unknown } = {
    ...src,
    id,
    key: String(fields.key ?? src.key ?? '').trim().toUpperCase(),
    name: String(fields.name ?? src.name ?? '').trim(),
    description: String(fields.description ?? src.description ?? ''),
    color: String(fields.color || src.color || PROJECT_SWATCHES[0]),
    ownerId,
    workflowId: String(fields.workflowId ?? src.workflowId ?? ''),
    defaultRepositoryId:
      rawDefault && (state.data.repositories || []).some((r) => r.id === rawDefault && r.projectId === id)
        ? rawDefault
        : '',
    members: rawMembers
      .map((m) => ({ userId: Number(m.userId) || 0, role: projectMemberRole(m.role) }))
      .filter((m) => m.userId !== ownerId),
    membersVersion: (fields.members === undefined ? src.membersVersion : fields.membersVersion) as number | undefined,
    runEval: src.runEval,
    tapdWorkspaceId: String(fields.tapdWorkspaceId ?? src.tapdWorkspaceId ?? '').trim(),
    tapdIterationId: String(fields.tapdIterationId ?? src.tapdIterationId ?? '').trim(),
  };
  applyProjectDefaultSOP(value, value.workflowId || '');
  for (const k of [
    'businessDomainId',
    'tapdClear',
    'repoRows',
    'repoDrafts',
    'gitToken',
    'codeBuddyApiKey',
    'codeBuddyInternetEnvironment',
  ]) {
    delete value[k];
  }
  if (fields.tapdClear) value.tapdClear = true;
  return value;
}

// Returns {field,message} for the first problem, or null. field is '' when no input is to blame.
function validateProjectPayload(
  value: Record<string, unknown>,
  {
    creating,
    projects = [],
    workflows = [],
    saved,
  }: { creating?: boolean; projects?: ProjectRecord[]; workflows?: WorkflowDefinition[]; saved?: ProjectRecord | null } = {}
): { field: string; message: string } | null {
  const id = String(value.id || '');
  const members = (value.members || []) as Array<{ userId?: number }>;
  if (!value.name) return { field: 'name', message: '项目名称不能为空' };
  if (!id) return { field: 'id', message: '项目标识不能为空' };
  if (!value.key) return { field: 'key', message: '项目 Key 不能为空' };
  if (creating) {
    const problem = resourceIdProblem(id);
    if (problem) return { field: 'id', message: '项目' + problem };
  }
  if (
    creating &&
    (id.toLowerCase() === 'new' || projects.some((p) => String(p.id).toLowerCase() === id.toLowerCase()))
  ) {
    return {
      field: 'id',
      message: lfT(`项目标识「${id}」已被占用，请换一个`, `Project ID “${id}” is already in use. Choose another.`),
    };
  }
  if (!creating && !saved) return { field: '', message: '项目不存在或无权访问' };
  if (!value.workflowId || !workflows.some((w) => w.id === value.workflowId)) {
    return { field: 'workflowId', message: '请选择有效的默认 LOOP' };
  }
  if (!value.ownerId) return { field: 'ownerId', message: '请选择项目 Owner' };
  if (members.some((m) => !m.userId)) return { field: 'members', message: '请选择有效的项目成员' };
  if (new Set(members.map((m) => m.userId)).size !== members.length) {
    return { field: 'members', message: '项目成员不能重复' };
  }
  return null;
}

function storeSavedProject(result: ProjectRecord | null | undefined, value: ProjectRecord): ProjectRecord {
  const projects = state.data.projects || (state.data.projects = []);
  const stored = result && result.id ? result : value;
  invalidateProjectJoinMembers(stored.id);
  const i = projects.findIndex((p) => p.id === stored.id);
  if (i >= 0) projects[i] = stored;
  else projects.push(stored);
  return stored;
}

async function persistProject(value: ProjectRecord | ProjectDraft, method = 'PUT'): Promise<ProjectRecord | null> {
  const valId = String(value.id || '');
  const before = (state.data.projects || []).find((p) => p.id === valId);
  const snapshot = JSON.stringify(before);
  const revision = projectCacheRevisions.get(valId) || 0;
  const body = method === 'POST' ? { ...value, createOnly: true } : value;
  const result = (await api('/api/projects', { method, body: JSON.stringify(body) })) as ProjectRecord | null;
  const current = (state.data.projects || []).find((p) => p.id === valId);
  // A save response describes the write's snapshot. A roster refresh or
  // another write may already have installed a newer project while it waited.
  if (
    current !== before ||
    JSON.stringify(current) !== snapshot ||
    (projectCacheRevisions.get(valId) || 0) !== revision
  ) {
    // Without the authoritative re-read the page keeps pre-save content while
    // the server already holds the new one; say so instead of reporting success.
    if (current && !(await refreshProjectJoinMembers(valId))) {
      throw new Error('保存已提交，但页面没能同步到最新内容，请刷新页面后确认。');
    }
    return (state.data.projects || []).find((p) => p.id === valId) || null;
  }
  return storeSavedProject(result, value as ProjectRecord);
}

async function saveProjectAdmin(e: Event): Promise<void> {
  e.preventDefault();
  const f = e.currentTarget as HTMLFormElement;
  const el = f.elements as unknown as Record<
    string,
    (HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement) | undefined
  >;
  const projects = state.data.projects || [];
  const creating = state.projectAdminDetailId === 'new';
  const projectId = String(el.id?.value || '').trim();
  const saved = projects.find((p) => p.id === projectId);
  if (!creating && !canManageProjectSettings(saved)) {
    toast(lfT('项目配置只读', 'Project settings are read-only'), 'warn');
    return;
  }
  const base = clone(state.projectDraft || saved || {});
  const value = buildProjectPayload(base, {
    id: projectId,
    key: el.key?.value || '',
    name: el.name?.value || '',
    description: el.description?.value,
    color: el.color?.value,
    ownerId: el.ownerId ? el.ownerId.value : undefined,
    workflowId: el.workflowId?.value,
    defaultRepositoryId: el.defaultRepositoryId?.value || '',
    tapdWorkspaceId: el.tapdWorkspaceId?.value,
    tapdIterationId: el.tapdIterationId?.value,
    tapdClear: !!el.tapdClear?.checked,
  });
  const invalid = validateProjectPayload(value, {
    creating,
    projects,
    workflows: state.data.workflows || [],
    saved,
  });
  if (invalid) {
    if (invalid.field) projectAdminFail(f, invalid.field, invalid.message);
    else toast(invalid.message, 'err');
    return;
  }
  const submit = f.querySelector?.<HTMLButtonElement>('[data-pa-submit]');
  if (submit) submit.disabled = true;
  try {
    const stored = await persistProject(value, creating ? 'POST' : 'PUT');
    if (!stored) return;
    const savedProjectId = stored.id || value.id;
    if (!state.projectFilter) {
      state.projectFilter = savedProjectId;
      rememberActiveProject(savedProjectId);
    }
    projectAdminAfterSave(savedProjectId, creating);
    renderAll();
    toast(creating ? '项目已创建，下一步绑定代码仓库' : '项目设置已保存', 'ok');
  } catch (err) {
    toast((err as Error).message, 'err');
  } finally {
    if (submit) submit.disabled = false;
  }
}
