// ================= 待办验收 =================
interface ApprovalApproversSpec {
  userIds?: Array<number | string>;
  roles?: string[];
}

interface ApprovalReworkTarget {
  id: string;
  name: string;
}

interface ApprovalNoteDraft {
  value: string;
  focused: boolean;
  start: number | null;
  end: number | null;
  direction: 'forward' | 'backward' | 'none' | null;
}

function waitingNodeId(run: RunRecord): string | undefined {
  return run.status === 'queued'
    ? undefined
    : Object.keys(run.nodes || {}).find((id) => run.nodes?.[id]?.status === 'waiting_approval');
}

function turnsExhausted(nr?: RunNodeState | null): boolean {
  if (nr?.recoveryState) return nr.recoveryState === 'retry_decision_required';
  return /max turns|轮次用尽|是否重试/i.test(`${nr?.error || ''} ${nr?.activity || ''}`);
}

function humanContextFieldHTML(question = false): string {
  const label = question
    ? lfT('你的答复（可选）', 'Your answer (optional)')
    : lfT('给后续步骤的说明（可选）', 'Notes for the next steps (optional)');
  const placeholder = question
    ? lfT('逐项回答上面的问题，可附约束或验收标准', 'Answer the items above and include any constraints or acceptance criteria')
    : lfT('例如：补齐性能数据后再继续', 'Example: add the performance data before continuing');
  return `<label class="human-context-field"><span class="human-context-label" data-i18n-data>${escapeHTML(label)}</span><textarea data-human-context rows="3" data-i18n-data-attrs="placeholder" placeholder="${escapeHTML(placeholder)}"></textarea></label>`;
}

function readHumanContext(fromEl?: Element | null): string {
  const root = fromEl?.closest?.(
    '[data-human-context-root], .approval-callout, .ap-card, .issue-outcome, .node-inspector, .human-decision'
  );
  return String(root?.querySelector?.<HTMLTextAreaElement>('[data-human-context]')?.value || '').trim();
}

function withHumanContext<T extends Record<string, unknown>>(payload: T & { context?: string; reason?: string }): T {
  const context = String(payload?.context || '').trim();
  if (!context) return payload;
  const reason = String(payload.reason || '').trim();
  return { ...payload, context, reason: reason ? `${reason}\n\n人工补充上下文：\n${context}` : context };
}

function reworkTarget(
  node: WorkflowNode | null | undefined,
  nodes: WorkflowNode[],
  workflow: WorkflowDefinition | RunRecord['workflowSnapshot'] | null | undefined
): ApprovalReworkTarget | null {
  const id = String(node?.rejectTo || '').trim();
  if (!id) return null;
  return { id, name: workflowStepDisplayName(workflow as WorkflowDefinition | null | undefined, (nodes || []).find((n) => n.id === id)) || id };
}

function queuedRunActionBlocked(runId: string): boolean {
  if (cachedRun(runId)?.status !== 'queued') return false;
  toast(lfT('运行正在排队，请先取消排队', 'This run is queued — cancel the queue first'), 'err');
  return true;
}

function waitingActionButtons(
  runId: string,
  nodeId: string,
  nr: RunNodeState | undefined,
  node: WorkflowNode | null | undefined,
  nodes: WorkflowNode[],
  run: RunRecord | null | undefined = cachedRun(runId),
  small = true
): string {
  if (!runAcceptsApproval(run) || nr?.status !== 'waiting_approval' || runRecoveryKind(nr)) return '';
  const size = small ? ' small' : '';
  if (turnsExhausted(nr)) {
    return `<button class="button primary${size}" data-retry-node="${escapeHTML(runId)}" data-node="${escapeHTML(nodeId)}">重试本节点</button><button class="button danger-outline${size}" data-decline-retry="${escapeHTML(runId)}" data-node="${escapeHTML(nodeId)}">不重试</button>`;
  }
  const target = reworkTarget(node, nodes, run?.workflowSnapshot);
  const rework = target
    ? `<button class="button ghost${size}" data-reject="${escapeHTML(runId)}" data-node="${escapeHTML(nodeId)}" data-target="${escapeHTML(target.id)}" data-target-name="${escapeHTML(target.name)}" data-i18n-data>${lfT('退回上游「' + escapeHTML(target.name) + '」并重跑后续', 'Send back to “' + escapeHTML(target.name) + '” and rerun downstream')}</button>`
    : '';
  const retryLabel = isScriptWorkflowNode(node) ? '重试当前节点' : '补充信息，重跑当前节点';
  return `<button class="button primary${size}" data-approve="${escapeHTML(runId)}" data-node="${escapeHTML(nodeId)}">确认通过，继续下游</button><button class="button ghost${size}" data-retry-node="${escapeHTML(runId)}" data-node="${escapeHTML(nodeId)}">${retryLabel}</button>${rework}`;
}

// approvalWaitReason 说明人工门禁为什么停下：哪些上一步已完成待检查、确认后继续哪一步、
// 不通过打回到哪一步，以及节点配置的「确认要求」。中文与 internal/domain/approval_reason.go、
// chatbot/src/runs.js 同规则同文案；英文界面直接生成英文句子。句子里嵌着 LOOP 名、步骤名
// 和确认要求这些用户数据，渲染时要标 data-i18n-data，不能交给片段翻译拼成中英混排。
function approvalWaitReason(run: RunRecord | null | undefined, nodeId: string): string {
  const wf = run?.workflowSnapshot || {};
  const nodes = wf.nodes || [];
  const edges = wf.edges || [];
  const index = nodes.findIndex((n) => n.id === nodeId);
  if (index < 0) return '';
  const node = nodes[index];
  const label = (id: string): string => workflowStepDisplayName(wf as WorkflowDefinition, nodes.find((n) => n.id === id)) || id;
  let up = edges.filter((e) => e.target === nodeId && e.source).map((e) => e.source as string);
  let down = edges.filter((e) => e.source === nodeId && e.target).map((e) => e.target as string);
  if (!edges.length) {
    up = index > 0 ? [nodes[index - 1].id] : [];
    down = index + 1 < nodes.length ? [nodes[index + 1].id] : [];
  }
  up = up.filter((id) => run?.nodes?.[id]?.status === 'succeeded');
  const wfName = String(wf.name ? workflowDisplayName(wf as WorkflowDefinition) : '').trim();
  const instructions = String(node.taskPrompt || '').trim();
  const zhName = (id: string): string => `「${label(id)}」`;
  const enName = (id: string): string => `“${label(id)}”`;
  let zh = `${wfName ? `LOOP「${wfName}」` : '该 LOOP'}在这一步设置了人工门禁`;
  zh += up.length ? `：${up.map(zhName).join('、')}已完成，需要有权限的成员检查结果后确认` : '，需要有权限的成员确认';
  zh += down.length ? `，确认后继续${down.map(zhName).join('、')}` : '，确认后运行结束';
  if (node.rejectTo) zh += `；不通过可打回到${zhName(node.rejectTo)}重做`;
  zh += '。';
  if (instructions) zh += `确认要求：${instructions}`;
  let en = `${wfName ? `The LOOP “${wfName}”` : 'This LOOP'} has a human approval gate at this step`;
  en += up.length
    ? `: ${up.map(enName).join(', ')} ${up.length > 1 ? 'are' : 'is'} done, and a member with access needs to check the results and approve`
    : ', and a member with access needs to approve';
  en += down.length ? `. Approving continues to ${down.map(enName).join(', ')}` : '. Approving ends the run';
  if (node.rejectTo) en += `; if it does not pass, send it back to ${enName(node.rejectTo)} to redo`;
  en += '.';
  if (instructions) en += ` Approval requirements: ${instructions}`;
  return lfT(zh, en);
}

function approvalArtifactLinksHTML(run: RunRecord | null | undefined, node: WorkflowNode | null | undefined): string {
  if (!node?.id || !run?.artifacts?.length) return '';
  const snapshot = run.workflowSnapshot || {};
  const incoming = new Map<string, string[]>();
  for (const edge of snapshot.edges || []) {
    if (!edge.target || !edge.source) continue;
    let list = incoming.get(edge.target);
    if (!list) {
      list = [];
      incoming.set(edge.target, list);
    }
    list.push(edge.source);
  }
  const upstream = new Set<string>([node.id]);
  for (const id of upstream) {
    for (const source of incoming.get(id) || []) upstream.add(source);
  }
  // Old linear snapshots may omit edges. The immediately preceding step is
  // also used by the approval explanation for those snapshots.
  if (!incoming.size) {
    const steps = snapshot.nodes || [];
    const index = steps.findIndex((step) => step.id === node.id);
    if (index > 0) upstream.add(steps[index - 1].id);
  }
  const links = run.artifacts.filter((artifact) => {
    if (!artifact.nodeId || !upstream.has(artifact.nodeId) || artifact.stale || isRunRetrospectiveArtifact(artifact)) {
      return false;
    }
    const step = run.nodes?.[artifact.nodeId];
    return (
      (artifact.nodeId === node.id || step?.status === 'succeeded') &&
      (!step?.attempt || !artifact.attempt || step.attempt === artifact.attempt)
    );
  });
  if (!links.length) return '';
  const isHtml = (artifact: ArtifactRecord): boolean => typeof isHTMLArtifact === 'function' && isHTMLArtifact(artifact);
  const htmlLinks = links.filter(isHtml);
  const inlineProtos = htmlLinks
    .slice(0, 3)
    .map((artifact) => {
      const previewUrl = `/api/runs/${encodeURIComponent(run.id)}/artifacts/${encodeURIComponent(artifact.id)}`;
      return `<details class="approval-proto-details" data-approval-proto-url="${escapeHTML(previewUrl)}" data-approval-proto-title="${escapeHTML(artifactDeliveryName(artifact) || artifact.path || 'HTML 原型预览')}">
      <summary>
        <span class="req-asset-kind-pill" data-kind="html">HTML 原型</span>
        <span>${escapeHTML(artifactDeliveryName(artifact))}</span>
        <span class="approval-proto-hint">展开交互预览</span>
      </summary>
      <div class="approval-proto-body"></div>
    </details>`;
    })
    .join('');
  return `<div class="callout-section"><strong class="callout-label">待审交付物</strong><div class="approval-artifacts">
    ${links.map((artifact) => `<button type="button" class="button ghost small" data-review-run="${escapeHTML(run.id)}" data-review-artifact="${escapeHTML(artifact.id)}" title="${escapeHTML(artifact.path || artifact.name || '')}">${huiIcon(isHtml(artifact) ? 'globe' : 'doc')}<span data-i18n-data>${escapeHTML(artifactDeliveryName(artifact))}</span>${isHtml(artifact) ? '<span class="req-asset-kind-pill" data-kind="html">HTML 原型</span>' : ''}</button>`).join('')}
  </div>${inlineProtos}</div>`;
}

function approvalReviewLinksHTML(run: RunRecord | null | undefined, node: WorkflowNode | null | undefined): string {
  const artifacts = approvalArtifactLinksHTML(run, node);
  const hasRepositories = (run?.repositories || []).length || run?.repository?.repositoryId || run?.repository?.name;
  const diff =
    hasRepositories && run
      ? `<button type="button" class="button ghost small" data-review-diff="${escapeHTML(run.id)}" data-i18n-data>${huiIcon('doc')}${lfT('查看已提交的代码变更', 'Review committed code changes')}</button>`
      : '';
  return artifacts || diff ? `<div class="approval-review-links">${artifacts}${diff}</div>` : '';
}

