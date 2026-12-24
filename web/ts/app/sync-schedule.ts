interface SchedulePromptEditorHandle {
  setValue: (v: unknown) => void;
  destroy: () => void;
  focus?: () => void;
}

interface ScheduleJobFormDom extends HTMLFormElement {
  modelPickerReady?: Promise<void> | null;
}

interface ScheduleFormElementsMap {
  id?: HTMLInputElement;
  name?: HTMLInputElement;
  jobKind?: HTMLInputElement;
  scheduleMode?: HTMLInputElement | HTMLSelectElement;
  intervalSec?: HTMLSelectElement;
  cron?: HTMLInputElement;
  assistantPrompt?: HTMLTextAreaElement;
  assistantModel?: HTMLInputElement;
  timeoutMinutes?: HTMLInputElement;
  sessionMode?: HTMLSelectElement;
  sessionKeep?: HTMLSelectElement;
  useIssueWorkflow?: HTMLInputElement;
  maxDispatch?: HTMLInputElement;
  enabled?: HTMLInputElement;
  openAfterRun?: HTMLInputElement;
  source?: HTMLSelectElement;
  workflowId?: HTMLSelectElement;
  sharedTaskId?: HTMLInputElement;
}

interface ScheduleSyncLogEntry {
  projectId?: string;
  source?: string;
  status?: string;
  direction?: string;
  message?: string;
  action?: string;
  startedAt?: string | number;
  createdAt?: string | number;
  finishedAt?: string | number;
}

interface ScheduleExecutionAction {
  kind: 'session' | 'executions';
  sessionId?: string;
  projectId?: string;
  jobId?: string;
  label: string;
  tone: string;
}

let scheduleNotificationBindings: NotificationBinding[] = [];
let scheduleEditorKind = 'dispatch';
let scheduleModalVersion = 0;
let scheduleModalOpener: HTMLElement | null = null;
let scheduleAssistantReferences: ScheduleAssistantReference[] = [];
let schedulePromptEditor: SchedulePromptEditorHandle | null = null;
let scheduleSharedPrompt = '';

// --- Sync Panel (embedded in Issues view) ---
function sourceBadge(issue: IssueRecord): string {
  if (!issue.source || issue.source === 'local') return '<span class="sync-badge local">本地</span>';
  if (issue.source === 'github') return '<span class="sync-badge local">GitHub</span>';
  if (issue.source === 'gongfeng') return '<span class="sync-badge gongfeng">工蜂</span>';
  if (issue.source === 'tapd') return '<span class="sync-badge tapd">TAPD</span>';
  return '';
}

function externalLink(issue: IssueRecord): string {
  if (!issue.externalRef) return '';
  return `<a href="${escapeHTML(safeURL(issue.externalRef.externalUrl))}" target="_blank" rel="noopener noreferrer" class="ext-link" title="${escapeHTML(issue.externalRef.externalUrl)}">↗</a>`;
}

