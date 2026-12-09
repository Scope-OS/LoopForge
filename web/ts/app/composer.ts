interface ReqAttachmentItem {
  file: File;
  name?: string;
  url?: string;
}

function reqIcon(name: string, size=13): string{
  return `<svg class="agent-icon harness-icon" data-icon="${name}" width="${size}" height="${size}" aria-hidden="true"></svg>`;
}
function hydrateReqIcons(root: ParentNode | null | undefined): void{
  if(root)window.AgentFlowHarnessIcons?.hydrate?.(root);
}
function reqDescription(): string{
  return ($<HTMLTextAreaElement>('#chatInput')?.value||'').trim();
}
function reqTitle(): string{
  return ($<HTMLInputElement>('#reqTitle')?.value||'').trim();
}
const reqAttachments: ReqAttachmentItem[]=[];

function setReqPreview(show: boolean): void{
  const preview=$('#reqMarkdownPreview');
  if(!preview)return;
  preview.hidden=!show;
  const input=$('#chatInput');if(input)input.hidden=show;
  $('#reqPreviewToggle')?.setAttribute('aria-pressed',String(show));
  if(show){
    preview.innerHTML=renderRequirementMarkdown(reqDescription())||`<p class="req-preview-empty">${typeof lfT==='function'?lfT('暂无文字描述','Nothing to preview yet'):'暂无文字描述'}</p>`;
    if(typeof enhanceMarkdownHtmlBlocks==='function')enhanceMarkdownHtmlBlocks(preview);
  }else preview.replaceChildren();
}
function renderReqAttachments(): void{
  const list=$('#reqImages');
  if(!list)return;
  if(typeof renderReqAttachmentTray==='function'){
    renderReqAttachmentTray(list,reqAttachments,{
      disabled:requirementComposerBusy(),
      onRemove:index=>{
        if(requirementComposerBusy())return;
        const removed=reqAttachments.splice(index,1)[0];
        if(removed?.url)URL.revokeObjectURL(removed.url);
        renderReqAttachments();
        renderReqFooter();
        const next=list.querySelectorAll<HTMLElement>('[data-remove-att]');
        (next[index]||next[index-1]||($('#chatInput')?.hidden?$('#reqPreviewToggle'):$('#chatInput')))?.focus();
      },
      onInsertMarkdown:async item=>{
        if(requirementComposerBusy())return;
        try{
          const text=(await resolveReqAssetText(item)).trim();
          if(!text){toast('该 Markdown 文件没有文字内容');return}
          const input=$<HTMLTextAreaElement>('#chatInput');
          if(!input)return;
          const cur=input.value.trim();
          input.value=cur?`${cur}\n\n${text}`:text;
          if(!$('#reqMarkdownPreview')?.hidden)setReqPreview(true);
          onReqDescriptionInput();
          toast(`已将 ${item.name} 填入需求描述`,'ok');
        }catch(err){toast('读取 Markdown 失败：'+((err as Error)?.message||''),'err')}
      },
    });
    return;
  }
  list.hidden=!reqAttachments.length;
}
function addReqAttachments(files: File[]): void{
  if(requirementComposerBusy())return;
  const {accepted,error}=validateReqAttachmentAddition(reqAttachments,files);
  if(accepted.length){
    reqAttachments.push(...accepted);
    renderReqAttachments();
    onReqDescriptionInput();
  }
  if(error)toast(error,'err');
}
function bindReqComposerDropzone(): void{
  const box=$('#reqChatComposer');
  if(!box||box.dataset.dropBound==='1')return;
  box.dataset.dropBound='1';
  let dragDepth=0;
  const hasFiles=(e: DragEvent)=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  box.addEventListener('dragenter',e=>{
    if(!hasFiles(e)||requirementComposerBusy())return;
    e.preventDefault();
    dragDepth++;
    box.classList.add('is-dragover');
  });
  box.addEventListener('dragover',e=>{
    if(!hasFiles(e)||requirementComposerBusy())return;
    e.preventDefault();
    if(e.dataTransfer)e.dataTransfer.dropEffect='copy';
  });
  box.addEventListener('dragleave',e=>{
    if(!hasFiles(e))return;
    dragDepth=Math.max(0,dragDepth-1);
    if(dragDepth===0)box.classList.remove('is-dragover');
  });
  box.addEventListener('drop',e=>{
    if(!hasFiles(e))return;
    e.preventDefault();
    dragDepth=0;
    box.classList.remove('is-dragover');
    if(requirementComposerBusy())return;
    const files=Array.from(e.dataTransfer?.files||[]);
    if(files.length)addReqAttachments(files);
  });
}
function onReqDescriptionPaste(event: ClipboardEvent): void{
  const clipboard=event.clipboardData;
  if(!clipboard||requirementComposerBusy())return;
  const files=Array.from(clipboard.files||[]);
  const picked=(files.length?files:Array.from(clipboard.items||[]).filter(item=>item.kind==='file').map(item=>item.getAsFile())).filter((f): f is File=>Boolean(f));
  if(!picked.length)return;
  event.preventDefault();
  const text=clipboard.getData('text/plain');
  const input=event.currentTarget as HTMLTextAreaElement;
  if(text)input.setRangeText(text,input.selectionStart,input.selectionEnd,'end');
  addReqAttachments(picked);
}
function projectTAPDReady(project?: ProjectRecord | null): boolean{
  project=project||currentProject();
  if(!project)return false;
  if(!(project.tapdWorkspaceId||'').trim()||!(project.tapdIterationId||'').trim())return false;
  const cfg=state.data.syncConfig||{};
  if((cfg.tapdMcpUrl||'').trim())return true;
  return (state.data.mcpServers||[]).some(s=>{
    if(s.scope==='project'&&s.projectId&&s.projectId!==project!.id)return false;
    const market=String(s.marketId||'');
    if(market==='70'||market==='tapd')return true;
    return /tapd/i.test(`${s.id||''} ${s.name||''} ${s.url||''}`);
  });
}
function issueCanPushTAPD(issue: IssueRecord | null | undefined): boolean{
  if(!issue||trackerRefOf(issue)||(issue.tapdId||'').trim())return false;
  return projectTAPDReady((state.data.projects||[]).find(p=>p.id===issue.projectId)||currentProject());
}
function reqProjectRepositories(): RepositoryRecord[]{
  const project=currentProject();
  return (state.data.repositories||[]).filter(r=>r.projectId===project?.id);
}
function fillReqRepository(): void{
  const host=$('#reqRepository');
  if(!host)return;
  // 默认全选项目下所有仓库
  host.dataset.ids=JSON.stringify(reqProjectRepositories().map(r=>r.id));
  renderReqRepositoryPicker();
}
function selectedReqRepositoryIds(): string[]{
  const host=$('#reqRepository');
  if(host){
    try{
      const ids=JSON.parse(host.dataset.ids||'[]');
      if(Array.isArray(ids))return ids as string[];
    }catch{}
  }
  const def=currentProject()?.defaultRepositoryId;
  return def?[def]:[];
}
function selectedReqRepositoryId(): string{
  return selectedReqRepositoryIds()[0]||'';
}
function fillReqWorkflow(preferred?: string): void{
  const select=$<HTMLSelectElement>('#reqWorkflow');
  if(!select)return;
  const opts=runnableWorkflowOptions();
  const preferredId=String(preferred||select.value||'').trim();
  const fallback=defaultSOPForIssue({projectId:state.projectFilter,kind:'requirement'});
  const selected=opts.some(w=>w.id===preferredId)?preferredId:(opts.some(w=>w.id===fallback)?fallback:(opts[0]?.id||''));
  select.innerHTML=opts.map(w=>`<option value="${escapeHTML(w.id)}" ${w.id===selected?'selected':''} data-i18n-skip>${escapeHTML(w.name)}</option>`).join('')||'<option value="">暂无可选 LOOP</option>';
  if(selected)select.value=selected;
  window.enhanceSelect?.(select)?.refresh?.();
}
function renderReqWorkflowPreview(): void{
  const preview=$<HTMLDetailsElement>('#reqWorkflowPreview');
  if(!preview)return;
  const id=selectedReqWorkflowId();
  const workflow=(state.data?.workflows||[]).find(item=>item.id===id);
  preview.hidden=!workflow;
  const host=preview.querySelector('[data-req-workflow-content]');
  if(!host)return;
  if(!workflow||!preview.open){
    host.replaceChildren();
    return;
  }
  const repositories=reqProjectRepositories(),selected=selectedReqRepositoryIds();
  const checks=selected.length?selected:[''];
  const artifacts=sopDeclaredArtifacts(workflow);
  host.innerHTML=`<h3>${lfT('流程步骤','Workflow steps')}</h3>${workflowStepsHTML(workflow)}
    <h3>${lfT('已声明产物','Declared artifacts')}</h3>
    ${artifacts.length?`<ul>${artifacts.map(({name})=>`<li>${escapeHTML(name)}</li>`).join('')}</ul>`:`<p>${lfT('所选流程没有显式声明产物。','This workflow has no declared artifacts.')}</p>`}
    ${checks.map(()=>'<div class="sop-readiness req-workflow-check" data-req-workflow-check></div>').join('')}`;
  host.querySelectorAll('[data-req-workflow-check]').forEach((check,index)=>{
    const repositoryId=checks[index];
    const repo=repositories.find(item=>item.id===repositoryId);
    const heading=checks.length>1?lfT(`运行条件 · ${repo?.name||repositoryId}`,`Run requirements · ${repo?.name||repositoryId}`):undefined;
    void renderWorkflowStartPreflight(check,workflow,{projectId:state.projectFilter,repositoryId,hideSteps:true,heading});
  });
}
function reqUsesSOP(): boolean{
  return state.reqDelivery!=='none'&&runnableWorkflowOptions().length>0;
}
function renderReqDelivery(): void{
  const hasSOP=runnableWorkflowOptions().length>0;
  const delivery=reqUsesSOP()?'sop':'none';
  $$<HTMLButtonElement>('#reqDelivery [data-req-delivery]').forEach(btn=>{
    const on=btn.dataset.reqDelivery===delivery;
    btn.classList.toggle('is-on',on);
    btn.setAttribute('aria-checked',String(on));
    const ind=btn.querySelector('.req-choice-ind');
    if(ind)ind.innerHTML=on?reqIcon('check',11):'';
    if(btn.dataset.reqDelivery==='sop'){
      btn.disabled=!hasSOP;
      btn.classList.toggle('is-unavailable',!hasSOP);
    }
  });
  const hint=$('#reqDeliverySOPHint');
  if(hint)hint.textContent=hasSOP?'按选定的 LOOP 流程跑，可手动或定时触发':'当前项目还没有可运行的 LOOP';
  const field=$('#reqWorkflowField');
  if(field)field.hidden=delivery!=='sop';
  renderReqWorkflowPreview();
  hydrateReqIcons($('#reqDelivery'));
}
function setReqDelivery(delivery?: string): void{
  if(delivery==='sop'&&!runnableWorkflowOptions().length)return;
  state.reqDelivery=delivery==='none'?'none':'sop';
  renderReqDelivery();
  renderReqFooter();
  persistRequirementComposer();
}
function selectedReqWorkflowId(): string{
  return reqUsesSOP()?($<HTMLSelectElement>('#reqWorkflow')?.value.trim()||''):'';
}
function selectedReqPlaybookId(): string{
  const wf=selectedReqWorkflowId();
  const books=projectPlaybooks(currentProject());
  const hit=books.find(b=>(b.bindings||[]).some(x=>x.workflowId===wf));
  return hit?.id||'';
}
function setReqRepositoryIds(ids: string[]): void{
  const host=$('#reqRepository');
  if(!host)return;
  const known=new Set(reqProjectRepositories().map(r=>r.id));
  host.dataset.ids=JSON.stringify([...new Set((ids||[]).filter(id=>known.has(id)))]);
  renderReqRepositoryPicker();
  renderReqWorkflowPreview();
  persistRequirementComposer();
}
function renderReqRepositoryPicker(): void{
  const host=$('#reqRepository');
  if(!host)return;
  const project=currentProject();
  const repos=reqProjectRepositories();
  let selected: string[]=[];
  try{selected=JSON.parse(host.dataset.ids||'[]')}catch{selected=[]}
  const chosen=new Set(selected);
  const leftover=repos.filter(r=>!chosen.has(r.id));
  const removable=selected.length>1;
  const tags=selected.map(id=>{
    const name=escapeHTML(repos.find(item=>item.id===id)?.name||id);
    const def=id===project?.defaultRepositoryId?'<span class="req-chip-def">默认</span>':'';
    if(!removable)return `<span class="repo-picker-tag is-single">${name}${def}</span>`;
    return `<span class="repo-picker-tag">${name}${def}<button type="button" data-remove-req-repo="${escapeHTML(id)}" aria-label="移除 ${name}">×</button></span>`;
  }).join('');
  const empty=!repos.length?'<span class="req-help">未绑定仓库</span>':(!selected.length?'<span class="req-help">未选择仓库</span>':'');
  const add=leftover.length?`<select class="repo-picker-select" aria-label="添加仓库"><option value="">＋ 添加仓库</option>${leftover.map(r=>`<option value="${escapeHTML(r.id)}" data-i18n-skip>${escapeHTML(r.name)}</option>`).join('')}</select>`:'';
  host.innerHTML=`<div class="repo-picker-field">${tags}${empty}${add}</div>`;
  host.querySelectorAll<HTMLButtonElement>('[data-remove-req-repo]').forEach(b=>b.onclick=e=>{
    e.stopPropagation?.();
    setReqRepositoryIds(selected.filter(id=>id!==b.dataset.removeReqRepo));
  });
  const sel=host.querySelector<HTMLSelectElement>('select');
  if(sel)sel.onchange=()=>{
    if(!sel.value)return;
    setReqRepositoryIds([...selected,sel.value]);
  };
  syncReqBaseBranch();
  renderReqRepoChip();
}
// 分支规则沿用 updateIssueBaseBranchInput；弹窗里把长说明收进悬浮提示，只在多仓时留一行短提示。
function syncReqBaseBranch(): void{
  const input=$<HTMLInputElement>('#reqBaseBranch'),hint=$('#reqBaseBranchHint');
  updateIssueBaseBranchInput(input,hint,selectedReqRepositoryIds());
  if(!input||!hint)return;
  input.title=hint.textContent||'';
  hint.textContent=input.disabled?'只选一个仓库时可指定分支，否则从各自主分支新建':'';
  hint.hidden=!hint.textContent;
}
function selectedReqBaseBranch(): string{
  return selectedReqRepositoryIds().length===1?($<HTMLInputElement>('#reqBaseBranch')?.value.trim()||''):'';
}
function reqRepoNames(ids: string[]): string{
  const repos=reqProjectRepositories();
  const names=(ids||[]).map(id=>repos.find(r=>r.id===id)?.name||id);
  if(!names.length)return '未选择';
  const t=(zh: string, en: string)=>typeof lfT==='function'?lfT(zh,en):zh;
  return names.length===1?names[0]:t(`${names[0]} 等 ${names.length} 个`,`${names[0]} +${names.length-1}`);
}
function renderReqRepoChip(): void{
  const chip=$('#reqRepoChip');
  if(!chip)return;
  chip.hidden=!reqProjectRepositories().length;
  const label=$('#reqRepoChipLabel');
  if(!label)return;
  const branch=selectedReqBaseBranch();
  label.innerHTML=`仓库 <b>${escapeHTML(reqRepoNames(selectedReqRepositoryIds()))}</b>${branch?` · ${escapeHTML(branch)}`:''}`;
}
function toggleReqRepoPopover(open?: boolean): void{
  const pop=$('#reqRepoPopover');
  if(!pop)return;
  const next=open===undefined?Boolean(pop.hidden):!!open;
  pop.hidden=!next;
  $('#reqRepoChip')?.classList.toggle('is-open',next);
  $('#reqRepoChipToggle')?.setAttribute('aria-expanded',String(next));
}
function renderReqContext(): void{
  const host=$('#reqRepository');
  if(host){
    if(reqProjectRepositories().length)fillReqRepository();
    else{host.dataset.ids='[]';renderReqRepositoryPicker()}
  }
  renderReqRepoChip();
  fillReqWorkflow();
  renderReqDelivery();
}
function reqFooterNote(): string{
  return reqUsesSOP()?'建单后可在详情里触发 LOOP，也可以先去对话里把需求聊清楚':'不绑定 LOOP，定时任务也不会自动认领；以后想跑 LOOP 可在详情里选择';
}
function renderReqFooter(): void{
  const creating=!!state.reqCreating;
  const reason=reqTitle()||reqDescription()||reqAttachments.length?'':'请填写标题或描述';
  const titleEl=$<HTMLInputElement>('#reqTitle');if(titleEl)titleEl.readOnly=creating;
  const chatInput=$<HTMLTextAreaElement>('#chatInput');if(chatInput)chatInput.readOnly=creating;
  const attachBtn=$<HTMLButtonElement>('#reqAttachBtn');if(attachBtn)attachBtn.disabled=creating;
  const htmlBtn=$<HTMLButtonElement>('#reqAddHtmlBtn');if(htmlBtn)htmlBtn.disabled=creating;
  $$<HTMLButtonElement>('#reqImages button').forEach(button=>{button.disabled=creating});
  const create=$<HTMLButtonElement>('#reqCreate'),chat=$<HTMLButtonElement>('#reqCreateChat');
  if(create){
    create.disabled=creating||!!reason;
    create.title=reason;
    create.innerHTML=creating&&state.reqCreating==='issue'
      ? `<span class="req-spin" aria-hidden="true"></span>${lfT('正在创建…','Creating…')}`
      : lfT('创建需求','Create requirement');
  }
  if(chat){
    chat.disabled=creating||!!reason;
    chat.title=reason||'建单后打开 AI 工作台，新对话里已 @ 这个需求';
    chat.innerHTML=creating&&state.reqCreating==='chat'?'<span class="req-spin" aria-hidden="true"></span>正在创建…':`${reqIcon('chat')}创建并去对话澄清`;
  }
  const note=$('#reqComposerHint');
  if(note)note.textContent=reqFooterNote();
  hydrateReqIcons($('#reqFooter'));
}
function renderReqTarget(): void{
  const tapdReady=projectTAPDReady();
  if(state.reqTarget==='tapd'&&!tapdReady)state.reqTarget='local';
  const target=(state.reqTarget as string | undefined)||'local';
  $$<HTMLButtonElement>('#reqTarget [data-req-target]').forEach(btn=>{
    const on=btn.dataset.reqTarget===target;
    btn.classList.toggle('is-on',on);
    btn.setAttribute('aria-checked',String(on));
    const ind=btn.querySelector('.req-choice-ind');
    if(ind)ind.innerHTML=on?reqIcon('check',11):'';
    if(btn.dataset.reqTarget==='tapd'){
      btn.disabled=!tapdReady;
      btn.hidden=!tapdReady;
      btn.classList.toggle('is-unavailable',!tapdReady);
    }
  });
  const field=$('#reqTarget')?.closest<HTMLElement>('.req-field');
  if(field)field.hidden=!tapdReady;
  const hint=$('#reqTargetTAPDHint');
  if(hint)hint.textContent=tapdReady?'先在平台建单，再同步到 TAPD':'未配置';
  hydrateReqIcons($('#reqTarget'));
}
function setReqTarget(target?: string): void{
  if(target==='tapd'&&!projectTAPDReady())return;
  state.reqTarget=target==='tapd'?'tapd':'local';
  renderReqTarget();
  persistRequirementComposer();
}
function updateReqCharCount(): void{
  const count=$('#reqCharCount'),len=($<HTMLTextAreaElement>('#chatInput')?.value||'').length;
  if(count)count.textContent=len?lfT(`${len} 字`,`${len} chars`):'';
}
function onReqDescriptionInput(): void{
  updateReqCharCount();
  renderReqFooter();
  persistRequirementComposer();
}
function onReqTitleInput(): void{
  renderReqFooter();
  persistRequirementComposer();
}
function onReqBaseBranchInput(): void{
  renderReqRepoChip();
  persistRequirementComposer();
}
function requirementComposerOpen(): boolean{
  return !!$('#requirementModal')?.classList.contains('open');
}
function requirementComposerBusy(): boolean{
  return !!state.reqCreating;
}
function requirementComposerDirty(): boolean{
  return requirementComposerBusy()||!!(reqTitle()||reqDescription()||reqAttachments.length);
}
function persistRequirementComposer(): void{
  const modal=$('#requirementModal');
  if(!modal)return;
  if(!requirementComposerOpen()&&!requirementComposerDirty()){
    try{sessionStorage.removeItem('agentflow.requirementComposer')}catch{}
    return;
  }
  const draft={
    open:requirementComposerOpen(),
    projectId:currentProject()?.id||'',
    title:$<HTMLInputElement>('#reqTitle')?.value||'',
    input:$<HTMLTextAreaElement>('#chatInput')?.value||'',
    target:state.reqTarget||'local',
    delivery:reqUsesSOP()?'sop':'none',
    repoIds:selectedReqRepositoryIds(),
    baseBranch:selectedReqBaseBranch(),
    workflowId:selectedReqWorkflowId(),
    playbookId:selectedReqPlaybookId(),
  };
  try{sessionStorage.setItem('agentflow.requirementComposer',JSON.stringify(draft))}catch{}
}
function clearRequirementComposer(): void{
  try{sessionStorage.removeItem('agentflow.requirementComposer')}catch{}
}
function resetRequirementComposer(): void{
  Object.assign(state,{reqCreating:'',reqTarget:'local',reqDelivery:'sop'});
  const preview=$<HTMLDetailsElement>('#reqWorkflowPreview');if(preview)preview.open=false;
  ['#reqBaseBranch','#reqTitle','#chatInput'].forEach(id=>{const el=$(id) as HTMLInputElement | HTMLTextAreaElement | null;if(el)el.value=''});
  reqAttachments.splice(0).forEach(({url})=>{if(url)URL.revokeObjectURL(url)});
  renderReqAttachments();
  setReqPreview(false);
  renderReqContext();
  renderReqTarget();
  updateReqCharCount();
  renderReqFooter();
}
function readRequirementComposerDraft(): Record<string, unknown> | null{
  try{
    const raw=JSON.parse(sessionStorage.getItem('agentflow.requirementComposer')||'');
    return raw&&typeof raw==='object'?raw as Record<string, unknown>:null;
  }catch{return null}
}
function applyRequirementComposerDraft(raw: Record<string, unknown>): void{
  state.reqTarget=raw.target==='tapd'?'tapd':'local';
  state.reqDelivery=raw.delivery==='none'?'none':'sop';
  renderReqContext();
  if(Array.isArray(raw.repoIds))setReqRepositoryIds(raw.repoIds.map(String));
  const baseBranch=$<HTMLInputElement>('#reqBaseBranch');if(baseBranch)baseBranch.value=baseBranch.disabled?'':String(raw.baseBranch||'');
  renderReqRepoChip();
  fillReqWorkflow(String(raw.workflowId||raw.playbookId||''));
  renderReqDelivery();
  const title=$<HTMLInputElement>('#reqTitle');if(title)title.value=typeof raw.title==='string'?raw.title:'';
  const input=$<HTMLTextAreaElement>('#chatInput');if(input)input.value=typeof raw.input==='string'?raw.input:'';
  renderReqTarget();
  updateReqCharCount();
  renderReqFooter();
}
function restoreRequirementComposer(): boolean{
  const raw=readRequirementComposerDraft();
  if(!raw?.open)return false;
  applyRequirementComposerDraft(raw);
  $('#requirementModal')?.classList.add('open');
  persistRequirementComposer();
  return true;
}
function closeRequirementComposer(){
  if(requirementComposerBusy()){toast('正在建单，请稍候');return}
  $('#requirementModal')?.classList.remove('open');
  resetRequirementComposer();
  clearRequirementComposer();
}
function openRequirementWizard(): void{
  if(!(state.data.projects||[]).length){switchView('projects');toast('请先创建项目');return}
  if(requirementComposerOpen()){
    setTimeout(()=>$('#chatInput')?.focus(),0);
    return;
  }
  resetRequirementComposer();
  clearRequirementComposer();
  $('#requirementModal')?.classList.add('open');
  persistRequirementComposer();
  setTimeout(()=>$('#reqTitle')?.focus(),0);
}
function parseClarifyPayload(data: unknown): { summary?: string; questions: Array<Record<string, unknown>>; ready?: boolean }{
  const rec=(data&&typeof data==='object'?data:null) as Record<string, unknown> | null;
  if(rec?.parsed && typeof rec.parsed==='object') return normalizeClarifyParsed(rec.parsed);
  const raw=typeof rec?.result==='string'?rec.result:(typeof data==='string'?data:JSON.stringify(data||{}));
  try{return normalizeClarifyParsed(JSON.parse(raw))}catch{}
  const start=raw.indexOf('{'), end=raw.lastIndexOf('}');
  if(start>=0&&end>start){try{return normalizeClarifyParsed(JSON.parse(raw.slice(start,end+1)))}catch{}}
  return {summary:'',questions:[],ready:false};
}
function normalizeClarifyParsed(parsed: unknown): { summary?: string; questions: Array<Record<string, unknown>>; ready?: boolean }{
  const src=(parsed&&typeof parsed==='object'?parsed:{}) as Record<string, unknown>;
  const questions=(Array.isArray(src.questions)?src.questions:[]).map((q,i)=>{
    if(typeof q==='string')return {id:`q${i+1}`,question:q,options:[]};
    const qRec=(q&&typeof q==='object'?q:{}) as Record<string, unknown>;
    const raw=Array.isArray(qRec.options)?qRec.options:[];
    const recommended=raw.filter(o=>o&&typeof o==='object'&&(o as { recommended?: unknown }).recommended).map(clarifyOptionLabel).filter(Boolean);
    return {...qRec,question:String(qRec.question||qRec.prompt||''),options:clarifyQuestionOptions(qRec),recommendedOptions:recommended.length?recommended:(qRec.recommendedOptions||[])};
  }).filter(q=>q.question||(Array.isArray(q.options)&&q.options.length));
  return {...src, questions};
}
function clarifyToolLabel(tool: unknown): string{
  const name=String(tool||'').replace(/^mcp__agentflow_session__/,'');
  return ({Read:'读取',Grep:'搜索',Glob:'查找',MCP:'MCP',submit_clarification:'提交结论',submit_assistant_reply:'提交回复'} as Record<string, string>)[name]||name||'操作';
}
function collectRequirementDraft(): { title: string; description: string }{
  const description=reqDescription();
  let first=(description.split('\n').map(l=>l.trim()).find(Boolean)||'').replace(/^#{1,6}\s+/,'');
  if(!first&&!reqTitle()&&reqAttachments.length){
    first=String(reqAttachments[0].name||'').replace(/\.[^.]+$/,'').trim();
  }
  return {title:Array.from(reqTitle()||first).slice(0,80).join(''),description};
}
function rememberIssue(saved: IssueRecord | null | undefined, prevId?: string): IssueRecord | null | undefined{
  if(!saved||!saved.id)return saved;
  if(!state.data.issues)state.data.issues=[];
  const prev=String(prevId||'').trim();
  if(prev&&saved.id!==prev){
    const oldIdx=state.data.issues.findIndex(i=>i.id===prev);
    if(oldIdx>=0)state.data.issues.splice(oldIdx,1);
  }
  const idx=state.data.issues.findIndex(i=>i.id===saved.id);
  if(idx>=0)state.data.issues[idx]=saved;else state.data.issues.unshift(saved);
  invalidateIssueSnapshots();
  return saved;
}
async function pushExistingIssueToTAPD(issue: IssueRecord): Promise<IssueRecord>{
  const updated=await api<IssueRecord>('/api/sync/create',{method:'POST',body:JSON.stringify({issueId:issue.id,target:'tapd'})});
  return rememberIssue(updated, issue.id) || updated;
}
async function pushIssueToTAPDFromDetail(issueId: string | undefined): Promise<void>{
  if(!issueId)return;
  try{
    const current=(state.data.issues||[]).find(i=>i.id===issueId)||state.issueDetailData?.issue;
    if(!current){toast('未找到工作项');return}
    if(!projectTAPDReady((state.data.projects||[]).find(p=>p.id===current.projectId))){toast('当前项目未配置 TAPD，无法同步');return}
    const updated=await pushExistingIssueToTAPD(current);
    renderIssues();
    toast(lfT(`已在 TAPD 创建需求 ${updated.externalRef?.externalId||''}`,`Created requirement ${updated.externalRef?.externalId||''} in TAPD`),'ok');
    if(state.drawerOpen)openIssueDetail(updated.id);
  }catch(e){toast((e as Error).message,'err')}
}
// createIssueFromChat 直接建单，不再在弹窗里澄清。mode 为 'chat' 时建单后打开
// AI 工作台的新对话，并 @ 这个需求，在对话里把需求聊清楚。
async function createIssueFromChat(targetArg?: unknown, mode?: string): Promise<void>{
  const target=typeof targetArg==='string'&&targetArg?targetArg:((state.reqTarget as string | undefined)||'local');
  const toChat=mode==='chat';
  if(target!=='local'&&target!=='tapd'){toast('请选择平台或 TAPD');return}
  const draft=collectRequirementDraft();
  if(!draft.title&&!draft.description&&!reqAttachments.length){$('#reqTitle')?.focus();toast('请填写标题或描述');return}
  if(target==='tapd'&&!projectTAPDReady()){toast('当前项目未配置 TAPD');return}
  if(state.reqCreating){toast('正在建单，请勿重复点击');return}
  const useSOP=reqUsesSOP();
  const workflowId=selectedReqWorkflowId();
  if(useSOP&&!workflowId){toast('请选择 LOOP，或改为不使用 LOOP');return}
  state.reqCreating=toChat?'chat':'issue';
  renderReqFooter();
  const project=currentProject();
  try{
    let body: BodyInit=JSON.stringify({
      projectId:project?.id,
      status:'backlog',
      kind:'requirement',
      sopMode:useSOP?'':'none',
      workflowId,
      playbookId:selectedReqPlaybookId(),
      repositoryId:selectedReqRepositoryId(),
      repositoryIds:selectedReqRepositoryIds(),
      baseBranch:selectedReqBaseBranch(),
      assigneeUserId:Number(state.currentUser?.id)||0,
      title:draft.title||'新工作项',
      description:draft.description,
      priority:'medium',
    });
    if(reqAttachments.length){
      const form=new FormData();
      form.append('issue',body);
      for(const {file,name} of reqAttachments)form.append('attachments',file,name||file.name||'attachment');
      body=form;
    }
    let issue=await api<IssueRecord>('/api/issues',{method:'POST',body});
    rememberIssue(issue);
    let syncError='';
    if(target==='tapd'){
      try{issue=await pushExistingIssueToTAPD(issue)}catch(err){syncError=(err as Error).message}
    }
    state.reqCreating='';
    clearRequirementComposer();
    $('#requirementModal')?.classList.remove('open');
    resetRequirementComposer();
    renderIssues();
    if(syncError)toast('已在平台建单，TAPD 同步失败：'+syncError,'err');
    else if(target==='tapd')toast(lfT(`已创建需求并同步 TAPD ${issue.externalRef?.externalId||''}`,`Requirement created and synced to TAPD ${issue.externalRef?.externalId||''}`),'ok');
    else toast(toChat?'已创建需求，在对话里继续澄清':(useSOP?'已在平台创建需求，可在详情里触发 LOOP':'已创建需求（不使用 LOOP）'),'ok');
    if(toChat)openIssueInChat(issue,{intent:'clarify'});
    else openIssueDetail(issue.id);
  }catch(err){toast((err as Error).message,'err')}
  finally{state.reqCreating='';renderReqFooter()}
}
