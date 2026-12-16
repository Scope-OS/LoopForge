// 平台 MCP 目录（/api/mcp-market）不再作为独立「市场」页展示，但它仍是
// 通用模板角色的可选 MCP、市场 ID/别名映射和 LOOP 依赖预检的数据来源，
// 所以启动后和进入相关页面时都要保证加载过一次；失败时允许下次重试。
interface MCPProbeResult {
  code?: string;
  reason?: string;
  toolCount?: number;
  httpStatus?: number;
  rpcCode?: number | string;
  stage?: string;
  endpoint?: string;
}

interface MCPNormalizedServer {
  id: string;
  name: string;
  description: string;
  transport: string;
  timeoutSec: number;
  url: string;
  authType: string;
  credentialKind?: string;
  headers: Record<string, string>;
  command: string;
  args: string[];
  installScript: string;
  workingDirectory: string;
  pathEntries: string[];
  environment: Record<string, string>;
  scope?: string;
  projectId?: string;
  ownerUserId?: number | string;
  marketId?: string;
  iconUrl?: string;
}

interface CustomMCPForm extends HTMLFormElement {
  elements: HTMLFormControlsCollection & {
    scope: HTMLSelectElement;
    id: HTMLInputElement;
    name: HTMLInputElement;
    description: HTMLTextAreaElement;
    transport: HTMLSelectElement;
    timeoutSecHttp: HTMLInputElement;
    timeoutSecStdio: HTMLInputElement;
    url: HTMLInputElement;
    authType: HTMLSelectElement;
    command: HTMLInputElement;
    args: HTMLTextAreaElement;
    installScript: HTMLTextAreaElement;
    workingDirectory: HTMLInputElement;
    pathEntries?: HTMLTextAreaElement;
  };
}

