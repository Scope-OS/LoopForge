interface GenericRequirementCheckSpec {
  label: string;
  fix: string;
  fixLabel: string;
  check: () => boolean;
}

interface GenericRequirementRow {
  key: string;
  label: string;
  hint: string;
  effect?: string;
  nodeId?: string;
  ok: boolean;
  fix?: string;
  fixLabel?: string;
  field?: string;
  status?: string;
}

interface SopMenuActionSpec {
  hook: string;
  run: (id: string) => void;
}

interface SopMenuItemSpec {
  action: string;
  label: string;
  icon: string;
  danger?: boolean;
}

interface PreflightExecutorCheck {
  name?: string;
  kind?: string;
  configured?: boolean;
  credentialSource?: string;
}

interface PreflightStepCheck extends WorkflowNode {
  role?: string;
  executor?: PreflightExecutorCheck;
}

interface PreflightCheckResult {
  workflowId?: string;
  target: string;
  machine?: string;
  repositories?: string[];
  autoSandbox?: boolean;
  sandbox?: string;
  responsibleUser?: string;
  warnings?: string[];
  requirementChecks?: Array<{ key: string; nodeId?: string; status: string }>;
  executors?: PreflightExecutorCheck[];
  steps?: PreflightStepCheck[];
  edges?: WorkflowEdge[];
  blocker?: string;
}

interface WorkflowPreflightHost extends Element {
  workflowPreflightRequest?: symbol;
}

interface SopMotionSnapshot {
  cards: Map<string, { el: HTMLElement; rect: DOMRect }>;
  host?: DOMRect;
  visible: boolean;
}