function bindReviewArtifactActions(root: ParentNode, run?: RunRecord | null): void {
  root.querySelectorAll<HTMLElement>('[data-review-diff]').forEach((button) => {
    button.onclick = () => void previewReviewDiff(button.dataset.reviewDiff, button);
  });
  root.querySelectorAll<HTMLElement>('[data-review-artifact]').forEach((button) => {
    button.onclick = async () => {
      const { reviewRun, reviewArtifact } = button.dataset;
      if (!reviewRun) return;
      let current = [run, cachedRun(reviewRun), ...(state.approvalItems || [])].find(
        (item) => item?.id === reviewRun && item.artifacts?.some((artifact) => artifact.id === reviewArtifact)
      );
      try {
        if (!current) current = (await api(`/api/runs/${encodeURIComponent(reviewRun)}`, { silent: true })) as RunRecord | null;
        if (!current?.artifacts?.some((artifact) => artifact.id === reviewArtifact)) {
          throw new Error('待审交付物已更新，请刷新后重试');
        }
        await previewArtifact(current, reviewArtifact, button);
      } catch (error) {
        toast((error as Error).message, 'err');
      }
    };
  });
  root.querySelectorAll<HTMLDetailsElement>('.approval-proto-details').forEach((details) => {
    details.addEventListener('toggle', () => {
      const hint = details.querySelector('.approval-proto-hint');
      if (hint) hint.textContent = details.open ? '收起预览' : '展开交互预览';
      if (!details.open) return;
      const body = details.querySelector('.approval-proto-body');
      if (!body || body.querySelector('iframe')) return;
      const frame = document.createElement('iframe');
      frame.title = details.dataset.approvalProtoTitle || 'HTML 原型预览';
      frame.setAttribute('sandbox', 'allow-scripts allow-forms');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.src = details.dataset.approvalProtoUrl || '';
      body.appendChild(frame);
    });
  });
}

function humanGateSectionsHTML(nr?: RunNodeState | null): string {
  const gate = nr?.gateResult;
  const sections: string[] = [];
  const reason = String(gate?.reason || nr?.error || nr?.feedback || '').trim();
  if (reason && reason !== String(gate?.summary || '').trim()) {
    const label = gate?.reason ? lfT('Agent 判断依据', 'Agent assessment') : lfT('执行信息', 'Execution details');
    sections.push(
      `<div class="callout-section"><strong class="callout-label" data-i18n-data>${label}</strong><p class="callout-text" data-i18n-data>${escapeHTML(reason)}</p></div>`
    );
  }
  const findings = (gate?.findings || []).filter((f) => String(f.evidence || '').trim());
  if (findings.length) {
    const items = findings
      .map((f) => `<li><b>${escapeHTML(f.title || lfT('待确认项', 'Item to review'))}</b><p>${escapeHTML(f.evidence)}</p></li>`)
      .join('');
    sections.push(
      `<div class="callout-section"><strong class="callout-label" data-i18n-data>${lfT('逐项证据', 'Evidence by item')}</strong><ul class="callout-findings" data-i18n-data>${items}</ul></div>`
    );
  }
  return sections.length
    ? `<details class="approval-evidence"><summary data-i18n-data>${lfT('查看判断依据', 'Review the evidence')}</summary><div class="approval-evidence-content">${sections.join('')}</div></details>`
    : '';
}

function clarificationEvidenceHTML(run: RunRecord | null | undefined, kind = 'approval'): string {
  const clarification = run?.executionContext?.clarificationInput;
  const labels: Record<string, string> = {
    included: lfT('本次运行已携带澄清结论', 'This run included the clarification summary'),
    not_ready: lfT('派发时澄清还未完成', 'Clarification was unfinished when dispatched'),
    missing: lfT('本次运行无可用的澄清结论', 'No clarification summary was available for this run'),
  };
  const label =
    clarification?.status === 'included' && clarification.source === 'conversation'
      ? lfT('本次运行已携带对话中确认的澄清结论与答复', 'This run included the clarification agreed in the conversation')
      : clarification?.status
        ? labels[clarification.status] || ''
        : '';
  if (!label) return '';
  const cls = kind === 'run' ? 'run-meta-chip run-clarification-evidence' : 'approval-clarification';
  return `<span class="${cls}" data-i18n-data>${label}${clarification?.revision ? ` · <code>${escapeHTML(clarification.revision)}</code>` : ''}</span>`;
}

function approvalQuestionHTML(
  nr: RunNodeState | undefined,
  run: RunRecord | null | undefined,
  node: WorkflowNode | null | undefined,
  nodeId = node?.id || ''
): string {
  const gate = nr?.gateResult;
  const requested = String(gate?.actionRequired || '').trim();
  const exhausted = turnsExhausted(nr);
  const question = exhausted ? lfT('是否重试当前节点？', 'Retry this step?') : requested;
  const summary = String(gate?.summary || '').trim();
  const items = (gate?.findings || []).map((f) => String(f.title || '').trim()).filter(Boolean);
  const why = !question && !summary && !items.length && node?.type === 'approval' ? approvalWaitReason(run, node.id) : '';
  return `<div class="approval-question">
    ${question ? `<b data-i18n-data>${lfT('需要你确认', 'Your decision is needed')}</b><p data-i18n-data>${escapeHTML(question)}</p>` : ''}
    ${summary && summary !== question ? `<div class="approval-summary"><b data-i18n-data>${lfT('结果摘要', 'Result summary')}</b><p data-i18n-data>${escapeHTML(summary)}</p></div>` : ''}
    ${items.length ? `<div><b data-i18n-data>${lfT('待答事项', 'Items to answer')}</b><ul class="callout-findings" data-i18n-data>${items.map((item) => `<li>${escapeHTML(item)}</li>`).join('')}</ul></div>` : ''}
    ${why ? `<div class="callout-section"><strong class="callout-label" data-i18n-data>${lfT('为什么需要人工确认', 'Why approval is needed')}</strong><p class="callout-text" data-i18n-data>${escapeHTML(why)}</p></div>` : ''}
    ${!question && !summary && !items.length && !why ? `<p data-i18n-data>${lfT('请核对交付物和依据，再决定下一步。', 'Review the deliverables and evidence before deciding how to continue.')}</p>` : ''}
    ${nodeApproversHTML(run, nodeId)}
    ${clarificationEvidenceHTML(run)}
  </div>`;
}

function approvalActionScopeHTML(nr: RunNodeState | undefined, node: WorkflowNode | null | undefined): string {
  const note = turnsExhausted(nr)
    ? lfT('重试会重新执行此步骤。选择不重试会将其标记为失败。', 'Retry runs this step again. Declining marks it as failed.')
    : isScriptWorkflowNode(node)
      ? lfT('通过后继续后续步骤。重试会重新执行当前脚本。', 'Approving continues the workflow. Retrying runs the current script again.')
      : lfT(
          '通过后继续后续步骤。重试会把答复附到当前步骤并重新执行。',
          'Approving continues the workflow. Retrying includes your answer and runs the current step again.'
        );
  return `<p class="approval-action-scope" data-i18n-data>${note}</p>`;
}

// The server rejects write actions from readers; hide the controls so a
// viewer does not have to click through a 403 to find out. Mirrors
// runWriteGuard/projectMemberWrites: the run's project is its execution
// context project, else its requirement's project; runs without a project,
// projects this client cannot see, and projects with neither an owner nor
// members are writable by any signed-in user.
function runWriteProjectId(run?: RunRecord | null): string {
  const ctx = run?.executionContext || {};
  const own = String(ctx.projectId || '').trim();
  if (own) return own;
  const issue = ctx.issueId ? (state.data?.issues || []).find((i) => i.id === ctx.issueId) : null;
  return String(issue?.projectId || '').trim();
}

function runDecisionBlock(run?: RunRecord | null): string {
  if (run?.runnerControlDenied) return 'runner';
  if (!state.authRequired) return '';
  const user = state.currentUser;
  if (!user) return '';
  if (user.isGuest) return 'guest';
  if (user.isPlatformAdmin) return '';
  const projectId = runWriteProjectId(run);
  if (!projectId) return '';
  const project = (state.data?.projects || []).find((p) => p.id === projectId);
  if (!project || (!Number(project.ownerId) && !(project.members || []).length)) return '';
  const uid = Number(user.id);
  if (uid > 0 && Number(project.ownerId) === uid) return '';
  const member = (project.members || []).find((m) => Number(m.userId) === uid);
  if (!member) return 'outsider';
  return String(member.role || '').trim().toLowerCase() === 'viewer' ? 'viewer' : '';
}

function canDecideRun(run?: RunRecord | null): boolean {
  return !runDecisionBlock(run);
}

// An approval node may name its approvers, by user or by role (node.approvers
// in a LOOP, nodes[id].approvers in run views); the server
// (requireNodeApprover) then refuses everyone else except platform admins.
function approverRoleOptions(): Array<{ id: string; label: string }> {
  return [
    { id: 'owner', label: lfT('项目 Owner', 'Project owner') },
    { id: 'maintainer', label: lfT('项目维护者', 'Project maintainers') },
    { id: 'member', label: lfT('项目成员', 'Project members') },
    { id: 'responsible', label: lfT('运行负责人', 'Run owner') },
  ];
}

function approverUserIds(approvers?: ApprovalApproversSpec | null): number[] {
  return (approvers?.userIds || []).map(Number).filter((id) => id > 0);
}

function approverRoles(approvers?: ApprovalApproversSpec | null): string[] {
  const known = approverRoleOptions().map((r) => r.id);
  return (approvers?.roles || []).filter((role) => known.includes(role));
}

function approversDesignated(approvers?: ApprovalApproversSpec | null): boolean {
  return approverUserIds(approvers).length > 0 || approverRoles(approvers).length > 0;
}

// With a run, the run owner role also names who that is for this run.
function approversText(approvers: ApprovalApproversSpec | null | undefined, run?: RunRecord | null): string {
  const respId = Number(run?.executionContext?.responsibleUserId);
  const responsible = respId ? userDisplay(userById(respId)) : '';
  const roles = approverRoles(approvers).map((role) => {
    const label = approverRoleOptions().find((r) => r.id === role)?.label || role;
    return role === 'responsible' && responsible ? lfT(`${label}（${responsible}）`, `${label} (${responsible})`) : label;
  });
  const users = approverUserIds(approvers).map((id) => userDisplay(userById(id)) || `用户 ${id}`);
  return [...roles, ...users].join(lfT('、', ', '));
}

// Mirrors domain.NodeApprovers.Allows: roles resolve against the run's project
// and its responsible user.
function approversAllow(
  approvers: ApprovalApproversSpec | null | undefined,
  run: RunRecord | null | undefined,
  uid: number
): boolean {
  if (!(uid > 0)) return false;
  if (approverUserIds(approvers).includes(uid)) return true;
  const project = (state.data?.projects || []).find((p) => p.id === runWriteProjectId(run));
  const memberRole =
    (project?.members || [])
      .filter((m) => Number(m.userId) === uid)
      .map((m) => String(m.role || '').trim().toLowerCase() || 'member')[0] || '';
  return approverRoles(approvers).some((role) =>
    role === 'owner'
      ? Number(project?.ownerId) === uid
      : role === 'responsible'
        ? Number(run?.executionContext?.responsibleUserId) === uid
        : memberRole === role
  );
}

function nodeApprovers(run: RunRecord | null | undefined, nodeId: string): ApprovalApproversSpec | null {
  const node = (run?.workflowSnapshot?.nodes || []).find((n) => n.id === nodeId);
  return run?.nodes?.[nodeId]?.approvers || (node?.type === 'approval' ? node.approvers : null) || null;
}

function nodeDecisionBlock(run: RunRecord | null | undefined, nodeId: string): string {
  const block = runDecisionBlock(run);
  if (block || !state.authRequired || state.currentUser?.isPlatformAdmin) return block;
  const approvers = nodeApprovers(run, nodeId);
  return approversDesignated(approvers) && !approversAllow(approvers, run, Number(state.currentUser?.id)) ? 'approver' : '';
}