function renderSync(): void {
  const logs = (state.data.syncLogs || []) as ScheduleSyncLogEntry[];
  const syncing = state.data.syncing;
  const projectIssues = (state.data.issues || []).filter((i) => !state.projectFilter || i.projectId === state.projectFilter);
  const gfCount = projectIssues.filter((i) => i.source === 'gongfeng').length;
  const tapdCount = projectIssues.filter((i) => i.source === 'tapd').length;
  const githubCount = projectIssues.filter((i) => i.source === 'github').length;
  // Scope logs to the current project (legacy entries without projectId stay
  // visible everywhere); diagnostics only reflect what the user can act on.
  const scopedLogs = logs.filter((l) => !state.projectFilter || !l.projectId || l.projectId === state.projectFilter);
  const latestLog = scopedLogs[0];
  const lastSync = knownTime(latestLog?.startedAt || latestLog?.createdAt)?.toLocaleString() || lfT('从未同步', 'Never synced');
  // Only the most recent sync round counts for status: stale failures from
  // older rounds (or legacy unscoped entries) must not keep the badge red.
  const latestAt = knownTime(latestLog?.startedAt || latestLog?.createdAt);
  const recentLogs = scopedLogs.filter(
    (l) => !latestAt || (l.startedAt != null && new Date(l.startedAt).getTime() >= latestAt.getTime() - 15 * 60 * 1000)
  );
  const recentBySource = ['github', 'gongfeng', 'tapd']
    .map((source) => recentLogs.find((l) => l.source === source))
    .filter((l): l is ScheduleSyncLogEntry => !!l);
  const scopedFails = recentBySource.filter((l) => l.status === 'failed');
  const badge = $('#syncBadge');
  if (badge) {
    if (syncing) {
      badge.className = 'sync-badge live';
      badge.textContent = lfT('同步中', 'Syncing');
    } else if (scopedFails.length) {
      badge.className = 'sync-badge failed';
      badge.textContent = lfT('同步失败', 'Sync failed');
    } else if (scopedLogs.some((l) => l.status === 'success')) {
      badge.className = 'sync-badge success';
      badge.textContent = lfT('已同步', 'Synced');
    } else {
      badge.className = 'sync-badge live';
      badge.textContent = lfT('未配置', 'Not configured');
    }
  }
  const more = $('#issueHeadingMore');
  if (more) {
    const failed = !syncing && scopedFails.length > 0;
    more.classList.toggle('has-alert', failed);
    more.title = failed ? lfT('外部同步失败', 'External sync failed') : '';
  }
  const latestBySource = ['github', 'gongfeng', 'tapd']
    .map((source) => scopedLogs.find((l) => l.source === source))
    .filter((l): l is ScheduleSyncLogEntry => !!l);
  const diag = [
    ...new Set(
      scopedFails
        .flatMap((l) => String(l.message || '').split(/[；;]/))
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ];
  const diagText = diag.join('；');
  const summaryEl = $('#syncPanelSummary');
  if (summaryEl) {
    summaryEl.innerHTML = `<span class="sync-stat"><b>${githubCount}</b>GitHub</span>${gfCount ? `<span class="sync-stat"><b>${gfCount}</b>工蜂</span>` : ''}${tapdCount ? `<span class="sync-stat"><b>${tapdCount}</b>TAPD</span>` : ''}<span class="sync-stat">最近：${lastSync}</span>${latestBySource.map((l) => `<span class="sync-stat ${l.status === 'failed' ? 'danger' : 'success'}"><b>${l.status === 'failed' ? '!' : '✓'}</b>${l.source === 'github' ? 'GitHub' : l.source === 'gongfeng' ? '工蜂' : 'TAPD'} ${l.status === 'failed' ? '异常' : '正常'}</span>`).join('')}${diagText ? `<span class="sync-stat danger sync-error-detail" title="${escapeHTML(diagText)}"><b>诊断</b>${escapeHTML(diagText)}</span>` : ''}`;
  }
  const project = currentProject();
  const canManageProject = !state.authRequired || isPlatformAdmin() || (!!project && Number(project.ownerId) > 0 && Number(project.ownerId) === Number(state.currentUser?.id));
  const canSyncProject = !state.authRequired || issueProjectWritable(state.projectFilter);
  const manageHint = canManageProject ? '' : lfT('只有项目 Owner 或平台管理员可以修改本项目同步配置', "Only the project owner or a platform administrator can change this project's sync settings");
  const syncHint = canSyncProject ? '' : lfT('只有项目成员或平台管理员可以同步当前项目', 'Only project members or platform administrators can sync this project');
  const githubButton = document.querySelector<HTMLButtonElement>('#importGitHubIssues');
  if (githubButton) {
    githubButton.disabled = !!syncing || !canSyncProject;
    githubButton.title = syncHint;
  }
  for (const id of ['#syncAutoEnabledInline', '#syncAutoEnabled', '#syncTAPDWorkspace', '#syncTAPDIteration', '#saveSyncConfig']) {
    const el = $<HTMLInputElement | HTMLButtonElement>(id);
    if (el) {
      el.disabled = !canManageProject;
      el.title = manageHint;
    }
  }
  const repos = (state.data.repositories || []).filter((r) => r.projectId === state.projectFilter && r.provider === 'github');
  const repoHost = $('#syncGongfengRepos');
  if (repoHost) {
    repoHost.innerHTML = repos.length
      ? `<div class="sync-repo-head">当前项目 GitHub 仓库（${escapeHTML(project?.name || state.projectFilter || '—')}）</div>` +
        repos
          .map(
            (r) =>
              `<div class="sync-repo-item"><b>${escapeHTML(r.name)}</b><code>${escapeHTML(r.gongfengProjectId || '—')}</code>${project?.defaultRepositoryId === r.id ? '<em>默认</em>' : ''}</div>`
          )
          .join('')
      : `<div class="sync-empty">当前项目还没有绑定 GitHub 仓库，去「项目配置」添加。</div>`;
  }
  const configPanel = $('#syncPanelConfig');
  const editing = configPanel && configPanel.contains(document.activeElement);
  if (!editing) {
    const tapdWs = $<HTMLInputElement>('#syncTAPDWorkspace');
    if (tapdWs) tapdWs.value = project?.tapdWorkspaceId || '';
    const tapdIt = $<HTMLInputElement>('#syncTAPDIteration');
    if (tapdIt) tapdIt.value = project?.tapdIterationId || '';
    const autoEn = $<HTMLInputElement>('#syncAutoEnabled');
    if (autoEn) autoEn.checked = !!project?.autoSyncEnabled;
  }
  const inlineAuto = $<HTMLInputElement>('#syncAutoEnabledInline');
  if (inlineAuto) inlineAuto.checked = !!project?.autoSyncEnabled;
  const repoNameOf = (id?: string): string => {
    const r = (state.data.repositories || []).find((x) => x.id === id);
    return r ? r.name || '' : '';
  };
  const pushSelect = $<HTMLSelectElement>('#syncPushIssue');
  if (pushSelect) {
    pushSelect.innerHTML =
      projectIssues
        .filter((i) => !i.externalRef || i.source === 'local')
        .map((i) => {
          const rn = repoNameOf(i.repositoryId || (i.repositoryIds || [])[0]);
          return `<option value="${i.id}">${rn ? escapeHTML(rn) + ' · ' : ''}${escapeHTML((i.title || '').slice(0, 40))}</option>`;
        })
        .join('') || '<option value="">当前项目暂无可推送项</option>';
  }
  const syncNowBtn = $<HTMLButtonElement>('#syncNowBtn');
  if (syncNowBtn) {
    if (syncing) {
      syncNowBtn.textContent = '⟳ 同步中…';
      syncNowBtn.disabled = true;
    } else {
      syncNowBtn.textContent = lfT('⟳ 立即同步', '⟳ Sync now');
      syncNowBtn.disabled = !canSyncProject;
    }
    syncNowBtn.title = syncHint;
  }
  const logList = $('#syncLogList');
  if (logList) {
    logList.innerHTML = scopedLogs.length
      ? scopedLogs
          .slice(0, 20)
          .map(
            (l) =>
              `<div class="sync-log-item"><span class="sync-log-direction ${l.direction || ''}">${l.direction === 'pull' ? '拉取' : '推送'}</span><span class="sync-log-source">${l.source || ''}</span><span class="sync-log-message">${escapeHTML(l.message || l.action)}</span><span class="sync-log-status ${l.status || ''}">${l.status === 'success' ? '成功' : '失败'}</span><span class="sync-log-time">${new Date(l.startedAt || 0).toLocaleTimeString()}</span></div>`
          )
          .join('')
      : '<div class="sync-empty">暂无同步记录</div>';
  }
  renderScheduleJobs();
}

function scheduleJobRunning(job?: ScheduleJobRecord | null): boolean {
  return job?.lastStatus === 'running';
}

const SCHEDULE_OPEN_AFTER_RUN_KEY = 'agentflow.scheduleOpenAfterRun';
function readScheduleOpenAfterRun(): boolean {
  try {
    return localStorage.getItem(SCHEDULE_OPEN_AFTER_RUN_KEY) === '1';
  } catch {
    return false;
  }
}
function writeScheduleOpenAfterRun(on: boolean): void {
  try {
    localStorage.setItem(SCHEDULE_OPEN_AFTER_RUN_KEY, on ? '1' : '0');
  } catch {}
}

function scheduleLatestExecutionAction(job?: ScheduleJobRecord | null): ScheduleExecutionAction | null {
  if (!job?.skipDispatch) return null;
  const running = scheduleJobRunning(job);
  const sessionId = String(job.lastSessionId || '').trim();
  if (running && sessionId) {
    return { kind: 'session', sessionId, projectId: job.projectId, label: '查看实时执行 ↗', tone: 'info' };
  }
  if (sessionId && !job.lastSessionGone) {
    const failed = job.lastStatus === 'failed';
    return { kind: 'session', sessionId, projectId: job.projectId, label: failed ? '查看失败会话 ↗' : '查看最近执行 ↗', tone: failed ? 'error' : 'success' };
  }
  if (knownTime(job.lastRunAt) || running) {
    return {
      kind: 'executions',
      jobId: job.id,
      label: running ? '查看执行记录' : job.lastSessionGone ? '执行记录（会话已清理）' : '查看执行记录',
      tone: 'neutral',
    };
  }
  return null;
}

function openScheduleLatestExecution(job: ScheduleJobRecord): void {
  const action = scheduleLatestExecutionAction(job);
  if (!action) return;
  if ($('#scheduleModal')?.classList.contains('open')) closeScheduleJobModal();
  if (action.kind === 'session' && action.sessionId) {
    if (typeof openChatSessionInWorkbench === 'function') {
      openChatSessionInWorkbench(action.sessionId, action.projectId);
      return;
    }
    if (typeof scheduleExecConversationURL === 'function') {
      window.open(scheduleExecConversationURL({ projectId: action.projectId, sessionId: action.sessionId }), '_blank', 'noopener');
      return;
    }
  }
  if (typeof openScheduleExecutions === 'function') openScheduleExecutions(action.jobId || job.id);
}

function renderScheduleLatestExecBar(job: Partial<ScheduleJobRecord> | null | undefined): void {
  const host = $('#scheduleLatestExecBar');
  if (!host) return;
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  const el = f?.elements as unknown as ScheduleFormElementsMap | undefined;
  const isAssistant = el?.jobKind?.value === 'assistant';
  if (!isAssistant) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  host.hidden = false;
  const canRun = state.data.schedulerEnabled !== false;
  if (!job?.id) {
    host.innerHTML = `<div class="schedule-latest-exec-head"><div class="schedule-latest-exec-meta"><b>最近一次执行</b><span class="hui-badge" data-size="sm" data-tone="neutral"><span class="hui-badge-label">尚未执行</span></span><span>仅保存不会马上执行，首次按所选周期计时；要马上试跑请点底部「保存并立即执行」</span></div></div>`;
    return;
  }
  const jobRec = job as ScheduleJobRecord;
  const running = scheduleJobRunning(jobRec);
  const badge =
    typeof scheduleExecBadgeHTML === 'function'
      ? jobRec.lastStatus
        ? scheduleExecBadgeHTML({ status: jobRec.lastStatus })
        : '<span class="hui-badge" data-size="sm" data-tone="neutral"><span class="hui-badge-label">尚未运行</span></span>'
      : `<span class="hui-badge" data-size="sm" data-tone="neutral"><span class="hui-badge-label">${escapeHTML(jobRec.lastStatus || '尚未运行')}</span></span>`;
  const lastRunAt = knownTime(jobRec.lastRunAt);
  const when = lastRunAt ? lastRunAt.toLocaleString() : '';
  const summary = running
    ? lfT('正在服务端执行，会话就绪后可直接点击跳转实时观看。', 'Running on the server. Once the conversation is ready, click to watch it live.')
    : jobRec.lastError || jobRec.lastAssistantMessage || '';
  const action = scheduleLatestExecutionAction(jobRec);
  const jumpBtn = action
    ? `<button type="button" class="button ghost small schedule-latest-btn" data-tone="${escapeHTML(action.tone)}" data-modal-jump-latest="${escapeHTML(jobRec.id)}">${escapeHTML(action.label)}</button>`
    : '';
  const runBtn = `<button type="button" class="button ghost small" data-modal-run-schedule="${escapeHTML(jobRec.id)}" ${running || !canRun ? 'disabled' : ''}>${running ? '运行中…' : '立即执行一次'}</button>`;
  host.innerHTML = `<div class="schedule-latest-exec-head"><div class="schedule-latest-exec-meta"><b>最近一次执行</b>${badge}${when ? `<span>${escapeHTML(when)}</span>` : ''}${scheduleNextRunHTML(jobRec)}</div><div class="schedule-latest-exec-actions">${runBtn}${jumpBtn}</div></div>${summary ? `<p class="schedule-latest-exec-summary${jobRec.lastStatus === 'failed' ? ' is-error' : ''}"${running ? '' : jobRec.lastError ? ' data-i18n-data' : ' data-i18n-skip'}>${escapeHTML(String(summary).slice(0, 220))}</p>` : ''}`;
  window.AgentFlowHarnessIcons?.hydrate?.(host);
  const runEl = host.querySelector<HTMLElement>('[data-modal-run-schedule]');
  if (runEl) {
    runEl.onclick = () => {
      const openNow = !!el?.openAfterRun?.checked;
      writeScheduleOpenAfterRun(openNow);
      void runScheduleJob(jobRec.id, { openAfterRun: openNow, stayInModal: !openNow });
    };
  }
  const jumpEl = host.querySelector<HTMLElement>('[data-modal-jump-latest]');
  if (jumpEl) {
    jumpEl.onclick = () => {
      const latest = (state.data.scheduleJobs || []).find((item) => item.id === jobRec.id) || jobRec;
      openScheduleLatestExecution(latest);
    };
  }
}

function scheduleJobStatusText(job?: ScheduleJobRecord | null): string {
  if (scheduleJobRunning(job)) return '正在运行… 关闭页面不会中断';
  if (job?.lastStatus === 'waiting') return `待对齐基线：${job.lastError || ''}`;
  if (job?.lastStatus === 'failed') return `失败：${job.lastError || ''}`;
  return '';
}
// A task name is pure user data: data-i18n-skip never translates it, so a name
// that happens to equal product copy ("执行记录") keeps showing as typed.
function scheduleUserTextHTML(text?: string): string {
  return `<span data-i18n-skip>${escapeHTML(text)}</span>`;
}
// Errors come from the server and are product copy: data-i18n-data lets i18n.js
// swap a whole-string dictionary hit but never rewrites fragments of it.
function scheduleErrorTextHTML(text: string): string {
  return `<span data-i18n-data>${escapeHTML(text)}</span>`;
}
function scheduleJobStatusHTML(job?: ScheduleJobRecord | null): string {
  if (scheduleJobRunning(job)) return escapeHTML(scheduleJobStatusText(job));
  if (job?.lastStatus === 'waiting') return `${lfT('待对齐基线：', 'Waiting for baseline alignment: ')}${scheduleErrorTextHTML(job.lastError || '')}`;
  if (job?.lastStatus === 'failed') return `${lfT('失败：', 'Failed: ')}${scheduleErrorTextHTML(job.lastError || '')}`;
  return '';
}
function scheduleJobsInView(jobs: ScheduleJobRecord[] | null | undefined, projectId?: string): ScheduleJobRecord[] {
  return (jobs || []).filter((j) => !projectId || j.projectId === projectId);
}
function scheduleRunningCount(jobs: ScheduleJobRecord[] | null | undefined, projectId?: string): number {
  return scheduleJobsInView(jobs, projectId).filter(scheduleJobRunning).length;
}
function scheduleIntervalLabel(sec: number | string): string {
  const n = Number(sec) || 0;
  if (n >= 86400 && n % 86400 === 0) return n === 86400 ? lfT('每天', 'Daily') : lfT(`每 ${n / 86400} 天`, `Every ${n / 86400} days`);
  if (n >= 3600 && n % 3600 === 0) return n === 3600 ? lfT('每小时', 'Hourly') : lfT(`每 ${n / 3600} 小时`, `Every ${n / 3600} hours`);
  if (n >= 60 && n % 60 === 0) return lfT(`每 ${n / 60} 分钟`, n === 60 ? 'Every minute' : `Every ${n / 60} minutes`);
  return n ? lfT(`每 ${n} 秒`, n === 1 ? 'Every second' : `Every ${n} seconds`) : '';
}
function scheduleJobKind(job?: ScheduleJobRecord | null): 'assistant' | 'dispatch' {
  return job?.skipDispatch ? 'assistant' : 'dispatch';
}
function scheduleJobTimingLabel(job?: Partial<ScheduleJobRecord> | Record<string, unknown> | null): string {
  const rec = job as Partial<ScheduleJobRecord> | null | undefined;
  if (rec?.cron) return rec.cron;
  return scheduleIntervalLabel(rec?.intervalSec || 3600);
}
// nextRunAt is computed by the server (cron runs in Asia/Shanghai). A saved job
// waits one period before its first run, so show when that is, in the
// viewer's time zone with a readable UTC offset.
function scheduleTimeZoneLabel(date: Date): string {
  const mins = -date.getTimezoneOffset();
  if (mins === 0) return 'UTC';
  const sign = mins > 0 ? '+' : '-';
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m ? `UTC${sign}${h}:${String(m).padStart(2, '0')}` : `UTC${sign}${h}`;
}
function scheduleNextRunHTML(job?: ScheduleJobRecord | null, now = new Date()): string {
  if (!job?.enabled || scheduleJobRunning(job)) return '';
  const at = knownTime(job.nextRunAt);
  if (!at) return '';
  const p = (n: number): string => String(n).padStart(2, '0');
  const tz = scheduleTimeZoneLabel(at);
  const datePart = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`;
  const hm = `${p(at.getHours())}:${p(at.getMinutes())}`;
  const full = `${datePart} ${hm}:${p(at.getSeconds())} (${tz})`;
  let when: string;
  if (at <= now) {
    when = lfT('即将执行', 'Due now');
  } else {
    const sameDay = (a: Date, b: Date): boolean =>
      a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const day = sameDay(at, now)
      ? lfT('今天', 'Today')
      : sameDay(at, tomorrow)
        ? lfT('明天', 'Tomorrow')
        : at.getFullYear() === now.getFullYear()
          ? `${p(at.getMonth() + 1)}-${p(at.getDate())}`
          : datePart;
    when = `${day} ${hm} (${tz})`;
  }
  return `<span class="schedule-next-run" data-i18n-skip title="${escapeHTML(full)}">${escapeHTML(lfT('下次执行：', 'Next run: ') + when)}</span>`;
}
function scheduleNextRunSuffix(job?: ScheduleJobRecord | null): string {
  const next = scheduleNextRunHTML(job);
  return next ? ` · ${next}` : '';
}
function scheduleSourceLabel(job?: ScheduleJobRecord | null): string {
  const source = String(job?.source || '').toLowerCase();
  if (source === 'github') return '只同步 GitHub';
  if (source === 'gongfeng') return '只同步工蜂';
  if (source === 'tapd') return '只同步 TAPD';
  return '所有已配置来源';
}
function scheduleIssueStatusValues(job?: Partial<ScheduleJobRecord> | null): string[] {
  const raw = (Array.isArray(job?.issueStatuses) ? job.issueStatuses : []).map((v) => String(v || '').trim()).filter(Boolean);
  if (raw.length) return raw;
  if (job?.id && !job.skipDispatch) return ['backlog', 'todo', 'in_progress', 'in_review', 'blocked'];
  return ['backlog', 'todo'];
}
function scheduleModelAPI() {
  return window.AgentFlowAssistantModels;
}
function scheduleReferenceIdentity(ref: Partial<ScheduleAssistantReference> | null | undefined): { type: string; id: string } {
  const type = String(ref?.type || '').trim();
  const id = String(ref?.id || '').trim();
  return { type, id };
}
function scheduleReferenceIdentities(refs: ScheduleAssistantReference[] | null | undefined): Array<{ type: string; id: string }> {
  const seen = new Set<string>();
  const out: Array<{ type: string; id: string }> = [];
  for (const ref of Array.isArray(refs) ? refs : []) {
    const identity = scheduleReferenceIdentity(ref);
    const key = `${identity.type}:${identity.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(identity);
  }
  return out;
}
function scheduleMissingReferences(job: { references?: ScheduleAssistantReference[] } | null | undefined): ScheduleAssistantReference[] {
  return (Array.isArray(job?.references) ? job.references : []).filter((ref) => ref && ref.missing);
}
function scheduleReferenceTypeLabel(type?: string): string {
  const map: Record<string, string> = {
    agent: lfT('角色', 'Role'),
    skill: lfT('技能', 'Skill'),
    sop: 'LOOP',
    issue: lfT('需求', 'Requirement'),
    run: lfT('运行', 'Run'),
    repository: lfT('仓库', 'Repository'),
  };
  return (type ? map[type] : '') || type || lfT('资产', 'Asset');
}
function scheduleReferenceDisplayName(ref: ScheduleAssistantReference | null | undefined): string {
  const label = scheduleReferenceTypeLabel(ref?.type);
  const name = String(ref?.name || '').trim();
  const id = String(ref?.id || '').trim();
  return name && name !== id ? `${label}「${name}」(${id})` : `${label} ${id || name}`;
}
function scheduleMissingReferencesBadgeHTML(job?: ScheduleJobRecord | null): string {
  const missing = scheduleMissingReferences(job);
  if (!missing.length) return '';
  const detail = missing.map(scheduleReferenceDisplayName).join(lfT('、', ', '));
  const title = lfT(`引用资产已删除或不可用：${detail}`, `Missing or unavailable references: ${detail}`);
  const text = lfT(`引用失效 (${missing.length})`, `Missing refs (${missing.length})`);
  return `<span class="hui-badge schedule-ref-warning-badge" data-tone="warn" data-size="sm" data-i18n-data title="${escapeHTML(title)}">${escapeHTML(text)}</span>`;
}
function renderScheduleReferenceWarning(): void {
  const host = $('#scheduleReferenceWarning');
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  if (!host || !f) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  if (el.jobKind?.value !== 'assistant') {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  const missing = scheduleMissingReferences({ references: scheduleAssistantReferences });
  if (!missing.length) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  const isShared = !!el.sharedTaskId?.value;
  const items = missing.map(scheduleReferenceDisplayName).join(lfT('、', ', '));
  const title = isShared
    ? lfT('订阅版本的共享引用已失效', 'Shared references in this subscription are unavailable')
    : lfT('部分引用资产已失效', 'Some referenced assets are unavailable');
  const desc = isShared
    ? lfT(
        `以下共享资产已被删除或取消共享：${items}。请由来源项目恢复共享或发布新版本后再执行。`,
        `The following shared assets were deleted or unshared: ${items}. Ask the source project to restore sharing or publish a new version.`
      )
    : lfT(
        `以下引用资产已删除或不可用：${items}。其余有效引用不受影响；保存前请移除或重新选择失效引用。`,
        `The following referenced assets are missing or unavailable: ${items}. Other valid references remain intact; remove or replace invalid references before saving.`
      );
  const action = isShared
    ? ''
    : `<button type="button" class="button ghost small" data-remove-missing-schedule-refs>${lfT('移除已失效引用', 'Remove invalid references')}</button>`;
  host.hidden = false;
  host.innerHTML = `<div><b>${escapeHTML(title)}</b><span data-i18n-data>${escapeHTML(desc)}</span></div>${action}`;
  const btn = host.querySelector<HTMLElement>('[data-remove-missing-schedule-refs]');
  if (btn) {
    btn.onclick = () => {
      scheduleAssistantReferences = scheduleAssistantReferences.filter((ref) => !ref?.missing);
      syncSchedulePromptEditor();
      renderScheduleReferenceWarning();
    };
  }
}
function syncSchedulePromptEditor(): void {
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  const host = $('#schedulePromptEditor');
  const el = f?.elements as unknown as ScheduleFormElementsMap | undefined;
  if (!f || !host || el?.jobKind?.value !== 'assistant') {
    renderScheduleReferenceWarning();
    return;
  }
  renderScheduleReferenceWarning();
  const mount = window.LoopForgePromptEditor?.mount;
  if (!mount) {
    if (!document.getElementById('schedulePromptEditorModule')) {
      const script = document.createElement('script');
      script.id = 'schedulePromptEditorModule';
      script.type = 'module';
      script.src = '/chatbot/prompt-editor.js';
      script.onerror = () => {
        script.remove();
        if ($('#scheduleModal')?.classList.contains('open')) {
          toast('项目资产输入组件加载失败，提示词仍可编辑；请重新打开任务重试', 'err');
        }
      };
      document.head.append(script);
    }
    return;
  }
  const version = scheduleModalVersion;
  const projectId = state.projectFilter;
  const sharedTaskId = el.sharedTaskId?.value || '';
  const value = {
    scope: version,
    projectId,
    text: sharedTaskId ? scheduleSharedPrompt : el.assistantPrompt?.value || '',
    references: structuredClone(scheduleAssistantReferences),
    readOnly: !!sharedTaskId,
  };
  if (schedulePromptEditor) schedulePromptEditor.setValue(value);
  else {
    schedulePromptEditor = mount(host, {
      value,
      onChange: (draft) => {
        if (version !== scheduleModalVersion || projectId !== state.projectFilter || el.jobKind?.value !== 'assistant') return;
        scheduleAssistantReferences = structuredClone(draft.references || []);
        if (!el.sharedTaskId?.value && el.assistantPrompt) el.assistantPrompt.value = draft.text;
        renderScheduleReferenceWarning();
      },
      onError: (message) => toast(message, 'err'),
    });
  }
  const promptEl = f.querySelector<HTMLElement>('[data-schedule-prompt]');
  if (promptEl) promptEl.hidden = true;
  const refEditor = f.querySelector<HTMLElement>('[data-schedule-reference-editor]');
  if (refEditor) refEditor.hidden = false;
  if (el.assistantPrompt) el.assistantPrompt.required = false;
}
window.addEventListener('loopforge-prompt-editor-ready', () => {
  if ($('#scheduleModal')?.classList.contains('open')) syncSchedulePromptEditor();
});
function clarifyModelPickerHTML(disabled?: boolean): string {
  return `<div class="feature-model-picker clarify-model-picker" data-clarify-model ${disabled ? 'data-picker-readonly' : ''}>${scheduleModelAPI()?.featurePickerHTML?.() || ''}</div>`;
}
let clarifyModelChoice: { issueId: string; model: string } | undefined;
function bindClarifyModelPicker(host: HTMLElement, issue: IssueRecord) {
  const models = scheduleModelAPI();
  return models?.bindFeaturePicker?.(host, {
    model: clarifyModelChoice?.issueId === issue.id ? clarifyModelChoice.model : '',
    legacyModel: localStorage.getItem('agentflow.clarifyModel') || undefined,
    readOnly: host.hasAttribute('data-picker-readonly'),
    onChange: (model: string) => {
      clarifyModelChoice = { issueId: issue.id, model };
    },
    loadCatalog: () => models.fetchCatalog?.(`/api/issues/${encodeURIComponent(issue.id)}/clarify-models`),
  });
}
// The AI 定时任务 model picker: a CLI select narrows the model list to that
// CLI, like the chat composer's CLI switch. The menu is fixed-positioned so the
// modal's scroll area cannot clip it, and opens toward the side with room.
let scheduleCatalog: AssistantModelCatalog | null = null;
function scheduleModelCatalog(): AssistantModelCatalog {
  return scheduleCatalog || { default: '', models: [] };
}
function scheduleEngineModels(engine: string): AssistantModelItem[] {
  return (scheduleModelCatalog().models || []).filter((m) => (m.engine || 'codebuddy') === engine);
}
function scheduleDefaultModel(engine: string): string {
  const models = scheduleEngineModels(engine);
  const prefs = scheduleModelCatalog().preferences;
  const saved = prefs?.executor === engine && models.find((item) => item.id === prefs.model || item.id === engine + ':' + prefs.model);
  const preferred = engine === 'codebuddy' && models.find((item) => item.id === scheduleModelCatalog().default);
  return (saved ? saved.id : '') || (preferred ? preferred.id : '') || models[0]?.id || '';
}
function scheduleModelEngine(id: string): string {
  return scheduleModelAPI()?.engineOf?.(id, scheduleModelCatalog()) || 'codebuddy';
}
function paintScheduleEngines(selected: string): void {
  const select = $<HTMLSelectElement>('#scheduleEngine');
  if (!select) return;
  const current = scheduleModelEngine(selected);
  const engines = scheduleModelCatalog().engines || [];
  const list = engines.filter((engine) => engine.configured);
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  const formId = (f?.elements as unknown as ScheduleFormElementsMap | undefined)?.id?.value;
  if (!list.some((e) => e.id === current) && formId) {
    list.push(engines.find((e) => e.id === current) || { id: current, name: current, models: [] });
  }
  select.replaceChildren(
    ...list.map((e) => {
      const hasModel = e.id === 'codebuddy' || scheduleEngineModels(e.id).length > 0;
      const eName = e.name || e.id;
      const label = !e.configured
        ? lfT(`${eName}（缺少凭据）`, `${eName} (credentials missing)`)
        : hasModel
          ? eName
          : lfT(`${eName}（暂无可选模型）`, `${eName} (no models available)`);
      const option = new Option(label, e.id);
      option.setAttribute('data-i18n-skip', '');
      option.disabled = !e.configured || !hasModel;
      return option;
    })
  );
  if (!list.length) select.add(new Option('暂无可用执行器', ''));
  select.value = list.some((item) => item.id === current) ? current : list[0]?.id || '';
  select.disabled = ![...select.options].some((option) => option.value && !option.disabled);
}
function closeScheduleModelMenu(): void {
  const host = $('#scheduleModelPicker');
  if (!host) return;
  const menu = host.querySelector<HTMLElement>('.ai-model-menu');
  if (menu) menu.hidden = true;
  host.querySelector('[data-model-toggle]')?.setAttribute('aria-expanded', 'false');
}
// Call with the menu shown: a short list must sit against its toggle, so the
// placement uses the rendered height, not the maximum.
function placeScheduleModelMenu(toggle: Element, menu: HTMLElement): void {
  const rect = toggle.getBoundingClientRect();
  const width = Math.min(Math.max(rect.width, 320), window.innerWidth - 24);
  menu.style.width = width + 'px';
  menu.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) + 'px';
  menu.style.maxHeight = 'none';
  const need = Math.min(320, menu.scrollHeight, window.innerHeight - 24);
  const below = window.innerHeight - rect.bottom - 12;
  const above = rect.top - 12;
  const down = below >= need || below >= above;
  const room = Math.min(need, down ? below : above);
  menu.style.maxHeight = room + 'px';
  menu.style.top = (down ? rect.bottom + 6 : Math.max(12, rect.top - room - 6)) + 'px';
}
function bindScheduleModelPicker(): void {
  const host = $('#scheduleModelPicker');
  if (!host || host.dataset.bound) return;
  const toggle = host.querySelector<HTMLButtonElement>('[data-model-toggle]');
  const menu = host.querySelector<HTMLElement>('.ai-model-menu');
  if (!toggle || !menu) return;
  host.dataset.bound = '1';
  const form = $<ScheduleJobFormDom>('#scheduleJobForm');
  const el = form?.elements as unknown as ScheduleFormElementsMap | undefined;
  toggle.onclick = (e) => {
    e.stopPropagation();
    const apiMod = scheduleModelAPI();
    if (!apiMod) return;
    const open = menu.hidden;
    closeScheduleModelMenu();
    if (!open) return;
    const selected = el?.assistantModel?.value || apiMod.DEFAULT;
    apiMod.renderOptions?.(menu, scheduleEngineModels(scheduleModelEngine(selected)), selected, (id: string) => {
      paintScheduleModel(id);
      closeScheduleModelMenu();
    });
    menu.hidden = false;
    placeScheduleModelMenu(toggle, menu);
    toggle.setAttribute('aria-expanded', 'true');
  };
  const engine = $<HTMLSelectElement>('#scheduleEngine');
  if (engine) {
    engine.onchange = () => {
      const apiMod = scheduleModelAPI();
      const next =
        scheduleDefaultModel(engine.value) ||
        (engine.value === 'codebuddy' ? scheduleModelCatalog().default || apiMod?.DEFAULT : '');
      if (next) paintScheduleModel(next);
    };
  }
  document.addEventListener('click', (e) => {
    if (!host.contains(e.target as Node | null)) closeScheduleModelMenu();
  });
  // Esc closes only the open menu. Capture runs before the page-level Esc
  // handler that would otherwise close the whole editor and drop the draft.
  // A confirm dialog or the command palette above the editor keeps its Esc:
  // the confirm binds its capture handler lazily, so it may run after this one.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || menu.hidden || e.defaultPrevented) return;
      if ($('#confirmModal')?.classList.contains('open') || $('#commandPalette')?.hidden === false) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeScheduleModelMenu();
      toggle.focus({ preventScroll: true });
    },
    true
  );
  // A fixed menu would drift from its toggle; close it when anything else scrolls.
  document.addEventListener(
    'scroll',
    (e) => {
      if (!menu.contains(e.target as Node | null)) closeScheduleModelMenu();
    },
    true
  );
  window.addEventListener('resize', closeScheduleModelMenu);
}
async function loadScheduleModels(): Promise<void> {
  const picker = scheduleModelAPI();
  if (!picker) return;
  const version = scheduleModalVersion;
  const projectId = state.projectFilter;
  const projectQuery = projectId ? `&projectId=${encodeURIComponent(projectId)}` : '';
  let catalog: AssistantModelCatalog;
  try {
    catalog = (await api('/api/assistant/models?schedule=1' + projectQuery, { silent: true })) as unknown as AssistantModelCatalog;
  } catch {
    catalog = { default: '', models: [] };
  }
  if (version !== scheduleModalVersion || projectId !== state.projectFilter) return;
  scheduleCatalog = catalog;
  const form = $<ScheduleJobFormDom>('#scheduleJobForm');
  const el = form?.elements as unknown as ScheduleFormElementsMap | undefined;
  const selected = el?.assistantModel?.value || '';
  const configured = (catalog?.engines || []).filter((engine) => engine.configured);
  const preferred = configured.find((engine) => engine.id === catalog.preferences?.executor);
  const fallback =
    !el?.id?.value && !picker.concreteModelId?.(selected)
      ? (preferred && scheduleDefaultModel(preferred.id)) || configured.map((engine) => scheduleDefaultModel(engine.id)).find(Boolean) || ''
      : '';
  paintScheduleModel(fallback || selected || picker.DEFAULT);
}
function paintScheduleModel(selected: string): void {
  const apiMod = scheduleModelAPI();
  const host = $('#scheduleModelPicker');
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  if (!apiMod || !host || !f) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  const catalog = scheduleModelCatalog();
  const keep = selected || el.assistantModel?.value || catalog.default || apiMod.DEFAULT;
  if (el.assistantModel) el.assistantModel.value = keep;
  const toggle = host.querySelector<HTMLButtonElement>('[data-model-toggle]');
  if (!toggle) return;
  const item = catalog.models?.find((model) => model.id === keep);
  if (item) apiMod.paintItem?.(toggle, item);
  else apiMod.paint?.(toggle, keep);
  const engine = scheduleModelEngine(keep);
  toggle.disabled = !catalog.engines?.some((entry) => entry.id === engine && entry.configured) || !scheduleEngineModels(engine).length;
  if (toggle.disabled) closeScheduleModelMenu();
  paintScheduleEngines(keep);
}
function syncScheduleJobTiming(): void {
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  if (!f) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  const cron = el.scheduleMode?.value === 'cron';
  if (el.intervalSec) el.intervalSec.hidden = cron;
  if (el.cron) el.cron.hidden = !cron;
  f.querySelectorAll<HTMLElement>('[data-schedule-tab]').forEach((b) => {
    const on = b.dataset.scheduleTab === (cron ? 'cron' : 'interval');
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const hint = f.querySelector('[data-schedule-hint]');
  if (hint) {
    hint.textContent = cron
      ? lfT('输入 5 段（分、时、日、月、周），例如 0 9 * * 1-5 表示工作日 9:00。', 'Enter five fields (minute, hour, day, month, weekday). For example, 0 9 * * 1-5 means 9:00 on weekdays.')
      : lfT('按所选间隔循环执行，首次启用后等待一个完整间隔。', 'Runs on this interval, starting one full interval after activation.');
  }
  refreshScheduleTimingPreview();
}
let scheduleTimingTimer = 0;
let scheduleTimingRequest: AbortController | undefined;
function finishScheduleTimingPreview(host: Element, times: Array<string | number>, zone?: string): void {
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23', timeZone: zone };
  const formatter = new Intl.DateTimeFormat(document.documentElement.lang || undefined, options);
  const dated = times.map((at) => formatter.format(new Date(at)));
  host.textContent = dated.length
    ? lfT(
        `预计执行时间（${zone || scheduleTimeZoneLabel(new Date(times[0]))}）`,
        `Estimated runs (${zone || scheduleTimeZoneLabel(new Date(times[0]))})`
      ) + ` · ${dated.join(' · ')}`
    : lfT('一年内没有符合此表达式的执行时间。', 'This expression has no matching time within the next year.');
}
function scheduleCronMeaning(expression: string): string {
  const [minute, hour, day, month, weekday] = expression.split(/\s+/);
  if ([hour, day, month, weekday].every((v) => v === '*') && /^\d+$/.test(minute)) {
    return lfT(`每小时第 ${Number(minute)} 分钟执行。`, `Runs at minute ${Number(minute)} of every hour.`);
  }
  if (day === '*' && month === '*' && ['*', '1-5'].includes(weekday) && [minute, hour].every((v) => /^\d+$/.test(v))) {
    const time = `${String(Number(hour)).padStart(2, '0')}:${String(Number(minute)).padStart(2, '0')}`;
    return weekday === '*' ? lfT(`每天 ${time} 执行。`, `Runs daily at ${time}.`) : lfT(`周一至周五 ${time} 执行。`, `Runs Monday to Friday at ${time}.`);
  }
  const bothRestricted = !day.startsWith('*') && !weekday.startsWith('*');
  return (
    lfT(`分钟 ${minute} · 小时 ${hour} · 日期 ${day} · 月份 ${month} · 星期 ${weekday}。`, `Minute ${minute} · Hour ${hour} · Day ${day} · Month ${month} · Weekday ${weekday}.`) +
    (bothRestricted ? lfT('日期和星期满足任一即可。', ' Either the day or the weekday can match.') : '')
  );
}
function refreshScheduleTimingPreview(): void {
  clearTimeout(scheduleTimingTimer);
  scheduleTimingRequest?.abort();
  const form = $<ScheduleJobFormDom>('#scheduleJobForm');
  const host = form?.querySelector('#scheduleTimingPreview');
  const meaning = form?.querySelector('#scheduleCronMeaning');
  if (!form || !host || !meaning) return;
  const el = form.elements as unknown as ScheduleFormElementsMap;
  host.textContent = '';
  meaning.textContent = '';
  if (el.scheduleMode?.value !== 'cron') {
    const seconds = Math.max(30, Number(el.intervalSec?.value) || 3600);
    const saved = (state.data.scheduleJobs || []).find((job) => job.id === el.id?.value);
    const now = Date.now();
    const next = knownTime(saved?.nextRunAt);
    const first =
      saved?.enabled && !saved.cron && Number(saved.intervalSec) === seconds && next && next.getTime() > now
        ? next.getTime()
        : now + seconds * 1000;
    finishScheduleTimingPreview(host, [first, first + seconds * 1000, first + 2 * seconds * 1000]);
    return;
  }
  const expression = (el.cron?.value || '').trim();
  if (!expression) return;
  const version = scheduleModalVersion;
  scheduleTimingTimer = setTimeout(async () => {
    const controller = new AbortController();
    scheduleTimingRequest = controller;
    try {
      const preview = (await api(`/api/schedule-jobs/cron-preview?cron=${encodeURIComponent(expression)}`, {
        silent: true,
        signal: controller.signal,
      } as ApiRequestOptions & { signal?: AbortSignal })) as { next?: string[]; timezone?: string } | null;
      if (controller.signal.aborted || version !== scheduleModalVersion || !Array.isArray(preview?.next)) return;
      meaning.textContent = scheduleCronMeaning(expression);
      finishScheduleTimingPreview(host, preview.next, preview.timezone);
    } catch (error) {
      if (controller.signal.aborted || version !== scheduleModalVersion) return;
      host.textContent = lfT(`无法预览：${(error as Error).message}`, 'Preview unavailable. Check the Cron expression and try again.');
    }
  }, 250);
}
function syncScheduleJobKind(): void {
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  if (!f) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  const kind = el.jobKind?.value === 'assistant' ? 'assistant' : 'dispatch';
  if (el.jobKind) el.jobKind.value = kind;
  f.querySelectorAll<HTMLElement>('[data-schedule-kind]').forEach((item) => {
    item.hidden = item.dataset.scheduleKind !== kind;
  });
  const refEditor = f.querySelector<HTMLElement>('[data-schedule-reference-editor]');
  if (refEditor) refEditor.hidden = true;
  if (el.workflowId) el.workflowId.required = kind === 'dispatch';
  if (el.maxDispatch) el.maxDispatch.disabled = kind === 'assistant';
  if (el.assistantPrompt) el.assistantPrompt.required = kind === 'assistant' && !el.sharedTaskId?.value;
  if (el.name) el.name.required = kind === 'assistant';
  const assistant = kind === 'assistant';
  if (el.timeoutMinutes) el.timeoutMinutes.disabled = !assistant;
  const modalTitle = $('#scheduleModalTitle');
  if (modalTitle) modalTitle.textContent = assistant ? 'AI 定时任务' : '触发配置';
  const modalHint = $('#scheduleModalHint');
  if (modalHint) {
    modalHint.textContent = assistant
      ? '按计划以保存人的身份和完全权限执行提示词，可调用 LOOP、平台工具、工作区及浏览器。'
      : lfT(
          '按计划扫描本项目选定状态、尚未跑过 LOOP 的需求，通过基线门禁后派发 LOOP。基线冲突会先由对齐 Agent 解决并合入，期间暂停派发。',
          'On schedule, scans this project for requirements in the selected statuses that have never run a LOOP. Dispatch starts after the baseline check passes. If the baseline conflicts, dispatch pauses while an alignment agent resolves and merges the conflict.'
        );
  }
  const head = $('#scheduleModal')?.querySelector<HTMLElement>('.schedule-head');
  if (head) head.hidden = assistant;
  const jobList = $('#scheduleJobList');
  if (jobList) jobList.hidden = assistant || !projectTriggerJob();
  const submit = f.querySelector('[type="submit"]');
  if (submit) submit.textContent = assistant ? '仅保存' : '保存触发配置';
  const saveRun = $<HTMLButtonElement>('#scheduleSaveAndRun');
  if (saveRun) {
    saveRun.hidden = !assistant;
    saveRun.disabled = state.data.schedulerEnabled === false;
  }
  const enabledField = el.enabled?.closest<HTMLElement>('label');
  if (enabledField) enabledField.hidden = assistant;
  if (assistant) paintScheduleModel(el.assistantModel?.value || '');
  const idVal = el.id?.value || '';
  const currentJob = idVal ? (state.data.scheduleJobs || []).find((j) => j.id === idVal) : null;
  renderScheduleLatestExecBar(currentJob || (idVal ? { id: idVal, skipDispatch: true } : null));
}
// The pinned conversation is chosen by the server on the first fixed run.
// Only jobs that open a conversation per execution choose how many to keep.
const SCHEDULE_SESSION_KEEP_CHOICES = ['10', '50', '100', '-1'];
function fillScheduleSessionMode(f: ScheduleJobFormDom, job: Partial<ScheduleJobRecord>): void {
  const el = f.elements as unknown as ScheduleFormElementsMap;
  const select = el.sessionMode;
  if (!select) return;
  select.value = job.sessionMode === 'fixed' ? 'fixed' : '';
  const keep = el.sessionKeep;
  if (keep) {
    const v = String(job.sessionKeep || 50);
    keep.value = SCHEDULE_SESSION_KEEP_CHOICES.includes(v) ? v : '50';
  }
  scheduleSessionModeHint(job);
  select.onchange = () => scheduleSessionModeHint(job);
}
function scheduleSessionModeHint(job: Partial<ScheduleJobRecord>): void {
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  const hint = $('#scheduleSessionHint');
  if (!f || !hint) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  const fixed = el.sessionMode?.value === 'fixed';
  const keepField = $('#scheduleSessionKeepField');
  if (keepField) keepField.hidden = fixed;
  const pinned = fixed && job.sessionMode === 'fixed' && job.fixedSessionId && job.projectId === state.projectFilter ? job.fixedSessionId : '';
  if (!fixed) {
    hint.textContent = '每次执行各开一个会话，可在执行记录里打开。';
    return;
  }
  hint.innerHTML = pinned
    ? `每次执行都接着同一个会话，带上之前的上下文。<a href="${escapeHTML(scheduleExecConversationURL({ projectId: job.projectId, sessionId: pinned }))}" target="_blank" rel="noopener" data-open-fixed-session>打开当前会话 ↗</a>`
    : '每次执行都接着同一个会话，带上之前的上下文。首次执行时创建这个会话；会话被删除后会重新创建。';
}
function fillScheduleJobForm(job: Partial<ScheduleJobRecord> = {}): void {
  resetSharedScheduleVersionEditor(job as ScheduleJobRecord);
  scheduleNotificationBindings = structuredClone(job.notifications || []);
  mountNotificationEditor($('#scheduleNotificationEditor'), scheduleNotificationBindings, {
    sourceType: 'schedule_job',
    projectId: job.projectId || state.projectFilter,
  });
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  if (!f) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  if (el.id) el.id.value = job.id || '';
  if (el.name) el.name.value = job.name || ((job.id ? scheduleJobKind(job as ScheduleJobRecord) : scheduleEditorKind) === 'assistant' ? '' : lfT('触发配置', 'LOOP trigger'));
  const cron = String(job.cron || '').trim();
  if (el.scheduleMode) el.scheduleMode.value = cron ? 'cron' : 'interval';
  if (el.cron) el.cron.value = cron;
  const interval = String(job.intervalSec || 3600);
  if (!cron && el.intervalSec && ![...el.intervalSec.options].some((o) => o.value === interval)) {
    const opt = document.createElement('option');
    opt.value = interval;
    opt.textContent = scheduleIntervalLabel(interval);
    el.intervalSec.append(opt);
  }
  if (!cron && el.intervalSec) el.intervalSec.value = interval;
  if (el.jobKind) el.jobKind.value = job.id ? scheduleJobKind(job as ScheduleJobRecord) : scheduleEditorKind;
  scheduleAssistantReferences = Array.isArray(job.references) ? structuredClone(job.references) : [];
  scheduleSharedPrompt = '';
  if (el.assistantPrompt) el.assistantPrompt.value = job.assistantPrompt || '';
  if (el.assistantModel) el.assistantModel.value = job.assistantModel || scheduleModelAPI()?.DEFAULT || 'default';
  if (el.timeoutMinutes) el.timeoutMinutes.value = job.timeoutMinutes ? String(job.timeoutMinutes) : '';
  fillScheduleSessionMode(f, job);
  if (el.useIssueWorkflow) el.useIssueWorkflow.checked = job.id ? !!job.useIssueWorkflow : true;
  if (el.maxDispatch) el.maxDispatch.value = job.maxDispatch ? String(job.maxDispatch) : '';
  if (el.enabled) el.enabled.checked = job.id ? !!job.enabled : true;
  if (el.openAfterRun) el.openAfterRun.checked = readScheduleOpenAfterRun();
  const source = String(job.source || '').toLowerCase();
  if (el.source) el.source.value = source === 'github' || source === 'gongfeng' || source === 'tapd' ? source : '';
  const selected = new Set(scheduleIssueStatusValues(job.id ? job : {}));
  f.querySelectorAll<HTMLInputElement>('[name="issueStatus"]').forEach((cb) => {
    cb.checked = selected.has(cb.value);
  });
  const sops = runnableWorkflowOptions();
  const preferred = job.workflowId || defaultSOPForIssue({ source: 'tapd', projectId: state.projectFilter }) || '';
  const chosen = sops.some((w) => w.id === preferred) ? preferred : (sops[0] && sops[0].id) || '';
  if (el.workflowId) {
    el.workflowId.innerHTML =
      (sops.length ? '' : `<option value="">请选择默认 LOOP</option>`) +
      sops.map((w) => `<option value="${escapeHTML(w.id)}"${w.id === chosen ? ' selected' : ''} data-i18n-skip>${escapeHTML(w.name)}</option>`).join('');
    el.workflowId.value = chosen;
  }
  syncScheduleJobTiming();
  syncScheduleJobKind();
  fillSharedScheduleForm(job);
  syncSchedulePromptEditor();
}
function projectTriggerJob(): ScheduleJobRecord | undefined {
  return scheduleJobsInView(state.data.scheduleJobs, state.projectFilter).find((job) => !job.skipDispatch);
}
function resetScheduleJobForm(): void {
  fillScheduleJobForm(scheduleEditorKind === 'dispatch' ? projectTriggerJob() || {} : {});
}
function closeScheduleJobModal(): void {
  scheduleModalVersion++;
  clearTimeout(scheduleTimingTimer);
  scheduleTimingRequest?.abort();
  const modal = $('#scheduleModal');
  if (!modal || !modal.classList.contains('open')) return;
  // A menu left open behind a closed editor would swallow the next Esc.
  closeScheduleModelMenu();
  modal.classList.remove('open');
  schedulePromptEditor?.destroy();
  schedulePromptEditor = null;
  const editId = scheduleModalOpener?.dataset?.editSchedule;
  const replacement = editId ? [...$$('#aiScheduleJobList [data-edit-schedule]')].find((el) => el.dataset.editSchedule === editId) : null;
  const versionId = scheduleModalOpener?.dataset?.sharedVersions;
  const versionButton = versionId ? [...$$('[data-shared-versions]')].find((el) => el.dataset.sharedVersions === versionId) : null;
  const sharedId = scheduleModalOpener?.dataset?.subscribeShared;
  const marketButton = sharedId ? [...$$('[data-subscribe-shared]')].find((el) => el.dataset.subscribeShared === sharedId) : null;
  (replacement || versionButton || marketButton || (scheduleModalOpener?.isConnected ? scheduleModalOpener : null) || $('#newAISchedule'))?.focus();
}
async function openScheduleJobModal(kind = 'dispatch', job?: ScheduleJobRecord | Record<string, unknown>): Promise<void> {
  if (!state.projectFilter) {
    toast('请先选择项目');
    return;
  }
  const version = ++scheduleModalVersion;
  const projectId = state.projectFilter;
  schedulePromptEditor?.destroy();
  schedulePromptEditor = null;
  scheduleEditorKind = kind === 'assistant' ? 'assistant' : 'dispatch';
  scheduleModalOpener = document.activeElement as HTMLElement | null;
  if (scheduleModalOpener?.closest('#issueHeadingMenu')) scheduleModalOpener = $('#issueHeadingMore');
  const f = $<ScheduleJobFormDom>('#scheduleJobForm');
  if (!f) return;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  f.modelPickerReady = null;
  scheduleCatalog = null;
  f.inert = false;
  const submit = f.querySelector<HTMLButtonElement>('[type="submit"]');
  if (submit) submit.disabled = false;
  if (scheduleEditorKind === 'assistant') fillScheduleJobForm((job || {}) as Partial<ScheduleJobRecord>);
  else resetScheduleJobForm();
  $('#scheduleModal')?.classList.add('open');
  if (scheduleEditorKind === 'assistant') {
    el.name?.focus();
    f.modelPickerReady = loadScheduleModels();
    await Promise.all([
      refreshAISchedules(),
      f.modelPickerReady,
      loadSharedScheduleEditor((job || {}) as ScheduleJobRecord, version, projectId),
    ]);
  } else {
    // Load the saved project config before allowing edits or a first save.
    f.inert = true;
    if (submit) submit.disabled = true;
    try {
      const jobs = (await api('/api/schedule-jobs')) as ScheduleJobRecord[] | null;
      if (version !== scheduleModalVersion || projectId !== state.projectFilter) return;
      state.data.scheduleJobs = jobs || [];
      resetScheduleJobForm();
      renderScheduleJobs();
    } catch (err) {
      if (version === scheduleModalVersion) {
        toast((err as Error).message, 'err');
        closeScheduleJobModal();
      }
    } finally {
      if (version === scheduleModalVersion) {
        f.inert = false;
        if (submit) submit.disabled = false;
        (el.scheduleMode?.value === 'cron' ? el.cron : el.intervalSec)?.focus();
      }
    }
  }
}
async function refreshAISchedules(): Promise<void> {
  try {
    const jobs = (await api('/api/schedule-jobs', { silent: true })) as ScheduleJobRecord[] | null;
    state.data.scheduleJobs = jobs || [];
    await refreshSharedScheduleCatalog().catch(() => {});
    renderScheduleJobs();
    refreshScheduleExecutions().catch(() => {});
  } catch (err) {
    const e = err as Error;
    const hint = $('#aiScheduleRuntimeHint');
    if (hint) hint.textContent = `读取 AI 定时任务失败：${e.message}`;
    toast(e.message, 'err');
  }
}
function findAlignRun(runId: string): RunRecord | undefined {
  return (state.data.runs || []).find((r) => r.id === runId);
}
function findAlignBlocks(runId: string): Array<{ file?: string; ours?: string; theirs?: string }> {
  for (const j of state.data.scheduleJobs || []) {
    for (const b of j.blockers || []) {
      if (b.alignRunId === runId && (b.conflictBlocks || []).length) return b.conflictBlocks || [];
    }
  }
  return [];
}
function conflictBlockHTML(b: { file?: string; ours?: string; theirs?: string }, idx: number): string {
  const ours = (b.ours || '').trim();
  const theirs = (b.theirs || '').trim();
  return `<div class="align-conflict-block"><div class="align-conflict-file">冲突块 ${idx + 1} · <code>${escapeHTML(b.file)}</code></div><div class="align-conflict-sides"><div class="align-conflict-side ours"><b>集成分支侧（ours）</b><pre>${escapeHTML(ours || '（空）')}</pre></div><div class="align-conflict-side theirs"><b>默认分支侧（theirs）</b><pre>${escapeHTML(theirs || '（空）')}</pre></div></div></div>`;
}
function alignConflictPanelHTML(r: RunRecord): string {
  const blocks = findAlignBlocks(r.id);
  const resolveOut = r.nodes?.resolve?.output;
  const action =
    r.status === 'waiting'
      ? `<button class="button primary small" data-realign-run="${escapeHTML(r.id)}">让 Agent 重新对齐</button>`
      : r.status === 'running'
        ? '<span class="align-hint">Agent 执行中…</span>'
        : '';
  if (!blocks.length && !resolveOut) return '';
  return `<section class="align-conflicts"><div class="section-heading"><div><h3>基线冲突详情</h3><span>守卫提取的冲突块（左右对照）。Agent 解完并校验通过后会自动合入基线，不用人工确认</span></div>${action}</div>${blocks.map(conflictBlockHTML).join('') || ''}${resolveOut ? `<details class="align-resolve-out"><summary>Agent 的冲突处理说明（resolve 节点输出）</summary><pre>${escapeHTML(resolveOut)}</pre></details>` : ''}</section>`;
}
async function realignBaseline(runId: string): Promise<void> {
  if (
    !(await afConfirm({
      title: '基线对齐确认',
      message: '让 Agent 重新执行基线对齐？会重新合并默认分支并解决全部冲突（verify 校验不通过会自动打回重做），通过后自动合入基线。',
      confirmText: '开始对齐',
    }))
  ) {
    return;
  }
  try {
    const run = findAlignRun(runId);
    const waitingConfirm = run?.nodes?.confirm?.status === 'waiting_approval';
    if (waitingConfirm) {
      await api(`/api/runs/${encodeURIComponent(runId)}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          nodeId: 'confirm',
          targetId: 'resolve',
          reason: '人工触发重新对齐',
          context: '请直接执行 git merge origin/master 并逐块解决全部冲突后提交；verify 节点会校验 HEAD 必须是合并提交，只输出计划会被再次打回',
        }),
      });
    } else {
      await api(`/api/runs/${encodeURIComponent(runId)}/retry`, {
        method: 'POST',
        body: JSON.stringify({
          nodeId: 'resolve',
          reason: '人工触发重新对齐',
          context: '请直接执行 git merge origin/master 并逐块解决全部冲突后提交；verify 节点会校验 HEAD 必须是合并提交，只输出计划会被再次打回',
        }),
      });
    }
    toast('已触发重新对齐，Agent 开始执行', 'ok');
    startLiveRun(runId);
    await refreshRuns();
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}
function scheduleBlockerHTML(j: ScheduleJobRecord): string {
  const blockers = Array.isArray(j.blockers) ? j.blockers : [];
  if (j.lastStatus !== 'waiting' || !blockers.length) return '';
  const rows = blockers
    .map((b) => {
      const since = b.since ? ` · 已暂停 ${relativeTime(b.since)}` : '';
      const files = Array.isArray(b.conflictFiles) ? b.conflictFiles : [];
      const branches = `${escapeHTML(b.defaultBranch || '默认分支')} → ${escapeHTML(b.integrateBranch || '集成分支')}`;
      const blocks = Array.isArray(b.conflictBlocks) ? b.conflictBlocks : [];
      const run = blockers && b.alignRunId ? findAlignRun(b.alignRunId) : null;
      const detail = blocks.length
        ? `<details class="schedule-blocker-detail"><summary>展开 ${blocks.length} 个冲突块</summary>${blocks.map(conflictBlockHTML).join('')}</details>`
        : files.length
          ? `<small>冲突文件：${escapeHTML(files.slice(0, 5).join('、'))}${files.length > 5 ? ' 等' : ''}</small>`
          : '';
      let action = '';
      if (b.alignRunId) {
        if (run && run.status === 'waiting') action = `<button type="button" class="button primary small" data-realign-run="${escapeHTML(b.alignRunId)}">一键重新对齐</button>`;
        else if (run && run.status === 'running') action = '<span class="align-hint">Agent 执行中…</span>';
      }
      return `<div class="schedule-blocker-row"><div class="schedule-blocker-text"><b>自动派发已暂停</b><span>${escapeHTML(b.repositoryName || b.repositoryId || '仓库')}（${branches}）${since}</span>${detail}</div><div class="schedule-blocker-actions">${action}${b.alignRunId ? `<button type="button" class="button ghost small" data-open-align-run="${escapeHTML(b.alignRunId)}">查看对齐 Run</button>` : ''}</div></div>`;
    })
    .join('');
  return `<div class="schedule-blocker-card">${rows}</div>`;
}
function renderScheduleJobs(): void {
  const scoped = scheduleJobsInView(state.data.scheduleJobs, state.projectFilter);
  const dispatch = scoped.filter((j) => !j.skipDispatch);
  const assistant = state.projectFilter ? scoped.filter((j) => j.skipDispatch) : [];
  const canRun = state.data.schedulerEnabled !== false;
  const count = $('#scheduleJobCount');
  if (count) {
    count.textContent = !dispatch.length ? '未配置' : scheduleJobRunning(dispatch[0]) ? '运行中' : dispatch[0].enabled ? '已启用' : '未启用';
    count.classList.toggle('is-running', dispatch.some(scheduleJobRunning));
  }
  const disabled = '本实例不执行定时任务；任务可在主实例自动运行。';
  const runtimeHint = $('#scheduleRuntimeHint');
  if (runtimeHint) runtimeHint.textContent = canRun ? '每个项目使用一份触发配置，修改后保存即可生效。立即运行在服务端执行，关闭页面不会中断。' : disabled;
  const triggerHint = $('#aiScheduleTriggerHint');
  if (triggerHint) triggerHint.textContent = canRun ? '按计划扫描本项目选定状态、尚未跑过 LOOP 的需求，通过基线门禁后派发 LOOP。每个项目使用一份触发配置。' : disabled;
  const aiHint = $('#aiScheduleRuntimeHint');
  if (aiHint) aiHint.textContent = !state.projectFilter ? '请先在顶栏选择项目，再管理 AI 定时任务。' : canRun ? '任务以最后保存人的身份和完全权限执行。关闭页面后，任务会继续运行。' : disabled;
  const projNameEl = $('#aiScheduleProjectName');
  if (projNameEl) projNameEl.textContent = currentProject()?.name || '当前项目';
  const aiCountEl = $('#aiScheduleCount');
  if (aiCountEl) aiCountEl.textContent = lfT(`${assistant.length} 个任务`, `${assistant.length} ${assistant.length === 1 ? 'task' : 'tasks'}`);
  const newBtn = $<HTMLButtonElement>('#newAISchedule');
  if (newBtn) newBtn.disabled = !state.projectFilter;
  const editTrigger = $<HTMLButtonElement>('#editScheduleTrigger');
  if (editTrigger) {
    editTrigger.disabled = !state.projectFilter;
    if (editTrigger.lastChild) editTrigger.lastChild.textContent = dispatch.length ? '编辑触发配置' : '配置触发';
  }
  const triggerList = $('#aiScheduleTriggerList');
  const formEl = $<ScheduleJobFormDom>('#scheduleJobForm')?.elements as unknown as ScheduleFormElementsMap | undefined;
  const jobListEl = $('#scheduleJobList');
  if (jobListEl) jobListEl.hidden = formEl?.jobKind?.value === 'assistant' || !dispatch.length;
  renderScheduleJobList(jobListEl, dispatch, 'dispatch', canRun);
  renderScheduleJobList(triggerList, dispatch, 'dispatch', canRun);
  if (triggerList && !dispatch.length) {
    triggerList.innerHTML = `<div class="sync-empty">${
      state.projectFilter
        ? lfT('当前项目还没有触发配置，点击「配置触发」设置自动派发。', 'This project has no trigger settings yet. Click “Set up trigger” to dispatch LOOPs automatically.')
        : lfT('请先在顶栏选择项目，再配置 LOOP 触发。', 'Select a project in the top bar first, then set up the LOOP trigger.')
    }</div>`;
  }
  renderScheduleJobList($('#aiScheduleJobList'), assistant, 'assistant', canRun);
  renderAISchedulePanels();
  if ($('#scheduleModal')?.classList.contains('open') && formEl?.jobKind?.value === 'assistant') {
    const editingId = formEl?.id?.value;
    const liveJob = editingId ? (state.data.scheduleJobs || []).find((j) => j.id === editingId) : null;
    renderScheduleLatestExecBar(liveJob || null);
  }
  startScheduleJobPoll();
}
// The schedule is started and stopped on the row, not in the editor.
function scheduleEnabledSwitchHTML(j: ScheduleJobRecord): string {
  const on = !!j.enabled;
  const label = on ? '已启用' : '已停用';
  return `<label class="schedule-enabled" title="${
    on
      ? lfT('点击停用：不再按计划执行，正在运行的这次不受影响', 'Click to disable: stop future scheduled runs without affecting the current run')
      : lfT('点击启用：按计划执行', 'Click to enable scheduled runs')
  }"><input type="checkbox" class="hui-switch" role="switch" data-toggle-schedule="${escapeHTML(j.id)}" aria-label="${escapeHTML(lfT(`启用 ${j.name}`, `Enable ${j.name}`))}" data-i18n-data ${on ? 'checked' : ''}><span data-schedule-enabled-label>${label}</span></label>`;
}
async function toggleScheduleJobEnabled(input: HTMLInputElement): Promise<void> {
  const id = input.dataset.toggleSchedule || '';
  const enabled = input.checked;
  const jobs = state.data.scheduleJobs || [];
  const idx = jobs.findIndex((j) => j.id === id);
  if (idx < 0) return;
  const before = jobs[idx].enabled;
  input.disabled = true;
  try {
    const saved = (await api(`/api/schedule-jobs/${encodeURIComponent(id)}/enabled`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    })) as ScheduleJobRecord;
    const at = (state.data.scheduleJobs || []).findIndex((j) => j.id === id);
    if (at >= 0 && state.data.scheduleJobs) state.data.scheduleJobs[at] = saved;
    const name = saved.name || jobs[idx].name || '';
    const message = enabled
      ? lfT(`已启用「${name}」`, `Enabled "${name}"`)
      : lfT(`已停用「${name}」，正在运行的这次不受影响`, `Disabled "${name}". Any run in progress will continue.`);
    toast(message, 'info', 2600, { data: true });
  } catch (err) {
    const at = (state.data.scheduleJobs || []).findIndex((j) => j.id === id);
    if (at >= 0 && state.data.scheduleJobs) state.data.scheduleJobs[at] = { ...state.data.scheduleJobs[at], enabled: before };
    toast((err as Error).message, 'err');
  }
  renderScheduleJobs();
}
// AI job rows keep 立即运行 on the row; the rest sits in a ⋯ menu. Items keep
// the data-* hooks the row buttons used, so the list binds them as before.
function scheduleRowMenuHTML(j: ScheduleJobRecord): string {
  const id = escapeHTML(j.id);
  const item = (attr: string, label: string, icon: string, cls = ''): string =>
    `<button type="button" role="menuitem" tabindex="-1" class="schedule-row-menu-item${cls}" ${attr}="${id}"><svg class="agent-icon harness-icon" data-icon="${icon}" width="16" height="16" aria-hidden="true" focusable="false"></svg><span>${label}</span></button>`;
  return `<span class="schedule-row-more"><button type="button" class="button ghost small schedule-row-more-btn" data-schedule-menu="${id}" aria-label="${escapeHTML(lfT(`更多操作：${j.name}`, `More actions: ${j.name}`))}" data-i18n-data aria-haspopup="menu" aria-expanded="false"><svg class="agent-icon harness-icon" data-icon="more-horizontal" width="16" height="16" aria-hidden="true" focusable="false"></svg></button><span class="schedule-row-menu" role="menu" data-menu-for="${id}" hidden>${item('data-edit-schedule', '编辑', 'edit')}${item('data-schedule-history', '执行记录', 'history')}${sharedScheduleRowMenuItem(j, item)}<span class="schedule-row-menu-sep" role="separator"></span>${item('data-delete-schedule', '删除', 'trash', ' is-danger')}</span></span>`;
}
function closeScheduleRowMenus({ restore = false }: { restore?: boolean } = {}): void {
  document.querySelectorAll<HTMLElement>('.schedule-row-menu:not([hidden])').forEach((menu) => {
    menu.hidden = true;
    const trigger = menu.previousElementSibling as HTMLElement | null;
    trigger?.setAttribute('aria-expanded', 'false');
    if (restore && menu.contains(document.activeElement)) trigger?.focus();
  });
}
function openScheduleRowMenu(trigger: HTMLElement | null, { focus = true }: { focus?: boolean } = {}): void {
  const menu = trigger?.nextElementSibling as HTMLElement | null;
  if (!trigger || !menu) return;
  closeScheduleRowMenus();
  menu.hidden = false;
  trigger.setAttribute('aria-expanded', 'true');
  window.AgentFlowHarnessIcons?.hydrate?.(menu);
  const r = trigger.getBoundingClientRect();
  const h = menu.offsetHeight;
  const w = menu.offsetWidth;
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = r.top - h - 6;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))}px`;
  if (focus) menu.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus({ preventScroll: true });
}
function bindScheduleRowMenus(list: ParentNode | null): void {
  if (!list) return;
  list.querySelectorAll<HTMLElement>('[data-schedule-menu]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      if (b.getAttribute('aria-expanded') === 'true') closeScheduleRowMenus();
      else openScheduleRowMenu(b);
    };
  });
  list.querySelectorAll<HTMLElement>('.schedule-row-menu').forEach((menu) => {
    menu.addEventListener('click', (e) => {
      if ((e.target as Element | null)?.closest?.('[role="menuitem"]')) closeScheduleRowMenus();
    });
    menu.addEventListener('keydown', (e) => {
      const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 } as Record<string, number | undefined>)[e.key];
      if (next === undefined || !items.length) return;
      e.preventDefault();
      items[(next + items.length) % items.length].focus();
    });
  });
  if (document.body.dataset.scheduleMenuBound) return;
  document.body.dataset.scheduleMenuBound = '1';
  document.addEventListener('click', (e) => {
    if (!(e.target as Element | null)?.closest?.('.schedule-row-more')) closeScheduleRowMenus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') closeScheduleRowMenus({ restore: e.key === 'Escape' });
  });
  document.addEventListener(
    'scroll',
    (e) => {
      if (!(e.target as Element | null)?.closest?.('.schedule-row-menu')) closeScheduleRowMenus();
    },
    true
  );
  window.addEventListener('resize', () => closeScheduleRowMenus());
}
// AI jobs sharing a name fold into one collapsed group, placed where the first
// of them sits; expanded groups stay open across poll re-renders.
const scheduleGroupExpanded = new Set<string>();
function scheduleJobGroups(jobs: ScheduleJobRecord[]): Array<{ key: string; name: string; jobs: ScheduleJobRecord[] }> {
  const groups = new Map<string, { key: string; name: string; jobs: ScheduleJobRecord[] }>();
  for (const j of jobs) {
    const name = String(j.name || '').trim();
    const key = JSON.stringify([j.projectId || '', name]);
    let group = groups.get(key);
    if (!group) {
      group = { key, name, jobs: [] };
      groups.set(key, group);
    }
    group.jobs.push(j);
  }
  return [...groups.values()];
}
function scheduleJobGroupHTML(
  g: { key: string; name: string; jobs: ScheduleJobRecord[] },
  rowHTML: (j: ScheduleJobRecord) => string
): string {
  const open = scheduleGroupExpanded.has(g.key);
  const running = g.jobs.filter(scheduleJobRunning).length;
  const failed = g.jobs.filter((j) => j.lastStatus === 'failed').length;
  const enabled = g.jobs.filter((j) => j.enabled).length;
  const updates = g.jobs.filter(sharedScheduleAvailableUpdate).length;
  const brokenRefs = g.jobs.filter((j) => scheduleMissingReferences(j).length > 0).length;
  const timings = [...new Set(g.jobs.map(scheduleJobTimingLabel))];
  const last = g.jobs
    .map((j) => knownTime(j.lastRunAt))
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const summary = [
    timings.slice(0, 3).join(lfT('、', ', ')) + (timings.length > 3 ? lfT(` 等 ${timings.length} 种`, ` and ${timings.length} schedules`) : ''),
    lfT(`已启用 ${enabled}/${g.jobs.length}`, `Enabled ${enabled}/${g.jobs.length}`),
    running ? lfT(`${running} 个运行中`, `${running} running`) : '',
    failed ? lfT(`${failed} 个失败`, `${failed} failed`) : '',
    brokenRefs ? lfT(`${brokenRefs} 个引用失效`, `${brokenRefs} broken refs`) : '',
    updates ? lfT(`${updates} 个待升级`, `${updates} updates`) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const key = escapeHTML(g.key);
  const id = `schedule-group-${g.jobs[0].id}`;
  return `<div class="schedule-job-group${open ? ' is-open' : ''}${running ? ' is-running' : ''}${enabled ? '' : ' is-paused'}" data-group-for="${key}"><button type="button" class="schedule-job-group-head" data-schedule-group="${key}" aria-expanded="${open}" aria-controls="${escapeHTML(id)}"><svg class="agent-icon harness-icon schedule-job-group-chevron" data-icon="chevron-right" width="16" height="16" aria-hidden="true" focusable="false"></svg><span class="schedule-job-group-text"><b><span class="schedule-kind-tag is-assistant">AI</span><span class="schedule-job-group-name" data-i18n-skip>${escapeHTML(g.name)}</span><span class="hui-badge" data-tone="neutral" data-size="sm">${lfT(`${g.jobs.length} 个`, `${g.jobs.length}`)}</span></b><span class="${running ? 'schedule-run-live' : ''}">${escapeHTML(summary)}</span><small>${last ? lfT(`最近：${last.toLocaleString()}`, `Last: ${last.toLocaleString()}`) : '尚未运行'}</small></span></button><div class="schedule-job-group-body" id="${escapeHTML(id)}" ${open ? '' : 'hidden'}>${g.jobs.map(rowHTML).join('')}</div></div>`;
}
function renderScheduleJobList(
  list: HTMLElement | null,
  jobs: ScheduleJobRecord[],
  kind: 'dispatch' | 'assistant',
  canRun: boolean
): void {
  if (!list) return;
  const focused = document.activeElement as HTMLElement | null;
  const focusAction = ['editSchedule', 'runSchedule', 'deleteSchedule', 'scheduleMenu', 'toggleSchedule', 'scheduleGroup'].find(
    (key) => focused?.dataset?.[key]
  );
  const focusId =
    focused && list.contains(focused) && focusAction && !focused.closest('.schedule-row-menu') ? focused.dataset[focusAction] : null;
  // A poll re-render keeps an open ⋯ menu open (and focused) on its job.
  const openMenu = list.querySelector<HTMLElement>('.schedule-row-menu:not([hidden])');
  const reopenId = openMenu?.dataset.menuFor || '';
  const reopenFocus = !!(openMenu && focused && openMenu.contains(focused));
  if (kind === 'dispatch') {
    const job = jobs[0];
    const lastRunAt = job ? knownTime(job.lastRunAt) : null;
    list.innerHTML = job
      ? `<div class="schedule-config-runtime"><div><b>${job.enabled ? '已启用' : '未启用'} · ${escapeHTML(scheduleJobTimingLabel(job))}</b><span>${escapeHTML(scheduleSourceLabel(job))} · ${scheduleIssueStatusValues(job).map(issueStatusLabel).join('、')}</span><small>${lastRunAt ? `最近：${lastRunAt.toLocaleString()} · 候选 ${job.lastPulled || 0}，启动 ${job.lastDispatched || 0}` : '尚未运行'}${scheduleJobStatusText(job) ? ` · ${scheduleJobStatusHTML(job)}` : ''}${scheduleNextRunSuffix(job)}</small></div>${scheduleJobTraceActionsHTML(job)}<button type="button" class="button ghost small" data-run-schedule="${escapeHTML(job.id)}" ${scheduleJobRunning(job) || !canRun ? 'disabled' : ''}>${scheduleJobRunning(job) ? '运行中…' : '立即运行'}</button></div>${scheduleBlockerHTML(job)}`
      : '';
  } else {
    const rowHTML = (j: ScheduleJobRecord): string => {
      const assistant = !!j.skipDispatch;
      const rowKind = assistant ? 'AI' : '触发';
      const running = scheduleJobRunning(j);
      const extra = running
        ? ''
        : assistant
          ? j.lastAssistantMessage
            ? `${lfT('，', ', ')}${scheduleUserTextHTML(String(j.lastAssistantMessage).slice(0, 80))}`
            : ''
          : `，${scheduleSourceLabel(j)}，${scheduleIssueStatusValues(j).map(issueStatusLabel).join('、')}，候选 ${j.lastPulled || 0}，启动 ${j.lastDispatched || 0}`;
      const status = scheduleJobStatusText(j) ? `，${scheduleJobStatusHTML(j)}` : '';
      const runDisabled = running || !canRun;
      const runTitle = running
        ? lfT('任务正在服务端运行，关闭页面不会中断', 'Running on the server; closing this page will not interrupt it')
        : canRun
          ? ''
          : lfT('本实例未启用 scheduler', 'Scheduler is disabled on this instance');
      const session = assistant && j.sessionMode === 'fixed' ? ' · 同一会话' : '';
      const latestAction = assistant ? scheduleLatestExecutionAction(j) : null;
      const latestBtn = latestAction
        ? `<button type="button" class="button ghost small schedule-latest-btn" data-tone="${escapeHTML(latestAction.tone)}" data-open-latest-schedule="${escapeHTML(j.id)}">${escapeHTML(latestAction.label)}</button>`
        : '';
      return `<div class="schedule-job-item${running ? ' is-running' : ''}${assistant && !j.enabled ? ' is-paused' : ''}"><div class="schedule-job-row"><button type="button" class="schedule-job-main" data-edit-schedule="${escapeHTML(j.id)}" title="${assistant ? '编辑 AI 定时任务' : '编辑触发配置'}"><b><span class="schedule-kind-tag ${assistant ? 'is-assistant' : 'is-dispatch'}">${rowKind}</span>${scheduleUserTextHTML(j.name)}${assistant ? scheduleMissingReferencesBadgeHTML(j) : ''}</b>${sharedScheduleRowInfo(j)}<span>${escapeHTML(scheduleJobTimingLabel(j))}${assistant ? '' : ` · ${j.enabled ? '已启用' : '已停用'}`}${assistant ? session : ` · 单次最多 ${escapeHTML(j.maxDispatch || 10)} 个需求`}${running ? ' · 正在运行' : ''}</span><small class="${running ? 'schedule-run-live' : ''}">${(j.lastRunAt && !String(j.lastRunAt).startsWith('0001-')) || running ? `最近：${new Date(j.lastRunAt || Date.now()).toLocaleString()}${extra}${status}` : '尚未运行'}${scheduleNextRunSuffix(j)}</small></button>${sharedScheduleRowAction(j)}${latestBtn}${assistant ? scheduleEnabledSwitchHTML(j) : ''}<button type="button" class="button ghost small" data-run-schedule="${escapeHTML(j.id)}" ${runDisabled ? 'disabled' : ''} ${runTitle ? `title="${escapeHTML(runTitle)}"` : ''}>${running ? '运行中…' : '立即运行'}</button>${scheduleRowMenuHTML(j)}</div>${assistant ? '' : scheduleBlockerHTML(j)}</div>`;
    };
    list.innerHTML =
      scheduleJobGroups(jobs)
        .map((g) => (g.jobs.length > 1 ? scheduleJobGroupHTML(g, rowHTML) : rowHTML(g.jobs[0])))
        .join('') || '<div class="sync-empty">当前项目还没有 AI 定时任务，点击右上角「新建 AI 定时任务」。</div>';
    list.querySelectorAll<HTMLElement>('[data-schedule-group]').forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.scheduleGroup || '';
        if (scheduleGroupExpanded.has(key)) scheduleGroupExpanded.delete(key);
        else scheduleGroupExpanded.add(key);
        renderScheduleJobs();
      };
    });
    window.AgentFlowHarnessIcons?.hydrate?.(list);
  }
  list.querySelectorAll<HTMLElement>('[data-edit-schedule]').forEach((b) => {
    b.onclick = () => {
      const job = (state.data.scheduleJobs || []).find((j) => j.id === b.dataset.editSchedule);
      if (!job) return;
      if (job.skipDispatch) void openScheduleJobModal('assistant', job);
      else fillScheduleJobForm(job);
    };
  });
  bindSharedScheduleRowActions(list);
  bindScheduleJobTraceActions(list);
  list.querySelectorAll<HTMLElement>('[data-open-latest-schedule]').forEach((b) => {
    b.onclick = () => {
      const job = (state.data.scheduleJobs || []).find((j) => j.id === b.dataset.openLatestSchedule);
      if (job) openScheduleLatestExecution(job);
    };
  });
  list.querySelectorAll<HTMLElement>('[data-run-schedule]').forEach((b) => {
    b.onclick = () => void runScheduleJob(b.dataset.runSchedule || '');
  });
  list.querySelectorAll<HTMLInputElement>('[data-toggle-schedule]').forEach((b) => {
    b.onchange = () => void toggleScheduleJobEnabled(b);
  });
  list.querySelectorAll<HTMLElement>('[data-delete-schedule]').forEach((b) => {
    b.onclick = () => void deleteScheduleJob(b.dataset.deleteSchedule || '');
  });
  list.querySelectorAll<HTMLElement>('[data-open-align-run]').forEach((b) => {
    b.onclick = () => openRunFromId(b.dataset.openAlignRun || '', { forceRuns: true });
  });
  list.querySelectorAll<HTMLElement>('[data-realign-run]').forEach((b) => {
    b.onclick = () => void realignBaseline(b.dataset.realignRun || '');
  });
  bindScheduleRowMenus(list);
  if (reopenId) {
    const trigger = [...list.querySelectorAll<HTMLElement>('[data-schedule-menu]')].find((b) => b.dataset.scheduleMenu === reopenId);
    if (trigger) openScheduleRowMenu(trigger, { focus: reopenFocus });
  }
  if (focusId && focusAction) {
    const next = [
      ...list.querySelectorAll<HTMLElement>(
        '[data-edit-schedule],[data-run-schedule],[data-delete-schedule],[data-schedule-menu],[data-toggle-schedule],[data-schedule-group]'
      ),
    ].find((el) => el.dataset[focusAction] === focusId && !el.closest('.schedule-row-menu'));
    next?.focus();
  }
}
async function saveScheduleJob(
  e: Event | { preventDefault: () => void; currentTarget: HTMLElement | null },
  { runNow = false }: { runNow?: boolean } = {}
): Promise<void> {
  e.preventDefault();
  const f = e.currentTarget as ScheduleJobFormDom;
  const el = f.elements as unknown as ScheduleFormElementsMap;
  const cron = el.scheduleMode?.value === 'cron';
  const assistant = el.jobKind?.value === 'assistant';
  const version = scheduleModalVersion;
  if (assistant && f.modelPickerReady) {
    await f.modelPickerReady;
    if (version !== scheduleModalVersion) return;
  }
  const idVal = el.id?.value || '';
  const maxDispatchRaw = (el.maxDispatch?.value || '').trim();
  const payload = {
    id: idVal,
    name: (el.name?.value || '').trim() || (assistant ? '' : lfT('触发配置', 'LOOP trigger')),
    projectId: state.projectFilter || 'platform',
    skipDispatch: assistant,
    notifications: assistant ? notificationPayload(scheduleNotificationBindings) : [],
    workflowId: assistant ? '' : el.workflowId?.value || '',
    useIssueWorkflow: assistant ? false : !!el.useIssueWorkflow?.checked,
    source: assistant ? '' : el.source ? el.source.value : '',
    issueStatuses: assistant ? [] : [...f.querySelectorAll<HTMLInputElement>('[name="issueStatus"]:checked')].map((cb) => cb.value),
    maxDispatch: assistant || maxDispatchRaw === '' ? undefined : Number(maxDispatchRaw),
    intervalSec: cron ? 0 : Number(el.intervalSec?.value) || 3600,
    cron: cron ? (el.cron?.value || '').trim() : '',
    assistantPrompt: assistant ? (el.assistantPrompt?.value || '').trim() : '',
    assistantModel: assistant ? (el.assistantModel?.value || '').trim() : '',
    references: assistant ? scheduleReferenceIdentities(scheduleAssistantReferences) : [],
    timeoutMinutes: assistant && (el.timeoutMinutes?.value || '') !== '' ? Number(el.timeoutMinutes?.value) : undefined,
    sessionMode: assistant && el.sessionMode ? el.sessionMode.value : '',
    sessionKeep: assistant && el.sessionKeep ? Number(el.sessionKeep.value) || 50 : 0,
    enabled: assistant ? scheduleSavedEnabled(idVal) : !!el.enabled?.checked,
  } as Record<string, unknown> & {
    id: string;
    name: string;
    sharedTaskId?: string;
    assistantPrompt: string;
    references: Array<{ type: string; id: string }>;
    workflowId: string;
    issueStatuses: string[];
    maxDispatch?: number;
    cron: string;
  };
  if (assistant && typeof sharedScheduleFormPayload === 'function') {
    Object.assign(payload, sharedScheduleFormPayload(f as SharedScheduleJobFormElement));
  }
  if (!payload.name) {
    toast('请填写任务名称');
    return;
  }
  if (assistant && !payload.assistantPrompt && !payload.sharedTaskId) {
    schedulePromptEditor?.focus?.();
    toast('请填写 AI 定时任务的提示词');
    return;
  }
  if (
    assistant &&
    payload.references.some((ref) => !['agent', 'skill', 'sop', 'issue', 'run', 'repository'].includes(ref.type) || !ref.id)
  ) {
    toast('AI 定时任务引用的项目资产无效，请重新选择后保存');
    return;
  }
  if (assistant && payload.references.length > 12) {
    toast('AI 定时任务最多引用 12 个项目资产');
    return;
  }
  if (assistant && !payload.assistantPrompt && !payload.sharedTaskId) {
    toast('请填写 AI 定时任务的提示词');
    return;
  }
  if (assistant && el.timeoutMinutes && !el.timeoutMinutes.validity.valid) {
    toast('执行超时必须为 1–240 分钟');
    return;
  }
  if (!assistant && !payload.workflowId) {
    toast('请选择默认 LOOP');
    return;
  }
  if (!assistant && !payload.issueStatuses.length) {
    toast('请至少选择一个触发状态');
    return;
  }
  if (!assistant && payload.maxDispatch !== undefined && (!Number.isInteger(payload.maxDispatch) || payload.maxDispatch < 1 || payload.maxDispatch > 10)) {
    toast('单次最多触发需求数必须为 1–10，或留空使用默认值 10');
    return;
  }
  if (cron && !payload.cron) {
    toast('请填写 Cron 表达式');
    return;
  }
  const projectId = state.projectFilter;
  const button = f.querySelector?.<HTMLButtonElement>('[type="submit"]');
  const runButton = f.querySelector?.<HTMLButtonElement>('#scheduleSaveAndRun');
  const label = button?.textContent || '';
  const runLabel = runButton?.textContent || '';
  const openAfterRun = assistant && !!el?.openAfterRun?.checked;
  if (assistant && typeof writeScheduleOpenAfterRun === 'function') writeScheduleOpenAfterRun(openAfterRun);
  if (button?.disabled || runButton?.disabled) return;
  if (button) {
    button.disabled = true;
    if (!runNow) button.textContent = '保存中…';
  }
  if (runButton) {
    runButton.disabled = true;
    if (runNow) runButton.textContent = '保存并启动中…';
  }
  try {
    const saved = (await api('/api/schedule-jobs', {
      method: payload.id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    })) as ScheduleJobRecord;
    const jobs = state.data.scheduleJobs || (state.data.scheduleJobs = []);
    const idx = jobs.findIndex((j) => j.id === saved.id);
    if (idx >= 0) jobs[idx] = saved;
    else jobs.push(saved);
    renderScheduleJobs();
    if (runNow && assistant && typeof runScheduleJob === 'function') {
      if (version === scheduleModalVersion && projectId === state.projectFilter) {
        fillScheduleJobForm(saved);
        if (openAfterRun) closeScheduleJobModal();
      }
      await runScheduleJob(saved.id, { openAfterRun, stayInModal: !openAfterRun });
      return;
    }
    if (version === scheduleModalVersion && projectId === state.projectFilter) {
      fillScheduleJobForm(saved);
      closeScheduleJobModal();
    }
    toast(assistant ? 'AI 定时任务已保存' : '触发配置已保存');
  } catch (err) {
    toast((err as Error).message, 'err');
  } finally {
    if (version === scheduleModalVersion) {
      if (button) {
        button.disabled = false;
        button.textContent = label;
      }
      if (runButton) {
        runButton.disabled = state.data.schedulerEnabled === false;
        runButton.textContent = runLabel;
      }
    }
  }
}
// Saving an AI job keeps whatever the row switch last set; new jobs start enabled.
function scheduleSavedEnabled(id?: string): boolean {
  const job = id ? (state.data.scheduleJobs || []).find((j) => j.id === id) : null;
  return job ? !!job.enabled : true;
}
function scheduleJobOutcomeToast(job?: ScheduleJobRecord | null): void {
  if (!job) return;
  if (job.skipDispatch) {
    toast(job.lastStatus === 'failed' ? `失败：${job.lastError || ''}` : 'AI 定时任务已执行', job.lastStatus === 'failed' ? 'err' : 'ok', 4200);
    return;
  }
  if (job.lastStatus === 'waiting') {
    toast(`待对齐基线：${job.lastError || '请先把默认分支合入集成分支'}`, 'info', 4200);
    return;
  }
  if (job.lastStatus === 'failed') {
    toast(`失败：${job.lastError || ''}`, 'err', 4200);
    return;
  }
  toast(`完成：候选 ${job.lastPulled || 0}，启动 ${job.lastDispatched || 0}`, 'ok', 4200);
}
function noteScheduleJobOutcomes(prev: ScheduleJobRecord[], next: ScheduleJobRecord[]): void {
  const prevMap: Record<string, ScheduleJobRecord> = Object.fromEntries((prev || []).map((j) => [j.id, j]));
  let finished = false;
  for (const job of next || []) {
    const was = prevMap[job.id];
    if (was && scheduleJobRunning(was) && !scheduleJobRunning(job)) {
      scheduleJobOutcomeToast(job);
      finished = true;
    }
  }
  if (finished) {
    void refreshIssues();
    refreshScheduleExecutions().catch(() => {});
  }
}
let scheduleJobPollTimer: number | null = null;
const pendingScheduleAutoOpen = new Set<string>();
function scheduleJobPollSignature(jobs: ScheduleJobRecord[] | undefined, projectId?: string): string {
  return scheduleJobsInView(jobs, projectId)
    .map((j) =>
      [
        j.id,
        j.lastStatus,
        j.lastSessionId || '',
        j.lastSessionGone ? 1 : 0,
        j.lastError || '',
        j.lastAssistantMessage || '',
        j.lastPulled || 0,
        j.lastDispatched || 0,
      ].join(':')
    )
    .join('|');
}
function flushPendingScheduleAutoOpen(jobs?: ScheduleJobRecord[]): void {
  if (!pendingScheduleAutoOpen.size) return;
  if (state.currentView && state.currentView !== 'aiSchedules') {
    pendingScheduleAutoOpen.clear();
    return;
  }
  for (const job of jobs || []) {
    if (!pendingScheduleAutoOpen.has(job.id)) continue;
    if (job.lastSessionId && !job.lastSessionGone) {
      pendingScheduleAutoOpen.delete(job.id);
      openScheduleLatestExecution(job);
      continue;
    }
    if (!scheduleJobRunning(job)) {
      pendingScheduleAutoOpen.delete(job.id);
    }
  }
}
function startScheduleJobPoll(): void {
  const selfState = startScheduleJobPoll as (() => void) & { checking?: boolean };
  const running = scheduleRunningCount(state.data.scheduleJobs, state.projectFilter) > 0;
  if (!running) {
    if (scheduleJobPollTimer) {
      clearInterval(scheduleJobPollTimer);
      scheduleJobPollTimer = null;
    }
    return;
  }
  if (scheduleJobPollTimer) return;
  scheduleJobPollTimer = setInterval(async () => {
    if (selfState.checking) return;
    selfState.checking = true;
    try {
      const prev = state.data.scheduleJobs || [];
      const jobs = (await api('/api/schedule-jobs', { silent: true })) as ScheduleJobRecord[] | null;
      const next = jobs || [];
      state.data.scheduleJobs = next;
      noteScheduleJobOutcomes(prev, next);
      flushPendingScheduleAutoOpen(next);
      if (scheduleRunningCount(next, state.projectFilter) === 0) {
        if (scheduleJobPollTimer) {
          clearInterval(scheduleJobPollTimer);
          scheduleJobPollTimer = null;
        }
      }
      if (scheduleJobPollSignature(prev, state.projectFilter) !== scheduleJobPollSignature(next, state.projectFilter)) {
        renderScheduleJobs();
      }
    } catch {
    } finally {
      selfState.checking = false;
    }
  }, 2000);
}
async function runScheduleJob(
  id: string,
  { openAfterRun = false, stayInModal = false }: { openAfterRun?: boolean; stayInModal?: boolean } = {}
): Promise<void> {
  const jobs = state.data.scheduleJobs || [];
  const idx = jobs.findIndex((j) => j.id === id);
  if (idx >= 0) {
    jobs[idx] = { ...jobs[idx], lastStatus: 'running', lastError: '', lastRunAt: new Date().toISOString() };
    renderScheduleJobs();
  }
  startScheduleJobPoll();
  try {
    const saved = (await api(`/api/schedule-jobs/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: '{}',
    })) as ScheduleJobRecord | null;
    if (saved) {
      const at = (state.data.scheduleJobs || []).findIndex((j) => j.id === saved.id);
      if (at >= 0 && state.data.scheduleJobs) state.data.scheduleJobs[at] = saved;
      else (state.data.scheduleJobs || []).push(saved);
    }
    renderScheduleJobs();
    startScheduleJobPoll();
    refreshScheduleExecutions().catch(() => {});
    if (openAfterRun) {
      if (saved?.lastSessionId) {
        pendingScheduleAutoOpen.delete(saved.id);
        openScheduleLatestExecution(saved);
        return;
      }
      if (saved?.id && scheduleJobRunning(saved)) {
        pendingScheduleAutoOpen.add(saved.id);
        toast('已启动执行，会话就绪后将自动打开…');
        return;
      }
    }
    toast(stayInModal && saved?.lastSessionId ? '已启动执行，可点击上方「查看实时执行 ↗」跳转' : '已在服务端启动，关闭页面不会中断');
  } catch (err) {
    pendingScheduleAutoOpen.delete(id);
    toast((err as Error).message, 'err');
    await refreshSyncStatus();
  }
}
async function deleteScheduleJob(id: string): Promise<void> {
  const job = (state.data.scheduleJobs || []).find((j) => j.id === id);
  const assistant = job?.skipDispatch;
  const title = assistant ? lfT('删除 AI 定时任务', 'Delete scheduled AI task') : lfT('删除触发配置', 'Delete trigger configuration');
  const message = assistant
    ? lfT('确定删除这条 AI 定时任务吗？此操作不可恢复。', 'Permanently delete this scheduled AI task?')
    : lfT('确定删除此触发配置吗？此操作不可恢复。', 'Permanently delete this trigger configuration?');
  if (!(await afConfirm({ title, message, confirmText: '确认删除', danger: true }))) return;
  try {
    await api(`/api/schedule-jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    state.data.scheduleJobs = (state.data.scheduleJobs || []).filter((j) => j.id !== id);
    resetScheduleJobForm();
    renderScheduleJobs();
    toast(assistant ? lfT('AI 定时任务已删除', 'Scheduled AI task deleted') : lfT('触发配置已删除', 'Trigger configuration deleted'));
  } catch (err) {
    toast((err as Error).message);
  }
}
function syncStatusPath(projectId: string): string {
  return projectId ? `/api/sync/status?projectId=${encodeURIComponent(projectId)}` : '/api/sync/status';
}
async function refreshSyncStatus(): Promise<void> {
  const path = syncStatusPath(state.projectFilter || '');
  try {
    const wasSyncing = !!state.data.syncing;
    const [status, jobs] = (await Promise.all([
      api(path, { silent: true }),
      api('/api/schedule-jobs', { silent: true }),
    ])) as unknown as [
      { logs?: Record<string, unknown>[]; syncing?: boolean; config?: AppDataStore['syncConfig'] },
      ScheduleJobRecord[] | null,
    ];
    state.data.syncLogs = status.logs || [];
    state.data.syncing = status.syncing || false;
    state.data.syncConfig = status.config || state.data.syncConfig;
    state.data.scheduleJobs = jobs || [];
    renderSync();
    if (wasSyncing && !state.data.syncing) await refreshIssues();
  } catch {
    if (!state.data.syncing) {
      const badge = $('#syncBadge');
      if (badge) badge.textContent = lfT('连接异常', 'Connection failed');
    }
  }
}
async function syncNow(): Promise<void> {
  const projectId = state.projectFilter || '';
  if (!projectId) {
    toast(lfT('请先选择项目', 'Select a project first'));
    return;
  }
  const statusPath = syncStatusPath(projectId);
  try {
    const syncBtn = $<HTMLButtonElement>('#syncNowBtn');
    if (syncBtn) {
      syncBtn.textContent = '⟳ 同步中…';
      syncBtn.disabled = true;
    }
    state.data.syncing = true;
    renderSync();
    await api(`/api/sync/now?projectId=${encodeURIComponent(projectId)}`, { method: 'POST', body: '{}' });
    toast(lfT('同步已启动…', 'Sync started…'));
    let attempts = 0;
    let checking = false;
    const poll = setInterval(async () => {
      if (checking) return;
      checking = true;
      attempts++;
      try {
        const status = (await api(statusPath)) as {
          logs?: ScheduleSyncLogEntry[];
          syncing?: boolean;
          config?: AppDataStore['syncConfig'];
        };
        state.data.syncLogs = (status.logs || []) as Record<string, unknown>[];
        state.data.syncing = status.syncing || false;
        state.data.syncConfig = status.config || state.data.syncConfig;
        if (!state.data.syncing) {
          clearInterval(poll);
          await refreshIssues();
          renderSync();
          const listError = state.issueSnapshotError;
          const scoped = (state.data.syncLogs as ScheduleSyncLogEntry[]).filter(
            (l) => !state.projectFilter || !l.projectId || l.projectId === state.projectFilter
          );
          const failed = ['github', 'gongfeng', 'tapd']
            .map((source) => scoped.find((l) => l.source === source))
            .filter((l): l is ScheduleSyncLogEntry => !!l && l.status === 'failed');
          if (failed.length) {
            toast(
              lfT(
                `同步未完全成功：${failed.map((l) => (l.source === 'github' ? 'GitHub' : l.source === 'gongfeng' ? '工蜂' : 'TAPD')).join('、')}，详见诊断`,
                `Sync completed with errors: ${failed.map((l) => (l.source === 'github' ? 'GitHub' : l.source === 'gongfeng' ? 'Gongfeng' : 'TAPD')).join(', ')}. See diagnostics.`
              )
            );
          }
          if (listError) toast(lfT(`同步已结束，但需求列表刷新失败：${listError}`, `Sync finished, but the requirement list could not be refreshed: ${listError}`), 'err');
          else if (!failed.length) toast(lfT('同步完成：已刷新外部工作项', 'Sync complete: external work items refreshed'));
        } else if (attempts >= 80) {
          clearInterval(poll);
          renderSync();
          toast(lfT('同步仍在后台执行，可稍后查看结果', 'Sync is still running in the background; check back later.'));
        }
      } catch (e) {
        if (attempts >= 80) {
          clearInterval(poll);
          state.data.syncing = false;
          renderSync();
          toast(lfT(`同步状态检查失败：${(e as Error).message}`, `Sync status check failed: ${(e as Error).message}`));
        }
      } finally {
        checking = false;
      }
    }, 1500);
  } catch (e) {
    toast((e as Error).message);
    state.data.syncing = false;
    renderSync();
  }
}
async function saveSyncConfig(): Promise<void> {
  const project = currentProject();
  if (!project || !state.projectFilter) {
    toast(lfT('请先选择项目', 'Select a project first'));
    return;
  }
  const tapdWs = ($<HTMLInputElement>('#syncTAPDWorkspace')?.value ?? project.tapdWorkspaceId ?? '').trim();
  const tapdIt = ($<HTMLInputElement>('#syncTAPDIteration')?.value ?? project.tapdIterationId ?? '').trim();
  const autoSyncEnabled = $<HTMLInputElement>('#syncAutoEnabled')?.checked ?? !!project.autoSyncEnabled;
  try {
    const updated = (await api('/api/projects', {
      method: 'PUT',
      body: JSON.stringify({ ...project, tapdWorkspaceId: tapdWs, tapdIterationId: tapdIt, autoSyncEnabled }),
    })) as ProjectRecord;
    const idx = (state.data.projects || []).findIndex((p) => p.id === updated.id);
    if (idx >= 0 && state.data.projects) state.data.projects[idx] = updated;
    const inlineAuto = $<HTMLInputElement>('#syncAutoEnabledInline');
    if (inlineAuto) inlineAuto.checked = !!updated.autoSyncEnabled;
    renderSync();
    toast(lfT('项目同步配置已保存', 'Project sync settings saved'));
  } catch (e) {
    toast((e as Error).message);
  }
}
async function pushIssue(target: string): Promise<void> {
  const issueId = $<HTMLSelectElement>('#syncPushIssue')?.value || '';
  if (!issueId) {
    toast('请先选择一个本地工作项');
    return;
  }
  try {
    const updated = (await api('/api/sync/create', {
      method: 'POST',
      body: JSON.stringify({ issueId, target }),
    })) as IssueRecord;
    const idx = state.data.issues.findIndex((i) => i.id === issueId);
    if (idx >= 0) state.data.issues[idx] = updated;
    renderIssues();
    toast(
      target === 'gongfeng'
        ? lfT(`已在工蜂创建 Issue #${updated.externalRef?.externalIid}`, `Created Gongfeng issue #${updated.externalRef?.externalIid}`)
        : lfT(`已在 TAPD 创建需求 ${updated.externalRef?.externalId}`, `Created TAPD requirement ${updated.externalRef?.externalId}`)
    );
  } catch (e) {
    toast((e as Error).message);
  }
}