function renderCatalogScopes(): void {
  const workflows=state.data?.workflows||[],agents=state.data?.agents||[];
  const owned=workflows.filter(w=>!catalogGeneric(w)&&catalogOwned(w.projectId));
  const sopArchived=owned.filter(w=>w.status==='archived').length;
  const sopShared=workflows.filter(w=>!catalogGeneric(w)&&w.status!=='archived'&&catalogShared(w.projectId,w.shared)).length;
  const sopGeneric=workflows.filter(w=>catalogGeneric(w)).length;
  const agentProject=agents.filter(a=>catalogOwned(a.projectId)).length;
  const agentShared=agents.filter(a=>catalogShared(a.projectId,a.shared)).length;
  const set=(id: string, n: number)=>{const el=document.querySelector(`[data-scope-count="${id}"]`);if(el)el.textContent=String(n)};
  set('sop-project',owned.length-sopArchived);set('sop-shared',sopShared);set('sop-generic',sopGeneric);set('sop-archived',sopArchived);set('agent-project',agentProject);set('agent-shared',agentShared);
  document.querySelectorAll<HTMLElement>('[data-scope-for]').forEach(bar=>{
    const current=bar.dataset.scopeFor==='agent'?state.agentScope:state.sopScope;
    bar.querySelectorAll<HTMLElement>('[data-scope]').forEach(btn=>btn.classList.toggle('on',btn.dataset.scope===current));
  });
}
async function catalogItemFull(kind: 'workflow', id: string): Promise<WorkflowDefinition>;
async function catalogItemFull(kind: 'agent', id: string): Promise<AgentRecord>;
async function catalogItemFull(kind: 'workflow' | 'agent', id: string): Promise<WorkflowDefinition | AgentRecord> {
  return api<WorkflowDefinition | AgentRecord>(kind==='workflow'?`/api/workflows/${encodeURIComponent(id)}`:`/api/agents/${encodeURIComponent(id)}`);
}
function replaceCatalogItem(kind: 'workflow', saved: WorkflowDefinition): void;
function replaceCatalogItem(kind: 'agent', saved: AgentRecord): void;
function replaceCatalogItem(kind: 'workflow' | 'agent', saved: WorkflowDefinition | AgentRecord): void {
  if(kind==='workflow'){
    const wfSaved=saved as WorkflowDefinition;
    const list=state.data.workflows;
    const i=list.findIndex(x=>x.id===wfSaved.id);
    if(i>=0)list[i]=wfSaved;else list.unshift(wfSaved);
    if(state.workflow?.id===wfSaved.id)state.workflow=clone(wfSaved);
    return;
  }
  const agentSaved=saved as AgentRecord;
  const list=state.data.agents;
  const i=list.findIndex(x=>x.id===agentSaved.id);
  if(i>=0)list[i]=agentSaved;else list.unshift(agentSaved);
  if(state.selectedAgent===agentSaved.id)state.selectedAgent=agentSaved.id;
}
async function toggleShare(kind: 'workflow' | 'agent', id: string, targetShared?: boolean): Promise<void> {
  const list: Array<WorkflowDefinition | AgentRecord>=kind==='workflow'?state.data.workflows:state.data.agents;
  const item=list.find(x=>x.id===id);
  if(!item||!catalogOwned(item.projectId)){toast('只能共享本项目的内容');return}
  if(kind==='workflow'&&state.workflow?.id===id&&state.workflowDirty){toast(lfT('请先保存或放弃画布修改','Save or discard your canvas changes first'));return}
  try{
    if(kind==='workflow'){
      const full=await catalogItemFull('workflow',id);
      if(!catalogOwned(full.projectId)){toast('只能共享本项目的内容');return}
      if(targetShared!==undefined&&targetShared===Boolean(full.shared))return;
      if(!(await afConfirm({
        title:full.shared?lfT('撤回共享 LOOP','Unshare LOOP'):lfT('共享 LOOP','Share LOOP'),
        message:full.shared
          ?lfT('其他项目将不能再从团队共享里选择这条 LOOP。已经复制的版本由各自项目独立维护。','Other projects will lose access through Team shared. Existing copies remain independent.')
          :lfT('平台内其他项目将能在「流程模板 → 团队共享」查看、运行和复制这条 LOOP。你可以从本项目撤回共享，已经复制的版本由各自项目独立维护。','Other projects on this platform can find, run, and copy this LOOP under LOOP templates → Team shared. You can unshare it from this project. Existing copies remain independent.'),
        confirmText:full.shared?lfT('取消共享','Unshare'):lfT('共享','Share')
      })))return;
      const saved=await api<WorkflowDefinition>('/api/workflows',{method:'PUT',body:JSON.stringify({...full,shared:!full.shared})});
      replaceCatalogItem('workflow',saved);
      if(saved.shared){
        const roleIDs=new Set((saved.nodes||[]).filter(n=>n.type==='agent'&&n.agentId).map(n=>n.agentId));
        (state.data.agents||[]).forEach(agent=>{
          if(!roleIDs.has(agent.id)||agent.projectId!==saved.projectId)return;
          agent.shared=true;
          (state.data.rules||[]).forEach(item=>{if((agent.rules||[]).includes(item.id)&&item.projectId===agent.projectId)item.shared=true});
          (state.data.skills||[]).forEach(item=>{if((agent.skills||[]).includes(item.id)&&item.projectId===agent.projectId)item.shared=true});
        });
      }
      renderSOPCatalog();
      if(saved.shared){
        toast(lfT(`「${saved.name}」已共享。其他项目可在「流程模板 → 团队共享」中找到。`,`“${saved.name}” is available to other projects under LOOP templates → Team shared.`),'ok',10000,{data:true,action:{label:lfT('撤回共享','Unshare'),run:()=>toggleShare('workflow',id,false)}});
      }else{
        toast(saved.shared?'已共享，其他项目可在共享页看到':lfT('已撤回共享','Unshared'));
      }
      return;
    }
    const full=await catalogItemFull('agent',id);
    if(!catalogOwned(full.projectId)){toast('只能共享本项目的内容');return}
    if(targetShared!==undefined&&targetShared===Boolean(full.shared))return;
    if(!full.shared&&(full.skills||[]).length)state.data.skills=await api<SkillRecord[]>('/api/skills',{silent:true});
    if(!await confirmRoleSharing({...full,shared:!full.shared},full))return;
    const saved=await api<AgentRecord>('/api/agents',{method:'PUT',body:JSON.stringify({...full,shared:!full.shared})});
    replaceCatalogItem('agent',saved);
    if(saved.shared){
      (state.data.rules||[]).forEach(item=>{if((saved.rules||[]).includes(item.id)&&item.projectId===saved.projectId)item.shared=true});
      (state.data.skills||[]).forEach(item=>{if((saved.skills||[]).includes(item.id)&&item.projectId===saved.projectId)item.shared=true});
    }
    renderAgents();
    toast(saved.shared?'已共享，其他项目可在共享页看到':lfT('已撤回共享','Unshared'));
  }catch(e){toast((e as Error).message)}
}
// --- 通用模板：依赖预检与复制 -------------------------------------------------
// Generic templates are platform blueprints. Their 发起 MR node needs a 工蜂 Git
// Token to push and a 工蜂 MCP to create the merge
// request, so the catalog surfaces that dependency before adoption.
const GENERIC_REQUIREMENT_CHECKS: Record<string, GenericRequirementCheckSpec>={
  'gongfeng-git-token':{label:'Git 访问令牌',fix:'settings',fixLabel:'配置个人凭证',check:()=>!!(userById(state.currentUser?.id||'')||{}).gitHttpCredentialsConfigured},
  'gongfeng-mcp':{label:'工蜂 MCP',fix:'mcp',fixLabel:'去能力资产添加',check:()=>gongfengMCPInstalled()},
  'tapd-mcp':{label:'TAPD MCP',fix:'mcp',fixLabel:'去能力资产添加',check:()=>tapdMCPInstalled()}
};
function genericRequirementEffect(key: string): string {
  switch(key){
    case 'gongfeng-git-token':return lfT('没有目标主机的访问凭证时，私有仓库检出和推送会受阻。','Checkout of private repositories and pushes require a credential for the target host.');
    case 'gongfeng-mcp':return lfT('未安装时无法通过工蜂 MCP 创建 MR。复制后可安装并在交付角色中绑定。','The Gongfeng MCP cannot create an MR until it is installed. Bind it to the delivery role in your project copy.');
    case 'tapd-mcp':return lfT('流程可继续运行。验收结论保留为产物，由人工回写 TAPD。','The run can continue with an acceptance artifact for manual write-back to TAPD.');
    default:return lfT('请在试运行前核对依赖，具体影响由使用它的步骤决定。','Verify this dependency before starting. The effect depends on the step that uses it.');
  }
}
function gongfengMarketItem(): McpServerRecord | null {
  return (state.mcpMarket||[]).find(item=>(item.aliases||[]).includes('gongfeng')||/gongfeng/i.test(item.url||''))||null;
}
// With the catalog loaded, a market-installed row is recognised by its market
// ID or alias even when that ID does not mention the service. Rows without a
// market ID (custom MCPs) and installs made before the catalog loads fall back
// to name/URL matching. Kept self-contained: genericRequirementRows swallows
// errors, so a missing helper from another file would silently read as "not installed".
function projectMCPInstalled(market: McpServerRecord | null, pattern: RegExp): boolean {
  const keys=market?[market.id,...(market.aliases||[])].map(key=>String(key||'').toLowerCase()).filter(Boolean):[];
  return (state.data?.mcpServers||[]).some(item=>{
    if(item.scope!=='project'||item.projectId!==state.projectFilter)return false;
    if(keys.length&&item.marketId&&keys.includes(String(item.marketId).toLowerCase()))return true;
    return pattern.test(`${item.name||''} ${item.url||''} ${item.marketId||''}`);
  });
}
function gongfengMCPInstalled(): boolean {return projectMCPInstalled(gongfengMarketItem(),/gongfeng|工蜂/i)}
function tapdMarketItem(): McpServerRecord | null {
  return (state.mcpMarket||[]).find(item=>(item.aliases||[]).includes('tapd')||/tapd/i.test(item.url||''))||null;
}
function tapdMCPInstalled(): boolean {return projectMCPInstalled(tapdMarketItem(),/tapd/i)}
function genericRequirementRows(w: WorkflowDefinition | null | undefined): GenericRequirementRow[] {
  return (w?.requirements||[]).map(req=>{
    const meta: Partial<GenericRequirementCheckSpec>=GENERIC_REQUIREMENT_CHECKS[req.key]||{};
    let ok=false;
    try{ok=typeof meta.check==='function'?!!meta.check():false}catch{ok=false}
    return {key:req.key,label:req.label||meta.label||req.key,hint:req.hint||'',effect:ok?'':genericRequirementEffect(req.key),nodeId:req.nodeId||'',ok,fix:meta.fix||'',fixLabel:meta.fixLabel||'去处理'};
  });
}
function workflowNodeName(w: WorkflowDefinition | null | undefined, id: string): string {return (w?.nodes||[]).find(n=>n.id===id)?.name||id}
function genericRequirementChips(w: WorkflowDefinition | null | undefined): string {
  const rows=genericRequirementRows(w);
  if(!rows.length)return '';
  return `<div class="sop-requirements">${rows.map(r=>sopBadge(r.label,r.ok?'success':'warn',r.ok?'check':'alert',r.hint)).join('')}</div>`;
}
function sopResourceRequirements(w: WorkflowDefinition | null | undefined): GenericRequirementRow[] {
  const project=(state.data?.projects||[]).find(p=>p.id===(w?.projectId||state.projectFilter))||(state.data?.projects||[]).find(p=>p.id===state.projectFilter);
  const driver=((state.data?.sandboxes||[]).find(sb=>sb.id===w?.sandboxProfileId)||{}).driver||(/docker/i.test(w?.sandboxProfileId||'')?'docker':'');
  const usesRepo=(catalogGeneric(w)||(w?.tags||[]).some(t=>String(t).startsWith('generic-source:')))&&!!project?.defaultRepositoryId;
  const rows: GenericRequirementRow[]=[];
  if(usesRepo)rows.push({key:'run-repo',label:'GitHub 仓库（已绑定）',ok:true,hint:'使用项目已绑定的仓库。访问私有仓库或推送代码时需要在个人配置中配置 GitHub Token；未绑定仓库时可在任务工作区直接运行。'});
  if(w?.autoSelectSandbox)rows.push({key:'run-sandbox',label:'由 Agent 选择沙箱',ok:true,hint:'启动时按项目和任务选择运行沙箱。'});
  else if(driver==='docker')rows.push({key:'run-docker',label:'Docker',ok:state.data?.capabilities?.docker!==false,hint:state.data?.capabilities?.docker===false?'平台连不上 Docker，这个 LOOP 现在跑不了。重新运行 scripts/install.sh 会自动安装并挂载 Docker。':'在隔离的 Docker 沙箱里运行，首次运行会构建镜像，需要几分钟。'});
  return rows;
}
function sopRunRequirements(w: WorkflowDefinition | null | undefined): GenericRequirementRow[] {
  const nodes=w?.nodes||[],user=(userById(state.currentUser?.id||'')||{}) as Partial<UserRecord> & { agentCliCredentials?: Record<string, { apiKeyConfigured?: boolean }> };
  const resources=sopResourceRequirements(w);
  if(catalogGeneric(w)||(w?.tags||[]).some(tag=>tag.startsWith('generic-source:')))return resources;
  const rows: GenericRequirementRow[]=[];
  const executorIds=nodes.filter(n=>n.type==='agent'&&!isPreviewBuildNode(n.id)).map(node=>{
    const role=(state.data?.agents||[]).find(a=>a.id===node.agentId);
    return role?.executorId||(node as WorkflowNode&{executorId?:string}).executorId;
  });
  if(w?.preview?.enabled)executorIds.push(workflowPreviewExecutor(w));
  const providers=new Set<string>();
  for(const id of executorIds){
    const kind=(state.data?.executors||[]).find(e=>e.id===id)?.kind||id;
    if(kind&&['codebuddy','codex','claude','claude-code','opencode','cursor','agy','kimi','pi','dsh','zcode'].includes(kind))providers.add(kind==='claude'?'claude-code':kind);
  }
  const agentLabels: Record<string, string>={opencode:'OpenCode',cursor:'Cursor CLI',agy:'Antigravity',kimi:'Kimi Code',pi:'Pi',dsh:'DeepSeek Harness',zcode:'ZCode'};
  for(const kind of providers){
    const known: Record<string, [string, string, keyof UserRecord]>={codebuddy:['CodeBuddy','codeBuddyApiKey','codeBuddyApiKeyConfigured'],codex:['Codex','codexApiKey','codexApiKeyConfigured'],'claude-code':['Claude Code','claudeCodeApiKey','claudeCodeApiKeyConfigured']};
    const match=known[kind];
    const [label,field,flag]=match||[agentLabels[kind]||kind,'agentCli.'+kind,'agentCliConfigured' as keyof UserRecord];
    if(!match){
      rows.push({key:'run-key-'+kind,field,fix:'settings',fixLabel:'配置个人凭证',label:label+' API Key',ok:!!user.agentCliCredentials?.[kind]?.apiKeyConfigured,hint:lfT('Agent 节点使用 '+label+'，请在个人配置里配置对应 API Key。','Agent nodes use '+label+'. Configure its API key in Settings.')});
      continue;
    }
    rows.push({key:'run-key-'+kind,field,fix:'settings',fixLabel:'配置个人凭证',label:label+' API Key',ok:!!user[flag]||!!window.AgentFlowAssistantModels?.catalog().engines?.find(engine=>engine.id===kind&&engine.configured),hint:lfT('Agent 节点使用 '+label+'，请在个人配置里配置对应 API Key。','Agent nodes use '+label+'. Configure its API key in Settings.')});
  }
  return [...rows,...resources];
}
function sopRunRequirementChips(w: WorkflowDefinition | null | undefined): string {
  const rows=sopRunRequirements(w);
  if(!rows.length)return '';
  return `<div class="sop-requirements" aria-label="运行条件">${rows.map(r=>sopBadge((r.ok?'':'需要 ')+r.label,r.ok?'success':'warn',r.ok?'check':'alert',r.hint)).join('')}</div>`;
}
// --- 流程模板卡片 -------------------------------------------------------------
// Each card exposes one primary action; the rest live in the ⋯ popover.
const SOP_HEALTH_TONES: Record<string, { tone: string; icon: string }>={'运行中':{tone:'info',icon:'lamp'},'待确认':{tone:'warn',icon:'user-hold'},'有节点失败':{tone:'error',icon:'alert'},'已闭环':{tone:'success',icon:'check'},'有阻塞':{tone:'error',icon:'alert'},'未闭环':{tone:'error',icon:'alert'},'从未运行':{tone:'neutral',icon:'circle'}};
function sopHealthTone(health: { label?: string } | null | undefined): { tone: string; icon: string } {return (health?.label&&SOP_HEALTH_TONES[health.label])||{tone:'neutral',icon:'circle'}}
function sopBadge(label: string, tone: string, icon?: string, title?: string): string {
  const mark=icon==='lamp'?'<span class="sop-lamp" aria-hidden="true"><i></i></span>':icon?huiIcon(icon):'';
  return `<span class="sop-badge tone-${tone}"${title?` title="${escapeHTML(title)}"`:''}>${mark}<span class="sop-badge-label">${escapeHTML(label)}</span></span>`;
}
function sopHealthBadge(health: { label: string }): string {
  const {tone,icon}=sopHealthTone(health);
  const english: Record<string, string>={'运行中':'Running','待确认':'Awaiting confirmation','有节点失败':'A step failed','已闭环':'Completed','有阻塞':'Blocked','未闭环':'Incomplete','从未运行':'Never run'};
  return sopBadge(lfT(health.label,english[health.label]||health.label),tone,icon);
}
function workflowVersionLabel(w: WorkflowDefinition | null | undefined): string {
  return w&&(w.publishedRevision||w.status==='published') ? `v${w.version||1}` : '';
}
function sopStatusBadge(w: WorkflowDefinition | null | undefined): string {
  if(catalogGeneric(w))return sopBadge('通用','accent','layers');
  if(w?.status==='published')return sopBadge('已发布','success','check');
  if(w?.status==='archived')return sopBadge('已归档','neutral','circle');
  return sopBadge('草稿','neutral','edit');
}
function sopCardHead(left: string, hint: string, right: string): string {return `<div class="sop-card-head"><div>${left}<span class="sop-card-hint">${escapeHTML(hint||'')}</span></div>${right}</div>`}
function sopCardTitle(w: WorkflowDefinition): string {return `<div class="sop-card-title"><span class="sop-card-tile">${huiIcon('workflow')}</span><h3 title="${escapeHTML(w.name)}">${escapeHTML(w.name)}</h3></div>`}
function sopCardPrimary(attr: string, id: string, label: string, icon='', title=''): string {return `<button type="button" class="sop-card-primary" ${attr}="${escapeHTML(id)}" data-hover-ink-control${title?` title="${escapeHTML(title)}"`:''}>${icon?huiIcon(icon):''}${escapeHTML(label)}</button>`}
function sopCardMoreButton(w: WorkflowDefinition): string {if(catalogGeneric(w)&&!issueProjectWritable(state.projectFilter))return '';return `<button type="button" class="sop-card-more" data-sop-menu="${escapeHTML(w.id)}" data-hover-ink-control aria-haspopup="menu" aria-expanded="false" aria-label="更多操作" title="更多操作">${huiIcon('more-horizontal')}</button>`}
function sopRunCounts(runs: RunRecord[]): { active: number; waiting: number; failing: number } {
  const counts={active:0,waiting:0,failing:0};
  for(const run of runs){const key=runLiveState(run);if(key==='failedstep')counts.failing++;else if(key==='active'||key==='waiting'||key==='failing')counts[key]++}
  return counts;
}
function sopWaitingKpi(w: WorkflowDefinition, count: number): string {
  const label=lfT('待确认','Awaiting confirmation');
  return count
    ?`<button type="button" class="sop-kpi-link" data-sop-waiting="${escapeHTML(w.id)}" aria-label="${escapeHTML(lfT(`查看 ${w.name} 的 ${count} 条待确认运行`,`View ${count} runs awaiting confirmation for ${w.name}`))}"><b>${count}</b>${label}</button>`
    :`<span><b>0</b>${label}</span>`;
}
function sopFailingKpi(w: WorkflowDefinition, count: number): string {
  if(!count)return '';
  return `<button type="button" class="sop-kpi-link is-bad" data-sop-failing="${escapeHTML(w.id)}" aria-label="${escapeHTML(lfT(`查看 ${w.name} 的 ${count} 条有节点失败的运行`,`View ${count} runs of ${w.name} with a failed step`))}"><b>${count}</b>${lfT('有节点失败','Step failed')}</button>`;
}
function sopRunKpis(w: WorkflowDefinition, m: DashboardMetricsSummary, {active,waiting,failing=0}: {active:number;waiting:number;failing?:number}): string {
  return `<div class="sop-kpis sop-run-kpis${failing?' has-failing':''}"><span><b>${m.totalRuns||0}</b>${lfT('累计运行','All runs')}</span><span><b>${m.succeededRuns||0}</b>${lfT('成功','Succeeded')}</span><span${(m.failedRuns||0)>0?' class="is-bad"':''}><b>${m.failedRuns||0}</b>${lfT('失败','Failed')}</span><span><b>${active}</b>${lfT('执行中','Running')}</span>${sopWaitingKpi(w,waiting)}${sopFailingKpi(w,failing)}</div>`;
}
function workflowStepGroups(w: Pick<WorkflowDefinition, 'nodes' | 'edges'> | null | undefined): WorkflowNode[][] {
  const nodes=w?.nodes||[],pending=new Map(nodes.map(node=>[node.id,node]));
  const incoming=new Map(nodes.map(node=>[node.id,0])),outgoing=new Map<string, string[]>();
  for(const edge of w?.edges||[]){
    if(!edge.source||!edge.target||!pending.has(edge.source)||!pending.has(edge.target))continue;
    incoming.set(edge.target,(incoming.get(edge.target)||0)+1);
    if(!outgoing.has(edge.source))outgoing.set(edge.source,[]);
    outgoing.get(edge.source)!.push(edge.target);
  }
  const groups: WorkflowNode[][]=[];
  let ready=nodes.filter(node=>(incoming.get(node.id)||0)===0);
  while(ready.length){
    groups.push(ready);
    const next: WorkflowNode[]=[];
    for(const node of ready){
      pending.delete(node.id);
      for(const target of outgoing.get(node.id)||[]){
        incoming.set(target,(incoming.get(target)||0)-1);
        const targetNode=pending.get(target);
        if(incoming.get(target)===0&&targetNode)next.push(targetNode);
      }
    }
    ready=next;
  }
  if(pending.size)groups.push([...pending.values()]);
  return groups;
}
function workflowStepLabel(node: WorkflowNode): string {
  const name=node.name||node.id||lfT('未命名步骤','Unnamed step');
  return node.type==='approval'?`${name} (${lfT('人工确认','human confirmation')})`:name;
}
function sopStepPreview(w: WorkflowDefinition): string {
  const steps=workflowStepGroups(w).flat();
  if(!steps.length)return '';
  const text=steps.slice(0,3).map(workflowStepLabel).join(' · ')+(steps.length>3?` · ${lfT(`等 ${steps.length} 步`,`${steps.length} steps total`)}`:'');
  const attr=catalogGeneric(w)?'':' data-i18n-data';
  return `<div class="sop-step-preview" title="${escapeHTML(text)}"${attr}>${escapeHTML(text)}</div>`;
}
function workflowStepsHTML(workflow: Pick<WorkflowDefinition, 'nodes' | 'edges'> | null | undefined): string {
  const groups=workflowStepGroups(workflow);
  if(!groups.length)return `<p>${lfT('还没有步骤','No steps yet')}</p>`;
  return `<ol class="sop-readiness-steps">${groups.map(group=>`<li>${escapeHTML(group.map(workflowStepLabel).join(lfT('、',', ')))}${group.length>1?` <small>${lfT('同一阶段','same stage')}</small>`:''}</li>`).join('')}</ol>`;
}
function workflowReadinessDetails(workflow: WorkflowDefinition, check: PreflightCheckResult): string {
  const target=({automatic:lfT('项目自动分配','Project automatic assignment'),runner:check.machine||'',cloud:lfT('平台端','Platform server'),cloud_pool:lfT('平台执行机器池','Platform execution machine pool')} as Record<string, string>)[check.target]||'';
  const location=check.machine&&['automatic','cloud_pool'].includes(check.target)
    ?lfT(`${target} · 本次核验 ${check.machine}`,`${target} · Checked on ${check.machine}`):target;
  const repositories=Array.isArray(check.repositories)
    ?check.repositories.join(lfT('、',', '))||lfT('无绑定仓库，使用任务工作区','No repository bound. Uses the task workspace.')
    :'';
  const sandbox=check.autoSandbox?lfT(`运行时自动选择，当前可用沙箱为「${check.sandbox}」`,`The run selects a sandbox automatically. ${check.sandbox} is currently available.`):(check.sandbox||'');
  const rows=[
    [lfT('凭据核验身份','Credentials checked for'),check.responsibleUser||lfT('身份待核验','Identity to verify')],
    [lfT('执行位置','Execution location'),location],
    [lfT('运行沙箱','Run sandbox'),sandbox],
    [lfT('代码仓库','Repository'),repositories]
  ].filter(([,value])=>Boolean(value));
  const warnings=check.warnings||[];
  const requirementKey=(row: { key: string; nodeId?: string })=>`${row.key}:${row.nodeId||''}`;
  const statusByRequirement=new Map((check.requirementChecks||[]).map(row=>[requirementKey(row),row.status]));
  const requirements=genericRequirementRows(workflow).map(row=>({...row,status:statusByRequirement.get(requirementKey(row))||'pending'}));
  const configuredText=lfT('已配置','Configured'),missingText=lfT('未配置','Missing'),pendingText=lfT('待核验','To verify');
  const credentialLabel=(ex?: PreflightExecutorCheck)=>({
    personal:lfT('个人凭据','Personal credentials'),
    platform_shared:lfT('平台共享 CodeBuddy Key','Platform CodeBuddy key'),
    runner_login:lfT('Runner 本机登录','Runner account sign-in')
  } as Record<string, string>)[ex?.credentialSource||'']||'';
  const settingsButton=(key: string, label: string)=>`<button type="button" class="button ghost small" data-fix-requirement="${escapeHTML(key)}">${escapeHTML(label)}</button>`;
  const executors=(check.executors||[]).map(ex=>{
    const name=ex.name||ex.kind||lfT('责任人的默认执行器','Responsible user’s default executor');
    return `<li class="req-row"><div><b>${escapeHTML(lfT(`执行器 · ${name}`,`Executor · ${name}`))}</b>${credentialLabel(ex)?`<p>${credentialLabel(ex)}</p>`:''}</div><span>${ex.configured?configuredText:missingText}</span> ${ex.configured?'':settingsButton('run-executor',lfT('配置执行器','Configure executor'))}</li>`;
  });
  const declared=requirements.map(row=>{
    const step=row.nodeId&&workflowNodeName(workflow,row.nodeId);
    const effect=row.status==='configured'?'':genericRequirementEffect(row.key);
    const status=row.status==='configured'?configuredText:row.status==='missing'?missingText:pendingText;
    return `<li class="req-row"><div><b>${escapeHTML(row.label)}${step?` · ${escapeHTML(step)}`:''}</b>${row.hint?`<p>${escapeHTML(row.hint)}</p>`:''}${effect?`<p>${escapeHTML(effect)}</p>`:''}</div><span>${status}</span>${row.status!=='configured'&&row.fix?settingsButton(row.key,row.fixLabel||'去处理'):''}</li>`;
  });
  const stepDetails=(check.steps||[]).filter(step=>step.type==='agent').map(step=>{
    const executor=step.executor?.name||step.executor?.kind||lfT('责任人的默认执行器','Responsible user’s default executor');
    const status=step.executor?(step.executor.configured?configuredText:missingText):pendingText;
    return `<li>${escapeHTML([workflowStepLabel(step),step.role,executor,status,credentialLabel(step.executor)].filter(Boolean).join(' · '))}</li>`;
  });
  const pending=warnings.length||requirements.some(row=>row.status!=='configured')||!check.responsibleUser;
  return `${check.blocker?`<p class="sop-readiness-blocker"><b>${lfT('无法启动','Cannot start')}</b> ${escapeHTML(check.blocker)}</p>`:`<p><b>${pending?lfT('可以发起，仍有条件待核对','Can start with conditions to verify'):lfT('已通过运行前配置检查','Pre-run configuration check passed')}</b></p>`}
    <dl>${rows.map(([label,value])=>`<div><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}</dl>
    ${[...executors,...declared].length?`<ul class="sop-readiness-dependencies">${[...executors,...declared].join('')}</ul>`:''}
    ${warnings.length?`<ul>${warnings.map(warning=>`<li>${escapeHTML(warning)}</li>`).join('')}</ul>`:''}
    ${stepDetails.length?`<details class="sop-readiness-roles"><summary>${lfT('各步骤的角色与执行器','Roles and executors by step')}</summary><ul>${stepDetails.join('')}</ul></details>`:''}`;
}
async function renderWorkflowStartPreflight(host: Element | null | undefined, workflow: WorkflowDefinition, options: {
  projectId?: string;
  repositoryId?: string;
  draft?: boolean;
  hideSteps?: boolean;
  showSteps?: boolean;
  heading?: string;
  onResult?: (ready: boolean, check?: PreflightCheckResult) => void;
  onSaved?: (saved: WorkflowDefinition | undefined) => void;
  loadCheck?: () => Promise<PreflightCheckResult>;
}={}): Promise<void> {
  if(!host)return;
  const typedHost=host as WorkflowPreflightHost;
  const request=Symbol('workflow preflight');
  typedHost.workflowPreflightRequest=request;
  const projectId=options.projectId??(options.draft&&workflow.projectId?workflow.projectId:state.projectFilter??'');
  const project=(state.data?.projects||[]).find(p=>p.id===projectId);
  const repositoryId=options.repositoryId??project?.defaultRepositoryId??'';
  const steps=options.hideSteps?'':`<details class="sop-readiness-graph" ${options.showSteps?'open':''}><summary>${lfT('流程步骤','Workflow steps')}</summary><div data-preflight-steps>${workflowStepsHTML(workflow)}</div></details>`;
  typedHost.innerHTML=`<h2>${escapeHTML(options.heading||lfT('本次运行条件','Run requirements'))}</h2><div data-preflight-result></div>${steps}`;
  const result=typedHost.querySelector('[data-preflight-result]');
  if(!result)return;
  const current=()=>typedHost.isConnected&&typedHost.workflowPreflightRequest===request;
  options.onResult?.(false);
  const status=document.createElement('div');
  status.className='sop-readiness-status';
  result.append(status);
  if(options.draft){
    result.insertAdjacentHTML('afterbegin',`<p>${lfT('正在核对未保存的画布，检查不会保存草稿。','This check uses the unsaved canvas without saving it.')}</p>${options.onSaved?`<button type="button" class="button ghost small" data-check-save>${lfT('保存草稿后准备运行','Save draft to prepare a run')}</button>`:''}`);
    const save=result.querySelector<HTMLButtonElement>('[data-check-save]');
    if(save)save.onclick=async()=>{
      save.disabled=true;
      try{
        const saved=await saveWorkflow();
        if(current())options.onSaved?.(saved || undefined);
      }catch{
        if(current())save.disabled=false;
      }
    };
  }
  status.textContent=lfT('正在检查当前配置…','Checking current configuration…');
  try{
    let check: PreflightCheckResult;
    if(options.loadCheck){
      check=await options.loadCheck();
    }else{
      const payload:{workflowId:string;projectId:string;repositoryId:string;draft?:WorkflowDefinition}={workflowId:workflow.id,projectId,repositoryId};
      if(options.draft)payload.draft=workflow;
      check=await api<PreflightCheckResult>('/api/runs/preflight',{method:'POST',silent:true,body:JSON.stringify(payload)});
    }
    if(!current())return;
    const selected=options.draft?workflow:(state.data?.workflows||[]).find(w=>w.id===check.workflowId)||workflow;
    const stepList=typedHost.querySelector('[data-preflight-steps]');
    if(stepList)stepList.innerHTML=workflowStepsHTML(Array.isArray(check.steps)?{nodes:check.steps,edges:check.edges}:selected);
    status.innerHTML=workflowReadinessDetails(selected,check);
    status.querySelectorAll<HTMLButtonElement>('[data-fix-requirement]').forEach(button=>button.onclick=()=>{
      const modal=button.closest('#genericTemplateModal,#runModal');
      modal?.classList.remove('open');
      openGenericRequirementTarget(button.dataset.fixRequirement||'');
    });
    options.onResult?.(!check.blocker&&!options.draft,check);
  }catch(error){
    if(!current())return;
    status.innerHTML=`<p class="sop-readiness-blocker">${escapeHTML((error as Error).message||lfT('未能检查运行条件','Could not check run requirements'))}</p><button type="button" class="button ghost small" data-check-retry>${lfT('重新检查','Check again')}</button>`;
    const retry=status.querySelector<HTMLButtonElement>('[data-check-retry]');
    if(retry)retry.onclick=()=>renderWorkflowStartPreflight(typedHost,workflow,options);
  }
}
function sopRunCardBody(w: WorkflowDefinition, m: DashboardMetricsSummary, counts: { active: number; waiting: number; failing: number }): string {
  const health=metricHealth(m,counts.active,counts.waiting,counts.failing);
  const hint=m.totalRuns&&!['active','waiting','failing'].includes(health.key)?lfT(`${percent(m.successRate)} 成功率`,`${percent(m.successRate)} success rate`):health.hint;
  const description=w.description||lfT('暂无流程说明','No workflow description');
  return `${sopCardHead(sopHealthBadge(health),hint,sopStatusBadge(w))}${sopCardTitle(w)}<p title="${escapeHTML(description)}" data-i18n-data>${escapeHTML(description)}</p>${sopStepPreview(w)}${sopRunRequirementChips(w)}${genericRequirementChips(w)}${sopRunKpis(w,m,counts)}`;
}
function openWorkflowDependencies(id: string, context: Record<string, unknown>={}): void {openRunModal(id,{...context,dependenciesOnly:true})}
function sopDesignerLabel(w: WorkflowDefinition): string {return escapeHTML(lfT(`打开流程设计器：${w.name}`,`Open LOOP designer: ${w.name}`))}
function projectSOPCard(w: WorkflowDefinition, m: DashboardMetricsSummary={}, counts: { active: number; waiting: number; failing: number }={active:0,waiting:0,failing:0}): string {
  const recent=formatTimestamp(m.lastRunAt);
  const meta=[w.owner||'未分配负责人',workflowVersionLabel(w),recent?`最近 ${recent}`:'尚未运行'].filter(Boolean).join(' · ');
  const copied=(w.tags||[]).some(tag=>tag.startsWith('generic-source:'));
  const recovery=copied?`<button type="button" class="sop-status-link sop-dependency-link" data-workflow-dependencies="${escapeHTML(w.id)}">${lfT('查看运行依赖','View run dependencies')}</button>`:'';
  const shared=w.shared&&issueProjectWritable(w.projectId)?`<button type="button" class="sop-status-link sop-dependency-link" data-revoke-sop-share="${escapeHTML(w.id)}" data-i18n-data>${lfT('已共享 · 撤回','Shared · Unshare')}</button>`:'';
  return `<article class="sop-card" data-sop="${escapeHTML(w.id)}" tabindex="0" role="button" data-i18n-skip-attrs="aria-label" aria-label="${sopDesignerLabel(w)}">${sopRunCardBody(w,m,counts)}${recovery}${shared}<div class="sop-card-foot"><span class="sop-card-meta" title="${escapeHTML(meta)}">${escapeHTML(meta)}</span>${sopCardPrimary('data-open-sop',w.id,'打开')}${sopCardMoreButton(w)}</div></article>`;
}
function sharedSOPCard(w: WorkflowDefinition, m: DashboardMetricsSummary={}, counts: { active: number; waiting: number; failing: number }={active:0,waiting:0,failing:0}): string {
  const source=w.sourceProjectName||(state.data.projects||[]).find(p=>p.id===w.projectId)?.name||w.projectId;
  const from=source?lfT(`来自 ${source}`,`From ${source}`):lfT('平台','Platform');
  const maintainer=w.owner?lfT(`维护人 ${w.owner}`,`Maintainer ${w.owner}`):lfT('未分配维护人','Maintainer unassigned');
  const sharer=w.sharing?.by?lfT(`由 ${w.sharing.by} 分享`,`Shared by ${w.sharing.by}`):lfT('分享者未记录','Sharer unrecorded');
  const sharedAt=formatTimestamp(w.sharing?.at);
  const provenance=[from,sharer,sharedAt].filter(Boolean).join(' · ');
  const updated=formatTimestamp(w.updatedAt);
  const meta=[maintainer,workflowVersionLabel(w),updated&&lfT(`更新于 ${updated}`,`Updated ${updated}`)].filter(Boolean).join(' · ');
  return `<article class="sop-card" data-sop="${escapeHTML(w.id)}" tabindex="0" role="button" data-i18n-skip-attrs="aria-label" aria-label="${sopDesignerLabel(w)}">${sopRunCardBody(w,m,counts)}<div class="sop-share-provenance" data-i18n-data>${escapeHTML(provenance)}</div><div class="sop-card-foot"><span class="sop-card-meta" title="${escapeHTML(meta)}">${escapeHTML(meta)}</span>${issueProjectWritable(state.projectFilter)?sopCardPrimary('data-clone-workflow',w.id,'复制到本项目','copy'):''}</div></article>`;
}
function genericProjectCopy(w: WorkflowDefinition): WorkflowDefinition | undefined {return (state.data?.workflows||[]).find(x=>!catalogGeneric(x)&&x.status!=='archived'&&x.projectId===state.projectFilter&&(x.tags||[]).includes(`generic-source:${w.id}`))}
function genericVersionComparison(w: WorkflowDefinition, copy: WorkflowDefinition | undefined = genericProjectCopy(w)): string {
  const platform=`v${w.version||1}`;
  const labels=[lfT(`平台版 ${platform}`,`Platform ${platform}`)];
  if(copy){
    const version=workflowVersionLabel(copy);
    labels.push(version?lfT(`项目副本 ${version}`,`Project copy ${version}`):lfT('项目副本草稿','Project copy draft'));
    if((copy.sourceTemplateVersion||0)>0)labels.push(lfT(`复制自平台 v${copy.sourceTemplateVersion}`,`Copied from platform v${copy.sourceTemplateVersion}`));
  }else labels.push(lfT('尚无项目副本','No project copy'));
  return labels.join(' · ');
}
function genericSOPCard(w: WorkflowDefinition, m: DashboardMetricsSummary={}, counts: { active: number; waiting: number; failing: number }={active:0,waiting:0,failing:0}): string {
  const nodes=w.nodes||[],agentCount=nodes.filter(n=>n.type==='agent').length,gates=nodes.filter(n=>n.type==='approval').length;
  const copy=genericProjectCopy(w);
  const writable=issueProjectWritable(state.projectFilter);
  const primary=copy
    ?sopCardPrimary('data-open-sop',copy.id,'查看项目副本','eye')
    :writable
      ?sopCardPrimary('data-adopt-generic',w.id,'复制到本项目','copy','复制后归本项目所有、可自由修改，不再跟随平台更新')
      :sopCardPrimary('data-view-generic',w.id,lfT('查看模板','View template'),'eye');
  const label=writable
    ?lfT(`使用通用模板：${w.name}`,`Use built-in template: ${w.name}`)
    :lfT(`查看通用模板：${w.name}`,`View built-in template: ${w.name}`);
  const tags=(w.tags||[]).filter(t=>!t.startsWith('generic-source:')).join(' · ')||'通用模板';
  const versions=genericVersionComparison(w,copy);
  const maintainer=w.owner||lfT('平台维护','Platform maintained');
  const description=w.description||lfT('平台提供的通用流程模板','Built-in workflow template');
  const purpose=description.trim().match(/^[^。！？\n]+[。！？]|^[^\n]+?[.!?](?=\s|$)/u)?.[0]||description;
  const kpis=m.totalRuns||counts.active||counts.waiting||counts.failing?sopRunKpis(w,m,counts):`<div class="sop-kpis"><span><b>${nodes.length}</b>节点</span><span><b>${agentCount}</b>角色节点</span><span><b>${gates}</b>人工门禁</span><span><b>v${w.version||1}</b>版本</span></div>`;
  return `<article class="sop-card generic" data-generic-id="${escapeHTML(w.id)}" tabindex="0" role="button" aria-label="${escapeHTML(label)}">${sopCardHead(sopStatusBadge(w),versions,'')}${sopCardTitle(w)}<p title="${escapeHTML(description)}" data-i18n-data>${escapeHTML(purpose)}</p>${sopStepPreview(w)}${sopRunRequirementChips(w)}${genericRequirementChips(w)}${kpis}<div class="sop-card-foot"><span class="sop-card-meta" title="${escapeHTML(`${maintainer} · ${tags}`)}"><span class="sop-card-tag">${escapeHTML(maintainer)}</span>${escapeHTML(tags)}</span>${primary}${sopCardMoreButton(w)}</div></article>`;
}
function sopCatalogCard(w: WorkflowDefinition, metrics: Map<string, DashboardMetricsSummary>, live: RunRecord[]): string {
  const m=metrics.get(w.id)||{},counts=sopRunCounts(live.filter(r=>r.workflowId===w.id));
  if(catalogGeneric(w))return genericSOPCard(w,m,counts);
  return catalogOwned(w.projectId)?projectSOPCard(w,m,counts):sharedSOPCard(w,m,counts);
}
// --- 流程模板卡片 · ⋯ 菜单 -----------------------------------------------------
const SOP_MENU_ACTIONS: Record<string, SopMenuActionSpec>={
  share:{hook:'data-share-workflow',run:id=>toggleShare('workflow',id)},
  archive:{hook:'data-archive-workflow',run:id=>changeWorkflowArchive(id,true)},
  restore:{hook:'data-restore-workflow',run:id=>changeWorkflowArchive(id,false)},
  dependencies:{hook:'data-workflow-dependencies',run:id=>openWorkflowDependencies(id)},
  delete:{hook:'data-delete-workflow',run:id=>deleteWorkflow(id)},
  run:{hook:'data-run-generic',run:id=>openRunModal(id)},
  edit:{hook:'data-edit-generic',run:id=>openGenericTemplateEditor(id)}
};
function sopCardMenuItems(w: WorkflowDefinition | null | undefined): Array<SopMenuItemSpec | '-'> {
  if(!w)return [];
  if(catalogGeneric(w)){
    if(!issueProjectWritable(state.projectFilter))return [];
    return [{action:'run',label:'直接运行',icon:'play'},...(isPlatformAdmin()?[{action:'edit',label:'编辑模板',icon:'edit'}]:[])];
  }
  if(!catalogOwned(w.projectId))return [];
  const actions: Array<SopMenuItemSpec | '-'>=[{action:'dependencies',label:lfT('查看运行依赖','View run dependencies'),icon:'check'}];
  if(!issueProjectWritable(w.projectId))return actions;
  if(w.status==='archived')actions.push({action:'restore',label:lfT('恢复为草稿','Restore as draft'),icon:'refresh'});
  else actions.push(
    {action:'share',label:w.shared?'取消共享':'共享给其他项目',icon:w.shared?'close':'arrow-up'},
    {action:'archive',label:lfT('归档','Archive'),icon:'layers'});
  return [...actions,'-',{action:'delete',label:'删除',icon:'trash',danger:true}];
}
async function changeWorkflowArchive(id: string, archive: boolean): Promise<void> {
  if(state.workflow?.id===id&&state.workflowDirty){toast(lfT('请先保存或放弃画布修改','Save or discard your canvas changes first'));return}
  try{
    const workflow=await catalogItemFull('workflow',id);
    if(!catalogOwned(workflow.projectId)||(workflow.status==='archived')===archive)return;
    if(!(await afConfirm({
      title:archive?lfT('归档 LOOP','Archive LOOP'):lfT('恢复 LOOP','Restore LOOP'),
      message:archive
        ?lfT('归档后将停止接受新运行，历史运行会保留。可以在「已归档」中恢复。','Archiving prevents new runs and keeps run history. You can restore this LOOP from Archived.')
        :lfT('恢复为草稿后可以继续编辑和运行。','Restore this LOOP as a draft to edit or run it again.'),
      confirmText:archive?lfT('归档','Archive'):lfT('恢复','Restore')
    })))return;
    const saved=await api<WorkflowDefinition>('/api/workflows',{method:'PUT',body:JSON.stringify({...workflow,status:archive?'archived':'draft'})});
    replaceCatalogItem('workflow',saved);
    if(state.workflow?.id===id){markWorkflowClean();renderWorkflowMeta();renderCanvas();renderProperties()}
    renderSOPCatalog();
    toast(archive?lfT('LOOP 已归档','LOOP archived'):lfT('LOOP 已恢复为草稿','LOOP restored as a draft'));
  }catch(error){toast((error as Error).message)}
}
function sopCardMenuHTML(w: WorkflowDefinition): string {
  return sopCardMenuItems(w).map(item=>item==='-'?'<span class="sop-popover-sep" role="separator"></span>':`<button type="button" role="menuitem" tabindex="-1" class="issue-popover-item${item.danger?' danger':''}" data-sop-action="${item.action}" ${SOP_MENU_ACTIONS[item.action].hook}="${escapeHTML(w.id)}">${huiIcon(item.icon,'popover-icon')}${escapeHTML(item.label)}</button>`).join('');
}
let sopMenuPopover: HTMLElement | null = null, sopMenuTrigger: HTMLElement | null = null;
function ensureSOPMenuPopover(): HTMLElement {
  if(sopMenuPopover)return sopMenuPopover;
  const menu=document.createElement('div');
  menu.id='sopActionPopover';
  menu.className='issue-action-popover sop-action-popover';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label','LOOP 更多操作');
  menu.hidden=true;
  document.body.appendChild(menu);
  menu.addEventListener('click',e=>{
    const item=(e.target as Element|null)?.closest?.<HTMLElement>('[data-sop-action]');if(!item)return;
    e.stopPropagation();
    const action=SOP_MENU_ACTIONS[item.dataset.sopAction||''],id=item.getAttribute(action?.hook||'');
    hideSOPCardMenu(true);
    if(action&&id)action.run(id);
  });
  menu.addEventListener('keydown',e=>{
    const items=[...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')],i=document.activeElement?items.indexOf(document.activeElement as HTMLElement):-1;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      const n=items.length,down=e.key==='ArrowDown';if(!n)return;
      items[i<0?(down?0:n-1):(i+(down?1:n-1))%n].focus();
    }
    else if(e.key==='Home'||e.key==='End'){e.preventDefault();items[e.key==='Home'?0:items.length-1]?.focus()}
    else if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();hideSOPCardMenu(true)}
  });
  document.addEventListener('click',e=>{
    const target=e.target as Element|null;
    if(menu.hidden||menu.contains(target as Node)||target?.closest?.('[data-sop-menu]'))return;
    hideSOPCardMenu();
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden)hideSOPCardMenu(true)});
  window.addEventListener('resize',()=>hideSOPCardMenu(),{passive:true});
  window.addEventListener('scroll',e=>{if(!menu.contains(e.target as Node))hideSOPCardMenu()},{passive:true,capture:true});
  sopMenuPopover=menu;
  return menu;
}
function hideSOPCardMenu(restoreFocus=false): void {
  if(!sopMenuPopover||sopMenuPopover.hidden)return;
  const trigger=sopMenuTrigger;
  sopMenuPopover.hidden=true;
  sopMenuPopover.innerHTML='';
  sopMenuTrigger=null;
  trigger?.setAttribute('aria-expanded','false');
  if(restoreFocus&&trigger?.isConnected)trigger.focus({preventScroll:true});
}
function positionSOPCardMenu(): void {
  const menu=sopMenuPopover,trigger=sopMenuTrigger;if(!menu||!trigger)return;
  const r=trigger.getBoundingClientRect(),w=menu.offsetWidth||188,h=menu.offsetHeight||88;
  const left=Math.max(8,Math.min(r.right-w,window.innerWidth-w-8));
  let top=r.bottom+6;
  if(top+h>window.innerHeight-8)top=Math.max(8,r.top-h-6);
  menu.style.left=`${Math.round(left)}px`;
  menu.style.top=`${Math.round(top)}px`;
}
function showSOPCardMenu(trigger: HTMLElement): void {
  const menu=ensureSOPMenuPopover();
  if(!menu.hidden&&sopMenuTrigger===trigger){hideSOPCardMenu(true);return}
  hideSOPCardMenu();
  if(typeof hideIssueActionMenu==='function')hideIssueActionMenu();
  const w=(state.data?.workflows||[]).find(x=>x.id===trigger.dataset.sopMenu);
  const html=w?sopCardMenuHTML(w):'';
  if(!html)return;
  menu.innerHTML=html;
  window.AgentFlowHarnessIcons?.hydrate?.(menu);
  menu.hidden=false;
  sopMenuTrigger=trigger;
  trigger.setAttribute('aria-expanded','true');
  positionSOPCardMenu();
  menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus({preventScroll:true});
}
// A metrics refresh replaces the card markup; keep an open menu attached to the new ⋯.
function syncSOPCardMenu(root: ParentNode): void {
  if(!sopMenuPopover||sopMenuPopover.hidden||sopMenuTrigger?.isConnected)return;
  const id=sopMenuTrigger?.dataset.sopMenu;
  const next=[...root.querySelectorAll<HTMLElement>('.sop-card:not(.is-leaving) [data-sop-menu]')].find(b=>b.dataset.sopMenu===id);
  if(!next){hideSOPCardMenu();return}
  sopMenuTrigger=next;
  next.setAttribute('aria-expanded','true');
  positionSOPCardMenu();
}
// --- 流程模板卡片 · 动效 -------------------------------------------------------
// Cards enter once per reveal context (view activation + scope + filter + sort);
// content refreshes inside the same context only move cards whose slot changed.
const sopCatalogMotion=(()=>{
  const seen=new Set<string>(),entering=new Map<string, { start: number; index: number }>();
  const reduced=typeof window!=='undefined'&&typeof window.matchMedia==='function'?window.matchMedia('(prefers-reduced-motion: reduce)'):{matches:false};
  const now=()=>typeof performance!=='undefined'?performance.now():Date.now();
  const enterMs=550,stepMs=30,maxIndex=10;
  let activation=0,played=-1,context: string | null = null;
  const keyOf=(el: HTMLElement)=>el.dataset.sop?`sop:${el.dataset.sop}`:el.dataset.genericId?`generic:${el.dataset.genericId}`:'';
  const liveCards=(root: ParentNode)=>[...root.querySelectorAll<HTMLElement>('.sop-card:not(.is-leaving)')];
  const visible=(root: Element)=>root.getClientRects().length>0;
  function snapshot(root: HTMLElement): SopMotionSnapshot {
    const cards=new Map<string, { el: HTMLElement; rect: DOMRect }>();
    if(!visible(root))return {cards,visible:false};
    liveCards(root).forEach(el=>{const key=keyOf(el);if(key)cards.set(key,{el,rect:el.getBoundingClientRect()})});
    return {cards,host:root.getBoundingClientRect(),visible:true};
  }
  function enter(el: HTMLElement, key: string, index: number, elapsed=0): void {
    el.style.setProperty('--card-index',String(index));
    if(elapsed)el.style.animationDelay=`${Math.min(index,maxIndex)*stepMs-elapsed}ms`;
    el.classList.add('is-entering');
    el.addEventListener('animationend',function done(e: Event){if(e.target!==el)return;el.classList.remove('is-entering');el.style.animationDelay='';entering.delete(key);el.removeEventListener('animationend',done)});
  }
  function flip(el: HTMLElement, dx: number, dy: number): void {
    el.style.transition='none';
    el.style.transform=`translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(!el.isConnected)return;
      el.style.transition='transform .58s var(--hui-ease-flow), box-shadow .4s var(--hui-ease-flow), border-color .3s var(--hui-ease-flow)';
      el.style.transform='';
      setTimeout(()=>{if(!el.style.transform)el.style.transition=''},640);
    }));
  }
  function leave(root: Element, before: SopMotionSnapshot, keep: Set<string>): void {
    before.cards.forEach((prev,key)=>{
      if(keep.has(key))return;
      const ghost=prev.el;
      ghost.classList.remove('is-entering');
      ghost.classList.add('is-leaving');
      ghost.setAttribute('aria-hidden','true');
      ghost.setAttribute('inert','');
      ghost.removeAttribute('tabindex');
      const hostLeft=before.host?.left||0,hostTop=before.host?.top||0;
      Object.assign(ghost.style,{left:`${prev.rect.left-hostLeft}px`,top:`${prev.rect.top-hostTop}px`,width:`${prev.rect.width}px`,height:`${prev.rect.height}px`,transform:'',transition:'',animationDelay:''});
      root.appendChild(ghost);
      const remove=()=>ghost.remove();
      ghost.addEventListener('animationend',remove,{once:true});
      setTimeout(remove,260);
    });
  }
  function play(root: Element, before: SopMotionSnapshot, revealKey: string): void {
    const ctx=`${activation}|${revealKey}`,replay=ctx!==context;
    context=ctx;
    if(replay){seen.clear();entering.clear()}
    // Cards left over from before the view was re-entered are not on screen to move from.
    if(played!==activation)before={cards:new Map(),visible:false};
    played=activation;
    const cards=liveCards(root);
    if(reduced.matches||!visible(root)){
      if(visible(root))cards.forEach(el=>seen.add(keyOf(el)));
      return;
    }
    const t=now(),keep=new Set(cards.map(keyOf));
    let index=0;
    cards.forEach(el=>{
      const key=keyOf(el),prev=before.visible?before.cards.get(key):null,running=entering.get(key);
      if(prev&&running&&t-running.start<enterMs+Math.min(running.index,maxIndex)*stepMs){
        enter(el,key,running.index,t-running.start);
      }else if(prev){
        entering.delete(key);
        const r=el.getBoundingClientRect(),dx=prev.rect.left-r.left,dy=prev.rect.top-r.top;
        if(Math.abs(dx)>.5||Math.abs(dy)>.5)flip(el,dx,dy);
      }else if(!seen.has(key)){
        entering.set(key,{start:t,index});
        enter(el,key,index++);
      }
      seen.add(key);
    });
    if(before.visible)leave(root,before,keep);
  }
  return {snapshot,play,reset(){activation++;seen.clear();entering.clear()},get reduced(){return reduced.matches}};
})();
function sopCatalogFocus(root: Element): { sop: string; generic: string; part: string | undefined } | null {
  const el=document.activeElement as Element|null;
  if(!el||!root.contains(el))return null;
  const card=el.closest<HTMLElement>('.sop-card');if(!card)return null;
  const part=el===card?'':['[data-sop-menu]','[data-sop-waiting]','[data-sop-failing]','[data-workflow-dependencies]','.sop-card-primary'].find(selector=>el.matches(selector));
  return {sop:card.dataset.sop||'',generic:card.dataset.genericId||'',part};
}
function restoreSOPCatalogFocus(root: Element, focus: { sop: string; generic: string; part: string | undefined } | null): void {
  if(!focus)return;
  const card=liveSOPCards(root).find(c=>(focus.sop&&c.dataset.sop===focus.sop)||(focus.generic&&c.dataset.genericId===focus.generic));
  (card&&focus.part?card.querySelector<HTMLElement>(focus.part):card)?.focus({preventScroll:true});
}
function liveSOPCards(root: ParentNode): HTMLElement[] {return [...root.querySelectorAll<HTMLElement>('.sop-card:not(.is-leaving)')]}
function openSOPDesigner(id: string, missing='LOOP 不存在或已删除'): boolean | Promise<boolean> {
  const wf=(state.data.workflows||[]).find(x=>x.id===id);
  if(!wf){toast(missing);return false}
  if(state.workflow?.id!==id){
    if(state.workflowDirty)return switchFlowWorkflow(id).then(switched=>{
      if(switched)switchView('flow');
      return switched;
    });
    state.workflow=clone(wf);
    state.selectedNode=null;
    if(typeof markWorkflowClean==='function')markWorkflowClean();
    if(typeof flowHistory!=='undefined')flowHistory.clear();
  }
  switchView('flow');
  if(!state.workflowDirty&&typeof syncWorkflowFromServer==='function')void syncWorkflowFromServer(id);
  return true;
}
function activateSOPCard(card: HTMLElement): void {
  if(card.dataset.genericId)void openGenericTemplateModal(card.dataset.genericId);
  else if(card.dataset.sop)void openSOPDesigner(card.dataset.sop);
}
function bindSOPCatalogEvents(root: HTMLElement): void {
  if(root.dataset.sopEvents)return;
  root.dataset.sopEvents='1';
  root.addEventListener('click',e=>{
    const target=e.target as Element|null;
    const card=target?.closest?.<HTMLElement>('.sop-card');
    if(!card||card.classList.contains('is-leaving'))return;
    const btn=target?.closest?.<HTMLElement>('button');
    if(btn){
      e.stopPropagation();
      if(btn.dataset.sopMenu){showSOPCardMenu(btn);return}
      hideSOPCardMenu();
      if(btn.dataset.openSop)void openSOPDesigner(btn.dataset.openSop,'项目副本不存在或已删除');
      else if(btn.dataset.sopWaiting)openScopedRunList('waiting',btn.dataset.sopWaiting);
      else if(btn.dataset.sopFailing)openScopedRunList('failedstep',btn.dataset.sopFailing);
      else if(btn.dataset.workflowDependencies)openWorkflowDependencies(btn.dataset.workflowDependencies);
      else if(btn.dataset.revokeSopShare)void toggleShare('workflow',btn.dataset.revokeSopShare,false);
      else if(btn.dataset.cloneWorkflow)cloneWorkflow(btn.dataset.cloneWorkflow);
      else if(btn.dataset.adoptGeneric||btn.dataset.viewGeneric)void openGenericTemplateModal(btn.dataset.adoptGeneric||btn.dataset.viewGeneric||'');
      return;
    }
    hideSOPCardMenu();
    activateSOPCard(card);
  });
  root.addEventListener('keydown',e=>{
    const target=e.target as HTMLElement|null;
    if((e.key!=='Enter'&&e.key!==' ')||!target?.matches?.('.sop-card:not(.is-leaving)'))return;
    e.preventDefault();
    hideSOPCardMenu();
    activateSOPCard(target);
  });
}
async function openGenericTemplateEditor(id: string): Promise<void> {
  const w=(state.data?.workflows||[]).find(x=>x.id===id&&catalogGeneric(x));
  if(!w){toast('通用模板不存在或已下架');return}
  if(!isPlatformAdmin()){toast('只有平台管理员可以编辑通用模板');return}
  if(await openSOPDesigner(id))await refreshGenericWorkflowRoles();
}
async function openGenericTemplateModal(id: string): Promise<void> {
  const w=(state.data?.workflows||[]).find(x=>x.id===id&&catalogGeneric(x));
  if(!w){toast('通用模板不存在或已下架');return}
  state.genericTemplateId=id;
  const writable=issueProjectWritable(state.projectFilter);
  const confirmEl=$('#confirmGenericTemplate');if(confirmEl)confirmEl.hidden=!writable;
  const directEl=$('#runGenericTemplateDirect');if(directEl)directEl.hidden=!writable;
  const hintEl=$('#genericTemplateActionHint');if(hintEl)hintEl.hidden=!writable;
  const titleEl=$('#genericTemplateTitle');
  if(titleEl)titleEl.textContent=writable
    ?lfT(`使用「${w.name}」`,`Use "${w.name}"`)
    :lfT(`查看「${w.name}」`,`View "${w.name}"`);
  const introEl=$('#genericTemplateIntro');
  if(introEl)introEl.textContent=w.description||lfT('平台提供的通用流程模板。','Built-in workflow template.');
  const nodes=w.nodes||[],agentCount=nodes.filter(n=>n.type==='agent').length,gates=nodes.filter(n=>n.type==='approval').length;
  const structEl=$('#genericTemplateStructure');
  if(structEl)structEl.innerHTML=`<span>${escapeHTML(genericVersionComparison(w))}</span><span>${nodes.length} 个节点</span><span>${agentCount} 个角色节点</span><span>${gates} 个人工门禁</span>${nodes.some(n=>n.id==='mr')?'<span class="highlight">含「发起 PR」节点</span>':''}`;
  $('#genericTemplateModal')?.classList.add('open');
  await renderWorkflowStartPreflight($('#genericTemplateRequirements'),w,{heading:lfT('直接运行的条件','Requirements for running the template')});
}
function openGenericRequirementTarget(key: string): void {
  if(key==='run-executor'){
    $('#genericTemplateModal')?.classList.remove('open');
    gotoCredential('executors');
    return;
  }
  const meta=GENERIC_REQUIREMENT_CHECKS[key];if(!meta)return;
  $('#genericTemplateModal')?.classList.remove('open');
  if(key==='gongfeng-git-token'){gotoCredential('gitHttpCredentials');return}
  if(meta.fix==='mcp'){
    const query=key==='tapd-mcp'?'tapd':'gongfeng';
    state.mcpScope='project';state.mcpQuery=query;
    const input=$<HTMLInputElement>('#mcpMarketSearch');if(input)input.value=query;
    switchView('mcp');
    toast(query==='tapd'?'在「能力资产 › MCP」添加 TAPD MCP，添加后回到通用模板查看状态':'在「能力资产 › MCP」添加 Gongfeng MCP，添加后回到通用模板查看状态');
    return;
  }
  switchView('settings');
  toast('在「个人凭证」中配置后，重新打开通用模板即可看到最新状态');
}
async function adoptGenericTemplate(): Promise<void> {
  const src=(state.data?.workflows||[]).find(w=>w.id===state.genericTemplateId&&catalogGeneric(w));
  if(!src){toast('通用模板不存在或已下架');return}
  if(!state.projectFilter){toast('请先在顶部选择一个项目');return}
  if(!issueProjectWritable(state.projectFilter)){toast(lfT('此项目仅可查看','Read-only access to this project'));return}
  const button=$<HTMLButtonElement>('#confirmGenericTemplate');if(!button)return;
  button.disabled=true;button.textContent='复制中…';
  try{
    const copied=await api<WorkflowDefinition>(`/api/workflows/${encodeURIComponent(src.id)}/clone`,{method:'POST',body:JSON.stringify({id:uid('sop'),name:(src.name||'').replace(/^通用/,''),owner:src.owner||'',projectId:state.projectFilter})});
    prepareWorkflowCopy(copied,true);
    state.workflow=clone(copied);state.selectedNode=null;state.sopScope='project';markWorkflowClean();
    $('#genericTemplateModal')?.classList.remove('open');
    renderAll();switchView('flow');
    notifyWorkflowCopy(await reloadCopiedWorkflowRoles(copied),copied);
  }catch(e){toast((e as Error).message||'复制通用模板失败')}
  finally{button.disabled=false;button.textContent='复制到本项目'}
}
function sopCatalogEmptyMessage(scope: string, writable: boolean, hasDefault: boolean): string {
  if(scope==='generic')return lfT('通用模板暂时不可用。','Built-in templates are temporarily unavailable.');
  if(scope==='shared')return lfT('还没有共享给当前项目的 LOOP。其他项目共享的模板会显示在这里。','No LOOPs have been shared with this project. Templates shared by other projects will appear here.');
  if(scope==='archived')return lfT('本项目没有已归档的 LOOP。','This project has no archived LOOPs.');
  if(!writable){
    return hasDefault
      ?lfT('本项目没有自建或复制的 LOOP。可以查看上方默认 LOOP。','This project has no custom LOOPs. View the default LOOP above.')
      :lfT('本项目还没有可查看的 LOOP。','This project has no LOOPs to view yet.');
  }
  return hasDefault
    ?lfT('本项目还没有自建或复制的 LOOP。可以使用上方默认 LOOP，也可以复制一个模板开始。','This project has no custom LOOPs. Use the default above or copy a template to get started.')
    :lfT('当前项目还没有 LOOP。可以新建，或从共享模板 / 通用模板复制一份。','Create a LOOP or copy a shared or built-in template to get started.');
}
let renderSOPCatalog = function (): void {
  const writable=issueProjectWritable(state.projectFilter);
  const create=$('#newSOP');if(create)create.hidden=!writable;
  renderCatalogScopes();
  let workflows=scopedWorkflows();
  const metrics=new Map<string, DashboardMetricsSummary>(((state.data.workflowMetrics||[]) as DashboardMetricsSummary[]).map(m=>[m.workflowId||'',m]));
  const live=liveRuns();
  const all=[...metrics.values()],totalRuns=all.reduce((n,m)=>n+(m.totalRuns||0),0),succeeded=all.reduce((n,m)=>n+(m.succeededRuns||0),0),failed=all.reduce((n,m)=>n+(m.failedRuns||0),0),tokens=all.reduce((n,m)=>n+(m.totalTokens||0),0);
  const {active,waiting,failing}=sopRunCounts(live);
  const scopeLabels: Record<string, [string, string]>={project:['项目','project'],shared:['共享','shared'],generic:['通用','built-in'],archived:['已归档','archived']};
  const [scopeZh,scopeEn]=scopeLabels[state.sopScope]||scopeLabels.project;
  const scopeCount=workflows.length;
  const scopeSummary=lfT(`${scopeCount} 条${scopeZh} LOOP`,`${scopeCount} ${scopeEn} ${scopeCount===1?'LOOP':'LOOPs'}`);
  const overviewEl=$('#sopOverview');
  if(overviewEl)overviewEl.innerHTML=`<div class="overview-metric primary"><span>本项目运行</span><b>${totalRuns}</b><small>${scopeSummary}</small></div><div class="overview-metric success"><span>已闭环</span><b>${succeeded}</b><small>${totalRuns?percent(succeeded*100/totalRuns):'暂无运行'}</small></div><div class="overview-metric live"><span>${lfT('执行中','Running')}</span><b>${active}</b></div><div class="overview-metric"><span>${lfT('待确认','Awaiting confirmation')}</span><b>${waiting}</b>${waiting?`<button type="button" class="sop-status-link" data-project-waiting>${lfT('查看待确认运行','View runs awaiting confirmation')}</button>`:''}</div><div class="overview-metric danger${failed>0||failing>0?' is-bad':''}"><span>失败运行</span><b>${failed}</b><small>${failing?lfT(`另有 ${failing} 个未结束的运行有节点失败`,`${failing} open ${failing===1?'run has':'runs have'} a failed step`):totalRuns?percent(failed*100/totalRuns):'0%'}</small></div><div class="overview-metric"><span>Token 消耗</span><b>${formatTokens(tokens)}</b><small>当前项目累计</small></div>`;
  const waitingLink=$('#sopOverview [data-project-waiting]');
  if(waitingLink)waitingLink.onclick=()=>openScopedRunList('waiting');
  const filter=$<HTMLSelectElement>('#sopHealthFilter')?.value||'all',sort=$<HTMLSelectElement>('#sopSort')?.value||'recent';
  if(filter!=='all')workflows=workflows.filter(w=>{
    const counts=sopRunCounts(live.filter(r=>r.workflowId===w.id));
    if(['active','waiting','failing'].includes(filter))return (counts[filter as keyof typeof counts]||0)>0;
    return metricHealth(metrics.get(w.id),counts.active,counts.waiting,counts.failing).key===filter;
  });
  workflows.sort((a,b)=>{const x: Partial<DashboardMetricsSummary>=metrics.get(a.id)||{},y: Partial<DashboardMetricsSummary>=metrics.get(b.id)||{};if(sort==='runs')return (y.totalRuns||0)-(x.totalRuns||0);if(sort==='closure')return (y.closureRate||0)-(x.closureRate||0);if(sort==='failures')return (y.failedRuns||0)-(x.failedRuns||0);return new Date(y.lastRunAt||0).getTime()-new Date(x.lastRunAt||0).getTime()});
  const statsEl=$('#sopStats');
  if(statsEl)statsEl.innerHTML=`<span class="issue-stat">${workflows.length} LOOPs</span><span class="issue-stat">${workflows.filter(w=>w.status==='published').length} 已发布</span><span class="issue-stat">${new Set(workflows.map(w=>w.owner).filter(Boolean)).size} 负责人</span>`;
  const defaultHost=$('#sopProjectDefault');
  const project=(state.data?.projects||[]).find(p=>p.id===state.projectFilter);
  const projectDefault=(state.data?.workflows||[]).find(w=>w.id===project?.workflowId);
  if(defaultHost){
    defaultHost.hidden=!projectDefault;
    defaultHost.textContent=projectDefault?lfT(`项目默认 LOOP · ${projectDefault.name}`,`Project default LOOP · ${projectDefault.name}`):'';
    defaultHost.onclick=()=>{if(!projectDefault)return;if(catalogGeneric(projectDefault))void openGenericTemplateModal(projectDefault.id);else void openSOPDesigner(projectDefault.id)};
  }
  const empty=sopCatalogEmptyMessage(state.sopScope, writable, !!projectDefault);
  const emptyText=filter!=='all'&&scopedWorkflows().length?'当前筛选下没有 LOOP。可以切换健康状态查看全部。':empty;
  const sopCatalog=$('#sopCatalog');
  if(!sopCatalog)return;
  bindSOPCatalogEvents(sopCatalog);
  const before=sopCatalogMotion.snapshot(sopCatalog),focus=sopCatalogFocus(sopCatalog);
  sopCatalog.innerHTML=workflows.map(w=>sopCatalogCard(w,metrics,live)).join('')||`<div class="empty-properties sop-empty">${huiIcon('workflow-empty')}<b>${emptyText}</b></div>`;
  window.AgentFlowHarnessIcons?.hydrate?.(sopCatalog);
  sopCatalogMotion.play(sopCatalog,before,[state.projectFilter,state.sopScope,filter,sort].join('|'));
  restoreSOPCatalogFocus(sopCatalog,focus);
  syncSOPCardMenu(sopCatalog);
};
async function refreshWorkflowMetrics(): Promise<void> {
  try{
    const opt={silent:true};
    const [metrics,runs,workflows]=await Promise.all([api<AppDataStore['workflowMetrics']>('/api/workflow-metrics'+projectQuery(),opt),api<RunRecord[]>('/api/runs',opt),api<WorkflowDefinition[]>('/api/workflows',opt).catch(()=>null)]);
    state.data.workflowMetrics=metrics;
    if(Array.isArray(workflows)){
      state.data.workflows=workflows;
      if(state.workflow?.id&&!state.workflowDirty){
        const fresh=workflows.find(w=>w.id===state.workflow?.id);
        if(fresh&&((fresh.revision as number|undefined)||0)>((state.workflow.revision as number|undefined)||0)){
          state.workflow=clone(fresh);state.workflowSaved=clone(fresh);
        }
      }
    }
    state.data.runs=runs;updateApprovalBadge();renderSOPCatalog();
  }catch(e){toast((e as Error).message)}
}