function nodeApproversHTML(run: RunRecord | null | undefined, nodeId: string): string {
  const approvers = nodeApprovers(run, nodeId);
  if (!approversDesignated(approvers)) return '';
  return `<div class="callout-section approval-assignees"><strong class="callout-label" data-i18n-data>${lfT('指定确认人', 'Designated approvers')}</strong><p class="callout-text" data-i18n-data>${escapeHTML(approversText(approvers, run))}</p></div>`;
}

function runReadOnlyHTML(run: RunRecord | null | undefined, nodeId?: string): string {
  const block = nodeId ? nodeDecisionBlock(run, nodeId) : runDecisionBlock(run);
  const shown = nodeId ? nodeApprovers(run, nodeId) : null;
  const names = block === 'approver' && approversDesignated(shown) ? approversText(shown, run) : '';
  const text =
    (
      {
        runner: lfT('你没有这台执行机器的使用权限，请联系机主。', 'Ask the machine owner for access to this runner.'),
        guest: lfT('登录后才能审批或取消这次运行。', 'Sign in to approve or cancel this run.'),
        outsider: lfT('你不是该项目的成员，不能审批或取消这次运行。', 'You are not a member of this project, so you cannot approve or cancel this run.'),
        viewer: lfT('你是该项目的只读成员，不能审批或取消这次运行。', 'You are a read-only member of this project, so you cannot approve or cancel this run.'),
        approver: lfT(`这一步只能由指定确认人处理：${names}。`, `Only the designated approvers can decide this step: ${names}.`),
      } as Record<string, string>
    )[block] || '';
  return `<div class="human-decision"><div class="human-gate-brief"><div class="callout-section"><strong class="callout-label">只读</strong><p class="callout-text" data-i18n-data>${text}</p></div></div></div>`;
}

// Waiting starts when the gate asked a human, not when the run started.
function waitingSince(run: RunRecord | null | undefined, nodeId?: string): string | number {
  const events = run?.events || [];
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (
      ['gate.waiting', 'approval.waiting', 'agent.turns.exhausted', 'agent.loop.exhausted', 'node.paused'].includes(e.type) &&
      (!nodeId || e.nodeId === nodeId) &&
      Date.parse(e.timestamp || '') > 0
    ) {
      return e.timestamp || '';
    }
  }
  const node = nodeId ? run?.nodes?.[nodeId] : undefined;
  return [node?.finishedAt, run?.updatedAt, node?.startedAt, run?.createdAt].find((at) => at != null && Date.parse(String(at)) > 0) || '';
}

function waitingForText(run: RunRecord | null | undefined, nodeId?: string): string {
  const sinceVal = waitingSince(run, nodeId);
  const since = Date.parse(String(sinceVal));
  if (!(since > 0)) return lfT('未记录等待开始时间', 'Waiting start time unavailable');
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
  if (seconds < 60) return lfT('刚刚进入等待', 'Just started waiting');
  const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  if (seconds < 3600) {
    const n = Math.floor(seconds / 60);
    return lfT(`已等待 ${n} 分钟`, `Waiting ${n} min`);
  }
  if (seconds < 86400) {
    const n = Math.floor(seconds / 3600);
    return lfT(`已等待 ${n} 小时`, `Waiting ${plural(n, 'hour', 'hours')}`);
  }
  const n = Math.floor(seconds / 86400);
  return lfT(`已等待 ${n} 天`, `Waiting ${plural(n, 'day', 'days')}`);
}

// 卡在 / 暂停于 后面是 LOOP 里用户起的步骤名：整句按语言生成，标 data-i18n-data 防止步骤名被片段翻译。
function approvalStepMetaHTML(paused?: boolean, stepName?: string): string {
  const name = escapeHTML(stepName || lfT('确认', 'Approval'));
  return `<span data-i18n-data>${paused ? lfT(`暂停于「${name}」`, `Paused at “${name}”`) : lfT(`卡在「${name}」`, `Stuck at “${name}”`)}</span>`;
}

const APPROVAL_REMINDER_DELAY_MS = 60 * 60 * 1000;
function approvalOverdue(run: RunRecord, nodeId = waitingNodeId(run)): boolean {
  const sinceVal = waitingSince(run, nodeId);
  const start = Date.parse(String(sinceVal));
  return Boolean(nodeId) && !run.pauseRequested && start > 0 && Date.now() - start >= APPROVAL_REMINDER_DELAY_MS;
}

function approvalReminderPreferenceKey(): string {
  const user = state.currentUser;
  return user?.id && !user.isGuest ? `agentflow.approvalReminders.v1.${user.id}` : '';
}

function approvalRemindersEnabled(key = approvalReminderPreferenceKey()): boolean {
  try {
    return Boolean(key && localStorage.getItem(key) === 'on' && window.Notification?.permission === 'granted');
  } catch {
    return false;
  }
}

let approvalReminderInFlight = false;
async function checkApprovalReminders(): Promise<void> {
  const key = approvalReminderPreferenceKey();
  if (!approvalRemindersEnabled(key) || approvalReminderInFlight) return;
  approvalReminderInFlight = true;
  try {
    const runs = ((await api('/api/runs?responsible=me', { silent: true })) || []) as RunRecord[];
    if (key !== approvalReminderPreferenceKey() || !approvalRemindersEnabled(key)) return;
    const seen = new Map<string, string>(JSON.parse(localStorage.getItem(key + '.seen') || '[]') as Array<[string, string]>);
    const waiting = new Map<string, string>();
    let newlyPending = 0;
    let overdue = 0;
    for (const run of runs) {
      const nodeId = waitingNodeId(run);
      if (
        run.status !== 'waiting' ||
        run.kind === 'workspace' ||
        run.workflowSnapshot?.collaborationMode === 'group' ||
        run.workflowId === 'scheduled-baseline-align' ||
        Number(run.executionContext?.responsibleUserId) !== Number(state.currentUser?.id) ||
        !nodeId ||
        run.pauseRequested ||
        nodeDecisionBlock(run, nodeId)
      ) {
        continue;
      }
      const node = run.nodes?.[nodeId];
      if (!node) continue;
      const marker = JSON.stringify([run.id, nodeId, node.attempt, node.reworkCount]);
      const late = approvalOverdue(run, nodeId);
      if (late && seen.get(marker) !== 'overdue') overdue++;
      if (!late && !seen.has(marker)) newlyPending++;
      waiting.set(marker, late || seen.get(marker) === 'overdue' ? 'overdue' : 'pending');
    }
    if (newlyPending || overdue) {
      const lines = [
        newlyPending ? lfT(`${newlyPending} 条运行需要你确认。`, `${newlyPending} runs need your decision.`) : '',
        overdue ? lfT(`${overdue} 条运行已等待至少 1 小时。`, `${overdue} runs have been waiting for at least an hour.`) : '',
      ];
      const notification = new window.Notification(lfT('LOOP 等待确认', 'LOOP awaiting approval'), {
        body: lines.filter(Boolean).join(' '),
        tag: key,
      });
      notification.onclick = () => {
        window.focus();
        switchView('approvals');
        notification.close();
      };
    }
    localStorage.setItem(key + '.seen', JSON.stringify([...waiting]));
  } catch {
  } finally {
    approvalReminderInFlight = false;
  }
}

function paintApprovalReminderButton(): void {
  const button = $('#approvalReminderToggle');
  if (!button) return;
  let channel = $<HTMLButtonElement>('#approvalChannelSetup');
  if (!channel) {
    channel = document.createElement('button');
    channel.id = 'approvalChannelSetup';
    channel.type = 'button';
    channel.className = 'button ghost';
    channel.setAttribute('data-i18n-data', '');
    channel.setAttribute('data-i18n-data-attrs', 'title');
    channel.onclick = () => switchView('bots');
    button.after(channel);
  }
  channel.hidden = !approvalReminderPreferenceKey();
  channel.textContent = lfT('配置通道提醒', 'Set up channel reminders');
  channel.title = lfT(
    '为 LOOP 选择已绑定会话的 Bot。节点待确认满 1 小时，关闭页面也会收到再次提醒。',
    'Select a Bot with a linked chat for the LOOP. If the step is still waiting after one hour, the chat gets another reminder even with this page closed.'
  );
  button.hidden = typeof window.Notification?.requestPermission !== 'function' || !approvalReminderPreferenceKey();
  if (button.hidden) return;
  const enabled = approvalRemindersEnabled();
  button.textContent = enabled ? lfT('关闭浏览器提醒', 'Turn off browser reminders') : lfT('开启浏览器提醒', 'Enable browser reminders');
  button.title = lfT(
    '页面开启时，提醒分派给我的待确认运行，并在等待 1 小时后再次提醒。',
    'While this page is open, get notified of assigned approvals and reminded after one hour.'
  );
  button.setAttribute('aria-pressed', String(enabled));
}

function bindApprovalReminders(): void {
  const button = $('#approvalReminderToggle');
  if (!button || typeof window.Notification?.requestPermission !== 'function' || button.dataset.bound) return;
  button.dataset.bound = 'true';
  button.onclick = async () => {
    const key = approvalReminderPreferenceKey();
    if (!key) return;
    try {
      if (approvalRemindersEnabled(key)) {
        localStorage.removeItem(key);
        paintApprovalReminderButton();
        return;
      }
      if ((await window.Notification.requestPermission()) !== 'granted') {
        toast(lfT('请在浏览器的网站权限中允许通知。', 'Allow notifications in your browser’s site permissions.'));
        return;
      }
      if (key !== approvalReminderPreferenceKey()) return;
      localStorage.setItem(key, 'on');
      paintApprovalReminderButton();
      void checkApprovalReminders();
    } catch {
      toast(lfT('浏览器无法保存提醒设置。', 'Could not save the browser reminder preference.'), 'err');
    }
  };
  window.addEventListener('focus', () => void checkApprovalReminders());
  setInterval(() => void checkApprovalReminders(), 60000);
}

function humanDecisionPanelHTML(
  runId: string,
  nodeId: string,
  nr: RunNodeState | undefined,
  node: WorkflowNode | null | undefined,
  nodes: WorkflowNode[],
  run: RunRecord | null | undefined = cachedRun(runId)
): string {
  if (run?.status === 'queued') return '';
  if (run && !run.pauseRequested && runRecoveryKind(nr)) return failedNodeRecoveryCalloutHTML(runId, node || { id: nodeId }, nr, { run });
  const field = isScriptWorkflowNode(node)
    ? ''
    : humanContextFieldHTML(Boolean(nr?.gateResult?.actionRequired || nr?.gateResult?.findings?.length || node?.taskPrompt));
  const buttons = waitingActionButtons(runId, nodeId, nr, node, nodes, run);
  const actions = !nodeDecisionBlock(run, nodeId)
    ? buttons
      ? `${field}<div class="ap-buttons">${buttons}</div>${approvalActionScopeHTML(nr, node)}`
      : ''
    : runReadOnlyHTML(run, nodeId);
  return `<div class="human-decision" data-human-context-root>${approvalQuestionHTML(nr, run, node, nodeId)}${approvalReviewLinksHTML(run, node)}${actions}${humanGateSectionsHTML(nr)}</div>`;
}

function failedNodeId(run: RunRecord | null | undefined): string {
  const nodes = run?.workflowSnapshot?.nodes || [];
  for (const n of nodes) {
    if (run?.nodes?.[n.id]?.status === 'failed') return n.id;
  }
  for (const [id, nr] of Object.entries(run?.nodes || {})) {
    if (nr?.status === 'failed') return id;
  }
  return '';
}

