interface McpImportResponse {
  servers?: McpServerRecord[];
  imported?: number;
}

function revisionErrorMessage(err: unknown): string | undefined {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    return msg == null ? undefined : String(msg);
  }
  return undefined;
}

async function importMcpJsonFile(e: Event): Promise<void> {
  const target = e.target as HTMLInputElement | null;
  const file = target?.files?.[0];
  if (target) target.value = '';
  if (!file) return;
  try {
    const data: unknown = JSON.parse(await file.text());
    const res = await api<McpImportResponse>('/api/mcp-servers/import', { method: 'POST', body: JSON.stringify(data) });
    (res.servers || []).forEach((v) => {
      const i = (state.data.mcpServers || []).findIndex((x) => x.id === v.id);
      if (i >= 0) state.data.mcpServers[i] = v;
      else state.data.mcpServers.push(v);
    });
    state.assetType = 'mcpServers';
    state.selectedAsset = res.servers?.[0]?.id || state.selectedAsset;
    renderAssets();
    toast(`已导入 ${res.imported} 个 MCP`);
  } catch (err) {
    toast(revisionErrorMessage(err) || 'JSON 无效');
  }
}

function closeRevisionHistory(): void {
  $('#revisionModal')?.classList.remove('open');
  state.revisionSelected = null;
}

function revisionPayload(rev: RevisionRecord): Record<string, unknown> {
  if (typeof rev.payload !== 'string') return rev.payload;
  try {
    return JSON.parse(rev.payload) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function openRevisionHistory(kind: 'workflow' | 'agent', id: string, name?: string): Promise<void> {
  if (!id) {
    toast('先保存再看历史');
    return;
  }
  state.revisionKind = kind;
  state.revisionEntity = id;
  state.revisionSelected = null;
  const titleEl = $('#revisionTitle');
  if (titleEl) {
    titleEl.textContent = typeof lfT === 'function'
      ? lfT(`${name || id} 的版本历史`, `Version history for ${name || id}`)
      : `${name || id} 的版本历史`;
  }
  const items = await api<RevisionRecord[]>(
    kind === 'workflow'
      ? `/api/workflows/${encodeURIComponent(id)}/revisions`
      : `/api/agents/${encodeURIComponent(id)}/revisions`,
  );
  state.revisionItems = items || [];
  const listEl = $('#revisionList');
  if (listEl) {
    listEl.innerHTML = items.length
      ? items.map((r) => {
        const workflow = kind === 'workflow' ? (revisionPayload(r) as WorkflowDefinition) : null;
        const unpublished = (workflow?.status === 'draft' || workflow?.status === 'archived') && !workflowVersionLabel(workflow);
        const summary = unpublished ? r.name : r.summary || r.name;
        const version = unpublished
          ? (workflow?.status === 'archived' ? lfT('已归档', 'Archived') : lfT('草稿', 'Draft'))
          : `v${r.version}`;
        return `<button type="button" class="revision-item" data-rev="${escapeHTML(r.id)}"><b>${escapeHTML(summary)}</b><small>${version}${r.revision ? ` · #${r.revision}` : ''} · ${new Date(r.createdAt).toLocaleString()}</small></button>`;
      }).join('')
      : `<p class="prop-hint">${typeof lfT === 'function' ? lfT('还没有历史。保存一次修改后才会留下上一版。', 'No history yet. The previous version is kept after you save a change.') : '还没有历史。保存一次修改后才会留下上一版。'}</p>`;
    listEl.onclick = (ev: MouseEvent) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-rev]');
      if (btn?.dataset.rev) showRevisionDiff(btn.dataset.rev);
    };
  }
  const diffEl = $('#revisionDiff');
  if (diffEl) {
    diffEl.textContent = typeof lfT === 'function'
      ? lfT('选择一个历史版本，查看和当前的差异。', 'Select a past version to compare it with the current one.')
      : '选择一个历史版本，查看和当前的差异。';
  }
  const restoreBtn = $<HTMLButtonElement>('#revisionRestore');
  if (restoreBtn) restoreBtn.disabled = true;
  $('#revisionModal')?.classList.add('open');
}

function showRevisionDiff(id: string): void {
  const rev = (state.revisionItems || []).find((x) => x.id === id);
  if (!rev) return;
  state.revisionSelected = id;
  $$('#revisionList .revision-item').forEach((el) => el.classList.toggle('active', el.dataset.rev === id));
  let current: WorkflowDefinition | AgentRecord | Record<string, unknown> = {};
  if (state.revisionKind === 'workflow') current = state.workflow || {};
  else current = (state.data.agents || []).find((a) => a.id === state.revisionEntity) || {};
  const prev = revisionPayload(rev);
  const diffEl = $('#revisionDiff');
  if (diffEl) diffEl.textContent = lineDiff(JSON.stringify(prev, null, 2), JSON.stringify(current, null, 2));
  const restoreBtn = $<HTMLButtonElement>('#revisionRestore');
  if (restoreBtn) restoreBtn.disabled = false;
}

function lineDiff(oldText: string, newText: string): string {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const out: string[] = [];
  oldLines.forEach((l) => { if (!newSet.has(l)) out.push('- ' + l); });
  newLines.forEach((l) => { if (!oldSet.has(l)) out.push('+ ' + l); });
  return out.join('\n') || (typeof lfT === 'function'
    ? lfT('与当前版本没有可见差异', 'No visible difference from the current version')
    : '与当前版本没有可见差异');
}

async function restoreSelectedRevision(): Promise<void> {
  const id = state.revisionSelected;
  if (!id) return;
  if (!await afConfirm({
    title: '版本回退确认',
    message: '回退会把当前定义换成这一版，并再记一条新历史。已经跑完的 LOOP 不受影响。继续？',
    confirmText: '确认回退',
    isDanger: true,
  })) return;
  try {
    const kind = state.revisionKind;
    const entity = state.revisionEntity || '';
    const saved = await api<WorkflowDefinition | AgentRecord>(
      kind === 'workflow'
        ? `/api/workflows/${encodeURIComponent(entity)}/revisions/${encodeURIComponent(id)}/restore`
        : `/api/agents/${encodeURIComponent(entity)}/revisions/${encodeURIComponent(id)}/restore`,
      { method: 'POST', body: '{}' },
    );
    if (kind === 'workflow') {
      const savedWf = saved as WorkflowDefinition;
      state.workflow = clone(savedWf);
      const i = state.data.workflows.findIndex((w) => w.id === savedWf.id);
      if (i >= 0) state.data.workflows[i] = clone(savedWf);
      markWorkflowClean();
      renderAll();
    } else {
      const savedAgent = saved as AgentRecord;
      const i = state.data.agents.findIndex((a) => a.id === savedAgent.id);
      if (i >= 0) state.data.agents[i] = savedAgent;
      else state.data.agents.push(savedAgent);
      selectAgent(savedAgent, true);
    }
    closeRevisionHistory();
    toast('已回退到所选版本');
  } catch (err) {
    toast(revisionErrorMessage(err));
  }
}
