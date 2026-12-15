// Compact LOOP Bot settings and the shared AI schedule/assistant notification editor.
interface NotificationBotCacheEntry {
  bots: NotificationBot[];
  error: string;
}

interface NotificationEditorOptions {
  projectId: string;
  sourceType?: string;
  kind?: string;
}

interface NotificationHostElement extends HTMLElement {
  _notificationEditorRevision?: number;
}

interface NotificationPreviewResponse {
  content: string;
}

const nodeBotCache = new Map<string, NotificationBotCacheEntry>();
const notificationBotRequests = new Map<string, Promise<void>>();
const defaultAIInstruction = '用简洁自然的语气总结本次实际完成的事项、已有验证结果和后续需要关注的事情。不要包含凭据、原始日志或无关上下文。';

function notificationErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message?: unknown }).message ?? '');
  }
  return '';
}

// Bot and chat names stay as typed; the chat type and state come from the data, not from the text.
function notificationBotLabel(bot: NotificationBot, showDisabled?: boolean): string {
  const target = bot.target
    ? `${bot.target.type === 'group' ? lfT('群聊', 'Group') : lfT('单聊', 'Direct')}${lfT('：', ': ')}${escapeHTML(bot.target.name)}`
    : lfT('未绑定聊天', 'No chat linked');
  return `${escapeHTML(bot.name)} · ${target}${showDisabled && !bot.enabled ? lfT('（停用）', ' (disabled)') : ''}`;
}

function notificationPayload(bindings: NotificationBinding[] | null | undefined): NotificationBinding[] {
  return (bindings || []).map((b) => ({
    botId: b.botId || '',
    events: [...(b.events || [])],
    template: b.template || '',
    scope: b.scope || '',
    contentMode: b.contentMode || 'template',
    aiInstruction: b.aiInstruction || '',
    waitingPolicy: b.waitingPolicy || 'actionable',
    ...(b.mentions ? {
      mentions: {
        userIds: [...(b.mentions.userIds || [])],
        mobiles: [...(b.mentions.mobiles || [])],
        all: !!b.mentions.all,
      },
    } : {}),
  }));
}

function notificationMentionList(text: string | null | undefined): string[] {
  return String(text || '').split(/[\s,，;；、]+/).map((s) => s.trim()).filter(Boolean);
}

const MENTION_CAPABLE_CHANNELS = new Set(['wecom_webhook', 'slack_webhook', 'discord_webhook', 'webhook']);

function notificationMentionsHTML(binding: { mentions?: NotificationMentions | null }, bot?: NotificationBot, hint?: string): string {
  const ch = bot?.channel || '';
  if (!MENTION_CAPABLE_CHANNELS.has(ch)) return '';
  const m = binding.mentions || {};
  const usesMobiles = ch === 'wecom_webhook';
  const idPlaceholder = ch === 'slack_webhook'
    ? lfT('每行一个 Slack User ID，例如 U012AB3CD', 'One Slack user ID per line, e.g. U012AB3CD')
    : ch === 'discord_webhook'
    ? lfT('每行一个 Discord User ID，例如 123456789012345678', 'One Discord user ID per line, e.g. 123456789012345678')
    : ch === 'webhook'
    ? lfT('每行一个成员 ID（传入 mentions.userIds）', 'One identifier per line (passed in mentions.userIds)')
    : lfT('每行一个，例如 zhangsan', 'One per line, e.g. zhangsan');
  const allLabel = ch === 'slack_webhook'
    ? lfT('提醒频道成员（<!channel>）', 'Notify channel (<!channel>)')
    : ch === 'discord_webhook'
    ? lfT('提醒所有人（@everyone）', 'Remind everyone (@everyone)')
    : lfT('提醒所有人（@所有人）', 'Remind everyone (@all)');
  const defaultHint = ch === 'wecom_webhook'
    ? lfT('这条通知发出时 @ 这些成员，全部留空则不提醒任何人。', 'These members are @-mentioned when this notification is sent; leave everything empty to remind no one. ') + lfT('UserID 是成员在企业微信通讯录里的账号：管理员在企业微信管理后台打开「通讯录」→ 成员详情，「账号」一栏就是 UserID；不知道账号时直接填手机号。', 'A user ID is the member’s account in the WeCom directory: in the WeCom admin console, open Contacts and then the member; the Account field is the user ID. If you don’t know it, enter a phone number instead.')
    : lfT('这条通知发出时提醒这些成员，全部留空则不提醒任何人。', 'These members are mentioned when this notification is sent; leave empty to mention no one.');
  return `<fieldset class="notification-mentions" data-notification-mentions><legend>${lfT('提醒成员（选填）', 'Remind members (optional)')}</legend><label>${lfT('成员 UserID', 'Member user IDs')}<textarea class="input" rows="2" data-mention-user-ids placeholder="${idPlaceholder}">${escapeHTML((m.userIds || []).join('\n'))}</textarea></label>${usesMobiles ? `<label>${lfT('手机号', 'Phone numbers')}<textarea class="input" rows="2" data-mention-mobiles placeholder="${lfT('每行一个', 'One per line')}">${escapeHTML((m.mobiles || []).join('\n'))}</textarea></label>` : ''}<label class="bot-check"><input type="checkbox" data-mention-all ${m.all ? 'checked' : ''}>${allLabel}</label><p class="prop-hint">${hint || defaultHint}</p></fieldset>`;
}