function isScriptWorkflowNode(node?: WorkflowNode | null): boolean {
  return node?.type === 'script' || node?.type === 'command';
}

function cachedRun(runId: string): RunRecord | null {
  const id = String(runId || '');
  const candidates = [
    state.activeRun,
    state.issueDetailData?.run,
    ...(state.approvalItems || []),
    (state.data.runs || []).find((r) => r.id === id),
  ].filter((r): r is RunRecord => !!r && r.id === id);
  const full = candidates.filter((r) => r.workflowSnapshot?.nodes?.length);
  if (full.length) {
    const withGate = full.find((r) => Object.values(r.nodes || {}).some((n) => n?.status === 'waiting_approval' && n?.gateResult));
    if (withGate) return withGate;
    return full[0];
  }
  return candidates[0] || null;
}

function mergeCachedApprovalRun(cached: RunRecord | null, summary: RunRecord | null): RunRecord | null {
  if (!cached || !summary || cached.id !== summary.id) return null;
  if (!cached.workflowSnapshot?.nodes?.length) return null;
  if ((cached.updatedAt || '') !== (summary.updatedAt || '')) return null;
  if ((cached.artifacts?.length || 0) !== (summary.artifactCount || 0)) return null;
  if (cached.status !== summary.status || Boolean(cached.pauseRequested) !== Boolean(summary.pauseRequested)) return null;
  const cachedNodes = cached.nodes || {};
  const summaryNodes = summary.nodes || {};
  for (const [nodeId, sumNode] of Object.entries(summaryNodes)) {
    if (!sumNode) continue;
    const cachedNode = cachedNodes[nodeId];
    if (!cachedNode) return null;
    if (
      cachedNode.status !== sumNode.status ||
      (cachedNode.attempt || 0) !== (sumNode.attempt || 0) ||
      (cachedNode.reworkCount || 0) !== (sumNode.reworkCount || 0)
    ) {
      return null;
    }
    if (sumNode.status === 'waiting_approval' && !cachedNode.gateResult && /^agent requested human confirmation:/i.test(String(sumNode.error || ''))) {
      return null;
    }
  }
  return { ...cached, ...summary, workflowSnapshot: cached.workflowSnapshot, artifacts: cached.artifacts, nodes: cached.nodes };
}

function failedNodeDef(run: RunRecord | null | undefined): WorkflowNode | null {
  const id = failedNodeId(run);
  if (!id) return null;
  return (
    (run?.workflowSnapshot?.nodes || []).find((n) => n.id === id) ||
    (state.data.workflows || []).find((w) => w.id === run?.workflowId)?.nodes?.find((n) => n.id === id) ||
    null
  );
}

function runRetryNeedsContext(run: RunRecord | null | undefined): boolean {
  if (!run || run.status === 'cancelled') return false;
  const node = failedNodeDef(run);
  if (node) return !isScriptWorkflowNode(node);
  const nodes = run?.workflowSnapshot?.nodes?.length
    ? run.workflowSnapshot.nodes
    : (state.data.workflows || []).find((w) => w.id === run?.workflowId)?.nodes || [];
  if (nodes.length && nodes.every(isScriptWorkflowNode)) return false;
  return true;
}

function nodeHasRoutingEdges(run: RunRecord | null | undefined, node: WorkflowNode | null | undefined): boolean {
  const edges = run?.workflowSnapshot?.edges || [];
  return edges.some((edge) => edge.source === node?.id && edge.condition);
}

function nodeNeedsRoutingDecision(run: RunRecord | null | undefined, node: WorkflowNode | null | undefined): boolean {
  return nodeHasRoutingEdges(run, node) && !run?.nodes?.[node?.id || '']?.routeDecision;
}

function canRecoverScript(run: RunRecord | null | undefined, node: WorkflowNode | null | undefined): boolean {
  const result = node?.id ? run?.nodes?.[node.id] : undefined;
  const failed = run?.status === 'failed' && result?.status === 'failed';
  const paused = run?.status === 'waiting' && !!run.pauseRequested && result?.status === 'waiting_approval';
  return (
    (failed || paused) &&
    !run?.cancelRequested &&
    isScriptWorkflowNode(node) &&
    !nodeNeedsRoutingDecision(run, node) &&
    canDecideRun(run)
  );
}

function advancedScriptRecoveryHTML(run: RunRecord, node: WorkflowNode | null | undefined): string {
  if (!canRecoverScript(run, node) || !node) return '';
  const label = run.pauseRequested ? lfT('跳过已暂停的脚本', 'Skip paused script') : lfT('跳过失败脚本', 'Skip failed script');
  return `<details class="run-advanced-recovery"><summary data-i18n-data>${lfT('高级恢复', 'Advanced recovery')}</summary><p data-i18n-data>${lfT('仅在你已独立核对脚本要求的结果时使用。此操作会记录一次人工跳过，并立即继续下游步骤。', 'Use this only after independently verifying the script’s required results. The override is recorded and downstream steps continue immediately.')}</p><button type="button" class="button danger-outline small" data-pass-node="${escapeHTML(run.id)}" data-node="${escapeHTML(node.id)}" data-i18n-data>${label}</button></details>`;
}

function runAcceptsApproval(run: RunRecord | null | undefined): boolean {
  return !run || (['running', 'waiting'].includes(run.status || '') && !run.pauseRequested && !run.cancelRequested);
}

function runRecoveryKind(result?: RunNodeState | null): string {
  if (!result || !['waiting_approval', 'failed'].includes(result.status || '')) return '';
  if (result.recoveryState) {
    return ['missing_node_result', 'repository_snapshot_mismatch'].includes(result.recoveryState) ? result.recoveryState : '';
  }
  if (result.failureKind) return result.failureKind;
  const detail = String(result.error || '');
  if (/origin differs from the frozen clone url/i.test(detail)) return 'repository_snapshot_mismatch';
  if (!result.gateResult && /(未收到 |未调用 |clear |^)submit_gate_result|without a terminal result/i.test(detail)) {
    return 'missing_node_result';
  }
  return '';
}

function runRecoveryGuidance(result?: RunNodeState | null): { reason: string; next: string; newRun?: boolean } | null {
  switch (runRecoveryKind(result)) {
    case 'missing_node_result':
      return {
        reason: lfT('执行器退出前没有提交可验证的节点结果，流程停在这里。', 'The executor exited before submitting a result that this step could verify.'),
        next: lfT(
          '先核对本次产物和 Worker 日志，再重试当前节点。反复发生时请检查角色与门禁配置。',
          'Check this attempt’s deliverables and Worker logs, then retry the step. If it happens again, check the role and gate configuration.'
        ),
      };
    case 'repository_snapshot_mismatch':
      return {
        reason: lfT('工作区连接的仓库地址与本次运行发起时保存的地址不同。', 'The repository in the workspace points to a different remote than the address saved when this run started.'),
        next: lfT(
          '如果项目已更换仓库或地址，请按当前绑定新发起一次运行。原运行重试或更新 LOOP 定义仍沿用发起时保存的仓库。若绑定没变，请修复工作区后再重试原运行。',
          'If the project changed repositories or remotes, start a new run with the current binding. Retrying or updating the LOOP definition keeps the repository saved with this run. If the binding is still correct, repair the workspace before retrying this run.'
        ),
        newRun: true,
      };
    default:
      return null;
  }
}

function failureDiagnosticsHTML(reason?: string): string {
  return reason
    ? `<details class="run-failure-diagnostics"><summary data-i18n-data>${lfT('技术诊断', 'Technical diagnostics')}</summary><pre class="callout-error-pre" data-i18n-data>${escapeHTML(reason)}</pre></details>`
    : '';
}

function restartWithCurrentConfigButtonHTML(run: RunRecord): string {
  const issueId = run.executionContext?.issueId || issueIdForRun(run.id);
  const inIssue = !!issueId && state.drawerOpen && state.issueDetailData?.issue?.id === issueId;
  const text = issueId
    ? inIssue
      ? lfT('按当前配置重新派发', 'Dispatch again with current settings')
      : lfT('打开需求并重新派发', 'Open requirement and dispatch again')
    : lfT('按当前配置发起新运行', 'Start a new run with current settings');
  return `<button type="button" class="button primary small" data-run-recovery-new="${escapeHTML(run.id)}" data-i18n-data>${text}</button>`;
}

function restartWithCurrentConfig(runId: string): void {
  const run = cachedRun(runId);
  if (!run) {
    toast(lfT('请刷新运行详情后重试', 'Refresh the run details and try again'), 'err');
    return;
  }
  const issueId = run.executionContext?.issueId || issueIdForRun(run.id);
  if (issueId) {
    if (state.drawerOpen && state.issueDetailData?.issue?.id === issueId) {
      void triggerIssue(issueId);
      return;
    }
    openIssueDetail(issueId, 'sop');
    return;
  }
  const projectId = run.executionContext?.projectId || state.projectFilter || '';
  if (!runnableWorkflowOptions().some((workflow) => workflow.id === run.workflowId)) {
    toast(lfT('当前项目无法运行原 LOOP。请先在流程列表选择可用流程。', 'The original LOOP is unavailable in this project. Choose an available workflow first.'), 'err');
    return;
  }
  openRunModal(run.workflowId, { projectId });
}

function failedResumePanelHTML(run: RunRecord | string): string {
  const runObj = typeof run === 'object' ? run : null;
  const runId = runObj?.id || String(run || '');
  const node = runObj ? failedNodeDef(runObj) : null;
  const result = node?.id ? runObj?.nodes?.[node.id] : undefined;
  if (runRecoveryKind(result)) return failedNodeRecoveryCalloutHTML(runId, node, result, { run: runObj });
  // Keep the label one whole string: English mode translates whole text nodes,
  // and concatenating 补充信息并重试 + 失败节点 leaves "retryFailed step".
  const retry = isScriptWorkflowNode(node) ? '重试失败节点' : '补充信息并重试失败节点';
  const field = isScriptWorkflowNode(node) ? '' : humanContextFieldHTML();
  return `<div class="human-decision" data-human-context-root>${field}<div class="ap-buttons"><button type="button" class="button primary small" data-resume-run="${escapeHTML(runId)}">${retry}</button></div></div>`;
}