let mcpMarketCatalogRequest: Promise<McpServerRecord[]> | null = null, mcpFormRevision = 0;
function ensureMCPMarketCatalog(): Promise<McpServerRecord[]> {
  if((state.mcpMarket||[]).length)return Promise.resolve(state.mcpMarket);
  if(!mcpMarketCatalogRequest){
    mcpMarketCatalogRequest=api<{items?:McpServerRecord[]}>('/api/mcp-market',{silent:true})
      .then(result=>{state.mcpMarket=Array.isArray(result?.items)?result.items:[];return state.mcpMarket})
      .catch(()=>{mcpMarketCatalogRequest=null;return state.mcpMarket||[]});
  }
  return mcpMarketCatalogRequest;
}
async function loadMCPMarket(): Promise<void>{
  try{
    const [,servers]=await Promise.all([ensureMCPMarketCatalog(),api<McpServerRecord[]>('/api/mcp-servers',{silent:true})]);
    state.data.mcpServers=servers;
    renderMCPManagement();
  }catch(e){toast((e as Error).message)}
}
// mcpMarketMatches mirrors the server's sameMarketItem: an installed row
// belongs to a catalog entry by its market ID or any of the entry's aliases.
function mcpMarketMatches(marketId: string | undefined, item: McpServerRecord | null | undefined): boolean{
  const id=String(marketId||'').toLowerCase();
  if(!id||!item)return false;
  return String(item.id||'').toLowerCase()===id||(item.aliases||[]).some(alias=>String(alias).toLowerCase()===id);
}
function mcpMarketAdded(item: McpServerRecord, installed: McpServerRecord[]): boolean{
  return (installed||[]).some(row=>mcpMarketMatches(row.marketId,item));
}
// Catalog entries not yet added to the project. Generic templates bind MCPs
// by these aliases, so they stay installable without a separate market tab.
function mcpCatalogSuggestionsHTML(installed: McpServerRecord[], query: string): string{
  const items=(state.mcpMarket||[]).filter(item=>!mcpMarketAdded(item,installed)&&mcpMatchesQuery(item,query));
  if(!items.length)return '';
  const cards=items.map(item=>{
    const docs=safeURL(item.detailUrl||'');
    const tools=(item.toolExamples||[]).map(name=>`<code data-i18n-skip>${escapeHTML(name)}</code>`);
    const inventory=tools.length
      ?`<p>${lfT('工具示例','Example tools')} · ${tools.join(' · ')}</p><p>${lfT('实际可调用工具取决于服务配置和凭据权限。','Available tools depend on the service configuration and your credential permissions.')}</p>`
      :`<p>${lfT('目录未登记工具清单。添加后可测试连接。','No tool inventory is listed. Test the connection after adding the service.')}</p>`;
    return `<article class="mcp-catalog-entry"><strong data-i18n-skip>${escapeHTML(item.name)}</strong><p${item.description?' data-i18n-skip':''}>${escapeHTML(item.description||lfT('暂无用途说明','No description available'))}</p><details><summary>${lfT('接入详情','Setup details')}</summary><p><code>${escapeHTML(item.transport||'http')}</code> · ${mcpAuthSummary(item)}</p>${inventory}${docs!=='#'?`<a href="${escapeHTML(docs)}" target="_blank" rel="noopener noreferrer">${lfT('服务方文档','Provider documentation')}</a>`:''}</details><button class="button ghost small" type="button" data-mcp-install="${escapeHTML(item.id)}" aria-label="${escapeHTML(lfT(`添加 ${item.name}`,`Add ${item.name}`))}">${lfT('添加到项目','Add to project')}</button></article>`;
  });
  return `<section class="mcp-catalog-suggest" aria-label="平台目录"><div><b>平台目录</b><span>${lfT('查看用途和凭据要求后，可添加到本项目。','Review each service and its credential requirements before adding it to this project.')}</span></div><div class="mcp-catalog-entries">${cards.join('')}</div></section>`;
}
function mcpAuthSummary(item: McpServerRecord): string{
  if(item.authType==='github-token')return lfT('需要个人配置中的 GitHub 授权','Requires GitHub authorization in personal settings');
  if(item.authType==='credential')return escapeHTML(lfT(`需要平台凭据 ${item.credentialKind||''}`,`Requires platform credential ${item.credentialKind||''}`));
  if(Object.keys(item.headers||{}).some(name=>name.toLowerCase()==='authorization'))return lfT('已配置 Authorization 请求头','Authorization header configured');
  return lfT('认证按服务方要求配置','Authentication depends on the service');
}
function mcpProbeSummary(result: MCPProbeResult): string{
  if(result.code==='ok')return lfT(`连接成功，发现 ${result.toolCount} 个工具。`,`Connected. Found ${result.toolCount} tools.`);
  if(result.code==='credential')return lfT('凭据无法绑定。检查个人授权、平台凭据名或 Authorization 请求头。','Could not bind credentials. Check personal authorization, the platform credential name, or the Authorization header.');
  if(result.code==='egress')return lfT('该地址属于平台禁止访问的特殊地址（如链路本地或云元数据地址）。请改用服务的实际地址。','This address is in a range the platform never dials, such as link-local or cloud metadata addresses. Use the service’s real address.');
  if(result.code==='url')return lfT('URL 无效。请填写服务的 HTTP MCP 地址。','The URL is invalid. Enter the service’s HTTP MCP endpoint.');
  if(result.code==='timeout')return lfT('连接超时。请检查服务状态和平台服务器到该地址的网络。','The connection timed out. Check the service status and network access from the platform server.');
  if(result.code==='response')return lfT('服务返回的不是 MCP JSON-RPC 响应。请确认地址指向 MCP 入口（例如 /mcp），而不是网页或其他接口。','The service did not answer with an MCP JSON-RPC response. Make sure the URL points to the MCP endpoint (for example /mcp), not a web page or another API.');
  if(result.code==='http'){
    const status=Number(result.httpStatus)||0;
    if(status===401||status===403)return lfT(`HTTP ${status} · 请检查令牌和权限。`,`HTTP ${status} · Check the token and its permissions.`);
    if(status===404)return lfT('HTTP 404 · 请检查是否填写了 MCP 入口路径。','HTTP 404 · Check the MCP endpoint path.');
    if(status===405)return lfT('HTTP 405 · 该地址不接受 POST。请确认填写的是 Streamable HTTP MCP 入口。','HTTP 405 · The URL does not accept POST. Make sure it is a Streamable HTTP MCP endpoint.');
    return lfT(`服务返回 HTTP ${status}。`,`The service returned HTTP ${status}.`);
  }
  if(result.code==='protocol')return lfT(`MCP 握手或工具列表请求失败（${result.rpcCode}）。`,`MCP initialization or tool discovery failed (${result.rpcCode}).`);
  if(result.reason==='dns')return lfT('无法解析域名。请检查域名拼写，以及平台服务器能否解析该域名。','The host name could not be resolved. Check the spelling and whether the platform server can resolve it.');
  if(result.reason==='refused')return lfT('连接被拒绝。目标端口没有服务在监听，请检查服务是否启动、端口是否正确。','The connection was refused. Nothing is listening on that port; check that the service is running and the port is correct.');
  if(result.reason==='tls')return lfT('TLS 证书校验失败。请检查证书是否过期、是否由受信任的机构签发，以及域名是否匹配。','TLS certificate verification failed. Check that the certificate is valid, trusted, and matches the host name.');
  if(result.reason==='reset')return lfT('连接被对端中断。请检查服务日志和中间的代理或网关。','The connection was reset by the peer. Check the service logs and any proxy or gateway in between.');
  if(result.reason==='redirect')return lfT('服务重定向到了其他域名，平台不会跟随跨域跳转。请直接填写跳转后的最终地址。','The service redirected to another origin, which the platform does not follow. Enter the final URL directly.');
  return lfT('无法从平台服务器连接。请核对地址、网络和传输协议。','The platform server could not connect. Check the address, network, and transport.');
}
function mcpProbeMessage(result: MCPProbeResult): string{
  const details: string[]=[];
  if(result.stage==='initialize')details.push(lfT('失败阶段：MCP 握手（initialize）','Failed at: MCP handshake (initialize)'));
  else if(result.stage==='tools/list')details.push(lfT('失败阶段：获取工具列表（tools/list）','Failed at: tool discovery (tools/list)'));
  if(result.endpoint)details.push(lfT(`请求地址：${result.endpoint}`,`Endpoint: ${result.endpoint}`));
  return [mcpProbeSummary(result),...details].join('\n');
}
async function probeInstalledMCP(id: string, button: HTMLButtonElement): Promise<void>{
  const output=button.closest('article')?.querySelector<HTMLElement>('[data-mcp-probe-result]');
  if(!output)return;
  button.disabled=true;
  output.textContent=lfT('正在从平台服务器测试…','Testing from the platform server…');
  try{
    const result=await api<MCPProbeResult>(`/api/mcp-servers/${encodeURIComponent(id)}/probe`,{method:'POST',silent:true});
    output.textContent=mcpProbeMessage(result);
    output.dataset.result=result.code==='ok'?'ok':'error';
  }catch(error){
    output.textContent=(error as Error).message;
    output.dataset.result='error';
  }finally{button.disabled=false}
}
async function installMarketMCP(marketId: string, button: HTMLButtonElement): Promise<void>{
  if(!state.projectFilter){toast('请先选择项目');return}
  button.disabled=true;const label=button.textContent;button.textContent='添加中…';
  try{
    const saved=await api<McpServerRecord>('/api/mcp-market/install',{method:'POST',body:JSON.stringify({marketId,scope:'project',projectId:state.projectFilter})});
    state.data.mcpServers=[...(state.data.mcpServers||[]).filter(item=>item.id!==saved.id),saved];
    renderMCPManagement();renderAgents();toast('已添加到当前项目','ok');
  }catch(e){toast((e as Error).message,'err');button.disabled=false;button.textContent=label}
}
function scopedMCPInstallations(): McpServerRecord[]{
  const uid=state.currentUser&&!state.currentUser.isGuest?Number(state.currentUser.id):0;
  return (state.data?.mcpServers||[]).filter(item=>state.mcpScope==='personal'?item.scope==='personal'&&!item.marketId&&Number(item.ownerUserId)===uid:item.scope==='project'&&item.projectId===state.projectFilter);
}
function mcpSearchHaystack(item: McpServerRecord): string{
  return [item.id,item.name,item.description,item.category,item.url,item.marketId,...(item.tags||[]),...(item.aliases||[]),...(item.toolExamples||[])].join(' ').toLowerCase();
}
function mcpMatchesQuery(item: McpServerRecord, query: string): boolean{
  if(!query)return true;
  const hay=mcpSearchHaystack(item);
  return query.split(/\s+/).every(part=>part&&hay.includes(part));
}
function mcpMarketLogo(item: McpServerRecord): string{
  const src=item.marketId||item.official?safeURL(item.iconUrl||''):'#';
  const fallback=`<span class="mcp-logo-fallback">${escapeHTML((item.name||'M')[0])}</span>`;
  return src==='#'?fallback:`<img src="${escapeHTML(src)}" alt="">${fallback}`;
}
function bindMCPLogoFallbacks(root: ParentNode): void{
  root.querySelectorAll<HTMLImageElement>('.mcp-card-logo img').forEach(img=>{
    const fallback=()=>img.parentElement?.classList.add('logo-load-failed');
    img.addEventListener('error',fallback,{once:true});
    if(img.complete&&img.naturalWidth===0)fallback();
  });
}
function mcpImportPlainObject(value: unknown): value is Record<string, unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value)}
function mcpImportStringMap(value: unknown, field: string): Record<string, string>{
  if(value==null)return {};
  if(!mcpImportPlainObject(value))throw new Error(`${field} 必须是 JSON 对象`);
  const out: Record<string, string>={};for(const [key,item] of Object.entries(value)){if(item==null)continue;if(typeof item==='object')throw new Error(`${field}.${key} 必须是字符串`);out[key]=String(item)}return out;
}
function mcpImportStringList(value: unknown, field: string): string[]{
  if(value==null)return [];
  if(!Array.isArray(value))throw new Error(`${field} 必须是 JSON 数组`);
  return value.map((item,index)=>{if(typeof item!=='string')throw new Error(`${field}[${index}] 必须是字符串`);return item});
}
function mcpImportedURL(value: unknown): string{
  const text=String(value||'').trim(),markdown=text.match(/^\[[^\]]+\]\((https?:\/\/[^)\s]+)\)$/i);return markdown?markdown[1]:text;
}
function mcpNormalizeImportedServer(raw: unknown, key=''): MCPNormalizedServer{
  if(!mcpImportPlainObject(raw))throw new Error('MCP server 配置必须是 JSON 对象');
  const nested=mcpImportPlainObject(raw.stdio)?raw.stdio:(mcpImportPlainObject(raw.http)?raw.http:{}),value: Record<string, unknown>={...raw,...nested};
  let transport=String(value.transport||value.type||'').trim().toLowerCase();
  if(['streamable-http','streamable_http','sse'].includes(transport))transport='http';
  if(!transport)transport=value.url?'http':'stdio';
  if(!['http','stdio'].includes(transport))throw new Error(`不支持的 MCP transport：${transport}`);
  const id=String(value.id||key||'').trim(),name=String(value.name||id||'').trim();
  if(!id)throw new Error('mcp.json 中的 server 缺少标识');
  const args=value.args==null?[]:value.args;if(!Array.isArray(args))throw new Error(`${id}.args 必须是数组`);
  const timeout=Number(value.timeoutSec??value.toolTimeoutSec??60);
  if(!Number.isFinite(timeout)||timeout<0||timeout>600)throw new Error(`${id}.timeoutSec 需在 0–600 之间`);
  const server: MCPNormalizedServer={id,name:name||id,description:String(value.description||''),transport,timeoutSec:timeout,url:mcpImportedURL(value.url),authType:String(value.authType||''),headers:mcpImportStringMap(value.headers,'headers'),command:String(value.command||''),args:args.map(item=>String(item)),installScript:String(value.installScript||''),workingDirectory:String(value.workingDirectory??value.cwd??''),pathEntries:mcpImportStringList(value.pathEntries,'pathEntries'),environment:mcpImportStringMap(value.environment??value.env,'env')};
  if(transport==='http'&&!server.url)throw new Error(`${id} 缺少 HTTP URL`);
  if(transport==='stdio'&&!server.command)throw new Error(`${id} 缺少 command`);
  return server;
}
function mcpImportCandidates(payload: unknown): MCPNormalizedServer[]{
  if(!mcpImportPlainObject(payload)&&!Array.isArray(payload))throw new Error('mcp.json 顶层必须是对象或数组');
  const root=mcpImportPlainObject(payload)?(payload.mcpServers??payload.servers??payload):payload;
  if(Array.isArray(root)){if(!root.length)throw new Error('mcp.json 中没有 server');return root.map((item,index)=>mcpNormalizeImportedServer(item,(mcpImportPlainObject(item)?String(item.id||''):'')||`server-${index+1}`))}
  if(!mcpImportPlainObject(root))throw new Error('mcpServers / servers 必须是对象或数组');
  if(root.command||root.url||root.stdio||root.http)return [mcpNormalizeImportedServer(root,String(root.id||'mcp-server'))];
  const entries=Object.entries(root).filter(([,item])=>mcpImportPlainObject(item));
  if(!entries.length)throw new Error('mcp.json 中没有可识别的 server');
  return entries.map(([key,item])=>mcpNormalizeImportedServer(item,key));
}
function mcpParseJSONText(raw: unknown): unknown{
  let text=String(raw||'').replace(/\u00a0/g,' ').trim();if(!text)throw new Error('请先粘贴 mcp.json 配置');
  const fence=text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);if(fence)text=fence[1].trim();
  try{return JSON.parse(text)}catch{}
  const fragment=text.replace(/;\s*$/,'').replace(/,\s*$/,'');
  try{return JSON.parse(`{${fragment}}`)}catch{throw new Error('无法解析配置：请检查 JSON 引号、逗号和括号')}
}
function mcpApplyImportedServer(server: MCPNormalizedServer): void{
  const form=$<CustomMCPForm>('#customMcpForm');if(!form)return;
  if(!state.editingMCPId)form.elements.id.value=server.id;
  form.elements.name.value=server.name;form.elements.description.value=server.description;form.elements.transport.value=server.transport;form.elements.timeoutSecHttp.value=String(server.timeoutSec);form.elements.timeoutSecStdio.value=String(server.timeoutSec);form.elements.url.value=server.url;form.elements.authType.value=server.authType;form.elements.command.value=server.command;form.elements.args.value=server.args.join('\n');form.elements.installScript.value=server.installScript;form.elements.workingDirectory.value=server.workingDirectory;if(form.elements.pathEntries)form.elements.pathEntries.value=server.pathEntries.join('\n');
  mcpRenderKV('headers',server.headers);mcpRenderKV('environment',server.environment);mcpSetTransport(server.transport);
}
async function importMCPJSONText(text: string): Promise<void>{
  const candidates=mcpImportCandidates(mcpParseJSONText(text));let selected=candidates[0];
  if(candidates.length>1){
    const listing=candidates.map((item,index)=>`${index+1}. ${item.id}（${item.transport}）`).join('；');
    const choice=await afPrompt({title:'选择要导入的 MCP',message:`粘贴内容包含 ${candidates.length} 个 server：${listing}`,label:'输入序号或标识'},'1');
    if(choice==null)return;
    const trimmed=choice.trim(),index=/^\d+$/.test(trimmed)?Number(trimmed)-1:-1;selected=(index>=0?candidates[index]:candidates.find(item=>item.id===trimmed))!;
    if(!selected)throw new Error('没有找到指定的 MCP server');
  }
  mcpApplyImportedServer(selected);toast(`已从 mcp.json 填入 ${selected.name}`,'ok');
}
function openCustomMCPModal(item: McpServerRecord | null = null, {importConfig=false}: {importConfig?: boolean}={}): void{
  const revision=++mcpFormRevision;
  const form=$<CustomMCPForm>('#customMcpForm');if(!form)return;
  const editing=Boolean(item?.id);state.editingMCPId=editing&&item?item.id:'';form.reset();
  const jsonImport=$<HTMLDetailsElement>('#mcpJsonImport');if(jsonImport)jsonImport.open=importConfig;
  form.elements.scope.value=editing&&item?(item.scope||state.mcpScope):state.mcpScope;form.elements.id.value=editing&&item?item.id:'';form.elements.name.value=editing?item?.name||'':'';form.elements.transport.value=editing?item?.transport||'http':'http';form.elements.description.value=editing?item?.description||'':'';form.elements.authType.value=editing?item?.authType||'':'';form.elements.timeoutSecHttp.value=String(editing?item?.timeoutSec||60:60);form.elements.timeoutSecStdio.value=String(editing?item?.timeoutSec||60:60);form.elements.url.value=editing?item?.url||'':'';form.elements.command.value=editing?item?.command||'':'';form.elements.args.value=editing?(item?.args||[]).join('\n'):'';form.elements.installScript.value=editing?item?.installScript||'':'';form.elements.workingDirectory.value=editing?item?.workingDirectory||'':'';if(form.elements.pathEntries)form.elements.pathEntries.value=editing?(item?.pathEntries||[]).join('\n'):'';
  mcpRenderKV('environment',editing?item?.environment||{}:{});mcpRenderKV('headers',editing?item?.headers||{}:{});mcpSetTransport(form.elements.transport.value);mcpUpdateFileSummary(null,editing?item?.fileRefs||[]:[]);
  form.elements.scope.disabled=editing;form.elements.id.disabled=editing;const title=$('#customMcpTitle');if(title)title.textContent=editing?'修改自定义 MCP':'添加自定义 MCP';const submit=$<HTMLButtonElement>('#customMcpSubmit');if(submit){submit.textContent=editing?'保存修改':'添加 MCP';submit.disabled=false}
  const modal=$('#customMcpModal');if(!modal)return;
  modal.classList.add('open');
  const firstField=importConfig?$<HTMLInputElement | HTMLTextAreaElement>('#mcpJsonInput'):form.elements.name;
  setTimeout(()=>{if(revision===mcpFormRevision&&modal.classList.contains('open'))firstField?.focus()},0);
}
function mcpSetTransport(value: string): void{
  $$<HTMLElement>('[data-mcp-http]').forEach(el=>el.hidden=value!=='http');$$<HTMLElement>('[data-mcp-stdio]').forEach(el=>el.hidden=value!=='stdio');
  const form=$<CustomMCPForm>('#customMcpForm');if(!form)return;form.elements.url.required=value==='http';form.elements.command.required=value==='stdio';
}
function mcpEditor(kind: string): HTMLElement | null{return $(kind==='headers'?'#mcpHeadersEditor':'#mcpEnvironmentEditor')}
function prepareMCPFormHints(): void{
  const form=$<CustomMCPForm>('#customMcpForm'),args=form?.elements?.args,cwd=form?.elements?.workingDirectory,advanced=form?.querySelector<HTMLDetailsElement>('[data-mcp-stdio] details.mcp-advanced');if(!form||!args||!cwd||!advanced)return;
  const localFile=$<HTMLInputElement>('#mcpJsonFile');
  if(localFile)localFile.onchange=async()=>{
    const revision=mcpFormRevision;
    const file=localFile.files?.[0];
    localFile.value='';
    if(!file)return;
    if(file.size>1024*1024){toast(lfT('MCP 配置文件不能超过 1 MB。','The MCP configuration file must be 1 MB or smaller.'),'err');return}
    try{const text=await file.text();if(revision===mcpFormRevision&&$('#customMcpModal')?.classList.contains('open')){const input=$<HTMLTextAreaElement>('#mcpJsonInput');if(input)input.value=text}}
    catch(error){toast((error as Error).message,'err')}
  };
  const bearer=form.querySelector<HTMLElement>('[data-mcp-bearer]');
  if(bearer)bearer.onclick=()=>{
    form.elements.authType.value='';
    const httpAdv=form.querySelector<HTMLDetailsElement>('[data-mcp-http] details.mcp-advanced');
    if(httpAdv)httpAdv.open=true;
    const editor=mcpEditor('headers');if(!editor)return;
    const existing=[...editor.querySelectorAll<HTMLInputElement>('[data-kv-key]')].find(el=>el.value.trim().toLowerCase()==='authorization');
    const value=existing?.parentElement?.querySelector<HTMLInputElement>('[data-kv-value]')||mcpAddKVRow('headers','Authorization','Bearer ')?.querySelector<HTMLInputElement>('[data-kv-value]');
    if(!value)return;
    value.focus();
    if(value.value==='******')value.select();
  };
  const addHelp=(label: Element | null, title: string)=>{if(!label||label.querySelector('.field-help'))return;const help=document.createElement('span');help.className='field-help';help.tabIndex=0;help.textContent='?';help.title=title;help.setAttribute('aria-label',title);label.append(' ',help)};
  args.placeholder='server.py\n--stdio';addHelp(args.previousElementSibling,'文件路径相对于上传内容根目录。例如上传根目录中有 server.py，这里填写 server.py。');
  const cwdLabel=cwd.previousElementSibling;cwd.placeholder='通常留空；例如 packages/my-mcp';addHelp(cwdLabel,'通常留空。上传 MCP 时相对于上传内容根目录，仅在入口程序依赖子目录作为当前目录时填写。');
  const envLabel=Array.from(advanced.children).find(el=>el.tagName==='LABEL'&&el.textContent?.includes('Environment Variables'));if(!envLabel||!cwdLabel)return;
  advanced.insertBefore(cwdLabel,envLabel);advanced.insertBefore(cwd,envLabel);let hint=advanced.querySelector<HTMLElement>('[data-mcp-cwd-hint]');if(!hint){hint=document.createElement('div');hint.className='json-help';hint.dataset.mcpCwdHint='';hint.textContent='上传文件时默认以内容根目录启动；这里填写的目录也相对于该根目录。';advanced.insertBefore(hint,envLabel)}
  if(!form.elements.pathEntries){const label=document.createElement('label');label.textContent='额外 PATH 目录 ';const small=document.createElement('small');small.textContent='每行一个，相对 $PREFIX';label.appendChild(small);const input=document.createElement('textarea');input.name='pathEntries';input.rows=3;input.placeholder='通常留空，例如 tools/bin';const help=document.createElement('div');help.className='json-help';help.textContent='npm、pip、Go、Cargo、Composer、Ruby 等常见目录已由平台自动加入 PATH；只有自定义安装目录才需要填写。';advanced.insertBefore(label,envLabel);advanced.insertBefore(input,envLabel);advanced.insertBefore(help,envLabel)}
}
function mcpRenderKV(kind: string, values: Record<string, string> | null | undefined): void{const root=mcpEditor(kind);if(!root)return;root.innerHTML='';Object.entries(values||{}).forEach(([key,value])=>mcpAddKVRow(kind,key,value));}
function mcpAddKVRow(kind?: string, key='', value=''): HTMLElement | undefined{const root=mcpEditor(kind||'');if(!root)return undefined;const row=document.createElement('div');row.className='kv-editor-row';const field=kind==='headers'?`<input data-kv-value type="password" autocomplete="new-password" placeholder="VALUE" value="${escapeHTML(value)}">`:`<textarea data-kv-value rows="1" placeholder="VALUE">${escapeHTML(value)}</textarea>`;row.innerHTML=`<input data-kv-key placeholder="KEY" value="${escapeHTML(key)}">${field}<button type="button" class="button ghost small" data-mcp-kv-del>删除</button>`;const valEl=row.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-kv-value]');if(valEl)valEl.value=value;root.appendChild(row);return row;}
function mcpCollectKV(kind: string): Record<string, string>{const out: Record<string, string>={};mcpEditor(kind)?.querySelectorAll('.kv-editor-row').forEach(row=>{const key=row.querySelector<HTMLInputElement>('[data-kv-key]')?.value.trim()||'';if(key)out[key]=row.querySelector<HTMLInputElement>('[data-kv-value]')?.value||''});return out}
function mcpUpdateFileSummary(files: FileList | null, refs: unknown[]=[]): void{const count=files?.length||refs.length;const el=$('#mcpFileSummary');if(el)el.textContent=count?`${count} 个文件${files?.length?'待上传':'已保存'}`:'未上传文件';}
async function uploadMCPSelection(id: string, files: File[]): Promise<McpServerRecord | null>{
  const body=new FormData();for(const file of files){body.append('files',file,file.name);body.append('paths',file.webkitRelativePath||file.name)}
  return api<McpServerRecord | null>(`/api/mcp-servers/${encodeURIComponent(id)}/files`,{method:'POST',body});
}
async function saveCustomMCP(e: Event): Promise<void>{
  e.preventDefault();
  const form=e.currentTarget as CustomMCPForm,button=$<HTMLButtonElement>('#customMcpSubmit'),modal=$('#customMcpModal'),revision=mcpFormRevision;
  if(!button||!modal||button.disabled)return;
  const editing=state.data.mcpServers.find(item=>item.id===state.editingMCPId);
  const scope=form.elements.scope.value,projectId=scope==='project'?state.projectFilter:'',transport=form.elements.transport.value;
  const folderFiles=$<HTMLInputElement>('#mcpFolderPick')?.files;
  const zipFiles=$<HTMLInputElement>('#mcpZipPick')?.files;
  const files=transport==='stdio'?Array.from(folderFiles?.length?folderFiles:(zipFiles||[])):[];
  const sameModal=()=>revision===mcpFormRevision&&modal.classList.contains('open');
  const server: Record<string, unknown>={id:form.elements.id.value.trim(),name:form.elements.name.value.trim(),description:form.elements.description.value.trim(),transport,timeoutSec:Number((transport==='http'?form.elements.timeoutSecHttp:form.elements.timeoutSecStdio).value||60)};
  if(transport==='http')Object.assign(server,{authType:form.elements.authType.value,url:form.elements.url.value.trim(),headers:mcpCollectKV('headers')});
  else Object.assign(server,{command:form.elements.command.value.trim(),args:lines(form.elements.args.value),installScript:form.elements.installScript.value,workingDirectory:form.elements.workingDirectory.value.trim(),pathEntries:lines(form.elements.pathEntries?.value||''),environment:mcpCollectKV('environment')});
  if(editing?.authType==='credential'&&transport==='http'&&!server.authType&&!Object.keys((server.headers as Record<string, string>)||{}).some(key=>key.toLowerCase()==='authorization')){
    Object.assign(server,{authType:editing.authType,credentialKind:editing.credentialKind});
  }
  button.disabled=true;
  button.textContent=editing?lfT('保存中…','Saving…'):lfT('添加中…','Adding…');
  let saved: McpServerRecord | undefined;
  try{
    if(editing){
      Object.assign(server,{id:editing.id,scope:editing.scope,projectId:editing.projectId||'',ownerUserId:editing.ownerUserId||0,marketId:'',iconUrl:''});
      saved=await api<McpServerRecord>('/api/mcp-servers',{method:'PUT',body:JSON.stringify(server)});
    }else{
      saved=await api<McpServerRecord>('/api/mcp-servers/custom',{method:'POST',body:JSON.stringify({server,scope,projectId})});
      if(sameModal())state.mcpScope=scope;
    }
    if(files.length)saved=(await uploadMCPSelection(saved.id,files))||saved;
    if(sameModal()){
      state.editingMCPId='';
      modal.classList.remove('open');
    }
    toast(editing?lfT('自定义 MCP 已更新','Custom MCP updated'):lfT('自定义 MCP 已添加','Custom MCP added'),'ok');
  }catch(err){
    if(saved&&sameModal()){
      state.editingMCPId=saved.id;
      form.elements.id.value=saved.id;
      form.elements.scope.disabled=form.elements.id.disabled=true;
      const title=$('#customMcpTitle');if(title)title.textContent=lfT('修改自定义 MCP','Edit custom MCP');
    }
    toast(saved?lfT(`配置已保存。文件上传失败，请重试。${(err as Error).message}`,`Configuration saved. File upload failed. Try again. ${(err as Error).message}`):(err as Error).message,'err');
  }finally{
    if(revision===mcpFormRevision){
      button.disabled=false;
      button.textContent=state.editingMCPId?lfT('保存修改','Save changes'):lfT('添加 MCP','Add MCP');
    }
    if(saved){
      const savedServer=saved;
      const index=state.data.mcpServers.findIndex(item=>item.id===savedServer.id);
      if(index>=0)state.data.mcpServers[index]=savedServer;
      else state.data.mcpServers.push(savedServer);
      renderMCPManagement();
      renderAgents();
    }
  }
}
function renderMCPManagement(): void{
  const grid=$('#mcpMarketGrid'),hint=$('#mcpScopeHint');if(!grid||!hint)return;
  state.mcpTab='installed';
  const personal=state.mcpScope==='personal';
  const importButton=$<HTMLButtonElement>('#importMcpConfig');
  if(importButton){
    importButton.hidden=!(personal?(state.currentUser&&!state.currentUser.isGuest):state.projectFilter);
    importButton.textContent=lfT('导入 mcp.json','Import mcp.json');
    importButton.onclick=()=>openCustomMCPModal(null,{importConfig:true});
  }
  const scopeSelect=$<HTMLSelectElement>('#mcpScopeSelect');if(scopeSelect&&scopeSelect.value!==state.mcpScope)scopeSelect.value=state.mcpScope;
  const project=currentProject(),installed=scopedMCPInstallations(),query=state.mcpQuery;
  const matchedInstalled=installed.filter(item=>mcpMatchesQuery(item,query));
  const installedCount=$('#mcpInstalledCount');
  if(installedCount)installedCount.textContent=String(matchedInstalled.length);
  const owner=personal?(userDisplay(state.currentUser)||lfT('当前用户','you')):(project?.name||lfT('未选择项目','no project selected'));
  hint.innerHTML=personal?`<b>个人 MCP</b><span data-i18n-data>${escapeHTML(lfT(`仅 ${owner} 可见。`,`Only visible to ${owner}.`))}</span>`:`<b>项目 MCP</b><span data-i18n-data>${escapeHTML(lfT(`添加到「${owner}」，不会出现在其他项目中。`,`Added to "${owner}"; it won't appear in other projects.`))}</span>`;
  if(personal&&(!state.currentUser||state.currentUser.isGuest)){grid.innerHTML='<div class="mcp-market-empty"><b>登录后才能管理个人 MCP</b><p>项目级 MCP 仍可在当前项目中管理。</p></div>';return}
  const pagedMCP=paginateList('mcp',matchedInstalled);
  const catalog=personal?'':mcpCatalogSuggestionsHTML(installed,query);
  const cards=pagedMCP.items.map(item=>{
    const id=escapeHTML(item.id),http=item.transport==='http';
    const test=http?`<button class="button ghost small" type="button" data-mcp-probe="${id}">${lfT('测试连接','Test connection')}</button>`:'';
    const debug=http?'<p class="mcp-probe-output" data-mcp-probe-result role="status"></p>':`<details class="mcp-stdio-help"><summary>${lfT('如何在沙箱里验证','Verify in a sandbox')}</summary><p>${lfT('绑定到角色或脚本后，在任务沙箱内运行：','Attach to a role or script and run this inside its sandbox:')} <code>agentflow mcp tools ${id}</code></p></details>`;
    return `<article class="mcp-market-card is-installed"><div class="mcp-card-head"><span class="mcp-card-logo">${mcpMarketLogo(item)}</span><div><h3 data-i18n-skip>${escapeHTML(item.name)}</h3><small${personal?'':' data-i18n-skip'}>${personal?'个人专属':escapeHTML(project?.name||item.projectId)}</small></div><span class="mcp-installed-badge ${item.marketId?'is-market':'is-custom'}">${item.marketId?'市场':'自定义'}</span></div><p${item.description?' data-i18n-skip':''}>${escapeHTML(item.description||'暂无说明')}</p><div class="mcp-card-meta"><span>${mcpAuthSummary(item)}</span><span>${escapeHTML(item.transport||'stdio')}</span></div><div class="mcp-card-actions"><div class="mcp-action-buttons">${test}${item.marketId?'':`<button class="button ghost small" type="button" data-mcp-edit="${id}">修改</button>`}<button class="button ghost small danger" type="button" data-mcp-remove="${id}">移除</button></div></div>${debug}</article>`;
  }).join('');
  grid.innerHTML=catalog+(cards||(query?'<div class="mcp-market-empty"><b>没有匹配的 MCP</b><p>换个关键词试试。</p></div>':`<div class="mcp-market-empty"><b>当前范围还没有 MCP</b><p>${lfT(`点击右上角「添加 MCP」，${personal?'创建个人专属配置':'为本项目接入工具'}。`,personal?'Click “Add MCP” in the top right to create a personal MCP configuration.':'Click “Add MCP” in the top right to connect tools for this project.')}</p></div>`));
  if(cards)grid.insertAdjacentHTML('beforeend',pagerHTML('mcp',pagedMCP));
  bindMCPLogoFallbacks(grid);
  grid.querySelectorAll<HTMLButtonElement>('[data-mcp-install]').forEach(button=>button.onclick=()=>installMarketMCP(button.dataset.mcpInstall||'',button));
  grid.querySelectorAll<HTMLButtonElement>('[data-mcp-edit]').forEach(button=>button.onclick=()=>openCustomMCPModal(state.data.mcpServers.find(item=>item.id===button.dataset.mcpEdit)||null));
  grid.querySelectorAll<HTMLButtonElement>('[data-mcp-probe]').forEach(button=>button.onclick=()=>probeInstalledMCP(button.dataset.mcpProbe||'',button));
  grid.querySelectorAll<HTMLButtonElement>('[data-mcp-remove]').forEach(button=>button.onclick=()=>removeInstalledMCP(button.dataset.mcpRemove||'',button));
  bindPager(grid);
}
async function removeInstalledMCP(id: string, button: HTMLButtonElement): Promise<void>{
  if(!await afConfirm({title:'移除 MCP 确认',message:'移除后，引用这个 MCP 的角色将无法再调用它。确定移除？',confirmText:'确认移除',isDanger:true}))return;
  button.disabled=true;
  try{await api(`/api/mcp-servers?id=${encodeURIComponent(id)}`,{method:'DELETE'});state.data.mcpServers=state.data.mcpServers.filter(item=>item.id!==id);renderMCPManagement();renderAgents();toast('MCP 已移除','ok')}catch(e){toast((e as Error).message,'err');button.disabled=false}
}
