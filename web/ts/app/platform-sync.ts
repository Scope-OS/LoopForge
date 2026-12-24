const platformSyncConfigEndpoint = '/api/sync/config';

// 平台管理 → 外部同步：连接地址和自动同步间隔是平台级配置；每个项目在
// 需求列表的「外部同步」里单独决定是否开启自动同步。
function platformSyncConfigHTML(): string {
  return `
    <section class="platform-admin-main-card" id="platformSyncCard">
      <div class="platform-admin-head">
        <div class="platform-admin-head-meta">
          <h2>${lfT('外部同步连接配置', 'External sync connection')}</h2>
          <p>${lfT(
            '工蜂和 TAPD 的 MCP 地址、自动同步间隔跨项目生效，由平台管理员统一维护。每个项目是否自动同步，在该项目需求列表的「外部同步」中单独设置。',
            'The Gongfeng and TAPD MCP addresses and the auto-sync interval apply to every project and are maintained by platform administrators. Whether a project auto-syncs is set separately under “External sync” in that project’s requirement list.',
          )}</p>
        </div>
      </div>
      <form class="platform-shared-key-form" id="platformSyncForm" autocomplete="off">
        <div class="platform-shared-key-grid">
          <div class="platform-shared-key-col">
            <label class="platform-field">
              <span>${lfT('工蜂 MCP 地址', 'Gongfeng MCP URL')}</span>
              <input name="gongfengMcpUrl" type="url" maxlength="1024" placeholder="https://mcp-gateway.example.com/gongfeng" spellcheck="false">
            </label>
            <label class="platform-field">
              <span>${lfT('TAPD MCP 地址', 'TAPD MCP URL')}</span>
              <input name="tapdMcpUrl" type="url" maxlength="1024" placeholder="https://mcp-gateway.example.com/tapd" spellcheck="false">
            </label>
          </div>
          <div class="platform-shared-key-col">
            <label class="platform-field">
              <span>${lfT('自动同步间隔（秒）', 'Auto-sync interval (seconds)')}</span>
              <input name="autoSyncIntervalSec" type="number" min="30" step="1" placeholder="300">
              <small class="platform-field-hint">${lfT(
                '只拉取已在项目中开启自动同步的仓库与 TAPD 需求池。最小 30 秒。',
                'Only repositories and TAPD pools from projects with auto-sync enabled are pulled. Minimum 30 seconds.',
              )}</small>
            </label>
            <p class="platform-field-hint" data-sync-config-meta></p>
          </div>
        </div>
        <div class="platform-shared-key-footer">
          <p class="platform-add-hint">${lfT('项目自动同步开关由项目 Owner 或平台管理员在项目内修改。', 'The per-project auto-sync switch is changed by the project owner or a platform administrator inside the project.')}</p>
          <div class="platform-shared-key-actions">
            <button class="button primary" type="submit">${lfT('保存', 'Save')}</button>
          </div>
        </div>
      </form>
    </section>`;
}

async function loadPlatformSyncConfig(host: Element): Promise<void> {
  const card = host.querySelector<HTMLElement>('#platformSyncCard');
  if (!card) return;
  const form = card.querySelector<HTMLFormElement>('#platformSyncForm');
  const meta = card.querySelector<HTMLElement>('[data-sync-config-meta]');
  const save = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!form || !meta || !save) return;
  const gongfengField = form.elements.namedItem('gongfengMcpUrl') as HTMLInputElement;
  const tapdField = form.elements.namedItem('tapdMcpUrl') as HTMLInputElement;
  const intervalField = form.elements.namedItem('autoSyncIntervalSec') as HTMLInputElement;
  let busy = false;

  function render(cfg: NonNullable<AppDataStore['syncConfig']>): void {
    gongfengField.value = cfg.gongfengMcpUrl || '';
    tapdField.value = cfg.tapdMcpUrl || '';
    intervalField.value = String(cfg.autoSyncIntervalSec || 300);
    state.data.syncConfig = cfg;
    const enabled = (state.data.projects || []).filter((project) => project.autoSyncEnabled).length;
    meta!.textContent = lfT(
      `当前有 ${enabled} 个项目开启了自动同步。`,
      `${enabled} ${enabled === 1 ? 'project has' : 'projects have'} auto-sync enabled.`,
    );
  }

  form.onsubmit = async (event: Event): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    save.disabled = true;
    try {
      const current = state.data.syncConfig || {};
      const interval = Math.max(30, Number(intervalField.value) || 300);
      const saved = (await api(platformSyncConfigEndpoint, {
        method: 'PUT',
        body: JSON.stringify({
          ...current,
          gongfengProjectId: current.gongfengProjectId || '',
          gongfengMcpUrl: gongfengField.value.trim(),
          tapdMcpUrl: tapdField.value.trim(),
          autoSyncIntervalSec: interval,
        }),
      })) as NonNullable<AppDataStore['syncConfig']>;
      render(saved);
      toast(lfT('外部同步配置已保存', 'External sync settings saved'), 'ok');
    } catch (error) {
      toast((error as Error).message, 'err');
    } finally {
      save.disabled = false;
      busy = false;
    }
  };

  try {
    render((await api(platformSyncConfigEndpoint, { silent: true })) as NonNullable<AppDataStore['syncConfig']>);
  } catch (error) {
    meta.textContent = (error as Error).message;
  }
}
