(() => {
  type LoginMode = 'login' | 'register' | 'setup';
  interface AuthErrorPayload {
    code?: string;
    error?: string;
  }
  interface AuthSetupState {
    signupEnabled?: boolean;
    needsSetup?: boolean;
  }
  interface LoginDraft {
    mode?: LoginMode;
    login?: string;
  }
  interface LoginFormElements extends HTMLFormControlsCollection {
    login: HTMLInputElement;
    password: HTMLInputElement;
    confirm: HTMLInputElement;
  }
  interface LoginFormElement extends HTMLFormElement {
    readonly elements: LoginFormElements;
  }

  const themeBtn = document.getElementById('loginTheme');
  if (themeBtn) {
    themeBtn.onclick = (): void => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('agentflow.theme.v3', next);
    };
  }

  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
  const t = window.lfT || ((zh: string): string => zh);
  let mode: LoginMode = 'login';
  let signup = false;

  // The password endpoints answer a wrong password and the rate limit in English
  // only; show them in the page language like every other message here.
  const DISABLED_MESSAGE = (): string => t('账号已停用，请联系平台管理员', 'This account has been disabled. Contact a platform administrator.');
  function authErrorMessage(status: number, payload: AuthErrorPayload | null | undefined, creating: boolean): string {
    if (payload?.code === 'account_disabled') return DISABLED_MESSAGE();
    if (status === 429) return t('尝试次数过多，请一分钟后再试', 'Too many attempts. Try again in a minute.');
    if (!creating && status === 401) return t('用户名或密码错误', 'Invalid username or password');
    return payload?.error || t('操作失败', 'Request failed');
  }

  function render(): void {
    const creating = mode !== 'login';
    const form = $<LoginFormElement>('loginForm');
    $('loginSubtitle').textContent = mode === 'setup' ? t('创建管理员账号', 'Create the administrator account') : creating ? t('创建你的账号', 'Create your account') : t('登录你的交付工作台', 'Sign in to your delivery workspace');
    $('setupNotice').hidden = mode !== 'setup';
    $('confirmField').hidden = !creating;
    $('passwordRule').hidden = !creating;
    form.elements.confirm.required = creating;
    form.elements.password.autocomplete = creating ? 'new-password' : 'current-password';
    $('loginSubmit').textContent = mode === 'setup' ? t('创建并进入', 'Create and continue') : creating ? t('注册并进入', 'Sign up') : t('登录', 'Sign in');
    $('loginSwitch').hidden = mode === 'setup' || !signup;
    $('switchText').textContent = creating ? t('已有账号？', 'Already have an account?') : t('还没有账号？', 'No account yet?');
    $('switchMode').textContent = creating ? t('登录', 'Sign in') : t('注册', 'Sign up');
    $('loginContact').hidden = mode === 'setup' || signup;
    $('loginError').textContent = '';
  }

  // Keep the sign-up state in the URL so a reload (switching 中 / EN reloads the
  // page) or a shared link opens the same form.
  function setMode(next: LoginMode): void {
    mode = next;
    const hash = mode === 'register' ? '#register' : '';
    if (location.hash !== hash) history.replaceState(history.state, '', location.pathname + location.search + hash);
    render();
  }
  $('switchMode').onclick = (): void => setMode(mode === 'login' ? 'register' : 'login');

  // Switching the language reloads the page; carry the form mode and the user
  // name across that one reload. Passwords are never written to storage.
  const DRAFT_KEY = 'loopforge.login.draft';
  window.addEventListener('loopforge:lang-leave', () => {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ mode, login: $<LoginFormElement>('loginForm').elements.login.value })); } catch { /* Storage blocked: the form starts empty. */ }
  });
  let draft: LoginDraft | null = null;
  try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null') as LoginDraft | null; sessionStorage.removeItem(DRAFT_KEY); } catch { draft = null; }
  if (draft && typeof draft.login === 'string') $<LoginFormElement>('loginForm').elements.login.value = draft.login.slice(0, 64);

  fetch('/api/auth/setup')
    .then((response) => response.ok ? (response.json() as Promise<AuthSetupState>) : null)
    .catch(() => null)
    .then((state) => {
      if (!state) {
        $('loginContact').hidden = false;
        showDisabledNotice();
        return;
      }
      signup = !!state.signupEnabled;
      if (state.needsSetup) mode = 'setup';
      else if ((location.hash === '#register' || draft?.mode === 'register') && signup) mode = 'register';
      setMode(mode);
      showDisabledNotice();
      if (draft?.login && mode !== 'setup') $<LoginFormElement>('loginForm').elements.password.focus();
    });

  // The workbench sends a 停用 account here with ?reason=disabled once its
  // session is refused; say why instead of showing an empty form.
  function showDisabledNotice(): void {
    if (mode === 'login' && new URLSearchParams(location.search).get('reason') === 'disabled') $('loginError').textContent = DISABLED_MESSAGE();
  }

  $<LoginFormElement>('loginForm').onsubmit = async (event): Promise<void> => {
    event.preventDefault();
    const form = event.currentTarget as LoginFormElement;
    const button = $<HTMLButtonElement>('loginSubmit');
    const error = $('loginError');
    const creating = mode !== 'login';
    if (creating && form.elements.password.value !== form.elements.confirm.value) {
      error.textContent = t('两次输入的密码不一致', 'Passwords do not match');
      return;
    }
    button.disabled = true;
    error.textContent = '';
    try {
      const response = await fetch(creating ? '/api/auth/register' : '/api/auth/password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: form.elements.login.value.trim(), password: form.elements.password.value }),
      });
      const payload = (await response.json().catch(() => ({}))) as AuthErrorPayload;
      if (!response.ok) throw new Error(authErrorMessage(response.status, payload, creating));
      location.replace('/');
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err ?? '');
      button.disabled = false;
    }
  };
})();
