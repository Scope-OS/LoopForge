(() => {
  interface AuthCurrentResponse {
    user?: {
      chineseName?: string;
      isGuest?: boolean;
    };
    loginUrl?: string;
  }
  interface LocalAuthResponse {
    enabled?: boolean;
  }
  interface BotBindingData {
    channelName?: string;
    botName?: string;
    projectName?: string;
    sender?: string;
    status?: string;
    loginName?: string;
    command?: string;
    error?: string;
  }

  const content = document.getElementById('content');
  if (!content) return;
  const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = (s: unknown): string => String(s || '').replace(/[&<>"']/g, (c) => htmlEntities[c] || c);
  // Plain-text chats (Feishu, DingTalk) auto-link URLs loosely and may append
  // trailing punctuation or percent-escapes, so take the 64-hex token from the
  // fragment or query wherever it appears instead of requiring an exact value.
  const pick = (v: unknown): string => (String(v || '').toLowerCase().match(/[a-f0-9]{64}/) || [''])[0];
  const linked = pick(new URLSearchParams(location.hash.slice(1)).get('request')) || pick(new URLSearchParams(location.search).get('request'));
  const token = linked || sessionStorage.getItem('wecomBindingToken') || '';
  if (location.hash || location.search) { history.replaceState(null, '', location.pathname); }
  if (linked) { sessionStorage.setItem('wecomBindingToken', linked); }
  async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
    const response = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store' });
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new Error(data.error || '请求未完成');
    return data;
  }
  function failure(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error ?? '');
    if (content) content.innerHTML = `<p class="error">${escape(message)}</p><p>${copy('请回到聊天中，向机器人发送“绑定账号”获取新链接。', 'Go back to the chat and send /bind to the bot to request a new link.')}</p>`;
  }
  // Shows what is being bound: channel, Bot, project and the masked sender.
  const copy = (zh: string, en?: string): string => typeof window.lfT === 'function' ? window.lfT(zh, en) : zh;
  function summary(data: BotBindingData): string {
    const candidates: Array<[string, string | undefined]> = [[copy('渠道', 'Channel'), data.channelName], ['机器人', data.botName], ['项目', data.projectName], ['发送者', data.sender]];
    const rows = candidates.filter((entry): entry is [string, string] => Boolean(entry[1]));
    return rows.length ? `<dl id="binding-meta">${rows.map(([k, v]) => `<dt>${escape(k)}</dt><dd data-i18n-skip>${escape(v)}</dd>`).join('')}</dl>` : '';
  }
  async function start(): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('绑定链接无效');
    const auth = await request<AuthCurrentResponse>('/api/auth/current?return_url=' + encodeURIComponent(location.origin + location.pathname));
    if (!auth.user || auth.user.isGuest) {
      content!.innerHTML = '<p>请登录你自己的平台账号。登录后仍需由原聊天发送者确认，绑定才会生效。</p><button id="login">登录平台</button><button class="secondary" id="local" hidden>本地验收登录</button>';
      const loginBtn = document.getElementById('login');
      if (loginBtn) loginBtn.onclick = (): void => { if (auth.loginUrl) location.href = auth.loginUrl; else failure(new Error('登录入口不可用')); };
      const local = await request<LocalAuthResponse>('/api/auth/local').catch((): LocalAuthResponse => ({ enabled: false }));
      if (local.enabled) {
        const button = document.getElementById('local');
        if (button) {
          button.hidden = false;
          button.onclick = (): Promise<void> => request('/api/auth/local', {}).then(start).catch(failure);
        }
      }
      return;
    }
    const data = await request<BotBindingData>('/api/bot-bindings/status', { token });
    if (data.status === 'confirmed') { complete(data.loginName); return; }
    content!.innerHTML = `${summary(data)}<p>当前平台账号</p><p id="account" data-i18n-skip>${escape(auth.user.chineseName)} · ${escape(data.loginName)}</p><p>绑定后，Bot 会使用此账号的个人凭据和项目权限执行你的指令。请确认这是你本人使用的账号。</p><button id="claim">确认平台账号</button><p><small>群里的其他人点击链接不会直接完成绑定。</small></p>`;
    const claimBtn = document.getElementById('claim') as HTMLButtonElement | null;
    if (claimBtn) claimBtn.onclick = async (): Promise<void> => {
      claimBtn.disabled = true;
      try {
        const result = await request<BotBindingData>('/api/bot-bindings/claim', { token });
        if (result.status === 'confirmed') { complete(result.loginName); return; }
        content!.innerHTML = `<p>最后一步：由原聊天发送者确认</p><p>复制下面的指令，发回提供绑定链接的 Bot。群聊请 @Bot，也可以在同一 Bot 的单聊里发送。</p><code id="command">${escape(result.command)}</code><p><button id="copy">复制确认指令</button></p><p>将关联到 <strong data-i18n-skip>${escape(result.loginName)}</strong>。请勿转发确认码。</p><small>等待聊天中的确认，页面会自动更新…</small>`;
        const copyBtn = document.getElementById('copy');
        if (copyBtn) copyBtn.onclick = (): void => {
          navigator.clipboard.writeText(result.command || '').then(() => { copyBtn.textContent = '已复制'; }).catch(() => { copyBtn.textContent = '请选中上方指令复制'; });
        };
        poll(result.loginName);
      } catch (error) { failure(error); }
    };
  }
  function complete(login?: string): void {
    sessionStorage.removeItem('wecomBindingToken');
    content!.innerHTML = `<h2>已完成关联</h2><p>当前聊天账号已关联到 <strong data-i18n-skip>${escape(login)}</strong>。</p><p>请回到 Bot 重新发送刚才的请求。可在平台个人配置中解除绑定。</p><a class="button" href="/#/settings">查看个人配置</a>`;
  }
  function poll(login?: string): void {
    const timer = setInterval(async () => {
      try {
        const data = await request<BotBindingData>('/api/bot-bindings/status', { token });
        if (data.status === 'confirmed') { clearInterval(timer); complete(login); }
      } catch (error) { clearInterval(timer); failure(error); }
    }, 2500);
  }
  start().catch(failure);
})();