function failedNodeRecoveryCalloutHTML(
  runId: string,
  node: WorkflowNode | null | undefined,
  nr: RunNodeState | undefined,
  { run = cachedRun(runId), advanced = false }: { run?: RunRecord | null; advanced?: boolean } = {}
): string {
  const nodeTitle = escapeHTML(
    workflowStepDisplayName(run?.workflowSnapshot as WorkflowDefinition | undefined, node) || lfT('当前节点', 'Current step')
  );
  const gate = nr?.gateResult;
  const recovery = runRecoveryGuidance(nr);
  const sections: string[] = [];
  if (recovery) {
    sections.push(
      `<div class="callout-section"><strong class="callout-label" data-i18n-data>${lfT('失败原因', 'Failure cause')}</strong><p class="callout-text" data-i18n-data>${recovery.reason}</p></div><p class="callout-hint" data-i18n-data>${recovery.next}</p>`
    );
  } else if (gate) {
    const agentOwnsFailure = gate.decision === 'fail' || gate.decision === 'rework';
    const reason = agentOwnsFailure ? gate.reason || nr?.error || '未提供' : nr?.error || '未提供';
    sections.push(
      `<div class="callout-section"><strong class="callout-label">失败原因</strong><p class="callout-text">${escapeHTML(reason)}</p>${credentialActionHTML(reason)}</div>`
    );
    if (!agentOwnsFailure) {
      const terminalNote =
        gate.decision === 'pass'
          ? 'pass：Agent 认为任务已完成，但节点客观校验未通过'
          : 'Agent 提交了 ' + escapeHTML(gate.decision || '未知终态') + '，节点随后失败';
      sections.push(`<div class="callout-section"><strong class="callout-label">Agent 终态</strong><p class="callout-text">${terminalNote}</p></div>`);
    }
    if (gate.summary) {
      sections.push(`<div class="callout-section"><strong class="callout-label">摘要</strong><p class="callout-text">${escapeHTML(gate.summary)}</p></div>`);
    }
    if (gate.findings && gate.findings.length) {
      const items = gate.findings
        .map((f) => `<li><b>${escapeHTML(f.title || '失败项')}</b>${f.evidence ? `<p>${escapeHTML(f.evidence)}</p>` : ''}</li>`)
        .join('');
      sections.push(`<div class="callout-section"><strong class="callout-label">失败证据</strong><ul class="callout-findings">${items}</ul></div>`);
    }
  } else if (nr?.error) {
    sections.push(
      `<div class="callout-section"><strong class="callout-label">失败原因</strong><p class="callout-text" data-i18n-data>${escapeHTML(String(nr.error).split(/\r?\n/)[0])}</p>${credentialActionHTML(nr.error)}</div>`
    );
  }
  const isScript = isScriptWorkflowNode(node);
  const waiting = nr?.status === 'waiting_approval';
  if (!recovery) {
    const hint = nodeNeedsRoutingDecision(run, node)
      ? lfT('该步骤负责选择下游分支，重试后才能生成有效路由。', 'This step selects a downstream branch. Retry it to generate a valid route.')
      : lfT('重试从当前节点开始，已完成的上游步骤会保留。', 'Retry starts with this step and keeps completed upstream steps.');
    sections.push(`<p class="callout-hint" data-i18n-data>${hint}</p>`);
  }
  const field = isScript ? '' : humanContextFieldHTML();
  const retryAction = `data-retry-node="${escapeHTML(runId)}" data-node="${escapeHTML(node?.id || '')}"`;
  const retryLabel = recovery?.newRun ? lfT('修复后重试原运行', 'Retry this run after repair') : lfT('重试当前节点', 'Retry this step');
  const retry = `<button type="button" class="button ${recovery?.newRun ? 'ghost' : 'primary'} small" ${retryAction} data-i18n-data>${retryLabel}</button>`;
  const issue = (state.data.issues || []).find((item) => item.id === (run?.executionContext?.issueId || issueIdForRun(runId)));
  const allowed = canDecideRun(run) && !run?.cancelRequested && !(issue && issueExecutionBlocked(issue));
  const actions = allowed
    ? `${field}<div class="ap-buttons">${recovery?.newRun && run ? restartWithCurrentConfigButtonHTML(run) : ''}${retry}</div>${advanced && run ? advancedScriptRecoveryHTML(run, node) : ''}`
    : '';
  return `<div class="approval-callout failed" data-human-context-root><div class="callout-head"><div class="callout-title-row"><span class="callout-badge failed">${lfT('执行异常', 'Execution problem')}</span><b class="callout-title" data-i18n-data>${waiting ? lfT('需要恢复执行', 'Execution recovery needed') : lfT('节点已失败', 'Step failed')}</b><span class="callout-node-name">${lfT('步骤：', 'Step: ')}<b data-i18n-data>${nodeTitle}</b></span></div></div><div class="callout-content">${sections.join('')}</div>${actions}${failureDiagnosticsHTML(nr?.error)}</div>`;
}

async function passFailedNode(runId?: string, nodeId?: string, fromEl?: (HTMLElement & { disabled?: boolean }) | null): Promise<void> {
  if (!runId || !nodeId || fromEl?.disabled) return;
  if (queuedRunActionBlocked(runId)) return;
  const matchedId = issueIdForRun(runId);
  const issue = (matchedId ? (state.data.issues || []).find((i) => i.id === matchedId) : undefined) || state.issueDetailData?.issue;
  const blocked = issue ? issueExecutionBlocked(issue) : '';
  if (blocked) {
    toast(blocked, 'err');
    return;
  }
  // /api/runs (list) responses are summaries with an empty workflowSnapshot
  // (see publicRun(run, summary=true) server-side), and failed runs never
  // start the live SSE stream that would otherwise backfill state.data.runs
  // with the full snapshot. So prefer whichever cached copy of this run
  // actually carries workflowSnapshot.nodes instead of trusting list order.
  const run = cachedRun(runId);
  const node = run?.workflowSnapshot?.nodes?.find((n) => n.id === nodeId);
  if (!canRecoverScript(run, node) || !run || !node) {
    toast(lfT('此节点当前无法跳过，请刷新后检查恢复选项。', 'This step cannot be skipped in its current state. Refresh to check recovery options.'), 'err');
    return;
  }
  const result = run.nodes?.[nodeId];
  const expected = { status: result?.status, attempt: result?.attempt || 0, reworkCount: result?.reworkCount || 0 };
  const name = node.name || nodeId;
  if (fromEl) fromEl.disabled = true;
  try {
    if (
      !(await afConfirm({
        title: lfT('确认跳过脚本', 'Confirm script override'),
        message: lfT(
          `请先确认「${name}」要求的结果已独立核对。继续会把脚本记为人工跳过，并立即执行下游步骤。`,
          `Verify the required results for “${name}” before proceeding. This records an override and immediately continues downstream.`
        ),
        messageData: true,
        confirmText: lfT('跳过脚本并继续', 'Skip script and continue'),
        isDanger: true,
      }))
    ) {
      return;
    }
    await api(`/api/runs/${encodeURIComponent(runId)}/pass`, {
      method: 'POST',
      body: JSON.stringify(withHumanContext({ nodeId, expected, context: readHumanContext(fromEl) })),
    });
    toast(lfT('已记录人工跳过，流程继续', 'Override recorded. The run continues.'), 'ok');
    startLiveRun(runId);
    Promise.all([refreshIssues(), refreshRuns(true)]).catch(() => {});
    void renderApprovals(true);
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  } catch (e) {
    toast((e as Error).message, 'err');
  } finally {
    if (fromEl) fromEl.disabled = false;
  }
}

function restoredSOPResumeNode(run: RunRecord | null | undefined): WorkflowNode | null {
  if (!run?.pauseRequested || run.workflowSnapshot?.collaborationMode === 'group') return null;
  const event = [...(run.events || [])].reverse().find((e) => e.type === 'group.sop_restored');
  if (!event?.nodeId) return null;
  const nr = run.nodes?.[event.nodeId];
  if (nr?.status !== 'pending' || nr.activity !== '切回 SOP，等待继续') return null;
  return run.workflowSnapshot?.nodes?.find((n) => n.id === event.nodeId) || null;
}

function pausedWorkflowNodes(run: RunRecord | null | undefined): WorkflowNode[] {
  const wf = (state.data.workflows || []).find((w) => w.id === run?.workflowId);
  const current = run?.workflowSnapshot?.nodes?.length ? run.workflowSnapshot : wf || state.workflow || run?.workflowSnapshot;
  const nodes = current?.nodes || [];
  let paused = nodes.filter((node) => {
    const nr = run?.nodes?.[node.id];
    return nr?.status === 'waiting_approval' && String(nr.activity || '').includes('用户暂停');
  });
  const restored = restoredSOPResumeNode(run);
  if (!paused.length && restored) paused = [restored];
  if (!paused.length && run?.pauseRequested) {
    paused = nodes.filter((node) => run?.nodes?.[node.id]?.status === 'waiting_approval');
  }
  return paused;
}

function isRunPausedForAgent(run: RunRecord | null | undefined): boolean {
  return pausedWorkflowNodes(run).some((node) => !isScriptWorkflowNode(node));
}

function refreshRunSOPButtonHTML(run: RunRecord | null | undefined): string {
  if (
    !run ||
    !['waiting', 'failed', 'cancelled', 'succeeded'].includes(run.status || '') ||
    Object.values(run.nodes || {}).some((n) => ['running', 'pending_input'].includes(n?.status || ''))
  ) {
    return '';
  }
  const latest = (state.data.workflows || []).find((w) => w.id === run.workflowId);
  if (!latest) return '';
  const snapshot = run.workflowSnapshot?.id ? run.workflowSnapshot : cachedRun(run.id)?.workflowSnapshot;
  const current = snapshot?.id ? snapshot : null;
  if (!current) return '';
  const same = Number(latest.version || 0) === Number(current.version || 0) && Number(latest.revision || 0) === Number(current.revision || 0);
  if (same) return '';
  const version = `v${latest.version || 1} #${latest.revision || 0}`;
  return `<button class="button ghost small" data-refresh-run-sop="${escapeHTML(run.id)}">更新为最新 LOOP（${escapeHTML(version)}）</button>`;
}

function pausedRunPanelHTML(run: RunRecord, { advanced = false }: { advanced?: boolean } = {}): string {
  const paused = pausedWorkflowNodes(run);
  const agentPaused = paused.some((node) => !isScriptWorkflowNode(node));
  const scriptPaused = paused.some((node) => isScriptWorkflowNode(node));
  const pausedScriptNode = paused.find((node) => isScriptWorkflowNode(node));
  const restored = restoredSOPResumeNode(run);
  const idlePause = !paused.length && !restored;
  const detail = restored
    ? lfT(
        `将从「${escapeHTML(restored.name || restored.id)}」重新启动 LOOP，保留已完成的上游结果。已有文件和平台变更不会回退，后续节点将重新检查当前工作区。`,
        `The LOOP restarts from “${escapeHTML(restored.name || restored.id)}” and keeps the finished upstream results. Existing files and platform changes are not rolled back; later steps re-check the current workspace.`
      )
    : idlePause
      ? lfT(
          '当前没有被打断的步骤。继续后会接着执行尚未完成的节点；如果流程已经走完，运行会正常结束。',
          'No step was interrupted. Resuming continues with the steps that have not finished; if the LOOP already ran to the end, the run just completes.'
        )
      : agentPaused
        ? lfT(
            `Agent 将优先接续原有 CLI 对话；若暂停前尚未建立会话，则在原工作区重新启动${scriptPaused ? '；脚本会保留工作区并从头重新执行' : ''}。补充信息只会提供给 Agent。`,
            `The agent resumes its existing CLI conversation when possible; if there was none before the pause, it starts again in the same workspace${scriptPaused ? ', while scripts keep the workspace and rerun from the start' : ''}. Extra context is only given to the agent.`
          )
        : lfT('继续时会在当前工作区从头执行已暂停的脚本。', 'Resuming runs the paused script from the beginning in the current workspace.');
  const recovery = advanced && pausedScriptNode && !restored ? advancedScriptRecoveryHTML(run, pausedScriptNode) : '';
  const resumeLabel = '直接继续';
  return `<div class="approval-callout paused-run-callout" data-human-context-root><div class="callout-head"><div class="callout-title-row"><span class="callout-badge human">运行已暂停</span><b class="callout-title">流程已暂停执行</b></div></div><div class="callout-content"><p class="callout-text" data-i18n-data>${detail}</p></div>${agentPaused ? humanContextFieldHTML() : ''}<div class="ap-buttons"><button class="button primary" data-resume-paused="${escapeHTML(run.id)}">${resumeLabel}</button>${refreshRunSOPButtonHTML(run)}</div>${recovery}</div>`;
}

