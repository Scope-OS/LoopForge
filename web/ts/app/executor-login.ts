// Browser-based subscription sign-in UI for Codex, Claude Code, and Antigravity.
(() => {
  interface SubFlowState {
    step: 'idle' | 'starting' | 'awaiting' | 'completing' | 'testing' | 'disconnecting';
    userCode?: string;
    verificationUrl?: string;
    authorizeUrl?: string;
    sessionToken?: string;
    sessionId?: string;
    codeInput?: string;
    setupTokenInput?: string;
    statusMessage?: string;
    statusTone?: '' | 'ok' | 'err';
    errorCode?: string;
    errorMessage?: string;
    pollTimer?: number;
  }

  const PROVIDER_BY_KEY: Record<string, string> = {
    codexApiKey: 'codex',
    claudeCodeApiKey: 'claude-code',
    'agentCli.agy': 'agy',
  };

  const flowStates = new Map<string, SubFlowState>();

  function t(zh: string, en: string): string {
    return typeof window.lfT === 'function' ? window.lfT(zh, en) : zh;
  }

  function esc(value: unknown): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function providerForCredentialKey(key: string): string {
    return PROVIDER_BY_KEY[key] || '';
  }

  function summary(user: UserRecord | null | undefined, key: string): ExecutorLoginSummary | null {
    const provider = providerForCredentialKey(key);
    if (!provider) return null;
    const item = user?.executorLogins?.[provider];
    return item && item.connected ? item : null;
  }

  function isConnected(user: UserRecord | null | undefined, key: string): boolean {
    return Boolean(summary(user, key)?.connected);
  }

  function defaultTab(user: UserRecord | null | undefined, key: string, hasApiKey: boolean, isWizard: boolean): 'subscription' | 'api_key' {
    if (!providerForCredentialKey(key)) return 'api_key';
    if (isWizard) return 'subscription';
    const login = summary(user, key);
    if (login?.connected) {
      return login.activeMode === 'api_key' ? 'api_key' : 'subscription';
    }
    return hasApiKey ? 'api_key' : 'subscription';
  }

  function stateFor(key: string): SubFlowState {
    let st = flowStates.get(key);
    if (!st) {
      st = { step: 'idle' };
      flowStates.set(key, st);
    }
    return st;
  }

  function cancelPolls(key?: string): void {
    if (key) {
      const st = flowStates.get(key);
      if (st?.pollTimer) {
        clearTimeout(st.pollTimer);
        st.pollTimer = 0;
      }
      return;
    }
    flowStates.forEach((st) => {
      if (st.pollTimer) {
        clearTimeout(st.pollTimer);
        st.pollTimer = 0;
      }
    });
  }

  function resetFlow(key: string): void {
    cancelPolls(key);
    flowStates.set(key, { step: 'idle' });
  }

  function authSourceLabel(source?: string): string {
    switch (source) {
      case 'oauth_device': return t('Codex 订阅 OAuth', 'Codex subscription OAuth');
      case 'oauth_pkce': return t('Claude 订阅 OAuth', 'Claude subscription OAuth');
      case 'setup_token': return 'setup-token';
      case 'cli_oauth': return t('Google 账号登录', 'Google account login');
      default: return t('订阅登录', 'Subscription');
    }
  }

  function renderAuthTabs(key: string, activeTab: 'subscription' | 'api_key'): string {
    if (!providerForCredentialKey(key)) return '';
    return `<div class="executor-sub-tabs" role="tablist" aria-label="${esc(t('认证方式', 'Authentication method'))}" data-sub-tabs="${esc(key)}">
      <button type="button" role="tab" data-sub-tab="subscription" data-sub-key="${esc(key)}" aria-selected="${activeTab === 'subscription'}">${esc(t('订阅账号登录', 'Subscription (Sign in)'))}</button>
      <button type="button" role="tab" data-sub-tab="api_key" data-sub-key="${esc(key)}" aria-selected="${activeTab === 'api_key'}">API Key</button>
    </div>`;
  }

  function renderErrorBanner(key: string, st: SubFlowState): string {
    if (!st.errorMessage && !st.errorCode) return '';
    if (st.errorCode === 'credential_key_missing') {
      return `<div class="executor-sub-banner" role="alert">
        <span>${esc(t('服务端尚未配置凭据加密密钥（AGENTFLOW_CREDENTIAL_KEYS），暂时无法保存订阅登录。', 'Platform credential encryption (AGENTFLOW_CREDENTIAL_KEYS) is not configured, so subscription logins cannot be saved yet.'))}</span>
      </div>`;
    }
    if (st.errorCode === 'executor_cli_missing') {
      return `<div class="executor-sub-banner" role="alert">
        <span>${esc(t('平台服务器未安装 Antigravity CLI (agy)，无法从浏览器完成登录。可改用 API Key。', 'Antigravity CLI (agy) is not installed on the platform host. Switch to API Key or ask an administrator to install agy.'))}</span>
        <button type="button" class="credential-btn secondary" data-sub-banner-api data-sub-key="${esc(key)}">${esc(t('改用 API Key', 'Use API Key'))}</button>
      </div>`;
    }
    return `<div class="executor-sub-banner" role="alert">
      <span>${esc(st.errorMessage || t('登录未完成，请重试。', 'Sign-in did not complete. Please try again.'))}</span>
      <button type="button" class="credential-btn ghost" data-sub-action="reset" data-sub-key="${esc(key)}">${esc(t('重试', 'Try again'))}</button>
    </div>`;
  }

  function renderPane(key: string, user: UserRecord, opts: { hasApiKey?: boolean; compact?: boolean } = {}): string {
    const provider = providerForCredentialKey(key);
    if (!provider) return '';
    const login = summary(user, key);
    const st = stateFor(key);
    const banner = renderErrorBanner(key, st);

    if (login?.connected) {
      const mode = login.activeMode === 'api_key' ? 'api_key' : 'subscription';
      const label = login.accountLabel ? `${t('已连接', 'Connected')} · ${login.accountLabel}` : t('已连接', 'Connected');
      const coexistence = opts.hasApiKey
        ? `<div class="executor-sub-mode">
            <span class="executor-sub-mode-label">${esc(t('平台默认使用方式', 'Active method on platform'))}</span>
            <div class="executor-sub-mode-btns" role="group" aria-label="${esc(t('平台默认使用方式', 'Active method on platform'))}">
              <button type="button" class="${mode === 'subscription' ? 'is-active' : ''}" data-sub-mode="subscription" data-sub-key="${esc(key)}">${esc(t('订阅登录', 'Subscription'))}</button>
              <button type="button" class="${mode === 'api_key' ? 'is-active' : ''}" data-sub-mode="api_key" data-sub-key="${esc(key)}">API Key</button>
            </div>
          </div>`
        : '';
      const statusLine = st.statusMessage
        ? `<p class="executor-sub-status ${st.statusTone === 'ok' ? 'is-ok' : st.statusTone === 'err' ? 'is-err' : ''}" role="status">${esc(st.statusMessage)}</p>`
        : '';
      return `<div class="executor-sub-pane" data-executor-sub="${esc(key)}">
        ${banner}
        <div class="executor-sub-card">
          <div class="executor-sub-head">
            <div class="executor-sub-who">
              <b>${esc(label)}</b>
              <small>${esc(authSourceLabel(login.authSource))}</small>
            </div>
            <div class="executor-sub-actions">
              <button type="button" class="credential-btn secondary" data-sub-action="test" data-sub-key="${esc(key)}"${st.step === 'testing' ? ' disabled' : ''}>${esc(st.step === 'testing' ? t('测试中…', 'Testing…') : t('测试', 'Test'))}</button>
              <button type="button" class="credential-btn ghost danger" data-sub-action="disconnect" data-sub-key="${esc(key)}"${st.step === 'disconnecting' ? ' disabled' : ''}>${esc(t('断开连接', 'Disconnect'))}</button>
            </div>
          </div>
          ${statusLine}
          ${coexistence}
        </div>
      </div>`;
    }

    if (provider === 'codex') {
      const waiting = st.step === 'awaiting' && st.userCode;
      return `<div class="executor-sub-pane" data-executor-sub="${esc(key)}">
        ${banner}
        <div class="executor-sub-card">
          <div class="executor-sub-who">
            <b>${esc(t('使用 OpenAI / Codex 订阅', 'Sign in with your Codex subscription'))}</b>
            <small>${esc(t('无需配置个人执行机器或 API Key，直接在浏览器授权。', 'Authorize in your browser—no local Runner or API key required.'))}</small>
          </div>
          ${waiting ? `<div class="executor-sub-code-box">
            <span class="executor-sub-code" data-sub-user-code>${esc(st.userCode)}</span>
            <div class="executor-sub-actions">
              <button type="button" class="credential-btn ghost" data-sub-action="copy-code" data-sub-key="${esc(key)}">${esc(t('复制代码', 'Copy code'))}</button>
              <a class="credential-btn primary" href="${esc(st.verificationUrl || 'https://auth.openai.com/codex/device')}" target="_blank" rel="noopener noreferrer">${esc(t('打开 OpenAI 授权', 'Open OpenAI'))}</a>
            </div>
          </div>
          <p class="executor-sub-status" role="status">${esc(t('正在等待授权确认…', 'Waiting for approval…'))}</p>` : `<div class="executor-sub-actions">
            <button type="button" class="credential-btn primary" data-sub-action="start-codex" data-sub-key="${esc(key)}"${st.step === 'starting' ? ' disabled' : ''}>${esc(st.step === 'starting' ? t('准备中…', 'Starting…') : t('使用 Codex 登录', 'Sign in with Codex'))}</button>
          </div>`}
        </div>
      </div>`;
    }

    if (provider === 'claude-code') {
      const awaiting = st.step === 'awaiting' || st.step === 'completing';
      return `<div class="executor-sub-pane" data-executor-sub="${esc(key)}">
        ${banner}
        <div class="executor-sub-card">
          <div class="executor-sub-who">
            <b>${esc(t('使用 Claude 订阅登录', 'Sign in with your Claude subscription'))}</b>
            <small>${esc(t('跳转到 claude.ai 授权后，将页面显示的授权码粘贴回来即可。', 'Sign in on claude.ai, then paste the authorization code shown on the callback page.'))}</small>
          </div>
          <div class="executor-sub-actions">
            <button type="button" class="credential-btn primary" data-sub-action="start-claude" data-sub-key="${esc(key)}"${st.step === 'starting' ? ' disabled' : ''}>${esc(st.step === 'starting' ? t('准备中…', 'Starting…') : t('使用 Claude 登录', 'Sign in with Claude'))}</button>
            ${st.authorizeUrl ? `<a class="credential-btn ghost" href="${esc(st.authorizeUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('重新打开授权页', 'Re-open Claude sign-in'))}</a>` : ''}
          </div>
          ${awaiting ? `<div class="executor-sub-paste-row">
            <input type="text" data-sub-input="code" data-sub-key="${esc(key)}" value="${esc(st.codeInput || '')}" placeholder="${esc(t('粘贴 Anthropic 授权码（code#state）', 'Paste code#state from Anthropic'))}" autocomplete="off" spellcheck="false">
            <button type="button" class="credential-btn primary" data-sub-action="complete-claude" data-sub-key="${esc(key)}"${st.step === 'completing' ? ' disabled' : ''}>${esc(st.step === 'completing' ? t('连接中…', 'Connecting…') : t('连接', 'Connect'))}</button>
          </div>` : ''}
          <details class="executor-sub-details">
            <summary>${esc(t('或粘贴 claude setup-token', 'Or paste claude setup-token'))}</summary>
            <div class="executor-sub-paste-row">
              <input type="password" data-sub-input="setupToken" data-sub-key="${esc(key)}" value="${esc(st.setupTokenInput || '')}" placeholder="sk-ant-oat01-..." autocomplete="off" spellcheck="false">
              <button type="button" class="credential-btn secondary" data-sub-action="complete-claude-setup" data-sub-key="${esc(key)}"${st.step === 'completing' ? ' disabled' : ''}>${esc(t('保存 Token', 'Connect'))}</button>
            </div>
          </details>
        </div>
      </div>`;
    }

    // Antigravity (agy)
    const awaitingAgy = st.step === 'awaiting' || st.step === 'completing';
    return `<div class="executor-sub-pane" data-executor-sub="${esc(key)}">
      ${banner}
      <div class="executor-sub-card">
        <div class="executor-sub-who">
          <b>${esc(t('使用 Google 账号登录 Antigravity', 'Sign in with Google for Antigravity'))}</b>
          <small>${esc(t('打开 Google 授权页完成登录后，将回调地址或授权码粘贴到下方。', 'Sign in with Google, then paste the callback code or redirect URL below.'))}</small>
        </div>
        <div class="executor-sub-actions">
          <button type="button" class="credential-btn primary" data-sub-action="start-agy" data-sub-key="${esc(key)}"${st.step === 'starting' ? ' disabled' : ''}>${esc(st.step === 'starting' ? t('准备中…', 'Starting…') : t('使用 Google 登录', 'Sign in with Google'))}</button>
          ${st.authorizeUrl ? `<a class="credential-btn ghost" href="${esc(st.authorizeUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('重新打开授权页', 'Re-open Google sign-in'))}</a>` : ''}
        </div>
        ${awaitingAgy ? `<div class="executor-sub-paste-row">
          <input type="text" data-sub-input="code" data-sub-key="${esc(key)}" value="${esc(st.codeInput || '')}" placeholder="${esc(t('粘贴 Google 授权码或回调链接', 'Paste callback code or redirect URL'))}" autocomplete="off" spellcheck="false">
          <button type="button" class="credential-btn primary" data-sub-action="complete-agy" data-sub-key="${esc(key)}"${st.step === 'completing' ? ' disabled' : ''}>${esc(st.step === 'completing' ? t('连接中…', 'Connecting…') : t('连接', 'Connect'))}</button>
        </div>` : ''}
      </div>
    </div>`;
  }

  async function requestJSON(url: string, method: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    return { status: res.status, data };
  }

  function applyError(key: string, data: Record<string, unknown>): void {
    const st = stateFor(key);
    st.step = 'idle';
    st.errorCode = typeof data.code === 'string' ? data.code : '';
    st.errorMessage = typeof data.error === 'string' ? data.error : t('请求失败，请重试', 'Request failed, please try again');
  }

  function bindContainer(
    container: ParentNode | null,
    opts: { onUserUpdated?: (user: UserRecord) => void; onSwitchTab?: (key: string, tab: 'subscription' | 'api_key') => void }
  ): void {
    if (!container) return;
    const el = container as HTMLElement & { _executorSubBound?: boolean };
    if (el._executorSubBound) return;
    el._executorSubBound = true;

    const refreshUser = (user: unknown) => {
      if (user && typeof user === 'object') {
        opts.onUserUpdated?.(user as UserRecord);
      }
    };

    const scheduleCodexPoll = (key: string, intervalSec: number) => {
      cancelPolls(key);
      const st = stateFor(key);
      const delayMs = Math.max(10, Math.round(intervalSec * 1000));
      st.pollTimer = window.setTimeout(async () => {
        if (stateFor(key).step !== 'awaiting' || !stateFor(key).sessionToken) return;
        const { status, data } = await requestJSON('/api/me/executor-logins/codex/poll', 'POST', {
          sessionToken: stateFor(key).sessionToken,
        });
        if (status >= 200 && status < 300 && data.status === 'pending') {
          scheduleCodexPoll(key, intervalSec);
          return;
        }
        if (status >= 200 && status < 300 && data.status === 'connected') {
          resetFlow(key);
          refreshUser(data.user);
          return;
        }
        applyError(key, data);
        refreshUser(state.currentUser);
      }, delayMs);
    };

    el.addEventListener('input', (event) => {
      const input = (event.target as Element | null)?.closest<HTMLInputElement>('[data-sub-input]');
      if (!input) return;
      const key = input.dataset.subKey || '';
      const st = stateFor(key);
      if (input.dataset.subInput === 'code') st.codeInput = input.value;
      if (input.dataset.subInput === 'setupToken') st.setupTokenInput = input.value;
    });

    el.addEventListener('click', async (event) => {
      const target = event.target as Element | null;
      if (!target) return;

      const tabBtn = target.closest<HTMLButtonElement>('[data-sub-tab]');
      if (tabBtn) {
        const key = tabBtn.dataset.subKey || '';
        const tab = tabBtn.dataset.subTab === 'api_key' ? 'api_key' : 'subscription';
        opts.onSwitchTab?.(key, tab);
        return;
      }

      const bannerApiBtn = target.closest<HTMLButtonElement>('[data-sub-banner-api]');
      if (bannerApiBtn) {
        const key = bannerApiBtn.dataset.subKey || '';
        opts.onSwitchTab?.(key, 'api_key');
        return;
      }

      const modeBtn = target.closest<HTMLButtonElement>('[data-sub-mode]');
      if (modeBtn) {
        const key = modeBtn.dataset.subKey || '';
        const provider = providerForCredentialKey(key);
        const mode = modeBtn.dataset.subMode === 'api_key' ? 'api_key' : 'subscription';
        const { status, data } = await requestJSON(`/api/me/executor-logins/${provider}/mode`, 'PATCH', { mode });
        if (status >= 200 && status < 300) {
          refreshUser(data.user);
        } else {
          applyError(key, data);
          refreshUser(state.currentUser);
        }
        return;
      }

      const actBtn = target.closest<HTMLButtonElement>('[data-sub-action]');
      if (!actBtn) return;
      const action = actBtn.dataset.subAction || '';
      const key = actBtn.dataset.subKey || '';
      const provider = providerForCredentialKey(key);
      const st = stateFor(key);

      if (action === 'reset') {
        resetFlow(key);
        refreshUser(state.currentUser);
        return;
      }
      if (action === 'copy-code') {
        if (st.userCode) navigator.clipboard?.writeText(st.userCode).catch(() => {});
        return;
      }
      if (action === 'start-codex' || action === 'start-claude' || action === 'start-agy') {
        cancelPolls(key);
        st.step = 'starting';
        st.errorCode = '';
        st.errorMessage = '';
        refreshUser(state.currentUser);
        const { status, data } = await requestJSON(`/api/me/executor-logins/${provider}/start`, 'POST', {});
        if (status < 200 || status >= 300) {
          applyError(key, data);
          refreshUser(state.currentUser);
          return;
        }
        st.step = 'awaiting';
        st.sessionToken = typeof data.sessionToken === 'string' ? data.sessionToken : '';
        st.sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
        st.userCode = typeof data.userCode === 'string' ? data.userCode : '';
        st.verificationUrl = typeof data.verificationUrl === 'string' ? data.verificationUrl : '';
        st.authorizeUrl = typeof data.authorizeUrl === 'string' ? data.authorizeUrl : '';
        refreshUser(state.currentUser);
        if (action === 'start-codex') {
          const interval = typeof data.pollIntervalSeconds === 'number' ? data.pollIntervalSeconds : 5;
          scheduleCodexPoll(key, interval);
        } else if (st.authorizeUrl) {
          window.open?.(st.authorizeUrl, '_blank', 'noopener,noreferrer');
        }
        return;
      }
      if (action === 'complete-claude' || action === 'complete-claude-setup' || action === 'complete-agy') {
        st.step = 'completing';
        st.errorCode = '';
        st.errorMessage = '';
        refreshUser(state.currentUser);
        const payload = action === 'complete-claude-setup'
          ? { setupToken: st.setupTokenInput || '' }
          : { sessionToken: st.sessionToken || '', sessionId: st.sessionId || '', code: st.codeInput || '' };
        const { status, data } = await requestJSON(`/api/me/executor-logins/${provider}/complete`, 'POST', payload);
        if (status >= 200 && status < 300) {
          resetFlow(key);
          refreshUser(data.user);
        } else {
          applyError(key, data);
          st.step = action === 'complete-claude-setup' ? 'idle' : 'awaiting';
          refreshUser(state.currentUser);
        }
        return;
      }
      if (action === 'test') {
        st.step = 'testing';
        st.statusMessage = '';
        refreshUser(state.currentUser);
        const { status, data } = await requestJSON(`/api/me/executor-logins/${provider}/test`, 'POST', {});
        st.step = 'idle';
        if (status >= 200 && status < 300) {
          st.statusTone = 'ok';
          st.statusMessage = t('订阅连接有效', 'Subscription connection verified');
        } else {
          st.statusTone = 'err';
          st.statusMessage = typeof data.error === 'string' ? data.error : t('连接测试失败', 'Connection test failed');
        }
        refreshUser(state.currentUser);
        return;
      }
      if (action === 'disconnect') {
        st.step = 'disconnecting';
        refreshUser(state.currentUser);
        const { status, data } = await requestJSON(`/api/me/executor-logins/${provider}`, 'DELETE');
        resetFlow(key);
        if (status >= 200 && status < 300) {
          refreshUser(data.user);
        } else {
          applyError(key, data);
          refreshUser(state.currentUser);
        }
      }
    });
  }

  window.ExecutorSubscriptionUI = {
    providerForCredentialKey,
    isConnected,
    summary,
    defaultTab,
    renderAuthTabs,
    renderPane,
    bindContainer,
    cancelPolls,
  };
})();
