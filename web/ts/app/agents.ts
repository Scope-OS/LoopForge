interface AgentPresetSpec {
  id: string;
  name: string;
  title: string;
  desc: string;
  prompt: string;
}

interface AgentTabHostElement extends HTMLElement {
  _agentTabObserved?: boolean;
  _agentTabKeys?: boolean;
}

interface AgentFormElement extends HTMLFormElement {
  roleSharingListener?: (event: Event) => void;
}

interface AgentPickerOption {
  id: string;
  name: string;
  family?: string;
  icon?: boolean;
}

function agentFormControl(form: HTMLFormElement | null | undefined, name: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  return (form?.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null) || null;
}

function renderAgentsLegacy(): void {
  const list=$('#agentList');if(!list)return;
  list.innerHTML=state.data.agents.map(a=>`<div class="agent-card ${state.selectedAgent===a.id?'active':''}" data-id="${a.id}"><div class="agent-card-top"><h3>${escapeHTML(a.name)}</h3><span class="pill">v${a.version}</span></div><p>${escapeHTML(a.description||'暂无说明')}</p><div class="chips"><span class="chip">${a.rules?.length||0} rules</span><span class="chip">${a.skills?.length||0} skills</span><span class="chip">${a.mcpServers?.length||0} MCP</span></div></div>`).join('');
  list.querySelectorAll<HTMLElement>('.agent-card').forEach(el=>el.onclick=()=>{const agent=state.data.agents.find(a=>a.id===el.dataset.id);if(agent)selectAgent(agent)});
  if(!state.selectedAgent&&state.data.agents[0])selectAgent(state.data.agents[0],false);
}
function agentDisplayName(agent: Partial<AgentRecord>): string {
  const platformOwned=!agent.projectId||agent.projectId==='platform';
  return platformOwned&&agent.id==='baseline-align-resolver'&&agent.name==='基线对齐执行员'
    ?lfT(agent.name,'Baseline alignment agent'):(agent.name||'');
}
function renderAgents(): void {
  const list=$('#agentList');if(!list)return;renderCatalogScopes();
  const query=($<HTMLInputElement>('#agentSearch')?.value||'').trim().toLowerCase(),agents=scopedAgents().filter(a=>!query||`${a.name} ${agentDisplayName(a)} ${a.id} ${a.description} ${(a.rules||[]).join(' ')} ${(a.skills||[]).join(' ')}`.toLowerCase().includes(query));
  const used=new Map<string, number>();(state.data.workflows||[]).forEach(w=>(w.nodes||[]).forEach(n=>{if(n.agentId)used.set(n.agentId,(used.get(n.agentId)||0)+1)}));
  const referenced=agentReferenceWorkflows(),ownerLabels=agentOwnerLabels(agents,referenced);
  const usageOwners=(a: AgentRecord)=>{
    if(ownerLabels.has(a.id)){const label=ownerLabels.get(a.id)||'';return {text:label,title:label}}
    const owners=referenced.get(a.id)||[],names=owners.slice(0,2).map(w=>w.name||w.id);
    if(owners.length>2)names.push(`+${owners.length-2}`);
    return {text:names.join('、'),title:owners.map(w=>w.name||w.id).join('、')};
  };
  const usageLine=(a: AgentRecord, uses: number)=>{
    if(!uses)return '';
    const {text,title}=usageOwners(a);
    return `<em title="${escapeHTML(title)}">${escapeHTML(text)}</em>`;
  };
  // A narrow list hides the 引用 column for every row, so each row repeats its
  // references under the name; an unreferenced owner badge already says it.
  const usageUnderName=(a: AgentRecord, uses: number)=>{
    if(!uses)return ownerLabels.has(a.id)?'':'<span class="agent-row-owner">未使用</span>';
    const {text,title}=usageOwners(a),count=`${uses} 个节点`;
    return `<span class="agent-row-owner" title="${escapeHTML(title?`${count} · ${title}`:count)}">${escapeHTML(text?`${count} · ${text}`:count)}</span>`;
  };
  const statsEl=$('#agentCatalogStats');
  if(statsEl)statsEl.innerHTML=`<span><b>${agents.length}</b> ${state.agentScope==='shared'?lfT('个共享角色',agents.length===1?'shared role':'shared roles'):lfT('个项目角色',agents.length===1?'project role':'project roles')}</span><span><b>${agents.reduce((n,a)=>n+(a.skills?.length||0),0)}</b> 项技能绑定</span><span><b>${agents.reduce((n,a)=>n+(a.mcpServers?.length||0),0)}</b> 个 MCP 连接</span>`;
  const sharing=state.agentScope==='shared';
  const empty=sharing?lfT('还没有共享给当前项目的角色。','No roles have been shared with this project.'):lfT('当前项目还没有角色。','This project has no roles yet.');
  const firstRole=sharing?lfT('共享后的角色会显示在这里，可以复制到当前项目。','Shared roles appear here and can be copied into this project.'):lfT('先为角色写一项职责，例如审查代码，再选择执行器和模型。保存后，在 LOOP 设计器的 Agent 节点选用它，或在项目对话中用 @ 引用。','Give the role a responsibility such as reviewing code, then select its executor and model. Once saved, assign it to an Agent node in the LOOP designer or mention it with @ in a project chat.');
  closeAgentRowMenu();
  state.agentUsage=used;
  const rows=agents.map(a=>{const exec=(state.data.executors||[]).find(x=>x.id===a.executorId);const model=a.model||exec?.model||exec?.name||'';const uses=used.get(a.id)||0;return`<div class="agent-row" role="button" tabindex="0" data-agent-id="${escapeHTML(a.id)}" title="${escapeHTML(`${a.id} · v${a.version||1}`)}"><div class="agent-row-who"><div><b data-i18n-skip>${escapeHTML(agentDisplayName(a))}</b>${agentRowTag(a)}${agentOwnerTag(a,ownerLabels,referenced)}${usageUnderName(a,uses)}<small${a.description?' data-i18n-skip':''}>${escapeHTML(a.description||'未填写职责')}</small></div></div><div class="agent-row-model${model?'':' none'}">${escapeHTML(model||'未选模型')}</div><div class="agent-row-config agent-col-config">${agentConfigSummary(a)}</div><div class="agent-row-uses agent-col-uses${uses?'':' zero'}">${uses?`${uses} 个节点${usageLine(a,uses)}`:'未使用'}</div><div class="agent-row-more"><button type="button" class="agent-more-btn" data-agent-more="${escapeHTML(a.id)}" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></button></div></div>`}).join('');
  const head='<div class="agent-row agent-row-head" aria-hidden="true"><div>角色</div><div>模型</div><div class="agent-col-config">配置</div><div class="agent-col-uses">引用</div><div></div></div>';
  const noMatch=query&&scopedAgents().length;
  const emptyAction=noMatch
    ? ['clear',lfT('清除搜索','Clear search')]
    : sharing?['project',lfT('查看本项目角色','View project roles')]:['shared',lfT('浏览共享角色','Browse shared roles')];
  list.innerHTML=rows?head+rows:`<div class="catalog-empty"><b data-i18n-data>${noMatch?lfT('没有匹配的角色','No matching roles'):empty}</b>${noMatch?'':`<p data-i18n-data>${firstRole}</p>`}<button type="button" class="button ghost small catalog-empty-action" data-agent-empty-action="${emptyAction[0]}" data-i18n-data>${emptyAction[1]}</button></div>`;
  const emptyButton=list.querySelector<HTMLElement>('[data-agent-empty-action]');
  if(emptyButton)emptyButton.onclick=()=>{
    const search=$<HTMLInputElement>('#agentSearch');
    if(search)search.value='';
    if(emptyButton.dataset.agentEmptyAction==='clear'){renderAgents();search?.focus();return}
    $<HTMLElement>('#agentsView [data-scope-for="agent"] [data-scope="'+emptyButton.dataset.agentEmptyAction+'"]')?.click();
    $<HTMLElement>('#agentsView [data-scope-for="agent"] .active')?.focus();
  };
  list.querySelectorAll<HTMLButtonElement>('[data-agent-more]').forEach(btn=>btn.onclick=e=>{e.stopPropagation();openAgentRowMenu(btn,state.data.agents.find(a=>a.id===btn.dataset.agentMore))});
  list.querySelectorAll<HTMLElement>('.agent-row[data-agent-id]').forEach(row=>{
    const open=()=>openAgentWizard(state.data.agents.find(a=>a.id===row.dataset.agentId));
    row.onclick=open;
    row.onkeydown=e=>{if(e.target===row&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open()}};
  });
  syncTabIndicator($('#agentsView [data-scope-for="agent"]'));
}
function agentRowTag(a: AgentRecord): string {
  if(catalogOwned(a.projectId))return a.shared?'<span class="agent-row-tag shared">已共享</span>':'';
  return `<span class="agent-row-tag">${!a.projectId?'平台':`来自 ${escapeHTML((state.data.projects||[]).find(p=>p.id===a.projectId)?.name||a.projectId)}`}</span>`;
}
// Only same-named roles need an owner label. The 引用 column already names the
// LOOPs that use a role, so the badge is reserved for the unreferenced case.
function agentOwnerTag(a: AgentRecord | null | undefined, ownerLabels: Map<string, string> | undefined, referenced: Map<string, WorkflowDefinition[]> | undefined): string {
  if(!a||!ownerLabels?.has(a.id)||((referenced||agentReferenceWorkflows()).get(a.id)||[]).length)return '';
  return `<span class="agent-row-tag agent-owner-tag">${escapeHTML(ownerLabels.get(a.id))}</span>`;
}
function agentConfigSummary(a: AgentRecord | null | undefined): string {
  const parts: string[]=[];
  if(a?.loop?.enabled)parts.push(`<span class="loop">${a.loop.maxIterations||1} 轮 Loop</span>`);
  ([[a?.artifactOutputs?.length,'产物'],[a?.verification?.length,'门禁'],[a?.rules?.length,'规则'],[a?.skills?.length,'技能'],[a?.mcpServers?.length,'MCP'],[a?.hooks?.length,'Hook']] as Array<[number | undefined, string]>).forEach(([n,label])=>{if(n)parts.push(`${n} ${label}`)});
  return parts.length?parts.join(' · '):'<span class="empty">未配置</span>';
}
function agentDeleteBlockReason(a: AgentRecord): string {
  if(a.shared)return '共享状态的角色不能删除，请先取消共享';
  if(state.agentUsage?.get(a.id)){const owners=(agentReferenceWorkflows().get(a.id)||[]).map(w=>w.name||w.id);return `角色仍被流程引用，请先解除引用${owners.length?`（${owners.slice(0,2).join('、')}${owners.length>2?' 等 '+owners.length+' 条 LOOP':''}）`:''}`}
  return '';
}
function openAgentRowMenu(btn: HTMLElement, a: AgentRecord | undefined): void {
  const menu=$('#agentRowMenu');if(!menu||!a)return;
  const wasOpen=state.agentMenuFor===a.id&&!menu.hidden;
  closeAgentRowMenu();
  if(wasOpen)return;
  if(catalogOwned(a.projectId)){
    const why=agentDeleteBlockReason(a);
    menu.innerHTML=`<button type="button" role="menuitem" data-agent-act="edit">编辑</button><button type="button" role="menuitem" data-agent-act="clone">复制</button><button type="button" role="menuitem" data-agent-act="share">${a.shared?'取消共享':'共享给其他项目'}</button><hr><button type="button" role="menuitem" class="danger" data-agent-act="delete" ${why?`disabled title="${why}"`:''}>删除</button>${why?`<small>${why}</small>`:''}`;
  }else{
    menu.innerHTML=`<button type="button" role="menuitem" data-agent-act="edit">查看</button><button type="button" role="menuitem" data-agent-act="clone">复制到本项目</button>`;
  }
  menu.dataset.agentId=a.id;state.agentMenuFor=a.id;
  menu.hidden=false;btn.setAttribute('aria-expanded','true');btn.closest('.agent-row')?.classList.add('menu-open');
  const r=btn.getBoundingClientRect(),h=menu.offsetHeight,w=menu.offsetWidth;
  let top=r.bottom+4;if(top+h>window.innerHeight-8)top=r.top-h-4;
  menu.style.top=`${Math.max(8,top)}px`;menu.style.left=`${Math.max(8,Math.min(r.right-w,window.innerWidth-w-8))}px`;
  menu.querySelectorAll<HTMLButtonElement>('[data-agent-act]').forEach(item=>item.onclick=e=>{
    e.stopPropagation();if(item.disabled)return;
    const agent=state.data.agents.find(x=>x.id===menu.dataset.agentId);closeAgentRowMenu();if(!agent)return;
    const act=item.dataset.agentAct;
    if(act==='edit')openAgentWizard(agent);
    else if(act==='clone')cloneAgent(agent.id);
    else if(act==='share')toggleShare('agent',agent.id);
    else if(act==='delete')deleteAgent(agent.id);
  });
  if(!state.agentMenuBound){
    state.agentMenuBound=true;
    document.addEventListener('click',e=>{const m=$('#agentRowMenu');if(m&&!m.hidden&&!m.contains(e.target as Node))closeAgentRowMenu()});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAgentRowMenu()});
    window.addEventListener('scroll',e=>{const m=$('#agentRowMenu');if(m&&!m.hidden&&!m.contains(e.target as Node))closeAgentRowMenu()},true);
    window.addEventListener('resize',()=>closeAgentRowMenu());
  }
  menu.querySelector<HTMLElement>('button:not([disabled])')?.focus({preventScroll:true});
}
function closeAgentRowMenu(): void {
  const menu=$('#agentRowMenu');if(!menu)return;
  menu.hidden=true;state.agentMenuFor='';
  $$('#agentList [data-agent-more][aria-expanded="true"]').forEach(b=>{b.setAttribute('aria-expanded','false');b.closest('.agent-row')?.classList.remove('menu-open')});
}
const AGENT_TAB_INSET=10;
function syncTabIndicator(container: Element | null | undefined): void {
  if(!container)return;
  let ind=container.querySelector<HTMLElement>(':scope > .agent-tab-ind');
  if(!ind){ind=document.createElement('span');ind.className='agent-tab-ind';ind.setAttribute('aria-hidden','true');container.appendChild(ind)}
  const tabs=[...container.querySelectorAll<HTMLElement>(':scope > .agent-tab')],active=tabs.find(t=>t.classList.contains('on'));
  tabs.forEach(t=>{t.setAttribute('aria-selected',t===active?'true':'false');t.tabIndex=t===active?0:-1});
  if(typeof ResizeObserver==='function'){
    state.agentTabObserver=state.agentTabObserver||new ResizeObserver(entries=>{const seen=new Set<Element>();entries.forEach(en=>{const c=en.target.closest('.agent-tabs');if(c&&!seen.has(c)){seen.add(c);syncTabIndicator(c)}})});
    [container,...tabs].forEach(el=>{const tabEl=el as AgentTabHostElement;if(!tabEl._agentTabObserved){tabEl._agentTabObserved=true;state.agentTabObserver?.observe(el)}});
  }
  if(!active||!active.offsetWidth){ind.style.opacity='0';return}
  ind.style.opacity='1';
  ind.style.width=`${Math.max(0,active.offsetWidth-AGENT_TAB_INSET*2)}px`;
  ind.style.transform=`translateX(${active.offsetLeft+AGENT_TAB_INSET}px)`;
}
function bindAgentTabKeys(container: Element | null | undefined): void {
  const host=container as AgentTabHostElement|null|undefined;
  if(!host||host._agentTabKeys)return;
  host._agentTabKeys=true;
  host.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const tabs=[...host.querySelectorAll<HTMLButtonElement>(':scope > .agent-tab')].filter(t=>!t.disabled&&t.offsetWidth);
    const i=document.activeElement?tabs.indexOf(document.activeElement as HTMLButtonElement):-1;if(i<0||!tabs.length)return;
    e.preventDefault();
    const next=e.key==='Home'?tabs[0]:e.key==='End'?tabs[tabs.length-1]:tabs[(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
    next.click();next.focus();
  });
}
function bindAgentModalInputs(): void {
  const f=$<HTMLFormElement>('#agentForm');if(!f)return;
  agentFormControl(f,'name')?.addEventListener('input',()=>{if(agentFormControl(f,'name')?.value.trim()){const err=$('#agentNameError');if(err)err.hidden=true}syncAgentSlug()});
  agentFormControl(f,'id')?.addEventListener('input',()=>{state.agentIdAuto=false;const err=$('#agentIdError');if(err)err.hidden=true;syncAgentSlug()});
  $('#agentIdEdit')?.addEventListener('click',()=>{showAgentIdField('');agentFormControl(f,'id')?.focus()});
  f.addEventListener('invalid',e=>{const target=e.target as (Element&{reportValidity?:()=>void})|null;if(state.agentModalMode==='edit'&&target?.closest?.('[data-agent-pane="identity"]')&&state.agentTab!=='identity'){setAgentTab('identity');setTimeout(()=>target.reportValidity?.(),0)}},true);
  $$('#agentsView .agent-tabs, #agentModal .agent-tabs').forEach(bindAgentTabKeys);
}
function syncAgentTabIndicators(): void {$$('#agentsView .agent-tabs, #agentModal .agent-tabs').forEach(syncTabIndicator)}
if(typeof document!=='undefined'&&document.fonts?.ready)document.fonts.ready.then(()=>syncAgentTabIndicators()).catch(()=>{});
function pickerHTML(items: Array<{ id: string; name?: string; description?: string }> | null | undefined, selected: string[] | null | undefined, prefix: string): string {return `<input class="input picker-filter" data-picker-filter="${prefix}" placeholder="筛选名称或说明…">${(items||[]).map(x=>`<label class="asset-check"><input type="checkbox" name="${prefix}" value="${x.id}" ${(selected||[]).includes(x.id)?'checked':''}><span>${escapeHTML(x.name)}<small>${escapeHTML(x.description||x.id)}</small></span></label>`).join('')||'<span class="type-label">暂无可用资产，请先到对应的资产管理页面添加</span>'}`}
function bindPickerFilters(root?: ParentNode | null): void {(root||document).querySelectorAll<HTMLInputElement>('[data-picker-filter]').forEach(input=>input.oninput=()=>{const q=input.value.trim().toLowerCase();input.parentElement?.querySelectorAll<HTMLElement>('.asset-check').forEach(row=>row.hidden=!!q&&!(row.textContent||'').toLowerCase().includes(q))})}
function executorOptions(selected: string): string {
  const executors=state.data.executors||[];
  const items=executors.filter(executor=>executorConfigured(executor.id));
  const inheritedLabel=selected||items.length?'跟随责任人默认执行器':
    executorModelCatalogRequest?'检查配置中…':'无可用执行器';
  const inherited=`<option value="" ${selected?'':'selected'}>${inheritedLabel}</option>`;
  const saved=executors.find(executor=>executor.id===selected);
  const savedName=saved?saved.name||selected:`历史执行器 ${selected}`;
  const reason=executorModelCatalogRequest?'检查配置中':executorModelCatalogs()[selected]?.runnerDisabled?'执行机器未启用':'未配置';
  const unavailable=selected&&!items.some(executor=>executor.id===selected)
    ?`<option value="${escapeHTML(selected)}" selected disabled>${escapeHTML(savedName)}（${reason}）</option>`:'';
  return inherited+unavailable+items.map(executor=>`<option value="${escapeHTML(executor.id)}" ${executor.id===selected?'selected':''} data-i18n-skip>${escapeHTML(executor.name||executor.id)}</option>`).join('');
}
function paintExecutorSelect(select: HTMLSelectElement, selected: string, readOnly=false): void {
  select.innerHTML=executorOptions(selected);
  const loading=!!executorModelCatalogRequest;
  const hasConfigured=[...select.options].some(option=>option.value&&!option.disabled);
  select.disabled=loading||readOnly||(!selected&&!hasConfigured);
  const describedBy=select.getAttribute('aria-describedby')||'';
  const status=describedBy?document.getElementById(describedBy):null;
  if(status){
    status.hidden=loading||hasConfigured;
    status.textContent=selected?'无可用执行器':'运行时跟随责任人默认执行器';
  }
}
function storedAgentExecutorId(agent: Partial<AgentRecord> | null | undefined): string {
  return agent?.executorId||(agent?.model||agent?.effort?'codebuddy':'');
}
const AGENT_CUSTOM_MODEL='__custom__';
let executorModelCatalogUser: string | number | undefined;
let executorModelCatalogRequest: { user: string | number | undefined; pending?: Promise<void> } | null = null;
let agentModelRevision=0;
// A project SOP runs on the user's project default machine, so the catalog is
// scoped to the signed-in user and the current project. A role bound to a
// machine is checked against that machine instead.
function executorModelCatalogRunner(): string {
  const open=state.agentModalOpening||(typeof document!=='undefined'&&document.getElementById('agentModal')?.classList.contains('open'));
  return open&&state.projectFilter?state.agentExecutionRunnerId||'':'';
}
function executorModelCatalogKey(): string | number | undefined {
  const user=state.currentUser?.id;
  return user==null?user:`${user}\n${state.projectFilter||''}\n${executorModelCatalogRunner()}`;
}
function executorModelCatalogs(): Record<string, ExecutorModelCatalogEntry> {
  return executorModelCatalogUser===executorModelCatalogKey()?(window.AgentFlowExecutorModels||{}):{};
}
function executorConfigured(id: string): boolean {
  return !executorModelCatalogRequest&&executorModelCatalogs()[id]?.configured===true;
}
function loadExecutorModelCatalogs(): Promise<void> {
  const user=executorModelCatalogKey(),project=state.projectFilter||'',runner=executorModelCatalogRunner();
  if(executorModelCatalogRequest&&executorModelCatalogRequest.user===user&&executorModelCatalogRequest.pending)return executorModelCatalogRequest.pending;
  if(executorModelCatalogUser!==user)window.AgentFlowExecutorModels=null;
  executorModelCatalogUser=user;
  const request:{user:string|number|undefined;pending?:Promise<void>}={user};
  const query=new URLSearchParams();
  if(project)query.set('projectId',project);
  if(runner)query.set('runnerId',runner);
  request.pending=api<Record<string, ExecutorModelCatalogEntry>|null>(`/api/executor-models${query.size?`?${query}`:''}`,{silent:true}).catch(()=>null).then(data=>{
    if(executorModelCatalogRequest===request&&executorModelCatalogKey()===user){
      window.AgentFlowExecutorModels=data;
    }
  }).finally(()=>{
    if(executorModelCatalogRequest===request)executorModelCatalogRequest=null;
  });
  executorModelCatalogRequest=request;
  return request.pending;
}
function agentModelAPI(): AgentFlowAssistantModelsApi | undefined {return window.AgentFlowAssistantModels}
function currentAgentExecutorId(): string {return agentFormControl($('#agentForm') as HTMLFormElement|null,'executorId')?.value||''}
function agentModelItems(executorId: string, current: string): AgentPickerOption[] {
  const cat=executorModelCatalogs()[executorId]||{};
  const items:AgentPickerOption[]=(cat.models||[]).filter(item=>item.id!=='default').map(item=>({id:item.id,name:item.name||item.id,family:item.family,icon:item.icon}));
  if(current&&current!=='default'&&current!==AGENT_CUSTOM_MODEL&&!items.some(m=>m.id===current))items.push({id:current,name:`${current}（历史模型）`,family:'other'});
  if(cat.customModel)items.push({id:AGENT_CUSTOM_MODEL,name:'手动输入模型 ID…',icon:false});
  return items;
}
function agentEffortItems(executorId: string): AgentPickerOption[] {
  const cat=executorModelCatalogs()[executorId]||{};
  const choice=$<HTMLInputElement>('#agentModelPicker [name="modelChoice"]')?.value,model=choice===AGENT_CUSTOM_MODEL?$<HTMLInputElement>('#agentModelCustomField input[name="model"]')?.value:choice;
  const selected=(cat.models||[]).find(item=>item.id===model),efforts=Array.isArray(selected?.efforts)?selected.efforts:(cat.efforts||[]);
  return [{id:'',name:globalThis.lfT?.('默认','Default')||'默认',icon:false}].concat(efforts.map(e=>typeof e==='string'?{id:e,name:e,icon:false}:{id:e.value,name:e.label,icon:false}));
}
function paintAgentPicker(pickerId: string, item: AgentPickerOption | undefined): void {
  const picker=$(pickerId);if(!picker)return;
  const toggle=picker.querySelector('[data-model-toggle]');
  agentModelAPI()?.paintItem?.(toggle,item);
  toggle?.querySelector('.ai-model-icon')?.toggleAttribute('hidden',!item||item.icon===false);
  // Only a clipped label needs the hover hint.
  const label=toggle?.querySelector('[data-model-label]');
  if(toggle&&label&&label.scrollWidth<=label.clientWidth){toggle.removeAttribute('title');toggle.removeAttribute('data-hui-title')}
}
function renderAgentModelPicker(): void {
  const picker=$('#agentModelPicker');if(!picker)return;
  const choiceInput=picker.querySelector<HTMLInputElement>('[name="modelChoice"]');if(!choiceInput)return;
  const current=choiceInput.value;
  const items=agentModelItems(currentAgentExecutorId(),current);
  const menu=picker.querySelector<HTMLElement>('.ai-model-menu');
  agentModelAPI()?.renderOptions?.(menu,items,current,id=>{
    choiceInput.value=id;
    syncAgentModelCustomField();
    paintAgentPicker('#agentModelPicker',items.find(x=>x.id===id));
    renderAgentEffortPicker(id!==current);
    if(menu)menu.hidden=true;picker.querySelector('[data-model-toggle]')?.setAttribute('aria-expanded','false');
  });
  syncAgentModelCustomField();
  paintAgentPicker('#agentModelPicker',items.find(x=>x.id===current));
}
function syncAgentModelCustomField(): void {
  const picker=$('#agentModelPicker'),field=$('#agentModelCustomField');
  if(!picker||!field)return;
  field.hidden=picker.querySelector<HTMLInputElement>('[name="modelChoice"]')?.value!==AGENT_CUSTOM_MODEL;
}
function renderAgentEffortPicker(modelChanged=false): void {
  const picker=$('#agentEffortPicker');if(!picker)return;
  const items=agentEffortItems(currentAgentExecutorId());
  const field=picker.querySelector<HTMLInputElement>('[name="effort"]');if(!field)return;
  if(modelChanged&&executorModelCatalogs()[currentAgentExecutorId()]&&!items.some(item=>item.id===field.value))field.value='';
  const current=field.value;
  const menu=picker.querySelector<HTMLElement>('.ai-model-menu');
  agentModelAPI()?.renderOptions?.(menu,items,current,id=>{
    field.value=id;
    paintAgentPicker('#agentEffortPicker',items.find(x=>x.id===id));
    if(menu)menu.hidden=true;picker.querySelector('[data-model-toggle]')?.setAttribute('aria-expanded','false');
  });
  paintAgentPicker('#agentEffortPicker',items.find(x=>x.id===current)||{id:current,name:current,icon:false});
}
function applyAgentModelUI(executorId: string, model?: string, effort?: string, pickFirst=false): void {
  const picker=$('#agentModelPicker'),effortPicker=$('#agentEffortPicker');if(!picker||!effortPicker)return;
  const editable=executorConfigured(executorId);
  for(const control of [picker,effortPicker]){
    const toggle=control.querySelector<HTMLButtonElement>('[data-model-toggle]');
    if(!toggle)continue;
    toggle.disabled=!editable;
    if(!editable){
      const menu=control.querySelector<HTMLElement>('.ai-model-menu');
      if(menu)menu.hidden=true;
      toggle.setAttribute('aria-expanded','false');
    }
  }
  const cat=executorModelCatalogs()[executorId]||{};
  let choice=executorId?(model||(pickFirst&&editable?(cat.models||[]).find(item=>item.id!=='default')?.id:'')||''):'';
  if(editable&&choice&&choice!=='default'&&!(cat.models||[]).some(m=>m.id===choice)&&cat.customModel)choice=AGENT_CUSTOM_MODEL;
  const choiceInput=picker.querySelector<HTMLInputElement>('[name="modelChoice"]');
  if(choiceInput)choiceInput.value=choice;
  const customInput=$('#agentModelCustomField')?.querySelector<HTMLInputElement>('input[name="model"]');
  if(customInput&&choice===AGENT_CUSTOM_MODEL)customInput.value=model||'';
  renderAgentModelPicker();
  const effortInput=effortPicker.querySelector<HTMLInputElement>('[name="effort"]');
  if(effortInput)effortInput.value=executorId?effort||'':'';
  renderAgentEffortPicker();
}
function bindAgentPicker(pickerId: string, render: () => void): void {
  const picker=$(pickerId);if(!picker||picker.dataset.bound)return;
  picker.dataset.bound='1';
  const toggleBtn=picker.querySelector<HTMLButtonElement>('[data-model-toggle]');
  if(toggleBtn)toggleBtn.onclick=e=>{
    e.stopPropagation();
    const menu=picker.querySelector<HTMLElement>('.ai-model-menu'),toggle=picker.querySelector<HTMLElement>('[data-model-toggle]');
    if(!menu||!toggle)return;
    const open=Boolean(menu.hidden);menu.hidden=!open;
    toggle.setAttribute('aria-expanded',open?'true':'false');
    if(open){render();placeAgentPickerMenu(toggle,menu);toggle.removeAttribute('title');toggle.removeAttribute('data-hui-title')}
  };
}
// The wizard body (.as-main) scrolls and clips its children, so the menu opens
// toward whichever side of the trigger has more room and never grows past it.
function placeAgentPickerMenu(toggle: Element, menu: HTMLElement): void {
  const box=toggle.closest('.as-main')?.getBoundingClientRect(),at=toggle.getBoundingClientRect();
  if(!box)return;
  const gap=6,margin=8;
  const above=at.top-box.top-gap-margin,below=box.bottom-at.bottom-gap-margin;
  const down=below>=above;
  menu.style.setProperty('top',down?`calc(100% + ${gap}px)`:'auto','important');
  menu.style.setProperty('bottom',down?'auto':`calc(100% + ${gap}px)`,'important');
  menu.style.setProperty('max-height',`${Math.max(120,Math.min(320,Math.floor(down?below:above)))}px`,'important');
}
function agentEffectiveModel(f: HTMLFormElement | null | undefined): string {
  const choice=agentFormControl(f,'modelChoice')?.value;
  if(choice==null)return (agentFormControl(f,'model')?.value||'').trim();
  return choice===AGENT_CUSTOM_MODEL?(agentFormControl(f,'model')?.value||'').trim():choice;
}
function selectAgent(a: AgentRecord, rerender=true): void {
  state.selectedAgent=a.id;state.agentDraft=null;
  const f=$<HTMLFormElement>('#agentForm');if(!f)return;
  (['id','name','description'] as const).forEach(k=>{const el=agentFormControl(f,k);if(el)el.value=(a[k] as string|undefined)||''});
  const sharedEl=agentFormControl(f,'shared') as HTMLInputElement|null;if(sharedEl)sharedEl.checked=!!a.shared;
  const runnerSelect=agentFormControl(f,'executionRunnerId') as HTMLSelectElement|null;
  state.agentExecutionRunnerId='';
  if(runnerSelect){
    const projectId=catalogGeneric(state.workflow)?'':a.projectId||'';
    const label=runnerSelect.closest<HTMLElement>('label');if(label)label.hidden=!projectId;
    runnerSelect.disabled=agentWizardForeign(a);
    if(projectId)state.agentExecutionRunnerId=a.executionRunnerId||'';
    void loadProjectRunnerOptions(runnerSelect,projectId,a.executionRunnerId||'',lfT('不指定（使用项目或个人默认机器）','Not set (project or personal default machine)'));
    const runnerHint=$('#agentExecutionRunnerHint');
    if(runnerHint)runnerHint.textContent=lfT('可选用本项目共享的机器，CLI 只能选这台机器已启用的。LOOP 步骤和需求上指定的机器优先于这里。','Choose a machine shared with this project; only CLIs enabled on it are available. A machine set on the LOOP step or the requirement takes precedence.');
    runnerSelect.onchange=()=>{
      state.agentExecutionRunnerId=runnerSelect.value;
      const executor=agentFormControl(f,'executorId') as HTMLSelectElement|null;
      const revision=++agentModelRevision;
      // Start the request first so the CLI picker stays disabled while it loads.
      const pending=loadExecutorModelCatalogs();
      if(executor)paintExecutorSelect(executor,executor.value||'');
      pending.then(()=>{
        if(revision!==agentModelRevision)return;
        const current=executor?.value||'';
        if(executor)paintExecutorSelect(executor,current);
        applyAgentModelUI(current,agentEffectiveModel(f),agentFormControl(f,'effort')?.value||'');
      });
    };
  }
  const prefs=state.data.assistantDefaults;
  const preferredId=prefs?.executor==='claude-code'?'claude':prefs?.executor;
  const selectedId=storedAgentExecutorId(a)||(!a.id?preferredId:'')||'';
  const executor=agentFormControl(f,'executorId') as HTMLSelectElement|null;
  const modelRevision=++agentModelRevision;
  const modelUser=state.currentUser?.id;
  const refreshModels=loadExecutorModelCatalogs();
  if(executor)paintExecutorSelect(executor,selectedId);
  const personalModel=!a.id&&preferredId===selectedId&&!a.model?prefs?.model:'';
  const model=a.model||personalModel||'';
  const effort=a.effort||(personalModel?prefs?.effort:'');
  applyAgentModelUI(selectedId,model,effort);
  refreshModels.then(()=>{
    if(modelRevision!==agentModelRevision||modelUser!==state.currentUser?.id)return;
    const id=a.id||executorConfigured(selectedId)?selectedId:'';
    if(executor)paintExecutorSelect(executor,id);
    applyAgentModelUI(id,model,effort,!a.id);
    if(state.agentModalMode==='create'&&state.agentCreateStep===3)renderAgentCreateReview();
  });
  const idInput=agentFormControl(f,'id') as HTMLInputElement|null;if(idInput)idInput.readOnly=!!a.id;
  renderAgentPresets();renderAgentTaskBook(a);renderAgentGovernance(a);renderAgentAssetsPanel(a);renderAgentSummary();
  const ver=$('#agentVersion');if(ver)ver.textContent=`v${a.version||1}`;
  const idShow=$<HTMLInputElement>('#agentIdShow');if(idShow)idShow.value=a.id||'';
  const name=agentDisplayName(a);
  const titleEl=$('#agentWizardTitle');if(titleEl)titleEl.textContent=agentWizardForeign(a)?lfT(`查看 ${name}`,`View ${name}`):(a.id?lfT(`编辑 ${name}`,`Edit ${name}`):lfT('新建角色','New role'));
  syncAgentOwnershipUI(a);
  if(rerender)renderAgents();
}
function roleSharingImpact(role: Partial<AgentRecord>): { sharing: string; description: string; unshare: string } {
  const skills=(state.data?.skills||[]).filter(skill=>skill.projectId===role.projectId&&(role.skills||[]).includes(skill.id));
  const sharing=skills.filter(skill=>!skill.shared).map(skill=>skill.name||skill.id).join(lfT('、',', '));
  const shared=skills.filter(skill=>skill.shared).map(skill=>skill.name||skill.id).join(lfT('、',', '));
  const scope=lfT('其他项目可在共享角色中选用此角色。随角色共享的技能将装入平台上所有用户的对话和定时任务，包括其他项目和未选项目的对话。', 'Other projects can select this role. Sharing its skills loads them for conversations and scheduled tasks across the platform, including other projects and conversations without a project.');
  const skillsToShare=sharing?lfT(`将同时共享的技能：${sharing}。`,`Skills this will share: ${sharing}.`):lfT('没有新增的随角色共享技能。','There are no additional skills to share.');
  const existing=shared?lfT(`已共享的绑定技能：${shared}。`,`Already shared skills: ${shared}.`):'';
  const unshare=lfT('撤回角色后，其他项目将不能再选用它。请检查已引用它的流程。已共享的技能仍由能力资产中的共享状态控制，技能更新影响后续载入。','Unsharing removes the role from other projects’ choices. Review workflows already using it. Shared skills follow the sharing setting in Capability assets, and updates apply the next time they load.');
  return {sharing,description:[scope,skillsToShare,existing,unshare].filter(Boolean).join(' '),unshare};
}
function confirmRoleSharing(next: Partial<AgentRecord>, previous: Partial<AgentRecord> | null | undefined): Promise<boolean> | boolean {
  const impact=roleSharingImpact(next),wasShared=!!previous?.shared;
  if(wasShared===next.shared&&(!next.shared||!impact.sharing))return true;
  return afConfirm({
    title:next.shared?lfT('共享角色','Share role'):lfT('撤回共享角色','Unshare role'),
    message:next.shared?impact.description:impact.unshare,
    confirmText:next.shared?lfT('共享','Share'):lfT('取消共享','Unshare')
  });
}
function syncAgentOwnershipUI(a: AgentRecord): void {
  const generic=catalogGeneric(state.workflow);
  const foreign=agentWizardForeign(a);
  const save=$('#agentSave'),cloneBtn=$('#agentClone');
  if(save)save.hidden=foreign;
  if(cloneBtn)cloneBtn.hidden=generic||!foreign;
  const share=agentFormControl($('#agentForm') as HTMLFormElement|null,'shared') as HTMLInputElement|null;
  if(share){
    share.disabled=foreign;
    const form=share.form as AgentFormElement|null,label=share.closest('label')?.querySelector('small');
    if(!form)return;
    const refresh=()=>{
      if(label)label.textContent=roleSharingImpact({...a,skills:[...form.querySelectorAll<HTMLInputElement>('input[name="skills"]:checked')].map(input=>input.value)}).description;
    };
    if(form.roleSharingListener)form.removeEventListener('change',form.roleSharingListener);
    form.roleSharingListener=event=>{if((event.target as HTMLInputElement|null)?.name==='skills')refresh()};
    form.addEventListener('change',form.roleSharingListener);
    refresh();
  }
}
// 「选起点」模板：项目里直接创建，不需要平台先建共享角色再复制。
const agentPresets: AgentPresetSpec[]=[{id:'developer',name:'开发实现',title:'研发工程师',desc:'根据任务书完成代码变更、验证和产物交付',prompt:'你是生产研发工程师。先读取规则、任务输入、上游冻结产物和相关源码；实施最小且完整的变更；运行构建、静态检查和测试；按节点产物契约提交真实证据。不得用自述代替磁盘产物和命令退码。'},{id:'reviewer',name:'独立评审',title:'独立代码审查员',desc:'独立检查正确性、安全性、兼容性和回归风险',prompt:'你是独立审查员，不是实现者。基于代码差异、上游产物和真实验证证据进行审查，明确阻断项、风险和结论；发现问题必须给出具体文件、原因与可执行修复建议。'},{id:'tester',name:'独立测试',title:'独立测试工程师',desc:'覆盖正常、边界、错误和回归路径',prompt:'你是独立测试工程师。根据需求与验收标准设计正常、边界、错误和回归用例，运行真实测试并记录命令、结果、覆盖率与数据清理证据。'},{id:'coordinator',name:'交付协调',title:'交付协调员',desc:'核对 PR、Checkers、Pipeline、验收与关闭证据',prompt:'你是交付协调员。只根据可核验的外部状态和冻结产物推进交付，确保 PR、Checkers、Pipeline、验收和关闭证据完整；任何关键事实缺失时停止并报告。'}];
const englishAgentPresets: Record<string, Omit<AgentPresetSpec, 'id'>> = {
  developer: {
    name: 'Implementation',
    title: 'Software engineer',
    desc: 'Implements code changes, verification, and deliverables from the task brief',
    prompt: 'Work as the implementation engineer. Read the project rules, task brief, upstream deliverables, and relevant source. Make the smallest complete change. Run the build, static checks, and tests. Submit the required artifacts and preserve command exit codes as evidence.',
  },
  reviewer: {
    name: 'Independent review',
    title: 'Independent code reviewer',
    desc: 'Independently checks correctness, security, compatibility, and regression risk',
    prompt: 'Review the diff, upstream deliverables, and verification evidence independently. Explain blockers, risks, and your conclusion. For each issue, identify the file, the cause, and a specific fix.',
  },
  tester: {
    name: 'Independent testing',
    title: 'Independent test engineer',
    desc: 'Covers happy, edge, error, and regression paths',
    prompt: 'Design happy-path, boundary, error, and regression cases based on the requirements and acceptance criteria. Run the tests and record the commands, results, coverage, and test data cleanup.',
  },
  coordinator: {
    name: 'Delivery coordination',
    title: 'Delivery coordinator',
    desc: 'Checks the pull request, CI checks, pipeline, acceptance, and closure evidence',
    prompt: 'Use verified external status and frozen deliverables to coordinate delivery. Verify the pull request, CI checks, pipeline, acceptance results, and closure evidence. Report any missing facts before advancing.',
  },
};
function agentPresetCopy(preset: AgentPresetSpec | undefined): AgentPresetSpec | undefined {
  if(!preset)return preset;
  const copy=englishAgentPresets[preset.id];
  return {
    ...preset,
    name:lfT(preset.name,copy.name),
    title:lfT(preset.title,copy.title),
    desc:lfT(preset.desc,copy.desc),
    prompt:lfT(preset.prompt,copy.prompt),
  };
}
const AGENT_TABS=['identity','task','gov','assets'];
function setAgentModalMode(mode: string): void {
  state.agentModalMode=mode==='create'?'create':'edit';
  const f=$('#agentForm');if(f)f.dataset.agentMode=state.agentModalMode;
}
function closeAgentWizard(): void {
  $('#agentModal')?.classList.remove('open');
  if(agentRouteId())history.replaceState(null,'','#/agents');
}
function openAgentWizard(agent: AgentRecord | null = null, initialStep=1, {loaded=false}: {loaded?: boolean}={}): void {
  const open=(a: AgentRecord | null)=>{
    const presetHost=$('#agentPresetHost');if(presetHost)presetHost.dataset.ready='';
    setAgentModalMode(a?.id?'edit':'create');
    if(state.agentModalMode==='create'){state.agentCreatePreset='blank';state.agentIdAuto=true;state.agentIdSuffix=agentSlugSuffix()}
    const preference=state.data.assistantDefaults||{};
    const executorId=preference.executor==='claude-code'?'claude':preference.executor;
    state.agentModalOpening=true;
    try{selectAgent(a||{id:'',name:'',version:1,projectId:state.projectFilter||'',shared:false,description:'',prompt:'',executorId,model:preference.model,effort:preference.effort,rules:[],skills:[],mcpServers:[],hooks:[],loop:{enabled:false,maxIterations:3,onExhausted:'fail'},interventions:[],artifactOutputs:[],verification:[]},false)}
    finally{state.agentModalOpening=false}
    resetAgentIdentityErrors();
    if(state.agentModalMode==='create'){syncAgentSlug();setAgentCreateStep(1)}
    else setAgentTab(AGENT_TABS[Math.max(1,Math.min(4,Number(initialStep)||1))-1]);
    $('#agentModal')?.classList.add('open');
    syncAgentTabIndicators();requestAnimationFrame(()=>syncAgentTabIndicators());
    if(catalogGeneric(state.workflow))loadMCPMarket().then(()=>{const current=workflowAgent(state.selectedAgent||'')||state.agentDraft||a;if(current){renderAgentAssetsPanel(current);renderAgentSummary()}});
  };
  if(agent?.id && !agent.prompt && !loaded && !catalogGeneric(state.workflow)){
    api<AgentRecord>(`/api/agents/${encodeURIComponent(agent.id)}`).then(full=>{const i=state.data.agents.findIndex(x=>x.id===full.id);if(i>=0)state.data.agents[i]=full;open(full)}).catch((e: Error)=>{toast(e.message,'err');open(agent)});
    return;
  }
  open(agent);
}
function agentSlugSuffix(): string {return Math.random().toString(36).slice(2,6).padEnd(4,'0')}
function agentSlugFromName(name: string, suffix?: string): string {
  const base=String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32).replace(/-+$/,'')||'role';
  return `${base}-${suffix||agentSlugSuffix()}`;
}
function agentIdTaken(id: string): boolean {
  const key=String(id||'').trim();
  return !!key&&[...(state.data?.agents||[]),...(state.genericTemplateAgents||[])].some(a=>a.id===key);
}
function syncAgentSlug(): void {
  const f=$<HTMLFormElement>('#agentForm');if(!f||state.agentModalMode!=='create')return;
  const idEl=agentFormControl(f,'id');
  if(state.agentIdAuto){
    const nameVal=agentFormControl(f,'name')?.value||'';
    let id=agentSlugFromName(nameVal,state.agentIdSuffix);
    for(let i=0;i<20&&agentIdTaken(id);i++){state.agentIdSuffix=agentSlugSuffix();id=agentSlugFromName(nameVal,state.agentIdSuffix)}
    if(idEl)idEl.value=id;
  }
  const preview=$('#agentIdPreview');if(preview)preview.textContent=idEl?.value.trim()||'—';
}
function showAgentIdField(message?: string): void {
  const line=$('#agentIdLine'),field=$('#agentIdField'),err=$('#agentIdError');
  if(line)line.hidden=true;
  if(field)field.hidden=false;
  if(err){err.textContent=message||'';err.hidden=!message}
}
function resetAgentIdentityErrors(): void {
  const create=state.agentModalMode==='create';
  const line=$('#agentIdLine'),field=$('#agentIdField');
  if(line)line.hidden=!create;
  if(field)field.hidden=true;
  ['#agentNameError','#agentIdError'].forEach(sel=>{const el=$(sel);if(el)el.hidden=true});
}
function applyAgentPreset(id: string): void {
  const f=$<HTMLFormElement>('#agentForm');if(!f)return;
  const prev=agentPresetCopy(agentPresets.find(x=>x.id===state.agentCreatePreset)),p=agentPresetCopy(agentPresets.find(x=>x.id===id));
  if(id!=='blank'&&!p)return;
  const fill=(key: string, next: string, old: string | undefined)=>{const el=agentFormControl(f,key);if(el&&(p||!el.value||el.value===old))el.value=next};
  fill('name',p?.title||'',prev?.title);fill('description',p?.desc||'',prev?.desc);const draft=state.agentDraft;if(draft&&(p||!draft.prompt||draft.prompt===prev?.prompt)){draft.prompt=p?.prompt||'';renderAgentTaskBook(draft)}
  state.agentCreatePreset=id;
  $$('[data-agent-preset]').forEach(b=>{const on=b.dataset.agentPreset===id;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on?'true':'false')});
  if(agentFormControl(f,'name')?.value.trim()){const err=$('#agentNameError');if(err)err.hidden=true}
  syncAgentSlug();renderAgentSummary();
  if(p)toast(lfT(`已套用「${p.name}」模板，可直接保存或继续调整`,`Applied the ${p.name} template. You can save it or make changes.`));
}
function showAgentPane(name: string): void {
  $('#agentForm')?.querySelectorAll<HTMLElement>('.wizard-pane').forEach(p=>p.classList.toggle('active',p.dataset.agentPane===name));
  const main=$('#agentForm .as-main');if(main)main.scrollTop=0;
}
function setAgentTab(tab: string | number | undefined): void {
  let next=String(tab||'');
  if(!AGENT_TABS.includes(next))next='identity';
  state.agentTab=next;
  state.agentWizardStep=AGENT_TABS.indexOf(next)+1;
  showAgentPane(next);
  $$('[data-wizard-steps="agent"] [data-agent-tab]').forEach(b=>b.classList.toggle('on',b.dataset.agentTab===next));
  if(next==='gov'&&!$('#agentGovPanel')?.children.length&&state.selectedAgent)renderAgentGovernance(agentWizardSubject());
  syncAgentModalChrome();
  syncTabIndicator($('#agentForm [data-wizard-steps="agent"]'));
}
function validateAgentCreateIdentity(): boolean {
  const f=$<HTMLFormElement>('#agentForm');if(!f)return false;
  const nameEl=agentFormControl(f,'name'),idEl=agentFormControl(f,'id');
  const name=nameEl?.value.trim()||'',id=idEl?.value.trim()||'';
  if(!name){const err=$('#agentNameError');if(err)err.hidden=false;nameEl?.focus();return false}
  if(!id){showAgentIdField('标识不能为空');idEl?.focus();return false}
  if(agentIdTaken(id)){showAgentIdField('标识已存在，请换一个');idEl?.focus();return false}
  const idProblem=resourceIdProblem(id);if(idProblem){showAgentIdField(idProblem);idEl?.focus();return false}
  return true;
}
function setAgentCreateStep(step: number): void {
  let n=Math.max(1,Math.min(3,Number(step)||1));
  if(n===3&&!validateAgentCreateIdentity())n=2;
  state.agentCreateStep=n;
  showAgentPane(n===1?'create-template':n===2?'identity':'create-review');
  $$<HTMLButtonElement>('[data-wizard-steps="agent-create"] [data-create-step]').forEach(b=>{
    const k=Number(b.dataset.createStep);
    b.classList.toggle('on',k===n);b.classList.toggle('done',k<n);b.disabled=k>n+1;
    const num=b.querySelector('.agent-tab-num');if(num)num.textContent=k<n?'✓':String(k);
  });
  if(n===3)renderAgentCreateReview();
  syncAgentModalChrome();
  syncTabIndicator($('#agentForm [data-wizard-steps="agent-create"]'));
}
function setAgentWizardStep(step: number): void {
  if(state.agentModalMode==='create'){setAgentCreateStep(step);return}
  setAgentTab(AGENT_TABS[Math.max(1,Math.min(4,Number(step)||1))-1]);
}
function renderAgentCreateReview(): void {
  const host=$('#agentCreateReview'),f=$<HTMLFormElement>('#agentForm');if(!host||!f)return;
  const preset=agentPresetCopy(agentPresets.find(x=>x.id===state.agentCreatePreset));
  const executor=agentFormControl(f,'executorId') as HTMLSelectElement|null;
  const cli=executor?.value?(executor.selectedOptions[0]?.textContent||executor.value):'跟随责任人默认执行器';
  const effort=(agentFormControl(f,'effort')?.value||'').trim();
  const rows:[string,string][]=[['名称',agentFormControl(f,'name')?.value.trim()||''],['标识',agentFormControl(f,'id')?.value.trim()||''],['起点',preset?.name||'空白'],['CLI · 模型',`${cli} · ${agentEffectiveModel(f)||'未选模型'}${effort?` · ${effort}`:''}`],['职责',agentFormControl(f,'description')?.value.trim()||'未填写职责']];
  host.innerHTML=rows.map(([k,v])=>`<div><dt>${k}</dt><dd>${escapeHTML(v)}</dd></div>`).join('');
}
function syncAgentModalChrome(): void {
  const create=state.agentModalMode==='create',step=state.agentCreateStep||1;
  const save=$<HTMLButtonElement>('#agentSave'),next=$<HTMLButtonElement>('#agentNext'),prev=$<HTMLButtonElement>('#agentPrev');
  const foreign=agentWizardForeign(agentWizardSubject());
  if(save){save.hidden=create||foreign;save.textContent='保存'}
  const cloneBtn=$('#agentClone');
  if(cloneBtn)cloneBtn.hidden=catalogGeneric(state.workflow)||!foreign;
  if(next){next.hidden=!create;next.textContent=step===3?'创建':'下一步'}
  if(prev){prev.hidden=!create||step===1;prev.disabled=false}
  const hint=$('#agentStepHint');if(hint)hint.textContent=create?lfT(`第 ${step} 步，共 3 步`,`Step ${step} of 3`):'';
  renderAgentSummary();
}
function agentWizardNext(): void {
  if(state.agentModalMode!=='create')return;
  if((state.agentCreateStep||1)<3){setAgentCreateStep((state.agentCreateStep||1)+1);return}
  if(!validateAgentCreateIdentity()){setAgentCreateStep(2);return}
  const form=$<HTMLFormElement>('#agentForm');
  if(form)void persistAgent(form);
}
function agentWizardPrev(): void {if(state.agentModalMode==='create')setAgentCreateStep((state.agentCreateStep||1)-1)}
function showCreatedAgent(a: AgentRecord): void {
  setAgentModalMode('edit');
  const presetHost=$('#agentPresetHost');if(presetHost)presetHost.dataset.ready='';
  selectAgent(a,false);
  resetAgentIdentityErrors();
  setAgentTab('task');
  syncAgentTabIndicators();
}
function saveAgent(e: Event): Promise<AgentRecord | null> | void {
  e.preventDefault();
  if(state.agentModalMode==='create'){agentWizardNext();return}
  return persistAgent(e.currentTarget as HTMLFormElement);
}
async function persistAgent(f: HTMLFormElement): Promise<AgentRecord | null> {
  const creating=state.agentModalMode==='create';
  const executorId=currentAgentExecutorId();
  const changedExecutor=executorId!==storedAgentExecutorId(agentWizardSubject());
  const changedRunner=(agentFormControl(f,'executionRunnerId')?.value||'')!==(agentWizardSubject()?.executionRunnerId||'');
  // Runs use the responsible user's credentials, so moving an existing CLI to
  // another machine only needs that machine to enable it.
  const runnerDisabled=executorModelCatalogs()[executorId]?.runnerDisabled===true;
  const blocked=creating||changedExecutor?!executorConfigured(executorId):changedRunner&&(!!executorModelCatalogRequest||runnerDisabled);
  if(executorId&&blocked){
    toast(executorModelCatalogRequest?'正在检查执行器配置，请稍后再试':
      runnerDisabled?'所选执行机器未启用这个 CLI，请改选 CLI 或执行机器':'请选用已配置的执行器','err');
    if(creating)setAgentCreateStep(2);
    else setAgentTab('identity');
    return null;
  }
  const model=agentEffectiveModel(f);
  if(executorId&&(creating||changedExecutor||agentFormControl(f,'modelChoice')?.value===AGENT_CUSTOM_MODEL)&&(!model||model==='default')){
    toast('请选择模型或填写模型 ID','err');
    if(creating)setAgentCreateStep(2);
    else setAgentTab('identity');
    return null;
  }
  if(state.agentSaving)return null;
  state.agentSaving=true;
  try{return await persistAgentRequest(f,creating)}finally{state.agentSaving=false}
}
// MR gates are checked by the platform and carry no commands; every other
// gate is saved as a command gate and dropped while it has no command.
function agentGatesForSave(gates: AgentGateRecord[] | null | undefined): AgentGateRecord[] {
  return (gates||[]).map((gate,i): AgentGateRecord=>{
    const base={id:gate.id||`gate-${i+1}`,name:gate.name||`门禁 ${i+1}`,stage:'after_execution',required:true,onFailure:['loop','reject','fail','human'].includes(gate.onFailure||'')?gate.onFailure:'loop'};
    return gate.mode==='mr'?{...base,mode:'mr'}:{...base,mode:'command',commands:(gate.commands||[]).map(c=>String(c||'').trim()).filter(Boolean),executionScope:gate.executionScope==='repositories'?'repositories':'run'};
  }).filter(g=>g.mode==='mr'||Boolean(g.commands&&g.commands.length));
}
async function persistAgentRequest(f: HTMLFormElement, creating: boolean): Promise<AgentRecord | null> {
  const idVal=agentFormControl(f,'id')?.value||'';
  const existing=state.data.agents.find(a=>a.id===idVal);
  if(!catalogGeneric(state.workflow)&&existing&&catalogForeign(existing.projectId)){toast('这是其他项目的共享角色，请先复制到本项目再改');return null}
  if(!catalogGeneric(state.workflow)&&agentPlatformLocked(existing)){toast('这是平台角色，只有平台管理员可以修改，请先复制到本项目再改');return null}
  const checked=(name: string)=>[...f.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)].map(x=>x.value);
  const draft=readAgentDraft(f);
  const artifacts=draft.artifactOutputs.map((x,i)=>({name:x.name||`artifact-${i+1}`,path:String(x.path||'').trim()||'result.md',mediaType:inferArtifactOutputMediaType(x.path,x.mediaType),required:!!x.required}));
  const verification=agentGatesForSave(draft.verification);
  const hooks=(draft.hooks||[]).map((h,i)=>({id:String(h.id||`hook-${i+1}`).trim(),name:String(h.name||`Hook ${i+1}`).trim(),event:h.event||'PreToolUse',matcher:String(h.matcher||'').trim(),language:h.language==='python'?'python':'shell',script:String(h.script||'').trim(),timeoutSec:Number(h.timeoutSec)||10,executionScope:h.executionScope==='repositories'?'repositories':'run'})).filter(h=>h.script);
  const interventions: Array<{ id: string; name: string; stage: string; required: boolean }>=[];
  if((agentFormControl(f,'interventionAfter') as HTMLInputElement|null)?.checked)interventions.push({id:'human-review',name:'人工结果复核',stage:'after_execution',required:true});
  if((agentFormControl(f,'interventionPublish') as HTMLInputElement|null)?.checked)interventions.push({id:'publish-approval',name:'产物发布确认',stage:'before_publish',required:true});
  const a: AgentRecord={
    id:idVal.trim(),
    name:agentFormControl(f,'name')?.value.trim()||'',
    version:(existing?.version||0)+1,
    projectId:existing?(existing.projectId||state.projectFilter||''):(state.projectFilter||''),
    shared:!!(agentFormControl(f,'shared') as HTMLInputElement|null)?.checked,
    description:agentFormControl(f,'description')?.value||'',
    prompt:draft.prompt,
    executionRunnerId:agentFormControl(f,'executionRunnerId')?.value||'',
    executorId:agentFormControl(f,'executorId')?.value||'',
    model:agentEffectiveModel(f),
    effort:agentFormControl(f,'effort')?.value||'',
    rules:checked('rules'),
    skills:checked('skills'),
    mcpServers:checked('mcpServers'),
    platformMcp:!!(agentFormControl(f,'platformMcp') as HTMLInputElement|null)?.checked,
    knowledgeBase:!!(agentFormControl(f,'knowledgeBase') as HTMLInputElement|null)?.checked,
    hooks,
    loop:{enabled:!!(agentFormControl(f,'loopEnabled') as HTMLInputElement|null)?.checked,maxIterations:Number(agentFormControl(f,'loopMaxIterations')?.value)||1,exitCondition:'all_gates_pass',onExhausted:agentFormControl(f,'loopOnExhausted')?.value||'fail',feedbackPrompt:agentFormControl(f,'loopFeedbackPrompt')?.value||''},
    interventions,
    artifactOutputs:artifacts,
    verification
  };
  if(!a.id||!a.name){toast('标识和名称不能为空');return null}
  if(catalogGeneric(state.workflow)){
    if(!isPlatformAdmin()){toast('只有平台管理员可以编辑通用模板角色');return null}
    const bundled=workflowAgent(a.id);
    if(!bundled){toast('该角色不属于当前通用模板');return null}
    a.projectId='';a.shared=false;a.executionRunnerId='';
    a.rules=bundled.rules||[];a.skills=bundled.skills||[];
    a.mcpServers=f.querySelectorAll('input[name="mcpServers"]').length?checked('mcpServers'):(bundled.mcpServers||[]);
    a.hooks=Array.isArray(bundled.hooks)?bundled.hooks:a.hooks;
    a.version=bundled.version||0;
    try{
      const saved=await api<AgentRecord>(`/api/workflows/${encodeURIComponent(state.workflow?.id||'')}/agents`,{method:'PUT',body:JSON.stringify(a)});
      const list=state.genericTemplateAgents||[];
      const gi=list.findIndex(x=>x.id===saved.id);
      if(gi>=0)list[gi]=saved;else list.push(saved);
      state.genericTemplateAgents=list;state.selectedAgent=saved.id;state.agentDraft=null;
      $('#agentModal')?.classList.remove('open');
      renderCanvas();renderProperties();
      toast('通用模板角色已保存，所有项目下次运行生效');
    }catch(err){toast((err as Error).message)}
    return null;
  }
  if(!await confirmRoleSharing(a,existing))return null;
  try{
    await api('/api/agents',{method:'PUT',body:JSON.stringify(a)});
    const i=state.data.agents.findIndex(x=>x.id===a.id);
    if(i>=0)state.data.agents[i]=a;else state.data.agents.push(a);
    if(a.shared){
      (state.data.rules||[]).forEach(item=>{if(a.rules?.includes(item.id)&&item.projectId===a.projectId)item.shared=true});
      (state.data.skills||[]).forEach(item=>{if(a.skills?.includes(item.id)&&item.projectId===a.projectId)item.shared=true});
    }
    state.selectedAgent=a.id;state.agentDraft=null;
    if(creating){
      state.agentScope='project';renderAgents();renderWorkflowMeta();renderCanvas();
      toast('Agent 新版本已保存');showCreatedAgent(a);return a;
    }
    closeAgentWizard();renderAgents();renderCanvas();
    toast('Agent 新版本已保存');return a;
  }catch(err){toast((err as Error).message)}
  return null;
}
async function deleteAgent(id: string): Promise<void> {
  const a=(state.data.agents||[]).find(x=>x.id===id);
  if(!a){toast('角色不存在或已删除');return}
  if(!await afConfirm({title:'删除角色确认',message:`确认删除角色「${a.name}」？此操作不可恢复。`,confirmText:'确认删除',isDanger:true}))return;
  try{
    await api(`/api/agents/${encodeURIComponent(id)}`,{method:'DELETE'});
    state.data.agents=state.data.agents.filter(x=>x.id!==id);
    if(state.selectedAgent===id)state.selectedAgent=null;
    if(state.agentDraft&&state.agentDraft.id===id)state.agentDraft=null;
    renderAgents();renderCanvas();
    toast('角色已删除');
  }catch(e){toast((e as Error).message||'删除失败')}
}
async function cloneAgent(id: string | null): Promise<void> {
  const src=id?(state.data.agents||[]).find(a=>a.id===id):state.data.agents.find(a=>a.id===state.selectedAgent);
  if(!src?.id){toast('先选择一个角色');return}
  const name=await afPrompt({title:'复制角色',message:'请输入复制后的角色名称：',defaultValue:`${src.name} - 副本`});
  if(!name)return;
  try{
    const copied=await api<AgentRecord>(`/api/agents/${encodeURIComponent(src.id)}/clone`,{method:'POST',body:JSON.stringify({id:uid('agent'),name,projectId:state.projectFilter||''})});
    const [mcps,rules,skills]=await Promise.all([api<McpServerRecord[]>('/api/mcp-servers',{silent:true}),api<AppDataStore['rules']>('/api/rules',{silent:true}),api<SkillRecord[]>('/api/skills',{silent:true})]);
    state.data.mcpServers=mcps;state.data.rules=rules;state.data.skills=skills;
    const i=state.data.agents.findIndex(a=>a.id===copied.id);
    if(i>=0)state.data.agents[i]=copied;else state.data.agents.unshift(copied);
    state.agentScope='project';
    renderAgents();
    openAgentWizard(copied);
    toast('已复制到本项目，可继续改');
  }catch(e){toast((e as Error).message)}
}