function approvalCalloutHTML(
  node: WorkflowNode | null | undefined,
  nr: RunNodeState | undefined,
  nodes?: WorkflowNode[],
  run: RunRecord | null | undefined = state.activeRun
): string {
  const stepList = nodes || state.activeRun?.workflowSnapshot?.nodes || [];
  if (run && !run.pauseRequested && runRecoveryKind(nr)) return failedNodeRecoveryCalloutHTML(run.id, node, nr, { run });
  const field = isScriptWorkflowNode(node)
    ? ''
    : humanContextFieldHTML(Boolean(nr?.gateResult?.actionRequired || nr?.gateResult?.findings?.length || node?.taskPrompt));
  const nodeTitle = escapeHTML(node?.name || node?.id || '当前节点');
  const gate = nr?.gateResult;
  const buttons = waitingActionButtons(run?.id || '', node?.id || '', nr, node, stepList, run, false);
  const title = turnsExhausted(nr) ? '对话轮次已用尽' : gate?.decision === 'human' ? '等待人工确认' : '需要人工判断';
  const actions = !nodeDecisionBlock(run, node?.id || '')
    ? buttons
      ? `${field}<div class="ap-buttons">${buttons}</div>${approvalActionScopeHTML(nr, node)}`
      : ''
    : runReadOnlyHTML(run, node?.id);
  const approvalKeyAttr = JSON.stringify([node?.id, nr?.attempt || 0, nr?.reworkCount || 0, gate?.decision || '']);
  return `<div class="approval-callout human" data-human-context-root data-run-approval="${escapeHTML(approvalKeyAttr)}"><div class="callout-head"><div class="callout-title-row"><span class="callout-badge human">待确认</span><b class="callout-title">${title}</b><span class="callout-node-name">${lfT('步骤：', 'Step: ')}<b data-i18n-data>${nodeTitle}</b></span></div></div>${approvalQuestionHTML(nr, run, node, node?.id)}${approvalReviewLinksHTML(run, node)}${actions}${humanGateSectionsHTML(nr)}</div>`;
}