function bindNotificationMentions(scope: Element, binding: { mentions?: NotificationMentions | null }, onChange: () => void): void {
  const box = scope.querySelector<HTMLElement>('[data-notification-mentions]');
  if (!box) return;
  const update = () => {
    const userIdsInput = box.querySelector<HTMLTextAreaElement>('[data-mention-user-ids]');
    const mobilesInput = box.querySelector<HTMLTextAreaElement>('[data-mention-mobiles]');
    const allCheckbox = box.querySelector<HTMLInputElement>('[data-mention-all]');
    const userIds = notificationMentionList(userIdsInput?.value);
    const mobiles = notificationMentionList(mobilesInput?.value);
    const all = !!allCheckbox?.checked;
    if (userIds.length || mobiles.length || all) binding.mentions = { userIds, mobiles, all };
    else delete binding.mentions;
    onChange();
  };
  box.addEventListener('input', update);
  box.addEventListener('change', update);
}

function notificationUsesAI(binding: NotificationBinding): boolean {
  return binding.contentMode === 'ai' || !!binding.aiInstruction || /\{\{\s*ai\./.test(binding.template || '');
}

function notificationVariables(sourceType?: string): string[] {
  return sourceType === 'run'
    ? ['issue.title', 'project', 'workflow', 'node', 'status', 'url', 'input', 'result', 'error', 'ai.summary', 'ai.title', 'ai.body']
    : ['task.name', 'project', 'status', 'url', 'result', 'error', 'ai.summary', 'ai.title', 'ai.body'];
}

function loadNotificationBots(projectId: string): Promise<void> {
  const existing = notificationBotRequests.get(projectId);
  if (existing) return existing;
  const request = api<NotificationBot[]>(`/api/notification-bots?projectId=${encodeURIComponent(projectId)}`, { silent: true })
    .then((bots) => {
      nodeBotCache.set(projectId, { bots, error: '' });
    })
    .catch((e: unknown) => {
      nodeBotCache.set(projectId, { bots: [], error: notificationErrorMessage(e) });
    })
    .finally(() => {
      notificationBotRequests.delete(projectId);
    });
  notificationBotRequests.set(projectId, request);
  return request;
}

function normalizeWorkflowNotifications(wf: WorkflowDefinition): void {
  const legacy = (wf.nodes || []).flatMap((n) => n.notifications || []);
  const binding = (wf.notifications || [])[0] || legacy.find((b) => b.scope === 'run') || legacy[0];
  wf.notifications = binding
    ? [{
      ...binding,
      scope: 'run',
      events: ['succeeded'],
      contentMode: 'ai',
      template: binding.scope === 'run' ? binding.template || '' : '',
      aiInstruction: binding.scope === 'run' ? binding.aiInstruction || '' : '',
    }]
    : [];
  (wf.nodes || []).forEach((n) => {
    delete n.notifications;
  });
}

// Chinese insertion buttons explain the existing English template variables.
const sopNotificationFields: ReadonlyArray<readonly [string, string, string]> = [
  ['issue.title', '需求名称', '例如：登录校验优化'],
  ['workflow', 'LOOP 名称', '例如：需求交付流程'],
  ['ai.body', '完成汇报', '独立 AI 根据本次输出与产物编写的整体报告'],
  ['url', '查看详情', '本次运行的详情链接'],
  ['project', '项目名称', '当前 LOOP 所属项目'],
  ['ai.summary', '简短摘要', '完成汇报的精简内容'],
  ['ai.title', '汇报标题', '本次完成汇报的标题'],
  ['status', '完成状态', '例如：LOOP 已完成'],
  ['result', '节点执行结果', '各节点的执行结果汇总'],
  ['issue.id', '需求编号', '关联需求的内部编号'],
  ['node', '节点名称', '完成汇报中为“全部节点”'],
  ['input', '任务输入', '本次运行接收的任务内容'],
  ['error', '错误说明', '完成时通常为空'],
  ['task.name', '定时任务名称', '仅定时任务有此信息'],
];

function sopNotificationFieldButtons(fields: ReadonlyArray<readonly [string, string, string]>): string {
  return fields.map(([key, label, description]) => `<button type="button" class="button ghost small" data-sop-notification-field="${escapeHTML(key)}" title="${escapeHTML(description)}">＋ ${escapeHTML(label)}</button>`).join('');
}

const recommendedSOPNotificationTemplate = '需求「{{issue.title}}」已完成\n\n{{ai.body}}\n\n{{url}}';

function sopNotificationHTML(bindings: NotificationBinding[], options: NotificationEditorOptions): string {
  const cached = nodeBotCache.get(options.projectId);
  const bots = cached?.bots || [];
  const binding = bindings[0];
  return `<label>通知 Bot<select class="select" data-sop-notification-bot><option value="">不启用通知</option>${binding?.botId && !bots.some((b) => b.id === binding.botId) ? `<option value="${escapeHTML(binding.botId)}" selected>Bot 不可访问，请重新选择</option>` : ''}${bots.map((b) => `<option value="${escapeHTML(b.id)}" ${binding?.botId === b.id ? 'selected' : ''} ${!b.enabled || !b.target ? 'disabled' : ''} data-i18n-skip>${notificationBotLabel(b)}</option>`).join('')}</select></label><div class="notification-config-head"><span>${cached?.error ? escapeHTML(cached.error) : !cached ? '正在获取本项目 Bot…' : lfT('选中后提醒失败和待人工处理。节点待确认满 1 小时会提醒一次，LOOP 完成后也会发送汇报。', 'Get notified when a step fails or needs review. The Bot follows up after one hour of waiting and sends a report when the LOOP finishes.')}</span><button type="button" class="button ghost small" data-notification-refresh>刷新 Bot</button><button type="button" class="button ghost small" data-notification-manage>Bot 管理</button></div>${binding ? notificationMentionsHTML(binding, bots.find((b) => b.id === binding.botId), lfT('LOOP 完成汇报和各节点的失败、待人工处理提醒都 @ 这些成员，全部留空则不提醒任何人。某个节点要提醒别人时，在画布上选中该节点，在「提醒成员」里单独填写。', 'The LOOP completion report and every step’s failure and review reminders @-mention these members; leave everything empty to remind no one. To remind someone else for one step, select it on the canvas and fill in its Remind members section. ')) : ''}${binding ? `<p class="prop-hint">LOOP 完成后使用所选 Bot 配置的 CLI 模型单独生成整体报告，凭据沿用本次 LOOP 执行身份。缺少凭据或生成失败时发送标准完成消息。</p><details data-sop-notification-custom><summary>自定义完成汇报（选填）</summary><label>AI 编写要求<textarea class="input" rows="3" data-sop-notification-instruction placeholder="${escapeHTML(defaultAIInstruction)}">${escapeHTML(binding.aiInstruction || '')}</textarea></label><div class="sop-message-compose"><div class="sop-message-edit"><div class="sop-message-help"><b>完成消息</b><p class="prop-hint">直接写想说的话，点击下面的内容即可插入。按钮会插入英文占位符，发送时自动替换为实际内容，不需要手动记忆或输入。留空则使用默认汇报。</p><div class="sop-message-fields">${sopNotificationFieldButtons(sopNotificationFields.slice(0, 4))}<button type="button" class="button ghost small" data-sop-notification-recommended>用推荐格式</button></div><details class="sop-more-fields"><summary>更多可插入内容</summary><div class="sop-message-fields">${sopNotificationFieldButtons(sopNotificationFields.slice(4, 10))}</div><p class="prop-hint">项目名称是当前项目，简短摘要是完成汇报的精简内容，节点执行结果会汇总各步骤的输出。</p></details></div><label>消息内容<textarea class="input" rows="5" data-sop-notification-template placeholder="留空使用默认汇报。也可以点击「用推荐格式」，再修改文案。">${escapeHTML(binding.template || '')}</textarea></label></div><div class="sop-notification-example"><div><b>接收者看到的消息示例</b><small>示例数据 · 不发送通知</small></div><div class="markdown-body" data-sop-notification-preview aria-live="polite">展开后加载示例…</div><p class="prop-hint">以示例需求「登录校验优化」展示。实际内容会替换为本次需求和执行结果；AI 编写要求在实际执行时生效。</p></div></div><p class="prop-hint">独立 AI 汇总所有节点的输出、验证信息和历史产物，提炼需求的整体成果。以上设置仅影响完成汇报，失败与待人工提醒始终使用标准消息。</p></details>` : ''}`;
}

function mountSOPNotificationEditor(
  host: NotificationHostElement,
  bindings: NotificationBinding[],
  options: NotificationEditorOptions,
  onChange: () => void,
): void {
  const revision = (host._notificationEditorRevision || 0) + 1;
  host._notificationEditorRevision = revision;
  const expanded = host.querySelector<HTMLDetailsElement>('[data-sop-notification-custom]')?.open;
  host.innerHTML = sopNotificationHTML(bindings, options);
  const details = host.querySelector<HTMLDetailsElement>('[data-sop-notification-custom]');
  if (details) details.open = !!expanded;
  const reload = () => {
    if (host.isConnected && host._notificationEditorRevision === revision) {
      mountSOPNotificationEditor(host, bindings, options, onChange);
    }
  };
  if (!nodeBotCache.has(options.projectId)) loadNotificationBots(options.projectId).then(reload);
  const refreshBtn = host.querySelector<HTMLButtonElement>('[data-notification-refresh]');
  if (refreshBtn) {
    refreshBtn.onclick = () => {
      nodeBotCache.delete(options.projectId);
      loadNotificationBots(options.projectId).then(reload);
    };
  }
  const manageBtn = host.querySelector<HTMLButtonElement>('[data-notification-manage]');
  if (manageBtn) manageBtn.onclick = () => switchView('bots');
  if (bindings[0]) bindNotificationMentions(host, bindings[0], onChange);
  const sopBotSelect = host.querySelector<HTMLSelectElement>('[data-sop-notification-bot]');
  if (sopBotSelect) {
    sopBotSelect.onchange = (e: Event) => {
      const old = bindings[0];
      const botId = (e.target as HTMLSelectElement).value;
      bindings.splice(0, bindings.length, ...(botId ? [{
        botId,
        scope: 'run',
        events: ['succeeded'],
        contentMode: 'ai',
        template: old?.template || '',
        aiInstruction: old?.aiInstruction || '',
      }] : []));
      onChange();
      mountSOPNotificationEditor(host, bindings, options, onChange);
    };
  }
  let timer: ReturnType<typeof setTimeout> | undefined = undefined;
  let previewVersion = 0;
  const preview = () => {
    clearTimeout(timer);
    const version = ++previewVersion;
    if (!details?.open || !bindings[0]) return;
    const output = host.querySelector<HTMLElement>('[data-sop-notification-preview]');
    if (output) output.textContent = '正在更新示例…';
    timer = setTimeout(async () => {
      if (!host.isConnected || host._notificationEditorRevision !== revision) return;
      try {
        const result = await api<NotificationPreviewResponse>('/api/notification-preview', {
          method: 'POST',
          silent: true,
          body: JSON.stringify({
            projectId: options.projectId,
            binding: notificationPayload([bindings[0]])[0],
            sourceType: 'run',
          }),
        });
        if (host.isConnected && host._notificationEditorRevision === revision && version === previewVersion && output) {
          output.innerHTML = renderMarkdown(result.content);
        }
      } catch (e) {
        if (host.isConnected && host._notificationEditorRevision === revision && version === previewVersion && output) {
          output.textContent = notificationErrorMessage(e);
        }
      }
    }, 250);
  };
  details?.addEventListener('toggle', () => {
    if (details.open) preview();
  });
  const area = host.querySelector<HTMLTextAreaElement>('[data-sop-notification-template]');
  const update = () => {
    if (!bindings[0] || !area) return;
    bindings[0].template = area.value;
    bindings[0].contentMode = 'ai';
    onChange();
    preview();
  };
  area?.addEventListener('input', update);
  host.querySelectorAll<HTMLButtonElement>('[data-sop-notification-field]').forEach((button) => {
    button.onclick = () => {
      const field = sopNotificationFields.find((f) => f[0] === button.dataset.sopNotificationField);
      if (!field || !area) return;
      area.focus();
      area.setRangeText(`{{${field[0]}}}`, area.selectionStart, area.selectionEnd, 'end');
      update();
    };
  });
  host.querySelector('[data-sop-notification-recommended]')?.addEventListener('click', () => {
    if (!area) return;
    area.value = recommendedSOPNotificationTemplate;
    area.focus();
    update();
  });
  host.querySelector('[data-sop-notification-instruction]')?.addEventListener('input', (e: Event) => {
    if (!bindings[0]) return;
    bindings[0].aiInstruction = (e.target as HTMLTextAreaElement).value;
    bindings[0].contentMode = 'ai';
    onChange();
    preview();
  });
  if (expanded) preview();
}

function notificationBindingsHTML(bindings: NotificationBinding[], options: NotificationEditorOptions): string {
  const cached = nodeBotCache.get(options.projectId);
  const bots = cached?.bots || [];
  const task = options.sourceType !== 'run';
  const node = options.kind === 'node';
  const sop = options.kind === 'sop';
  return `<div class="notification-config-head"><span>${task ? '执行成功或失败后，通知 Bot 已绑定的聊天' : node ? '仅在需要介入时发送标准提醒' : '整个 LOOP 完成后，汇总所有节点的状态与结果'}</span><button type="button" class="button ghost small" data-notification-refresh>刷新 Bot</button><button type="button" class="button ghost small" data-notification-manage>Bot 管理</button></div>${cached?.error ? `<p role="alert" class="notification-config-error">${escapeHTML(cached.error)}</p>` : ''}${!cached ? '<p class="prop-hint">正在获取本项目机器人…</p>' : ''}${(bindings || []).map((binding, index) => `<section class="notification-config-card" data-notification-index="${index}"><div class="notification-config-title"><b>${lfT(`通知 ${index + 1}`, `Notification ${index + 1}`)}</b><button type="button" class="button ghost small danger" data-notification-remove>移除</button></div><label>通知 Bot<select class="select" data-notification-bot><option value="">选择已绑定聊天的 Bot</option>${binding.botId && !bots.some((b) => b.id === binding.botId) ? `<option value="${escapeHTML(binding.botId)}" selected>Bot 已删除或不可访问，请重新选择</option>` : ''}${bots.map((bot) => `<option value="${escapeHTML(bot.id)}" ${binding.botId === bot.id ? 'selected' : ''} ${!bot.enabled || !bot.target ? 'disabled' : ''} data-i18n-skip>${notificationBotLabel(bot, true)}</option>`).join('')}</select></label>${task ? `<label>触发条件</label><div class="bot-trigger-options">${[['succeeded', '执行成功'], ['failed', '执行失败']].map(([value, label]) => `<label><input type="checkbox" data-notification-event="${value}" ${(binding.events || []).includes(value) ? 'checked' : ''}>${label}</label>`).join('')}</div>` : ''}${notificationMentionsHTML(binding, bots.find((b) => b.id === binding.botId))}<label>内容方式<select class="select" data-notification-mode><option value="template" ${binding.contentMode !== 'ai' ? 'selected' : ''}>自定义模板，可插入 AI 内容</option><option value="ai" ${binding.contentMode === 'ai' ? 'selected' : ''}>AI 编写整段通知</option></select></label><div class="notification-presets"><span>快速开始</span><button type="button" class="button ghost small" data-notification-preset="progress">简洁进展</button><button type="button" class="button ghost small" data-notification-preset="complete">完成消息</button><button type="button" class="button ghost small" data-notification-preset="ai">AI 汇报</button></div><label>${binding.contentMode === 'ai' ? '消息结构（选填）' : '消息模板'}<textarea class="input" rows="5" data-notification-template placeholder="${binding.contentMode === 'ai' ? '留空由 AI 编写标题和正文，也可用变量调整结构' : '自由编写标题和正文，例如：需求「{{issue.title}}」的流程已完成'}">${escapeHTML(binding.template || '')}</textarea></label><div class="notification-variable-buttons">${notificationVariables(options.sourceType).filter((name) => !sop || !['node', 'input', 'error'].includes(name)).map((name) => `<button type="button" data-notification-variable="${name}" title="插入 {{${name}}}">{{${name}}}</button>`).join('')}</div>${notificationUsesAI(binding) ? `<label>AI 编写要求<textarea class="input" rows="3" data-notification-instruction placeholder="${escapeHTML(defaultAIInstruction)}">${escapeHTML(binding.aiInstruction || '')}</textarea></label><p class="prop-hint">${sop ? '汇总各节点生成的 AI 报告、执行状态和结果；未生成 AI 报告的节点使用执行结果。' : '复用定时任务的 AI 输出；未生成通知内容时使用执行结果或状态摘要。'}重试不会重新调用 AI。</p>` : ''}<div class="notification-preview"><div><b>示例预览</b><small>不发送 · AI 部分为示例</small></div><pre data-notification-preview>正在渲染预览…</pre></div></section>`).join('')}<button type="button" class="button ghost small" data-notification-add ${(bindings || []).length >= 3 ? 'disabled' : ''}>＋ 添加 Bot 通知</button>`;
}

function mountNotificationEditor(
  host: NotificationHostElement | null,
  bindings: NotificationBinding[],
  options: NotificationEditorOptions,
  onChange: () => void = () => {},
): void {
  if (!host) return;
  if (options.kind === 'sop') {
    mountSOPNotificationEditor(host, bindings, options, onChange);
    return;
  }
  const focused = host.querySelector<HTMLTextAreaElement>('textarea:focus');
  const focusRow = focused?.closest<HTMLElement>('[data-notification-index]')?.dataset.notificationIndex;
  const focusSelector = focused?.hasAttribute('data-notification-template') ? '[data-notification-template]' : '[data-notification-instruction]';
  const selection: readonly [number, number] | null = focused ? [focused.selectionStart, focused.selectionEnd] : null;
  const editorRevision = (host._notificationEditorRevision || 0) + 1;
  host._notificationEditorRevision = editorRevision;
  const scrolling = host.closest<HTMLElement>('.prop-body,.schedule-config-pane,.ai-draft-body');
  const scrollTop = scrolling?.scrollTop;
  host.innerHTML = notificationBindingsHTML(bindings, options);
  if (scrolling && scrollTop !== undefined) scrolling.scrollTop = scrollTop;
  if (selection && focusRow !== undefined) {
    const area = host.querySelector<HTMLTextAreaElement>(`[data-notification-index="${focusRow}"] ${focusSelector}`);
    if (area) {
      area.focus();
      area.setSelectionRange(selection[0], selection[1]);
    }
  }
  if (!nodeBotCache.has(options.projectId)) {
    loadNotificationBots(options.projectId).then(() => {
      if (host.isConnected && host._notificationEditorRevision === editorRevision) {
        mountNotificationEditor(host, bindings, options, onChange);
      }
    });
  }
  const render = () => {
    onChange();
    mountNotificationEditor(host, bindings, options, onChange);
  };
  const refreshBtn = host.querySelector<HTMLButtonElement>('[data-notification-refresh]');
  if (refreshBtn) {
    refreshBtn.onclick = () => {
      nodeBotCache.delete(options.projectId);
      loadNotificationBots(options.projectId).then(() => {
        if (host.isConnected && host._notificationEditorRevision === editorRevision) {
          mountNotificationEditor(host, bindings, options, onChange);
        }
      });
    };
  }
  const manageBtn = host.querySelector<HTMLButtonElement>('[data-notification-manage]');
  if (manageBtn) manageBtn.onclick = () => switchView('bots');
  const addBtn = host.querySelector<HTMLButtonElement>('[data-notification-add]');
  if (addBtn) {
    addBtn.onclick = () => {
      if (bindings.length >= 3) return;
      bindings.push({
        botId: '',
        events: options.kind === 'sop' ? ['succeeded'] : options.sourceType === 'run' ? ['failed', 'waiting'] : ['succeeded', 'failed'],
        template: '',
        scope: options.kind === 'sop' ? 'run' : 'node',
        contentMode: 'template',
      });
      render();
    };
  }
  host.querySelectorAll<HTMLElement>('[data-notification-index]').forEach((row) => {
    const index = Number(row.dataset.notificationIndex);
    const binding = bindings[index];
    if (!binding) return;
    let timer: ReturnType<typeof setTimeout> | undefined = undefined;
    let previewVersion = 0;
    const preview = () => {
      if (options.kind === 'node') return;
      clearTimeout(timer);
      const version = ++previewVersion;
      timer = setTimeout(async () => {
        if (!row.isConnected) return;
        const previewEl = row.querySelector<HTMLElement>('[data-notification-preview]');
        try {
          const result = await api<NotificationPreviewResponse>('/api/notification-preview', {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              projectId: options.projectId,
              binding: notificationPayload([binding])[0],
              sourceType: options.sourceType,
            }),
          });
          if (row.isConnected && version === previewVersion && previewEl) previewEl.textContent = result.content;
        } catch (e) {
          if (row.isConnected && version === previewVersion && previewEl) previewEl.textContent = notificationErrorMessage(e);
        }
      }, 250);
    };
    const botSelect = row.querySelector<HTMLSelectElement>('[data-notification-bot]');
    if (botSelect) {
      botSelect.onchange = (e: Event) => {
        binding.botId = (e.target as HTMLSelectElement).value;
        if (nodeBotCache.get(options.projectId)?.bots?.find((b) => b.id === binding.botId)?.channel !== 'wecom_webhook') {
          delete binding.mentions;
        }
        render();
      };
    }
    bindNotificationMentions(row, binding, onChange);
    row.querySelector('[data-notification-scope]')?.addEventListener('change', (e: Event) => {
      binding.scope = (e.target as HTMLSelectElement).value;
      if (binding.scope === 'run') {
        binding.events = (binding.events || []).filter((x) => x !== 'waiting');
        if (!binding.events.length) binding.events = ['succeeded'];
      }
      render();
    });
    row.querySelectorAll<HTMLInputElement>('[data-notification-event]').forEach((el) => {
      el.onchange = () => {
        binding.events = [...row.querySelectorAll<HTMLInputElement>('[data-notification-event]:checked')]
          .map((x) => x.dataset.notificationEvent || '')
          .filter(Boolean);
        render();
      };
    });
    row.querySelector('[data-notification-waiting-policy]')?.addEventListener('change', (e: Event) => {
      binding.waitingPolicy = (e.target as HTMLSelectElement).value;
      onChange();
      preview();
    });
    row.querySelector('[data-notification-mode]')?.addEventListener('change', (e: Event) => {
      binding.contentMode = (e.target as HTMLSelectElement).value;
      if (binding.contentMode === 'ai') {
        binding.template = '';
        binding.aiInstruction = binding.aiInstruction || defaultAIInstruction;
      }
      render();
    });
    row.querySelector('[data-notification-template]')?.addEventListener('input', (e: Event) => {
      const hadAI = !!row.querySelector('[data-notification-instruction]');
      binding.template = (e.target as HTMLTextAreaElement).value;
      onChange();
      preview();
      if (notificationUsesAI(binding) && !hadAI) {
        binding.aiInstruction = binding.aiInstruction || defaultAIInstruction;
        mountNotificationEditor(host, bindings, options, onChange);
      }
    });
    row.querySelector('[data-notification-instruction]')?.addEventListener('input', (e: Event) => {
      binding.aiInstruction = (e.target as HTMLTextAreaElement).value;
      onChange();
      preview();
    });
    row.querySelectorAll<HTMLButtonElement>('[data-notification-variable]').forEach((button) => {
      button.onclick = () => {
        const area = row.querySelector<HTMLTextAreaElement>('[data-notification-template]');
        const varName = button.dataset.notificationVariable;
        if (!area || !varName) return;
        area.focus();
        area.setRangeText(`{{${varName}}}`, area.selectionStart, area.selectionEnd, 'end');
        binding.template = area.value;
        onChange();
        if (notificationUsesAI(binding) && !row.querySelector('[data-notification-instruction]')) render();
        else preview();
      };
    });
    row.querySelectorAll<HTMLButtonElement>('[data-notification-preset]').forEach((button) => {
      button.onclick = () => {
        const preset = button.dataset.notificationPreset;
        if (preset === 'ai') {
          binding.contentMode = 'ai';
          binding.template = '';
          binding.aiInstruction = defaultAIInstruction;
        } else if (preset === 'complete') {
          binding.contentMode = 'template';
          binding.events = ['succeeded'];
          if (options.sourceType === 'run') binding.scope = 'run';
          binding.template = options.sourceType === 'run'
            ? '### 需求「{{issue.title}}」的 LOOP 已完成\n\n{{ai.summary}}\n\n{{url}}'
            : '### {{task.name}} 已完成\n\n{{ai.summary}}\n\n{{url}}';
          binding.aiInstruction = defaultAIInstruction;
        } else {
          binding.contentMode = 'template';
          binding.aiInstruction = '';
          binding.template = options.sourceType === 'run'
            ? '### 需求「{{issue.title}}」的 LOOP 已完成\n\n{{result}}\n\n{{url}}'
            : '### {{task.name}} · {{status}}\n{{url}}';
        }
        render();
      };
    });
    const removeBtn = row.querySelector<HTMLButtonElement>('[data-notification-remove]');
    if (removeBtn) {
      removeBtn.onclick = () => {
        bindings.splice(index, 1);
        render();
      };
    }
    preview();
  });
}