async function retryWaitingNode(runId: string, nodeId: string, fromEl?: Element | null): Promise<void> {
  if (queuedRunActionBlocked(runId)) return;
  const matchedId = issueIdForRun(runId);
  const issue = (matchedId ? (state.data.issues || []).find((i) => i.id === matchedId) : undefined) || state.issueDetailData?.issue;
  const blocked = issue ? issueExecutionBlocked(issue) : '';
  if (blocked) {
    toast(blocked, 'err');
    return;
  }
  const nr = cachedRun(runId)?.nodes?.[nodeId];
  const reason = turnsExhausted(nr)
    ? '对话轮次用尽后人工确认重试'
    : nr?.status === 'failed' || runRecoveryKind(nr)
      ? '恢复执行，重试当前节点'
      : '人工确认重试本节点';
  const context = readHumanContext(fromEl);
  try {
    await requestRunActivation(runId, 'retry', withHumanContext({ nodeId, reason, context }));
    const run = await syncRunControlState(runId);
    toast(runControlToast(run, '已确认重试本节点'), 'ok');
    void renderApprovals(true);
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

async function declineRetry(runId: string, nodeId: string): Promise<void> {
  if (queuedRunActionBlocked(runId)) return;
  if (
    !(await afConfirm({
      title: '放弃重试确认',
      message: '确定不重试？本节点将失败，整条 LOOP 停止。',
      confirmText: '确认不重试',
      isDanger: true,
    }))
  ) {
    return;
  }
  try {
    await api(`/api/runs/${runId}/decline-retry`, { method: 'POST', body: JSON.stringify({ nodeId }) });
    toast('已选择不重试，节点失败', 'ok');
    void renderApprovals(true);
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

async function pauseRun(runId: string): Promise<void> {
  if (queuedRunActionBlocked(runId)) return;
  if (
    !(await afConfirm({
      title: lfT('暂停运行确认', 'Pause run'),
      message: lfT(
        '确定暂停当前运行？正在执行的节点会安全中断，工作区会保留，稍后可补充信息后继续。',
        'Pause this run? Running steps will be safely interrupted and the workspace will be preserved so you can add context and resume later.'
      ),
      confirmText: lfT('确认暂停', 'Pause'),
    }))
  ) {
    return;
  }
  try {
    await api(`/api/runs/${encodeURIComponent(runId)}/pause`, { method: 'POST' });
    patchCachedRun(runId, { pauseRequested: true });
    toast('已暂停', 'ok');
    startLiveRun(runId);
    paintRunControl(runId);
    Promise.all([refreshIssues(), refreshRuns(true)]).catch(() => {});
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

async function resumePausedRun(runId: string, fromEl?: Element | null): Promise<void> {
  if (queuedRunActionBlocked(runId)) return;
  const context = readHumanContext(fromEl);
  try {
    await requestRunActivation(runId, 'resume', { context });
    const run = await syncRunControlState(runId);
    toast(runControlToast(run, '已继续运行'), 'ok');
    Promise.all([refreshIssues(), refreshRuns(true)]).catch(() => {});
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

function patchCachedRun(runId: string, patch: Partial<RunRecord>): void {
  if (!runId || !patch) return;
  if (state.activeRun?.id === runId) state.activeRun = { ...state.activeRun, ...patch };
  if (state.issueDetailData?.run?.id === runId) state.issueDetailData.run = { ...state.issueDetailData.run, ...patch };
  const i = (state.data.runs || []).findIndex((r) => r.id === runId);
  if (i >= 0) state.data.runs[i] = { ...state.data.runs[i], ...patch };
}

function paintRunControl(runId: string): void {
  const run = state.activeRun?.id === runId ? state.activeRun : (state.data.runs || []).find((r) => r.id === runId);
  if (run && state.selectedRun === runId) renderRunDetail(run);
  renderRuns();
  if (state.drawerOpen && state.issueDetailData?.run?.id === runId) renderIssueDetailTab();
}

function bindPausedResumeActions(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-resume-paused]').forEach((button) => {
    const field = button.closest('[data-human-context-root]')?.querySelector<HTMLTextAreaElement>('[data-human-context]');
    const update = (): void => {
      button.textContent = String(field?.value || '').trim() ? '补充信息并继续' : '直接继续';
    };
    field?.addEventListener('input', update);
    update();
    button.onclick = () => void resumePausedRun(button.dataset.resumePaused || '', button);
  });
}

async function refreshRunSOP(runId: string): Promise<void> {
  let current: RunRecord | null = null;
  try {
    current = (await api(`/api/runs/${encodeURIComponent(runId)}`, { silent: true })) as RunRecord | null;
  } catch (e) {
    toast((e as Error).message, 'err');
    return;
  }
  const latest = (state.data.workflows || []).find((w) => w.id === current?.workflowId);
  if (!latest) {
    toast('未找到最新 LOOP', 'err');
    return;
  }
  if (
    Number(latest.version || 0) === Number(current?.workflowSnapshot?.version || 0) &&
    Number(latest.revision || 0) === Number(current?.workflowSnapshot?.revision || 0)
  ) {
    toast('当前运行已使用最新 LOOP');
    return;
  }
  if (
    !(await afConfirm({
      title: '更新 LOOP 确认',
      message: '确定把当前运行更新为最新 LOOP？已完成的同名节点和产物会保留，新节点会加入待执行；当前运行环境保持不变。',
      confirmText: '确认更新',
    }))
  ) {
    return;
  }
  try {
    await api(`/api/runs/${encodeURIComponent(runId)}/refresh-sop`, { method: 'POST' });
    const [run] = (await Promise.all([
      api(`/api/runs/${encodeURIComponent(runId)}`),
      refreshIssues(),
      refreshRuns(true),
    ])) as [RunRecord | null, unknown, unknown];
    if (run?.id) {
      const index = (state.data.runs || []).findIndex((r) => r.id === run.id);
      if (index >= 0) state.data.runs[index] = run;
      if (state.selectedRun === runId) {
        state.activeRun = run;
        renderRunDetail(run);
      }
    }
    if ($('#approvalsView')?.classList.contains('active')) await renderApprovals(true);
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
    toast('已更新为最新 LOOP', 'ok');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

function bindWaitingActions(root: ParentNode | null | undefined, run?: RunRecord | null): void {
  if (!root) return;
  bindReviewArtifactActions(root, run);
  root.querySelectorAll<HTMLElement>('[data-approve]').forEach((b) => {
    b.onclick = () => void approveRun(b.dataset.approve || '', b.dataset.node || '', b);
  });
  root.querySelectorAll<HTMLElement>('[data-reject]').forEach((b) => {
    b.onclick = () => void rejectRun(b.dataset.reject || '', b.dataset.node || '', b);
  });
  root.querySelectorAll<HTMLElement>('[data-retry-node]').forEach((b) => {
    b.onclick = () => void retryWaitingNode(b.dataset.retryNode || '', b.dataset.node || '', b);
  });
  root.querySelectorAll<HTMLElement>('[data-pass-node]').forEach((b) => {
    b.onclick = () => void passFailedNode(b.dataset.passNode, b.dataset.node, b as HTMLButtonElement);
  });
  root.querySelectorAll<HTMLElement>('[data-run-recovery-new]').forEach((b) => {
    b.onclick = () => restartWithCurrentConfig(b.dataset.runRecoveryNew || '');
  });
  root.querySelectorAll<HTMLElement>('[data-decline-retry]').forEach((b) => {
    b.onclick = () => void declineRetry(b.dataset.declineRetry || '', b.dataset.node || '');
  });
  bindPausedResumeActions(root);
  root.querySelectorAll<HTMLElement>('[data-refresh-run-sop]').forEach((b) => {
    b.onclick = () => void refreshRunSOP(b.dataset.refreshRunSop || '');
  });
}

function approvalItems(): RunRecord[] {
  const waiting = scopedRuns(
    (state.data.runs || []).filter((r) => {
      if (r.status !== 'waiting') return false;
      // Workspaces and retired groups never request LOOP approval.
      if (r.kind === 'workspace' || r.workflowSnapshot?.collaborationMode === 'group') return false;
      // 基线对齐不再等人确认：不进「待我确认」，由引擎自动合入。
      return r.workflowId !== 'scheduled-baseline-align' && r.workflowSnapshot?.id !== 'scheduled-baseline-align';
    })
  );
  const uid = state.currentUser && !state.currentUser.isGuest ? Number(state.currentUser.id) : 0;
  // 登录用户只看分派给自己的流程；responsibleUserId 为 0 的历史/无主流程对所有人可见，
  // 避免升级后旧数据被藏没（可用新增的「取消流程」清理）。
  if (!uid) return waiting;
  // 指定了确认人的人工门禁只进被指定人的「待我确认」，不再按运行责任人分派。
  return waiting.filter((r) => {
    const approvers = Object.values(r.nodes || {}).find((n) => n?.status === 'waiting_approval')?.approvers;
    if (approvers?.userIds?.length || approvers?.roles?.length) return approversAllow(approvers, r, uid);
    const rid = Number(r.executionContext?.responsibleUserId || 0);
    return rid === 0 || rid === uid;
  });
}

// /api/bootstrap 不带 runs，首屏单独拉一次，否则徽标要等进了「待我确认」才出现。
async function preloadApprovalBadge(): Promise<void> {
  try {
    const runs = await api('/api/runs', { silent: true });
    if (Array.isArray(runs)) {
      state.data.runs = runs as RunRecord[];
      updateApprovalBadge();
    }
  } catch {}
}

async function cancelRunFlow(runId: string): Promise<void> {
  if (
    !(await afConfirm({
      title: '取消流程确认',
      message: '确定取消该流程？取消后将不再出现在待我确认列表，对应需求可重新派发。',
      confirmText: '确认取消',
      isDanger: true,
    }))
  ) {
    return;
  }
  try {
    await api(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
    toast('流程已取消', 'ok');
    await renderApprovals();
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

async function approveRun(runId: string, nodeId: string, fromEl?: Element | null): Promise<void> {
  if (queuedRunActionBlocked(runId)) return;
  const run = cachedRun(runId);
  const node = run?.nodes?.[nodeId];
  if (!runAcceptsApproval(run) || (node && (node.status !== 'waiting_approval' || runRecoveryKind(node) || turnsExhausted(node)))) {
    toast(lfT('当前节点需要恢复或已经处理。请刷新运行。', 'This step needs recovery or has already been handled. Refresh the run.'), 'err');
    return;
  }
  try {
    await api(`/api/runs/${encodeURIComponent(runId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(withHumanContext({ nodeId, context: readHumanContext(fromEl) })),
    });
    toast('已批准，流程继续', 'ok');
    await renderApprovals();
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

async function rejectRun(runId: string, nodeId: string, fromEl?: HTMLElement | null): Promise<void> {
  if (queuedRunActionBlocked(runId)) return;
  const target = String(fromEl?.dataset?.target || '').trim();
  const targetName = String(fromEl?.dataset?.targetName || target).trim();
  if (!target) {
    toast(lfT('当前节点没有配置上游返工目标', 'This step has no upstream step to send work back to'), 'err');
    return;
  }
  const reason = await afPrompt({
    title: lfT(`退回上游「${targetName}」重做`, `Send work back to “${targetName}”`),
    titleData: true,
    message: lfT(
      `将重置「${targetName}」及其全部下游节点。请输入返工原因：`,
      `This resets “${targetName}” and everything after it. Enter the reason:`
    ),
    messageData: true,
    defaultValue: lfT('验证未通过，请上游修复后重新提交', 'Verification failed — fix it upstream and resubmit'),
  });
  if (reason === null || reason === undefined) return;
  try {
    await api(`/api/runs/${runId}/reject`, {
      method: 'POST',
      body: JSON.stringify(withHumanContext({ nodeId, targetId: target, reason, context: readHumanContext(fromEl) })),
    });
    toast(lfT(`已退回「${targetName}」，开始重跑后续流程`, `Sent back to “${targetName}”. Rerunning downstream`), 'ok', undefined, {
      data: true,
    });
    await renderApprovals();
    if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

function approvalStatusBadgeHTML(paused?: boolean): string {
  const [tone, icon, label] = paused ? ['neutral', 'pause', '已暂停'] : ['warn', 'pending-review', '待确认'];
  return `<span class="hui-badge" data-tone="${tone}" data-stage-icon="${icon}">${huiIcon(icon)}<span class="hui-badge-label">${label}</span></span>`;
}

// ---------- 批量处理 ----------
// 审批动作仍然是「每次运行 × 节点」一次判定；批量只是在页面上把同一组
// /approve、/reject 接口串行调用一遍，逐条收集结果，不合并、不跳过校验。
function approvalKey(runId: string, nodeId?: string): string {
  return `${runId}::${nodeId || ''}`;
}

function approvalSelection(): Set<string> {
  if (!(state.approvalSelection instanceof Set)) state.approvalSelection = new Set();
  return state.approvalSelection;
}

function approvalNodeDef(r: RunRecord): WorkflowNode | null {
  const nodeId = waitingNodeId(r);
  if (!nodeId) return null;
  return (r?.workflowSnapshot?.nodes || []).find((n) => n.id === nodeId) || null;
}

function approvalSelectable(r?: RunRecord | null): boolean {
  if (!r || r.status !== 'waiting' || !runAcceptsApproval(r)) return false;
  const nodeId = waitingNodeId(r);
  if (!nodeId) return false;
  const nr = r.nodes?.[nodeId];
  if (nodeDecisionBlock(r, nodeId)) return false;
  return nr?.status === 'waiting_approval' && !turnsExhausted(nr) && !runRecoveryKind(nr);
}

function approvalSelectedRuns(items: RunRecord[] | null | undefined): RunRecord[] {
  const selection = approvalSelection();
  return (items || []).filter((r) => approvalSelectable(r) && selection.has(approvalKey(r.id, waitingNodeId(r))));
}

function pruneApprovalSelection(items: RunRecord[] | null | undefined): Set<string> {
  const selection = approvalSelection();
  const valid = new Set((items || []).filter(approvalSelectable).map((r) => approvalKey(r.id, waitingNodeId(r))));
  for (const key of [...selection]) if (!valid.has(key)) selection.delete(key);
  if (valid.size < 2) selection.clear();
  return selection;
}

function approvalBatchEnabled(): boolean {
  return (state.approvalItems || []).filter(approvalSelectable).length >= 2;
}

function approvalSelectBoxHTML(r: RunRecord): string {
  if (!approvalSelectable(r) || !approvalBatchEnabled()) return '';
  const nodeId = waitingNodeId(r);
  const key = approvalKey(r.id, nodeId);
  const checked = approvalSelection().has(key) ? ' checked' : '';
  return `<label class="ap-batch-check" title="选中后可批量处理"><input type="checkbox" data-ap-select="${escapeHTML(r.id)}" data-ap-node="${escapeHTML(nodeId || '')}"${checked} aria-label="选中这条待确认"></label>`;
}

function approvalBatchBarHTML(items: RunRecord[] | null | undefined): string {
  const selectable = (items || []).filter(approvalSelectable);
  if (selectable.length < 2) return '';
  const chosen = approvalSelectedRuns(items);
  const all = chosen.length === selectable.length;
  const disabled = chosen.length ? '' : ' disabled';
  return `<label class="ap-batch-check ap-batch-all"><input type="checkbox" data-ap-select-all${all ? ' checked' : ''}>${lfT(`全选可审批的 ${selectable.length} 条`, `Select all ${selectable.length} approvable`)}</label><span class="ap-batch-count" data-ap-batch-count>${approvalBatchCountText(chosen.length)}</span><span class="ap-batch-tip">${lfT('逐条执行原有审批，结果会汇总', 'Each run is approved in turn; results are summed up')}</span><span class="ap-batch-actions"><button type="button" class="button ghost small" data-ap-batch-reject${disabled}>${lfT('批量退回上游', 'Send back upstream')}</button><button type="button" class="button primary small" data-ap-batch-approve${disabled}>${lfT('批量通过', 'Approve selected')}</button></span>`;
}

function approvalBatchCountText(n: number): string {
  return lfT(`已选 ${n} 条`, `${n} selected`);
}

// A bulk failure line pairs the LOOP name (user data, kept as typed) with the server error. The
// summary toast is marked as user data, so in English the error is translated here on its own.
function approvalFailureLine(run: RunRecord, err: unknown): string {
  const name = run?.workflowSnapshot?.name || run?.id || '';
  const msg = String((err as { message?: string } | null)?.message || err || '');
  return lfT(`${name}：${msg}`, `${name}: ${typeof window.lfTranslate === 'function' ? window.lfTranslate(msg) : msg}`);
}

function refreshApprovalBatchUI(): void {
  const items = state.approvalItems || [];
  const chosen = approvalSelectedRuns(items);
  const selectable = items.filter(approvalSelectable);
  document.querySelectorAll<HTMLInputElement>('#approvalList [data-ap-select]').forEach((box) => {
    const on = approvalSelection().has(approvalKey(box.dataset.apSelect || '', box.dataset.apNode));
    box.checked = on;
    box.closest('.ap-card')?.classList.toggle('is-selected', on);
  });
  const all = document.querySelector<HTMLInputElement>('#approvalBatch [data-ap-select-all]');
  if (all) all.checked = selectable.length > 0 && chosen.length === selectable.length;
  const count = document.querySelector('#approvalBatch [data-ap-batch-count]');
  if (count) count.textContent = approvalBatchCountText(chosen.length);
  document.querySelectorAll<HTMLButtonElement>('#approvalBatch [data-ap-batch-approve],#approvalBatch [data-ap-batch-reject]').forEach((b) => {
    b.disabled = !chosen.length;
  });
}

async function batchApproveApprovals(): Promise<void> {
  const items = approvalSelectedRuns(state.approvalItems || []);
  if (!items.length) {
    toast(lfT('请先勾选要批量通过的条目', 'Select the runs to approve first'), 'err');
    return;
  }
  if (
    !(await afConfirm({
      title: lfT(`批量通过 ${items.length} 条`, `Approve ${items.length} ${items.length === 1 ? 'run' : 'runs'}`),
      message: lfT(
        `将逐条批准这 ${items.length} 条运行当前的人工确认节点，批准后各自继续下游。批量通过不会携带卡片里填写的补充上下文。`,
        `This approves the current human gate of ${items.length} ${items.length === 1 ? 'run' : 'runs'} one by one, and each continues downstream. Bulk approve does not carry any extra context typed on the cards.`
      ),
      messageData: true,
      confirmText: lfT(`确认通过 ${items.length} 条`, `Approve ${items.length}`),
    }))
  ) {
    return;
  }
  const passed: string[] = [];
  const failed: string[] = [];
  for (const r of items) {
    const nodeId = waitingNodeId(r);
    try {
      await api(`/api/runs/${encodeURIComponent(r.id)}/approve`, { method: 'POST', body: JSON.stringify({ nodeId }) });
      passed.push(approvalKey(r.id, nodeId));
    } catch (e) {
      failed.push(approvalFailureLine(r, e));
    }
  }
  passed.forEach((key) => approvalSelection().delete(key));
  await renderApprovals(false);
  if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  if (!failed.length) {
    toast(lfT(`已批量通过 ${passed.length} 条`, `Approved ${passed.length} ${passed.length === 1 ? 'run' : 'runs'}`), 'ok', undefined, { data: true });
    return;
  }
  toast(
    lfT(
      `已通过 ${passed.length} 条，${failed.length} 条失败：${failed.slice(0, 3).join('；')}${failed.length > 3 ? '…' : ''}`,
      `Approved ${passed.length}, ${failed.length} failed: ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? '…' : ''}`
    ),
    'err',
    undefined,
    { data: true }
  );
}

async function batchRejectApprovals(): Promise<void> {
  const items = approvalSelectedRuns(state.approvalItems || []);
  if (!items.length) {
    toast(lfT('请先勾选要批量退回的条目', 'Select the runs to send back first'), 'err');
    return;
  }
  const nodesOf = (r: RunRecord): WorkflowNode[] => r.workflowSnapshot?.nodes || [];
  const withTarget = items
    .map((r) => ({ run: r, target: reworkTarget(approvalNodeDef(r), nodesOf(r), r.workflowSnapshot) }))
    .filter((x): x is { run: RunRecord; target: ApprovalReworkTarget } => !!x.target);
  if (!withTarget.length) {
    toast(lfT('选中的运行都没有配置上游返工目标，只能逐条处理', 'None of the selected runs has an upstream step to send work back to — handle them one by one'), 'err');
    return;
  }
  const reason = await afPrompt({
    title: lfT(`批量退回 ${withTarget.length} 条`, `Send back ${withTarget.length} ${withTarget.length === 1 ? 'run' : 'runs'}`),
    message: lfT(
      `将把这些运行分别退回到各自配置的上游节点重做，并重置其下游；未配置返工目标的 ${items.length - withTarget.length} 条会跳过。请输入统一的返工原因：`,
      `Each run goes back to its own upstream step and has its downstream reset; ${items.length - withTarget.length} without a rework target will be skipped. Enter one reason for all of them:`
    ),
    messageData: true,
    defaultValue: lfT('验证未通过，请上游修复后重新提交', 'Verification failed — fix it upstream and resubmit'),
    multiline: true,
    confirmText: lfT('批量退回', 'Send back'),
  });
  if (reason === null || reason === undefined || !String(reason).trim()) return;
  const rejected: string[] = [];
  const failed: string[] = [];
  for (const { run, target } of withTarget) {
    const nodeId = waitingNodeId(run);
    try {
      await api(`/api/runs/${encodeURIComponent(run.id)}/reject`, {
        method: 'POST',
        body: JSON.stringify({ nodeId, targetId: target.id, reason: String(reason).trim() }),
      });
      rejected.push(approvalKey(run.id, nodeId));
    } catch (e) {
      failed.push(approvalFailureLine(run, e));
    }
  }
  rejected.forEach((key) => approvalSelection().delete(key));
  await renderApprovals(false);
  if (state.drawerOpen && state.issueDetailData?.issue) openIssueDetail(state.issueDetailData.issue.id, 'sop');
  const skipped = items.length - withTarget.length;
  toast(
    lfT(
      `已退回 ${rejected.length} 条${skipped ? `，跳过 ${skipped} 条（无返工目标）` : ''}${failed.length ? `，${failed.length} 条失败：${failed.slice(0, 3).join('；')}` : ''}`,
      `Sent back ${rejected.length} ${rejected.length === 1 ? 'run' : 'runs'}${skipped ? `, skipped ${skipped} (no rework target)` : ''}${failed.length ? `, ${failed.length} failed: ${failed.slice(0, 3).join('; ')}` : ''}`
    ),
    failed.length ? 'err' : 'ok',
    undefined,
    { data: true }
  );
}

function bindApprovalBatch(): void {
  const host = $('#approvalBatch');
  if (!host) return;
  const selectAll = host.querySelector<HTMLInputElement>('[data-ap-select-all]');
  if (selectAll) {
    selectAll.onchange = () => {
      const selection = approvalSelection();
      (state.approvalItems || []).filter(approvalSelectable).forEach((r) => {
        const key = approvalKey(r.id, waitingNodeId(r));
        if (selectAll.checked) selection.add(key);
        else selection.delete(key);
      });
      refreshApprovalBatchUI();
    };
  }
  const approve = host.querySelector<HTMLElement>('[data-ap-batch-approve]');
  if (approve) approve.onclick = () => void batchApproveApprovals();
  const reject = host.querySelector<HTMLElement>('[data-ap-batch-reject]');
  if (reject) reject.onclick = () => void batchRejectApprovals();
}

// The decision / paused panels are shared with the issue drawer and run detail, so
// only the card shell changes here; #approvalsView CSS reorders their buttons.
function approvalCardHTML(r: RunRecord): string {
  const nodeId = waitingNodeId(r) || '';
  const node = r.workflowSnapshot?.nodes?.find((n) => n.id === nodeId);
  const task = (state.data.tasks || []).find((t) => t.runId === r.id);
  const issue = task && (state.data.issues || []).find((i) => i.id === task.issueId);
  const alignRun = r.workflowId === 'scheduled-baseline-align' || r.workflowSnapshot?.id === 'scheduled-baseline-align';
  const repoName = r.repository?.name;
  const title = alignRun
    ? `${repoName || lfT('定时任务', 'Scheduled task')} · ${lfT('确认对齐基线', 'Confirm baseline alignment')}`
    : issue?.title || workflowDisplayName((r.workflowSnapshot || {}) as WorkflowDefinition) || r.workflowId || '';
  const titleAttribute = issue?.title && !alignRun ? 'data-i18n-data' : 'data-i18n-skip';
  const key = alignRun
    ? '定时任务基线'
    : issue
      ? issueKeyFor(issue, (state.data.projects || []).find((p) => p.id === issue.projectId))
      : '未关联需求';
  const keyHTML = issue && !alignRun ? `<code class="ap-key">${escapeHTML(key)}</code>` : `<span class="ap-key">${escapeHTML(key)}</span>`;
  const sep = '<span class="ap-sep" aria-hidden="true">·</span>';
  const sideButton = issue
    ? `<button class="button ghost small" data-open-issue="${escapeHTML(issue.id)}">打开需求</button>`
    : `<button class="button ghost small" data-open-logs="${escapeHTML(r.id)}">${alignRun ? '查看对齐详情' : '排查日志'}</button>`;
  const more = canDecideRun(r)
    ? `<div class="ap-more"><button type="button" class="ap-more-toggle" data-ap-more title="更多操作" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false">${huiIcon('more-horizontal')}</button><div class="ap-more-menu" role="menu" hidden><button type="button" class="ap-menu-item danger" role="menuitem" data-cancel-run="${escapeHTML(r.id)}">${huiIcon('close')}<span>取消流程</span></button></div></div>`
    : '';
  const decision = r.pauseRequested
    ? canDecideRun(r)
      ? pausedRunPanelHTML(r)
      : humanDecisionPanelHTML(r.id, nodeId, r.nodes?.[nodeId], node, r.workflowSnapshot?.nodes || [], r)
    : humanDecisionPanelHTML(r.id, nodeId, r.nodes?.[nodeId], node, r.workflowSnapshot?.nodes || [], r);
  const overdue = approvalOverdue(r, nodeId);
  const noteKey = `${approvalKey(r.id, nodeId)}:${r.nodes?.[nodeId]?.attempt ?? 0}:${r.pauseRequested ? 'paused' : 'waiting'}`;
  const stepName = workflowStepDisplayName(r.workflowSnapshot as WorkflowDefinition | undefined, node);
  return `<div class="ap-card${approvalSelectable(r) && approvalSelection().has(approvalKey(r.id, waitingNodeId(r))) ? ' is-selected' : ''}" data-ap-note-key="${escapeHTML(noteKey)}"><div class="ap-card-head">${approvalSelectBoxHTML(r)}<div class="ap-main"><div class="ap-head"><b ${titleAttribute}>${escapeHTML(title)}</b>${approvalStatusBadgeHTML(r.pauseRequested)}</div><div class="ap-meta">${keyHTML}${sep}${approvalStepMetaHTML(r.pauseRequested, stepName)}${sep}<span${overdue ? ' class="approval-overdue"' : ''} data-i18n-data>${waitingForText(r, nodeId)}</span></div></div><div class="ap-side">${sideButton}${!r.pauseRequested ? refreshRunSOPButtonHTML(r) : ''}${more}</div></div>${decision ? `<div class="ap-body">${decision}</div>` : ''}</div>`;
}

function closeApprovalMoreMenus(except?: Element | null): void {
  document.querySelectorAll('#approvalsView .ap-more.is-open').forEach((more) => {
    if (more === except) return;
    more.classList.remove('is-open');
    more.querySelector('.ap-more-menu')?.setAttribute('hidden', '');
    more.querySelector('[data-ap-more]')?.setAttribute('aria-expanded', 'false');
  });
}

let approvalMoreMenusBound = false;
function bindApprovalMoreMenus(host: ParentNode): void {
  host.querySelectorAll<HTMLElement>('[data-ap-more]').forEach((toggle) => {
    toggle.onclick = () => {
      const more = toggle.closest('.ap-more');
      if (!more) return;
      const open = !more.classList.contains('is-open');
      closeApprovalMoreMenus(more);
      more.classList.toggle('is-open', open);
      const menu = more.querySelector<HTMLElement>('.ap-more-menu');
      if (menu) menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    };
  });
  if (approvalMoreMenusBound) return;
  approvalMoreMenusBound = true;
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('#approvalsView .ap-more')) closeApprovalMoreMenus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector('#approvalsView .ap-more.is-open');
    if (!open) return;
    const hadFocus = open.contains(document.activeElement);
    closeApprovalMoreMenus();
    if (hadFocus) open.querySelector<HTMLElement>('[data-ap-more]')?.focus();
  });
  document.addEventListener(
    'scroll',
    (e) => {
      if (!(e.target instanceof Element && e.target.closest('.ap-more-menu'))) closeApprovalMoreMenus();
    },
    true
  );
}

async function renderApprovals(background = false): Promise<void> {
  if (!background) {
    try {
      const ticket = issueSnapshotTicket();
      const [runs, tasks, issues] = (await Promise.all([api('/api/runs'), api('/api/tasks'), api('/api/issues')])) as unknown as [
        RunRecord[],
        TaskRecord[],
        IssueRecord[],
      ];
      applyIssueSnapshot(ticket, { runs, tasks, issues });
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  }
  const items = (
    await Promise.all(
      approvalItems().map(async (summary) => {
        const cached = mergeCachedApprovalRun(cachedRun(summary.id), summary);
        if (cached) return cached;
        try {
          const full = (await api(`/api/runs/${encodeURIComponent(summary.id)}`, { silent: true })) as RunRecord | null;
          if (full?.id) {
            const index = (state.data.runs || []).findIndex((r) => r.id === full.id);
            if (index >= 0) state.data.runs[index] = full;
            return full;
          }
        } catch {}
        return summary;
      })
    )
  ).filter((r) => r.status === 'waiting');
  $('#approvalLiveState')?.classList.toggle('active', items.length > 0);
  const updated = $('#approvalLiveState [data-updated]');
  if (updated) updated.textContent = `更新于 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
  updateApprovalBadge();
  paintApprovalReminderButton();
  const overdue = items.filter((run) => approvalOverdue(run)).length;
  const stats = $('#approvalStats');
  if (stats) {
    stats.innerHTML = `<span class="issue-stat"><b>${items.length}</b> 条待确认</span>${overdue ? `<span class="issue-stat approval-overdue" data-i18n-data>${lfT(`${overdue} 条等待超过 1 小时`, `${overdue} waiting at least an hour`)}</span>` : ''}`;
  }
  state.approvalItems = items;
  pruneApprovalSelection(items);
  const batch = $('#approvalBatch');
  if (batch) {
    batch.innerHTML = approvalBatchBarHTML(items);
    batch.hidden = !batch.innerHTML;
    bindApprovalBatch();
  }
  const host = $('#approvalList');
  if (!host) return;
  const drafts = new Map<string, ApprovalNoteDraft>();
  host.querySelectorAll<HTMLElement>('[data-ap-note-key]').forEach((card) => {
    const field = card.querySelector<HTMLTextAreaElement>('[data-human-context]');
    if (field && card.dataset.apNoteKey) {
      drafts.set(card.dataset.apNoteKey, {
        value: field.value,
        focused: document.activeElement === field,
        start: field.selectionStart,
        end: field.selectionEnd,
        direction: field.selectionDirection,
      });
    }
  });
  host.innerHTML =
    items.map(approvalCardHTML).join('') ||
    `<div class="approval-empty"><div class="empty-box"><span class="ap-empty-icon">${huiIcon('check')}</span><b>没有需要你拍板的需求</b><p>流程停在人工确认节点时会出现在这里。</p></div></div>`;
  host.querySelectorAll<HTMLElement>('[data-ap-note-key]').forEach((card) => {
    const draft = card.dataset.apNoteKey ? drafts.get(card.dataset.apNoteKey) : undefined;
    const field = card.querySelector<HTMLTextAreaElement>('[data-human-context]');
    if (!draft || !field) return;
    field.value = draft.value;
    if (draft.focused) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(draft.start, draft.end, draft.direction || undefined);
    }
  });
  host.querySelectorAll<HTMLElement>('[data-open-issue]').forEach((b) => {
    b.onclick = () => openIssueDetail(b.dataset.openIssue || '', 'sop');
  });
  host.querySelectorAll<HTMLElement>('[data-open-logs]').forEach((b) => {
    b.onclick = () => openRunFromId(b.dataset.openLogs || '', { forceRuns: true });
  });
  host.querySelectorAll<HTMLElement>('[data-cancel-run]').forEach((b) => {
    b.onclick = () => {
      closeApprovalMoreMenus();
      void cancelRunFlow(b.dataset.cancelRun || '');
    };
  });
  bindApprovalMoreMenus(host);
  host.querySelectorAll<HTMLInputElement>('[data-ap-select]').forEach((box) => {
    box.onchange = () => {
      const key = approvalKey(box.dataset.apSelect || '', box.dataset.apNode);
      if (box.checked) approvalSelection().add(key);
      else approvalSelection().delete(key);
      refreshApprovalBatchUI();
    };
  });
  bindWaitingActions(host);
}
