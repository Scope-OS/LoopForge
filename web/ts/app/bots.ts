interface BotTargetRecord{
 id:string;
 name:string;
 type:string;
 lastMessageTime?:string;
 verifiedAt?:string;
}

interface BotTenantCandidate{
 tenantKey?:string;
 conflict?:string;
 receivedAt:string;
}

interface BotWebhookSettings{
 displayHost?:string;
 signingSecretConfigured?:boolean;
 headerNames?:string[];
 bodyTemplate?:string;
}

interface BotBridgeSettings{
 outboundHost?:string;
 outboundSecretConfigured?:boolean;
 inboundSecretConfigured?:boolean;
 headerNames?:string[];
 inboundPath?:string;
}

interface BotRecord{
 id?:string;
 projectId?:string;
 ownerId?:number;
 name:string;
 channel?:string;
 botId:string;
 botUsername?:string;
 defaultLanguage?:string;
 allowedChatIds?:string[];
 webhook?:BotWebhookSettings|null;
 bridge?:BotBridgeSettings|null;
 enabled:boolean;
 model?:string;
 effort?:string;
 _effortTouched?:boolean;
 interactionEnabled?:boolean;
 writeApproval?:string;
 credentialFormat?:string;
 secretConfigured?:boolean;
 health?:string;
 target?:BotTargetRecord|null;
 tenantState?:string;
 tenantKey?:string;
 tenantName?:string;
 tenantExpected?:string;
 tenantCandidate?:BotTenantCandidate|null;
 cardTemplateId?:string;
 configVersion?:number;
 _secret?:string;
 _slackBotToken?:string;
 _slackAppToken?:string;
 _targetChanged?:boolean;
 _tenantKey?:string;
 _cardTemplateId?:string;
 _webhookUrl?:string;
 _signingSecret?:string;
 _clearSigningSecret?:boolean;
 _headersText?:string;
 _clearHeaders?:boolean;
 _bodyTemplate?:string;
 _allowedChatIdsText?:string;
 _bridgeOutboundUrl?:string;
 _bridgeOutboundSecret?:string;
 _bridgeInboundSecret?:string;
 _bridgeClearOutboundSecret?:boolean;
 _bridgeHeadersText?:string;
 _bridgeClearHeaders?:boolean;
}

interface BotDeliveryRecord{
 id:string;
 botId:string;
 targetName:string;
 sourceName?:string;
 sourceType:string;
 eventType:string;
 status:string;
 contentSource?:string;
 createdAt:string;
 attempts?:number;
 nextAttemptAt?:string;
 reportModel?:string;
 reportError?:string;
 lastError?:string;
 receiptSource?:string;
}

interface BotInteractionMessage{
 id:string;
 createdAt:string;
 senderId?:string;
 status:string;
 action?:string;
 content?:string;
 reply?:string;
 bodyPurgedAt?:string;
 terminalReason?:string;
 receiptSource?:string;
 lastError?:string;
 pushResendAvailable?:boolean;
}

interface BotInteractionResult{
 connection?:{state?:string;lastError?:string};
 conversations?:Array<Record<string,unknown>>;
 messages?:BotInteractionMessage[];
}

interface BotTenantInfo{
 botId:string;
 tenantState?:string;
 candidate?:BotTenantCandidate|null;
 configVersion?:number;
 queried?:{tenantName?:string;tenantKey?:string}|null;
 queryError?:string;
}

interface BotMotionIntent{
 tab?:number;
 rows?:boolean;
 flash?:string;
 records?:boolean;
 entries?:boolean;
 sessions?:boolean;
 step?:{dir:number;from:number};
 check?:number;
 result?:boolean;
 pick?:boolean;
}

interface BotMotionBefore{
 fold:number;
 hl:number|undefined;
 sessionScroll:number;
 error:string;
}

type BotChannelId='wecom'|'wecom_webhook'|'feishu'|'dingtalk'|'telegram'|'slack'|'discord'|'custom_bridge'|'slack_webhook'|'discord_webhook'|'webhook';

interface BotChannelMeta{
 name:string;
 app:string;
 secret:string;
 appHint:string;
 ready:boolean;
 group:'global'|'china';
 isWebhook:boolean;
 needsTenant:boolean;
 needsAppId:boolean;
 supportsGroups:boolean;
}

interface BotUIState{
 projectId:string;
 items:BotRecord[];
 deliveries:BotDeliveryRecord[];
 selected:BotRecord|null;
 sessions:BotTargetRecord[];
 query:string;
 loading:boolean;
 error:string;
 busy:boolean;
 busyAction:string;
 revision:number;
 tab:string;
 step:number;
 recordsTab:string;
 interactionBotId:string;
 interaction:BotInteractionResult|null;
 interactionLoading:boolean;
 interactionError:string;
 testResult:string;
 flashId:string;
 motion:BotMotionIntent|null;
 animations:Animation[];
 shownCount:number|null;
 shownError:string;
 watchTimer:number;
 watchCount:number;
 deletingId:string;
 tenant:BotTenantInfo|null;
}

function loadBotModels():Promise<AssistantModelCatalog|void>{return window.AgentFlowAssistantModels?.load?.()||Promise.resolve()}
function botModelPickerHTML():string{return `<div class="feature-model-picker" id="botModelPicker">${globalThis.AgentFlowAssistantModels?.featurePickerHTML('model','effort')||''}</div>`}
// Project-scoped enterprise chat notifications.
const botUI:BotUIState={projectId:'',items:[],deliveries:[],selected:null,sessions:[],query:'',loading:false,error:'',busy:false,busyAction:'',revision:0,tab:'list',step:1,recordsTab:'deliveries',interactionBotId:'',interaction:null,interactionLoading:false,interactionError:'',testResult:'',flashId:'',motion:null,animations:[],shownCount:null,shownError:'',watchTimer:0,watchCount:0,deletingId:'',tenant:null};
const BOT_TABS=['list','edit','records'] as const;
const BOT_STEPS:Array<[number,string]>=[[1,'填写凭据'],[2,'选择接收会话'],[3,'发送测试']];
const BOT_TENANT_STEPS:Array<[number,string]>=[[1,'填写凭据'],[2,'企业确认'],[3,'通知接收人']];
// Channels: WeCom keeps the three-step notification setup; Feishu replaces
// target selection with enterprise confirmation followed by a bound member
// who passed a trial proactive send. The WeCom group webhook only sends to
// its own group and is the one channel that can remind (@) members.
const BOT_CHANNELS:Record<BotChannelId,BotChannelMeta>={
 telegram:{name:'Telegram',app:'',secret:'Bot Token',appHint:'',ready:true,group:'global',isWebhook:false,needsTenant:false,needsAppId:false,supportsGroups:true},
 slack:{name:'Slack',app:'',secret:'Bot & App Tokens',appHint:'',ready:true,group:'global',isWebhook:false,needsTenant:true,needsAppId:false,supportsGroups:true},
 discord:{name:'Discord',app:'',secret:'Bot Token',appHint:'',ready:true,group:'global',isWebhook:false,needsTenant:true,needsAppId:false,supportsGroups:true},
 custom_bridge:{name:'Custom Bridge',app:'',secret:'Bridge URL & Secrets',appHint:'',ready:true,group:'global',isWebhook:false,needsTenant:false,needsAppId:false,supportsGroups:true},
 slack_webhook:{name:'Slack Webhook',app:'',secret:'Webhook URL',appHint:'',ready:true,group:'global',isWebhook:true,needsTenant:false,needsAppId:false,supportsGroups:false},
 discord_webhook:{name:'Discord Webhook',app:'',secret:'Webhook URL',appHint:'',ready:true,group:'global',isWebhook:true,needsTenant:false,needsAppId:false,supportsGroups:false},
 webhook:{name:'Generic Webhook',app:'',secret:'Target URL',appHint:'',ready:true,group:'global',isWebhook:true,needsTenant:false,needsAppId:false,supportsGroups:false},
 wecom:{name:'企业微信',app:'Bot ID',secret:'Secret',appHint:'企业微信智能机器人 Bot ID',ready:true,group:'china',isWebhook:false,needsTenant:false,needsAppId:true,supportsGroups:true},
 wecom_webhook:{name:'企业微信群机器人',app:'',secret:'Webhook 地址',appHint:'',ready:true,group:'china',isWebhook:true,needsTenant:false,needsAppId:false,supportsGroups:false},
 feishu:{name:'飞书',app:'App ID',secret:'App Secret',appHint:'飞书企业自建应用 App ID（cli_ 开头）',ready:true,group:'china',isWebhook:false,needsTenant:true,needsAppId:true,supportsGroups:false},
 dingtalk:{name:'钉钉',app:'Client ID',secret:'Client Secret',appHint:'钉钉企业内部应用 Client ID（AppKey）',ready:true,group:'china',isWebhook:false,needsTenant:true,needsAppId:true,supportsGroups:false},
};
const BOT_TENANT:Record<string,[string,string]>={awaiting_confirmation:['企业待确认','warn'],locked:['企业已确认','success'],conflict:['企业冲突','error']};
function botChannel(bot:BotRecord|null|undefined):BotChannelId{
 const ch=bot?.channel;
 return ch&&ch in BOT_CHANNELS?ch as BotChannelId:'wecom';
}
function botChannelLabel(id:string|undefined):string{
 const key:BotChannelId=id&&id in BOT_CHANNELS?id as BotChannelId:'wecom';
 const c=BOT_CHANNELS[key];
 return lfT(c.name,{wecom:'WeCom',wecom_webhook:'WeCom group webhook',feishu:'Feishu',dingtalk:'DingTalk',telegram:'Telegram',slack:'Slack',discord:'Discord',custom_bridge:'Custom Bridge',slack_webhook:'Slack Webhook',discord_webhook:'Discord Webhook',webhook:'Generic Webhook'}[key]);
}
function botChannelInfo(bot:BotRecord|null|undefined):BotChannelMeta{return BOT_CHANNELS[botChannel(bot)]}
function botWebhook(bot:BotRecord|null|undefined):boolean{return botChannelInfo(bot).isWebhook}
function botNeedsTenant(bot:BotRecord|null|undefined):boolean{return botChannelInfo(bot).needsTenant}
function botNeedsAppId(bot:BotRecord|null|undefined):boolean{return botChannelInfo(bot).needsAppId}
function botSteps(bot:BotRecord|null|undefined):Array<[number,string]>{
 if(botWebhook(bot))return [[1,lfT('填写 Webhook','Enter the webhook')],[2,lfT('发送测试','Send a test')]];
 const ch=botChannel(bot);
 if(ch==='wecom')return BOT_STEPS;
 if(ch==='telegram'||ch==='custom_bridge')return [[1,lfT('填写凭据','Credentials & Settings')],[2,lfT('通知接收目标','Notification Target')]];
 return BOT_TENANT_STEPS;
}
function botNewKey():string{return (crypto.randomUUID?.()||String(Date.now())+Math.random().toString(16).slice(2)).replace(/-/g,'').slice(0,32)}
// In-progress states breathe; terminal states stay still.
const BOT_LIVE_STATES=['pending','sending','connecting','reconnecting','queued','running','ready'];
const BOT_CONNECTION:Record<string,[string,string]>={connected:['已连接','success'],connecting:['连接中','info'],reconnecting:['重连中','info'],error:['连接异常','error'],offline:['未连接','neutral']};
const BOT_MESSAGE:Record<string,[string,string]>={queued:['等待处理','info'],running:['处理中','info'],ready:['等待回复','info'],sending:['发送中','info'],replied:['已回复','success'],reply_failed:['回复失败','error'],reply_unknown:['送达待核对','warn'],cancelled:['已取消','neutral']};
const BOT_TERMINAL_REASON:Record<string,string>={undelivered_exhausted:'多次发送未成功',rejected:'平台拒绝',delivery_unknown:'平台未确认送达',window_expired:'超过平台去重窗口',route_expired:'会话回复授权已过期',bot_disabled:'机器人已停用',bot_deleted:'机器人已删除',bot_disabled_during_send:'发送中停用',bot_deleted_during_send:'发送中删除'};
function botTypeLabel(type:string):string{const zh=type==='group'?'群聊':'单聊';if(typeof lfT!=='function')return zh;return lfT(zh,type==='group'?'Group chat':'Direct chat')}
function botHealthLabel(health:string|undefined):string{return ({ready:'消息权限可用',unchecked:'待验证',error:'连接异常',awaiting_authorization:'需要重新授权'})[health||'']||'待验证'}
// The delivery row compares the rendered badge with this label, so English mode must return the English text it shows.
function botStatusLabel(status:string):string{const zh=({pending:'等待发送',sending:'发送中',sent:'已发送',failed:'发送失败',send_unknown:'送达待核对',awaiting_authorization:'等待授权',target_unavailable:'会话不可用',cancelled:'已取消',expired:'已过期'})[status];if(!zh||typeof lfT!=='function')return zh||status;return lfT(zh,({pending:'Waiting to send',sending:'Sending',sent:'Sent',failed:'Send failed',send_unknown:'Delivery not confirmed',awaiting_authorization:'Waiting for authorization',target_unavailable:'Chat unavailable',cancelled:'Cancelled',expired:'Expired'})[status]||status)}
function filteredBotSessions(items:BotTargetRecord[]|null|undefined,query:string):BotTargetRecord[]{const text=String(query||'').trim().toLocaleLowerCase();return(items||[]).filter(chat=>!text||String(chat.name||'').toLocaleLowerCase().includes(text))}
function canCreateBot():boolean{if(!state.authRequired||!state.currentUser||isPlatformAdmin())return true;const user=Number(state.currentUser.id),project=currentProject();return Number(project?.ownerId)===user||(project?.members||[]).some(m=>Number(m.userId)===user&&m.role!=='viewer')}
function canManageBot(bot:BotRecord|null|undefined):boolean{
 if(!state.authRequired||!state.currentUser||isPlatformAdmin())return true;
 const user=Number(state.currentUser.id),project=currentProject();
 return Number(bot?.ownerId)===user||Number(project?.ownerId)===user||(project?.members||[]).some(m=>Number(m.userId)===user&&m.role==='maintainer');
}
function botStepAllowed(bot:BotRecord|null|undefined,step:number):boolean{
 const ch=botChannel(bot);
 if(botWebhook(bot)||ch==='telegram'||ch==='custom_bridge')return step===1||(step===2&&!!bot?.id);
 if(botNeedsTenant(bot))return step===1||(step===2&&!!bot?.id)||(step===3&&!!bot?.id&&bot?.tenantState==='locked');
 return step===1||(step===2&&!!bot?.id)||(step===3&&!!bot?.id&&!!bot?.target&&!bot._targetChanged);
}
function botStepDone(bot:BotRecord|null|undefined,step:number):boolean{
 const ch=botChannel(bot);
 if(botWebhook(bot))return step===1&&!!bot?.id;
 if(ch==='telegram'||ch==='custom_bridge')return step===1?!!bot?.id:step===2&&!!bot?.target?.verifiedAt&&!bot._targetChanged;
 if(botNeedsTenant(bot))return step===1?!!bot?.id:step===2?bot?.tenantState==='locked':step===3&&!!bot?.target?.verifiedAt&&!bot._targetChanged;
 return step===1?!!bot?.id:step===2?botStepAllowed(bot,3):false;
}
function botStoredBot(bot:BotRecord|null|undefined):BotRecord|null|undefined{return bot?.id?botUI.items.find(b=>b.id===bot.id):null}
function botCredentialsDirty(bot:BotRecord|null|undefined):boolean{
 const stored=botStoredBot(bot);if(!stored)return !!bot;if(!bot)return false;
 const modelID=(value:string|undefined)=>(value||'').replace(/^codebuddy:/,'');
 return !!bot._secret||!!bot._slackBotToken||!!bot._slackAppToken||!!bot._bridgeOutboundUrl||!!bot._bridgeOutboundSecret||!!bot._bridgeInboundSecret||!!bot._bridgeClearOutboundSecret||!!bot._bridgeHeadersText||!!bot._bridgeClearHeaders||!!bot._webhookUrl||!!bot._signingSecret||!!bot._clearSigningSecret||!!bot._headersText||!!bot._clearHeaders||(bot._bodyTemplate!==undefined&&bot._bodyTemplate!==(stored.webhook?.bodyTemplate||''))||(bot._allowedChatIdsText!==undefined&&bot._allowedChatIdsText!==(stored.allowedChatIds||[]).join('\n'))||(bot.defaultLanguage||'')!==(stored.defaultLanguage||'')||(bot.name||'')!==(stored.name||'')||(bot.botId||'')!==(stored.botId||'')||modelID(bot.model)!==modelID(stored.model)||(bot.effort||'')!==(stored.effort||'')||!!bot.enabled!==!!stored.enabled||!!bot.interactionEnabled!==!!stored.interactionEnabled||botWriteApproval(bot)!==botWriteApproval(stored)||(bot._tenantKey!==undefined&&bot._tenantKey.trim()!==(stored.tenantExpected||''))||(bot._cardTemplateId!==undefined&&bot._cardTemplateId.trim()!==(stored.cardTemplateId||''));
}
// Legacy WeCom records without the field keep automatic execution.
function botWriteApproval(bot:BotRecord|null|undefined):string{return bot?.writeApproval||(botChannel(bot)==='wecom'&&bot?.id?'auto':'readonly')}

function botIcon(name:string):string{return `<span class="bot-icon" data-bot-icon="${name}" aria-hidden="true"></span>`}
// Harness StatusBadge: in-progress states breathe, settled states carry a glyph so colour is never the only cue.
const BOT_BADGE_GLYPHS:Record<string,string>={success:'check',error:'alert',warn:'user',info:'clock',neutral:'minus'};
const BOT_BADGE_OVERRIDES:Record<string,string>={unchecked:'clock',cancelled:'close',expired:'clock'};
function botBadgeIcon(tone:string,badgeState?:string):string{return (badgeState&&BOT_BADGE_OVERRIDES[badgeState])||BOT_BADGE_GLYPHS[tone]||'minus'}
// The vendored Harness set has no plain minus, so it is drawn inline with the same stroke.
function botGlyphHTML(name:string):string{return name==='minus'?'<span class="bot-icon hui-badge-glyph" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 12h12"/></svg></span>':`<span class="bot-icon hui-badge-glyph" data-bot-icon="${name}" aria-hidden="true"></span>`}
function botBadge(label:string,tone?:string,live?:boolean,badgeState?:string):string{const resolvedTone=tone||'neutral';return `<span class="hui-badge" data-size="sm" data-tone="${resolvedTone}">${live?'<span class="hui-lamp" aria-hidden="true"><i></i></span>':botGlyphHTML(botBadgeIcon(resolvedTone,badgeState))}<span class="hui-badge-label">${escapeHTML(label)}</span></span>`}
function botStatusTone(status:string):string{return ({sent:'success',failed:'error',target_unavailable:'error',awaiting_authorization:'warn',send_unknown:'warn',pending:'info',sending:'info'})[status]||'neutral'}
function botStatusBadge(status:string):string{return botBadge(botStatusLabel(status),botStatusTone(status),BOT_LIVE_STATES.includes(status),status)}
function botHealthBadge(health:string|undefined):string{return botBadge(botHealthLabel(health),({ready:'success',error:'error',awaiting_authorization:'warn'})[health||'']||'neutral',false,health||'unchecked')}
function botEnabledBadge(enabled:boolean):string{return botBadge(enabled?'已启用':'已停用',enabled?'success':'neutral',false)}
function botTenantBadge(tenantState:string|undefined):string{const [label,tone]=(tenantState&&BOT_TENANT[tenantState])||BOT_TENANT.awaiting_confirmation;return botBadge(label,tone,false,tenantState)}
function botConnectionBadge(connection:string):string{const [label,tone]=BOT_CONNECTION[connection]||[connection,'neutral'];return botBadge('对话连接 · '+label,tone,BOT_LIVE_STATES.includes(connection),connection)}
function botMessageBadge(status:string):string{const [label,tone]=BOT_MESSAGE[status]||[status,'neutral'];return botBadge(label,tone,BOT_LIVE_STATES.includes(status),status)}
function botBusyLabel(action:string,icon:string,label:string,busyLabel:string):string{return botUI.busy&&botUI.busyAction===action?`<span class="bot-icon bot-spin" data-bot-icon="spinner" aria-hidden="true"></span>${busyLabel}`:`${icon?botIcon(icon):''}${label}`}

// Only list and records are tabs; editing swaps the panel head for a breadcrumb (botCrumbHTML).
function botTabsHTML(tab:string,count:number):string{
 const n=Number(count)||0,on=tab==='records'?'records':'list';
 const item=(id:string,label:string,extra='')=>`<button type="button" role="tab" aria-selected="${on===id}" class="${on===id?'active':''}" data-bot-tab="${id}" ${botUI.busy&&tab!==id?'aria-disabled="true"':''}><span>${label}</span>${extra}</button>`;
 return `<div class="bot-tabs" role="tablist" aria-label="通道管理">${item('list','机器人',n?`<span class="bot-tab-count sliding-tab-count" data-bot-count>${n}</span>`:'')}${item('records','记录')}</div>`;
}
function botCrumbHTML(bot:BotRecord):string{
 const stored=botStoredBot(bot),manage=!!bot.id&&canManageBot(bot),current=bot.id?escapeHTML(stored?.name||bot.name||'未命名 Bot'):'新建 Bot';
 return `<nav class="bot-crumbs" aria-label="位置"><button type="button" class="bot-crumb-link" data-bot-back ${botUI.busy?'disabled':''}>${botIcon('robot')}<span>机器人</span></button>${botIcon('chevron-right')}<span class="bot-crumb-current" aria-current="page">${current}</span></nav><span class="bot-head-spacer"></span>${manage?`<button type="button" class="button small danger-outline" id="botDelete" ${botUI.busy?'disabled':''}>${botIcon('trash')}删除 Bot</button>`:''}`;
}
function botPanelHeadHTML():string{
 if(botUI.tab==='edit'&&botUI.selected)return `<div class="bot-panel-head is-crumb">${botCrumbHTML(botUI.selected)}</div>`;
 const loading=botUI.loading;
 return `<div class="bot-panel-head">${botTabsHTML(botUI.tab,botUI.items.length)}<span class="bot-head-spacer"></span><button type="button" class="hui-icon-btn" data-bot-refresh title="刷新" aria-label="刷新" ${loading?'disabled':''}>${loading?'<span class="bot-icon bot-spin" data-bot-icon="spinner" aria-hidden="true"></span>':botIcon('refresh')}</button></div>`;
}
function botTargetHTML(target:BotTargetRecord|null|undefined):string{return target?`<span class="bot-target"><span class="bot-chip">${botTypeLabel(target.type)}</span><span class="bot-target-name">${escapeHTML(target.name)}</span></span>`:'<span class="bot-target is-empty">尚未选择接收会话</span>'}
function botRowHTML(bot:BotRecord):string{
 const id=escapeHTML(bot.id),name=escapeHTML(bot.name),manage=canManageBot(bot),ch=botChannel(bot),wecom=ch==='wecom';
 const target=wecom||!botNeedsTenant(bot)||bot.target?botTargetHTML(bot.target):`<span class="bot-target">${botTenantBadge(bot.tenantState)}</span>`;
 const model=globalThis.AgentFlowAssistantModels?.concreteModelId(bot.model)??bot.model;
 const effort=model&&bot.effort?(globalThis.AgentFlowAssistantModels?.effortLabel?.(bot.effort)||bot.effort):'';
 const sub=[wecom?'':escapeHTML(botChannelLabel(bot.channel)),bot.botUsername?'@'+escapeHTML(bot.botUsername):'',escapeHTML([model,effort].filter(Boolean).join(' · ')),bot.interactionEnabled?({readonly:'已启用对话（只读）',confirm:'已启用对话（网页确认）'}[botWriteApproval(bot)]||'已启用对话'):''].filter(Boolean).join(' · ');
 return `<tr data-bot-row="${id}"><td><div class="bot-row-main"><span class="bot-glyph">${botIcon('robot')}</span><span class="bot-row-text"><b class="bot-row-name">${name}</b><small class="bot-row-sub">${sub}</small><small class="bot-row-target">${target}</small></span></div></td><td class="bot-col-target">${target}</td><td>${botEnabledBadge(bot.enabled)}</td><td class="bot-col-sub">${botHealthBadge(bot.health)}</td><td class="bot-col-actions"><div class="bot-row-actions"><button type="button" class="hui-icon-btn" data-bot-edit="${id}" aria-label="编辑 ${name}" title="编辑">${botIcon('edit')}</button>${manage?`<button type="button" class="hui-icon-btn is-danger" data-bot-delete="${id}" aria-label="删除 ${name}" title="删除">${botIcon('trash')}</button>`:''}</div></td></tr>`;
}
function botListHTML(items:BotRecord[]|null|undefined):string{
 if(!items?.length)return botGuideHTML();
 return `<div class="bot-table-wrap"><table class="bot-table bot-list-table"><thead><tr><th>名称</th><th class="bot-col-target">接收会话</th><th>启用状态</th><th class="bot-col-sub">连接健康</th><th class="bot-col-actions"><span class="bot-sr">操作</span></th></tr></thead><tbody>${items.map(botRowHTML).join('')}</tbody></table></div>`;
}
function botGuideHTML():string{
 const project=typeof currentProject==='function'?currentProject():null;
 const steps=[[lfT('① 填写凭据','① Configure channel'),lfT('选择渠道并填写令牌或 Webhook','Pick a channel and enter your token or webhook')],[lfT('② 选择接收目标','② Pick notification target'),lfT('绑定单聊、群聊或频道','Link a DM, group, or channel')],[lfT('③ 发送测试','③ Send a test'),lfT('确认消息能送达','Verify delivery end-to-end')]];
 return `<div class="bot-guide"><div class="bot-guide-icon">${botIcon('robot')}</div><h2>${lfT('连接消息通知与对话渠道','Connect a messaging channel')}</h2><p class="muted">${lfT('还没有机器人。配置 Telegram、Slack、Discord、Custom Bridge、Webhook、企业微信、飞书或钉钉后，即可在 LOOP 设置或 AI 定时任务中使用。','No bots configured yet. Connect Telegram, Slack, Discord, Custom Bridge, webhooks, WeCom, Feishu, or DingTalk to receive LOOP updates or chat with your projects.')}</p><ol>${steps.map(([title,text],i)=>`<li style="--i:${i}"><b>${title}</b><span>${text}</span></li>`).join('')}</ol>${project?.name?`<p class="muted">当前项目：${escapeHTML(project.name)}</p>`:''}<button type="button" class="button primary" data-bot-new ${canCreateBot()?'':'disabled'}>${botIcon('plus')}开始添加</button></div>`;
}
function botStepsHTML(bot:BotRecord,step:number):string{
 const steps=botSteps(bot);
 return `<div class="bot-steps" style="--bot-progress:${(step-1)/Math.max(1,steps.length-1)}"><div class="bot-step-track" aria-hidden="true"><i></i></div>${steps.map(([n,label])=>{const done=n!==step&&botStepDone(bot,n);return `<button type="button" class="bot-step${n===step?' active':''}${done?' done':''}" data-bot-step="${n}" ${botStepAllowed(bot,n)&&!botUI.busy?'':'disabled'} ${n===step?'aria-current="step"':''}><span class="bot-step-n">${done?botIcon('check-draw'):n}</span><span class="bot-step-label">${label}</span></button>`}).join('')}</div>`;
}
function botEditTabHTML(bot:BotRecord|null):string{
 if(!bot)return botListHTML(botUI.items);
 const manage=!bot.id||canManageBot(bot),step=botUI.step;
 const ch=botChannel(bot),wecom=ch==='wecom',webhook=botWebhook(bot);
 const pane=step===2?(webhook?botTestPaneHTML(bot,manage):wecom?botTargetPaneHTML(bot,manage):ch==='telegram'||ch==='custom_bridge'?botPushTargetPaneHTML(bot,manage):botTenantPaneHTML(bot,manage)):step===3?(wecom?botTestPaneHTML(bot,manage):botPushTargetPaneHTML(bot,manage)):botCredentialPaneHTML(bot,manage);
 return `<div class="bot-editor">${botStepsHTML(bot,step)}<div class="bot-step-fold"><div class="bot-step-pane" data-bot-pane="${step}">${pane}</div></div>${!manage?'<p class="muted bot-hint">仅创建者或项目管理员可修改凭据和接收目标。</p>':''}</div>`;
}
function botChannelFieldHTML(bot:BotRecord):string{
 if(bot.id)return `<label>${lfT('渠道','Channel')}<span class="bot-channel-fixed"><span class="bot-chip">${escapeHTML(botChannelLabel(bot.channel))}</span><small class="muted">创建后不可修改</small></span></label>`;
 const entries=Object.entries(BOT_CHANNELS);
 const opt=([id,c]:[string,BotChannelMeta])=>`<option value="${id}" ${botChannel(bot)===id?'selected':''} ${c.ready?'':'disabled'}>${escapeHTML(botChannelLabel(id))}${c.ready?'':'（开发中）'}</option>`;
 const globalOpts=entries.filter(([,c])=>c.group==='global').map(opt).join('');
 const chinaOpts=entries.filter(([,c])=>c.group==='china').map(opt).join('');
 return `<label>${lfT('渠道','Channel')}<select class="select" name="channel"><optgroup label="${lfT('国际 / 社区渠道','Global / Community')}">${globalOpts}</optgroup><optgroup label="${lfT('国内企业渠道','China Enterprise')}">${chinaOpts}</optgroup></select></label>`;
}
function botWriteFieldHTML(bot:BotRecord):string{
 const mode=botWriteApproval(bot);
 if(botChannel(bot)!=='wecom')return `<label>${lfT('执行权限','Permissions')}<select class="select" name="writeApproval"><option value="readonly" ${mode==='readonly'?'selected':''}>${lfT('只读查询（写操作到平台页面完成）','Read-only queries')}</option><option value="confirm" ${mode==='confirm'?'selected':''}>${lfT('网页确认（发送者在平台页面确认后执行）','Confirm on the web (the sender confirms on the platform first)')}</option></select></label>`;
 return `<label>${lfT('执行权限','Permissions')}<select class="select" name="writeApproval"><option value="readonly" ${mode==='readonly'?'selected':''}>${lfT('只读查询（写操作到平台页面完成）','Read-only queries')}</option><option value="confirm" ${mode==='confirm'?'selected':''}>${lfT('网页确认（发送者在平台页面确认后执行）','Confirm on the web (the sender confirms on the platform first)')}</option><option value="auto" ${mode==='auto'?'selected':''}>${lfT('自动执行（沿用发送者权限直接写入）','Run automatically (writes with the sender’s access)')}</option></select></label>`;
}
function botSecretPlaceholder(bot:BotRecord,c:BotChannelMeta):string{
 if(bot.secretConfigured)return lfT('已配置 · 留空保留，填写则替换','Configured. Leave blank to keep it, or enter a replacement.');
 const ch=botChannel(bot);
 if(ch==='slack_webhook')return 'https://hooks.slack.com/services/T000/B000/XXX';
 if(ch==='discord_webhook')return 'https://discord.com/api/webhooks/123456789/token';
 if(ch==='wecom_webhook')return 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…';
 if(ch==='telegram')return '123456789:ABCdefGHIjklMNOpqrsTUVwxyz';
 if(ch==='discord')return lfT('Discord Bot Token','Discord Bot Token');
 return lfT('填写'+c.secret,'Enter '+c.secret);
}
function botGenericWebhookFieldsHTML(bot:BotRecord):string{
 const wh=bot.webhook||{};
 const urlVal=escapeHTML(bot._webhookUrl||'');
 const sigVal=escapeHTML(bot._signingSecret||'');
 const headersVal=escapeHTML(bot._headersText||'');
 const tplVal=escapeHTML(bot._bodyTemplate??wh.bodyTemplate??'');
 const urlPh=wh.displayHost?lfT(`已配置（${wh.displayHost}）· 留空保留，填写则替换`,`Configured (${wh.displayHost}). Leave blank to keep or enter replacement.`):'https://hooks.example.com/ingest';
 const sigPh=wh.signingSecretConfigured?lfT('已配置 · 留空保留，填写则替换','Configured. Leave blank to keep or enter replacement.'):lfT('可选 · 用于生成 X-LoopForge-Signature','Optional · HMAC-SHA256 signing secret');
 const hdrHint=wh.headerNames?.length?lfT(`已配置请求头：${wh.headerNames.join(', ')}（每行 Name: Value，留空保留原值）`,`Configured headers: ${wh.headerNames.join(', ')} (one "Name: Value" per line)`):lfT('每行一个请求头，例如 Authorization: Bearer ...','One header per line, e.g. Authorization: Bearer ...');
 return `<label>${lfT('Webhook 目标地址','Webhook target URL')}<input class="input" id="botWebhookUrl" name="webhookUrl" type="url" value="${urlVal}" maxlength="512" ${bot.id?'':'required'} autocomplete="off" placeholder="${escapeHTML(urlPh)}"></label><label>${lfT('签名密钥（可选）','Signing secret (optional)')}<input class="input" name="webhookSigningSecret" type="password" value="${sigVal}" maxlength="512" autocomplete="new-password" placeholder="${escapeHTML(sigPh)}"></label>${wh.signingSecretConfigured?`<label class="bot-check"><input name="webhookClearSigningSecret" type="checkbox" ${bot._clearSigningSecret?'checked':''}>${lfT('清除已有签名密钥','Clear existing signing secret')}</label>`:''}<label>${lfT('自定义请求头（可选）','Custom headers (optional)')}<textarea class="input" name="webhookHeaders" rows="2" placeholder="${escapeHTML(hdrHint)}">${headersVal}</textarea></label>${wh.headerNames?.length?`<label class="bot-check"><input name="webhookClearHeaders" type="checkbox" ${bot._clearHeaders?'checked':''}>${lfT('清除已有自定义请求头','Clear existing custom headers')}</label>`:''}<label>${lfT('自定义 JSON 请求体模板（可选）','Custom JSON body template (optional)')}<textarea class="input" name="webhookBodyTemplate" rows="3" placeholder='{"text": {{toJson .Text}}, "event": {{toJson .Event}}}'>${tplVal}</textarea><small class="muted">${lfT('可用变量：.Event .DeliveryID .Timestamp .Bot.Name .Project.Name .Run.SourceName .Text .Markdown .DetailsURL .Mentions；函数：toJson, truncate, join, default, upper, lower','Variables: .Event .DeliveryID .Timestamp .Bot.Name .Project.Name .Run.SourceName .Text .Markdown .DetailsURL .Mentions; helpers: toJson, truncate, join, default, upper, lower')}</small></label>`;
}
function botGlobalChatOptionsHTML(bot:BotRecord):string{
 const allowed=escapeHTML(bot._allowedChatIdsText??(bot.allowedChatIds||[]).join('\n'));
 const lang=bot.defaultLanguage||'';
 return `${bot.botUsername?`<div class="bot-summary"><span class="muted">${lfT('Bot 用户名','Bot username')}</span><span><code>@${escapeHTML(bot.botUsername)}</code></span></div>`:''}<label>${lfT('允许的聊天 / 用户 ID（可选）','Allowed chat / user IDs (optional)')}<textarea class="input" name="allowedChatIds" rows="2" placeholder="${lfT('留空则所有绑定用户可用；每行或逗号分隔','Leave empty for any bound member; one chat ID per line or comma-separated')}">${allowed}</textarea></label><label>${lfT('Bot 默认语言','Bot default language')}<select class="select" name="defaultLanguage"><option value="" ${lang===''?'selected':''}>${lfT('自动（按渠道和消息）','Auto (channel & message)')}</option><option value="en" ${lang==='en'?'selected':''}>English</option><option value="zh" ${lang==='zh'?'selected':''}>中文</option></select></label>`;
}
function botSlackFieldsHTML(bot:BotRecord):string{
 const botVal=escapeHTML(bot._slackBotToken||'');
 const appVal=escapeHTML(bot._slackAppToken||'');
 const ph=bot.secretConfigured?lfT('已配置 · 留空保留，填写则替换','Configured. Leave blank to keep or replace'):'';
 const teamLocked=bot.tenantState==='locked',teamVal=escapeHTML(bot._tenantKey??bot.tenantExpected??'');
 return `<label>${lfT('Slack Bot Token（xoxb- 开头）','Slack Bot Token (xoxb-...)')}<input class="input" name="slackBotToken" type="password" value="${botVal}" maxlength="256" ${bot.id?'':'required'} autocomplete="new-password" placeholder="${escapeHTML(ph||'xoxb-…')}"></label><label>${lfT('Slack App-Level Token（xapp- 开头，Socket Mode）','Slack App-Level Token (xapp-..., Socket Mode)')}<input class="input" name="slackAppToken" type="password" value="${appVal}" maxlength="256" ${bot.id?'':'required'} autocomplete="new-password" placeholder="${escapeHTML(ph||'xapp-…')}"></label><label>${lfT('Slack Workspace Team ID（可选）','Slack Workspace Team ID (optional)')}<input class="input" name="tenantKey" maxlength="191" autocomplete="off" value="${teamVal}" placeholder="T01234567" ${teamLocked?'readonly':''}><small class="muted">${teamLocked?lfT('Workspace 已确认。','Workspace confirmed.'):lfT('可提前填写 Team ID，或在收到首条消息后第②步确认。','Pre-lock a Team ID now, or confirm the workspace in step 2 after the first message.')}</small></label>${botGlobalChatOptionsHTML(bot)}`;
}
function botDiscordFieldsHTML(bot:BotRecord):string{
 const locked=bot.tenantState==='locked',val=escapeHTML(bot._tenantKey??bot.tenantExpected??'');
 return `<label>${lfT('Discord Server (Guild) ID（可选）','Discord Server (Guild) ID (optional)')}<input class="input" name="tenantKey" maxlength="191" autocomplete="off" value="${val}" placeholder="123456789012345678" ${locked?'readonly':''}><small class="muted">${locked?lfT('服务器已确认。','Server confirmed.'):lfT('填写后可在私聊和频道中限制仅该服务器成员使用；留空则可在第②步确认。','Recommended so DMs verify server membership automatically; or confirm in step 2.')}</small></label>${botGlobalChatOptionsHTML(bot)}`;
}
function botCustomBridgeFieldsHTML(bot:BotRecord):string{
 const br=bot.bridge||{};
 const urlVal=escapeHTML(bot._bridgeOutboundUrl||'');
 const outSigVal=escapeHTML(bot._bridgeOutboundSecret||'');
 const inSigVal=escapeHTML(bot._bridgeInboundSecret||'');
 const hdrVal=escapeHTML(bot._bridgeHeadersText||'');
 const urlPh=br.outboundHost?lfT(`已配置（${br.outboundHost}）· 留空保留`,`Configured (${br.outboundHost}). Leave blank to keep.`):'https://bridge.example.com/loopforge';
 const outPh=br.outboundSecretConfigured?lfT('已配置 · 留空保留，填写则替换','Configured. Leave blank to keep or replace'):lfT('可选 · 用于签名 LoopForge 发往桥接服务的请求','Optional · HMAC-SHA256 secret for outbound calls');
 const inPh=br.inboundSecretConfigured?lfT('已配置 · 留空保留，填写则替换（至少 16 位）','Configured. Leave blank to keep or replace (min 16 chars)'):lfT('必填 · 至少 16 字符，用于验证入站 HMAC-SHA256 签名','Required · min 16 chars to sign inbound callbacks');
 const hdrHint=br.headerNames?.length?lfT(`已配置请求头：${br.headerNames.join(', ')}`,`Configured headers: ${br.headerNames.join(', ')}`):lfT('每行 Name: Value，例如 Authorization: Bearer ...','One Header: Value per line');
 const fullInbound=br.inboundPath?`${typeof window!=='undefined'&&window.location?.origin?window.location.origin:''}${br.inboundPath}`:'';
 return `<label>${lfT('Bridge 出站接收地址','Bridge outbound URL')}<input class="input" id="botBridgeOutboundUrl" name="bridgeOutboundUrl" type="url" value="${urlVal}" maxlength="512" ${bot.id?'':'required'} autocomplete="off" placeholder="${escapeHTML(urlPh)}"></label><label>${lfT('出站签名密钥（可选）','Outbound HMAC secret (optional)')}<input class="input" name="bridgeOutboundSecret" type="password" value="${outSigVal}" maxlength="512" autocomplete="new-password" placeholder="${escapeHTML(outPh)}"></label>${br.outboundSecretConfigured?`<label class="bot-check"><input name="bridgeClearOutboundSecret" type="checkbox" ${bot._bridgeClearOutboundSecret?'checked':''}>${lfT('清除已有出站签名密钥','Clear existing outbound secret')}</label>`:''}<label>${lfT('入站回调签名密钥（≥16 字符）','Inbound callback HMAC secret (>=16 chars)')}<div class="bot-bar"><input class="input" id="botBridgeInboundSecret" name="bridgeInboundSecret" type="text" value="${inSigVal}" maxlength="512" ${bot.id?'':'required'} autocomplete="off" placeholder="${escapeHTML(inPh)}"><button type="button" class="button ghost small" id="botGenerateBridgeSecret">${lfT('生成密钥','Generate')}</button></div></label><label>${lfT('自定义出站请求头（可选）','Custom outbound headers (optional)')}<textarea class="input" name="bridgeHeaders" rows="2" placeholder="${escapeHTML(hdrHint)}">${hdrVal}</textarea></label>${br.headerNames?.length?`<label class="bot-check"><input name="bridgeClearHeaders" type="checkbox" ${bot._bridgeClearHeaders?'checked':''}>${lfT('清除已有自定义请求头','Clear existing custom headers')}</label>`:''}${fullInbound?`<div class="bot-summary"><span class="muted">${lfT('入站回调端点','Inbound endpoint')}</span><span><code>${escapeHTML(fullInbound)}</code></span></div>`:''}${botGlobalChatOptionsHTML(bot)}`;
}
function botCredentialPaneHTML(bot:BotRecord,manage:boolean):string{
 const c=botChannelInfo(bot),plaintext=bot.credentialFormat==='plaintext',webhook=botWebhook(bot),ch=botChannel(bot);
 const appField=botNeedsAppId(bot)?`<label>${escapeHTML(c.app)}<input class="input" name="botId" required maxlength="191" value="${escapeHTML(bot.botId)}" autocomplete="off" placeholder="${escapeHTML(c.appHint)}" ${bot.id&&ch!=='wecom'?'readonly':''}></label>`:'';
 const secretField=ch==='webhook'?botGenericWebhookFieldsHTML(bot):ch==='slack'?botSlackFieldsHTML(bot):ch==='custom_bridge'?botCustomBridgeFieldsHTML(bot):`<label>${webhook&&ch==='wecom_webhook'?lfT('Webhook 地址','Webhook address'):escapeHTML(c.secret)}<input class="input" name="secret" type="password" value="${escapeHTML(bot._secret||'')}" maxlength="512" ${bot.id?'':'required'} autocomplete="new-password" placeholder="${escapeHTML(botSecretPlaceholder(bot,c))}">${plaintext?'<small class="bot-record-error">Secret 仍为旧格式存储，等待管理员执行加密迁移。</small>':''}</label>`;
 const extraFields=ch==='telegram'?botGlobalChatOptionsHTML(bot):ch==='discord'?botDiscordFieldsHTML(bot):botCorpFieldHTML(bot);
 const hint=webhook
  ?lfT('Webhook 渠道只能发送通知，不接收消息、不能对话；可在 LOOP 或定时任务的通知设置里配置提醒成员。','A webhook channel only sends notifications and cannot receive messages. Configure @mentions in each LOOP or scheduled job’s notification settings.')
  :ch==='telegram'
  ?lfT('支持私聊和群聊 @ Bot 对话、内联按钮审批和网页确认。保存时通过 getMe 校验令牌并自动读取 Bot 用户名。','Supports DMs and group @mentions, inline-button approvals, and web confirmations. Saving verifies the token via getMe.')
  :ch==='slack'
  ?lfT('通过 Socket Mode 出站连接 Slack，无需公网回调地址；支持 Block Kit 交互卡片与工作区锁定。','Connects outbound over Slack Socket Mode (no public callback URL required) with Block Kit interactive cards and workspace locking.')
  :ch==='discord'
  ?lfT('通过 Discord Gateway v10 出站长连接接收消息和按钮交互，支持 Embeds 与组件卡片。请在 Discord 后台开启 Message Content Intent。','Connects outbound via Discord Gateway v10 with Embeds and Button Components. Enable Message Content Intent in the Discord Developer Portal.')
  :ch==='custom_bridge'
  ?lfT('通过双向 HMAC-SHA256 签名 HTTP 协议连接任意外部 IM（WhatsApp、Matrix、Teams、Mattermost 或自研服务）。保存时会向出站地址发送一次 verify 验证请求。','Bridges any external chat platform (WhatsApp, Matrix, Teams, Mattermost) using bidirectional HMAC-signed HTTP. Saving sends an outbound verify ping.')
  :ch==='wecom'
  ?lfT('首次对话请按 Bot 提示关联平台账号；新单聊和群聊会自动建立上下文。发送 /new 或“开启新会话”开始新的对话。','On the first chat, follow the bot’s prompt to link your platform account. New direct and group chats get their own context. Send /new to start a new conversation.')
  :ch==='dingtalk'
  ?lfT('处理单聊和群聊中 @ Bot 的文字消息。保存时会校验凭据；首条消息的企业与 CorpId 一致时自动确认企业。','Handles text messages that @ the bot in direct and group chats. Saving checks the credentials; the organization is confirmed automatically when the first message matches the CorpId.')
  :lfT('处理单聊和群聊中 @ Bot 的文字消息。保存时会校验凭据；首次收到消息后，需在第②步确认所属企业。','Handles text messages that @ the bot in direct and group chats. Saving checks the credentials; after the first message arrives, confirm the organization in step 2.');
 return (bot.id?'':botCredentialPreparationHTML(bot))+`<form id="botForm" novalidate><fieldset ${!manage||botUI.busy?'disabled':''}><div class="bot-fields"><label>${lfT('名称','Name')}<input class="input" name="name" required maxlength="80" value="${escapeHTML(bot.name)}" placeholder="${lfT('例如：研发进展通知','e.g. Release Alerts')}"></label>${botChannelFieldHTML(bot)}${appField}${secretField}${extraFields}<div class="bot-model-field"><span>${lfT('执行器与模型','Executor & model')}</span>${botModelPickerHTML()}<small class="muted">${lfT('Bot 回答对话和生成完成汇报时使用；对话使用发送者绑定的平台账号凭据，LOOP 汇报使用本次执行者凭据。','Used for chat replies and completion reports. Chats use the credentials of the sender’s linked platform account; LOOP reports use the credentials of whoever ran it.')}</small></div>${webhook?'':botWriteFieldHTML(bot)}<label class="bot-check"><input name="enabled" type="checkbox" role="switch" ${bot.enabled?'checked':''}>${lfT('启用此 Bot','Enable this bot')}</label>${webhook?'':`<label class="bot-check"><input name="interactionEnabled" type="checkbox" role="switch" ${bot.interactionEnabled?'checked':''}>${lfT('启用对话','Enable chat')}</label>`}</div><p class="muted bot-hint">${hint}</p><div class="bot-save-row"><button type="submit" class="button primary">${botBusyLabel('save','',lfT('保存并下一步','Save and continue'),lfT('保存中…','Saving…'))}</button></div></fieldset></form>`;
}
function botCredentialPreparationHTML(bot:BotRecord):string{
 const instructions:Record<BotChannelId,string>={
  telegram:lfT('在 Telegram 向 @BotFather 发送 /newbot 创建机器人并复制 Bot Token。群聊使用时请关闭 Privacy Mode 或在群里 @ Bot。','Message @BotFather on Telegram to create a bot and copy its Bot Token. For group chats, @mention the bot or adjust /setprivacy.'),
  slack:lfT('在 Slack App 设置中启用 Socket Mode 与 Interactivity，复制 xoxb Bot Token 与 xapp App-Level Token，并订阅 app_mention / message.im / message.channels。','Enable Socket Mode and Interactivity in your Slack App settings, then copy the Bot Token (xoxb-) and App-Level Token (xapp-).'),
  discord:lfT('在 Discord Developer Portal 创建 Bot 并开启 Message Content Intent，将 Bot 邀请到服务器后复制 Bot Token。','Create a bot in the Discord Developer Portal, enable Message Content Intent, invite it to your server, and copy the Bot Token.'),
  custom_bridge:lfT('准备桥接服务的出站接收 HTTPS URL 与 ≥16 位入站 HMAC 密钥，并在桥接服务中把事件签名 POST 到保存后显示的入站端点。','Prepare your bridge service outbound URL and a >=16-char inbound HMAC secret, then forward platform events to the generated inbound endpoint.'),
  slack_webhook:lfT('在 Slack App 设置中启用 Incoming Webhooks，选择目标频道并复制 Webhook URL。','In your Slack App settings, enable Incoming Webhooks for the target channel and copy the webhook URL.'),
  discord_webhook:lfT('在 Discord 频道设置 → 整合 → Webhooks 中创建 Webhook 并复制链接。','In Discord Channel Settings → Integrations → Webhooks, create a webhook and copy its URL.'),
  webhook:lfT('填写任意 HTTPS 接收地址（自建内网服务需管理员配置 AGENTFLOW_WEBHOOK_ALLOWED_HOSTS），可选配置 HMAC-SHA256 签名密钥、自定义请求头与 JSON 模板。','Enter any HTTPS endpoint (self-hosted internal URLs require AGENTFLOW_WEBHOOK_ALLOWED_HOSTS), plus optional HMAC-SHA256 secret, custom headers, and JSON template.'),
  wecom:lfT('在企业微信管理后台创建智能机器人，选择 API 模式并启用长连接，然后复制 Bot ID 和 Secret。','In WeCom administration, create an intelligent bot, enable the API long connection, and copy its Bot ID and Secret.'),
  wecom_webhook:lfT('在企业微信群聊中添加群机器人（消息推送），复制它的 Webhook 地址。智能机器人不能在主动通知里 @ 人，需要 @ 时用群机器人。','In a WeCom group chat, add a group bot (message push) and copy its webhook address. Intelligent bots can’t @ members in notifications, so use a group bot when you need that.'),
  feishu:lfT('在飞书开放平台创建企业自建应用，添加机器人能力，从「凭证与基础信息」复制 App ID 和 App Secret。','In Feishu Open Platform, create a self-built enterprise app, add the bot capability, and copy its App ID and App Secret from Credentials & Basic Info.'),
  dingtalk:lfT('在钉钉开放平台创建企业内部应用，启用机器人的 Stream 模式，准备 Client ID、Client Secret 和企业 CorpId。','In DingTalk Open Platform, create an internal enterprise app, enable the bot’s Stream mode, and prepare the Client ID, Client Secret, and CorpId.'),
 };
 const guideURL=botChannelInfo(bot).group==='global'?'https://github.com/Tencent/LoopForge/blob/main/docs/im-channels-global.md':'https://github.com/Tencent/LoopForge/blob/main/docs/im-channels.md';
 return `<p class="muted bot-hint">${instructions[botChannel(bot)]} <a href="${guideURL}" target="_blank" rel="noopener noreferrer">${lfT('查看接入手册','Setup guide')}</a></p>`;
}
// DingTalk: the administrator enters the expected CorpId; it can be
// corrected until the first matching message locks it.
function botCorpFieldHTML(bot:BotRecord):string{
 if(botChannel(bot)!=='dingtalk')return '';
 const locked=bot.tenantState==='locked',value=bot._tenantKey??bot.tenantExpected??'';
 return `<label>${lfT('企业 CorpId','Organization CorpId')}<input class="input" name="tenantKey" ${bot.id?'':'required'} maxlength="191" autocomplete="off" value="${escapeHTML(value)}" placeholder="${lfT('钉钉管理后台“企业信息”中的 CorpId（ding 开头）','The CorpId under “Organization info” in the DingTalk admin console (starts with ding)')}" ${locked?'readonly':''}><small class="muted">${locked?lfT('企业已确认，更换企业请新建配置。','Organization confirmed. To change it, create a new configuration.'):lfT('首条单聊消息的企业与此一致时自动确认；不一致时停止处理并提示冲突。','Confirmed automatically when the first direct message comes from this organization; otherwise processing stops and a conflict is shown.')}</small></label><label>${lfT('互动卡片模板 ID（可选）','Interactive card template ID (optional)')}<input class="input" name="cardTemplateId" maxlength="128" autocomplete="off" value="${escapeHTML(bot._cardTemplateId??bot.cardTemplateId??'')}" placeholder="${lfT('开发者后台 → 卡片平台中已发布的模板 ID','A template ID published under Developer console → Card platform')}"><small class="muted">${lfT('填写后，待处理和失败的通知以带按钮的卡片发送，可直接通过、重试或退回；留空则发送文字通知。模板变量见使用手册。','When set, pending and failed notifications are sent as cards with buttons to approve, retry or send back. Leave it empty for text notifications. See the guide for template variables.')}</small></label>`;
}
// Enterprise confirmation: the candidate comes from the first trusted event
// of the authenticated connection; the platform query is shown alongside.
function botTenantPaneHTML(bot:BotRecord,manage:boolean):string{
 if(botChannel(bot)==='dingtalk')return botDingTalkTenantPaneHTML(bot,manage);
 const info=botUI.tenant?.botId===bot.id?botUI.tenant:null,candidate=bot.tenantCandidate,tenantState=bot.tenantState||'awaiting_confirmation';
 const queried=info?.queried?`${escapeHTML(info.queried.tenantName||lfT('未返回名称','No name returned'))} · ${escapeHTML(info.queried.tenantKey||lfT('未返回企业标识','No organization ID returned'))}`:info?.queryError?`<span class="bot-record-error">${escapeHTML(info.queryError)}</span>`:'<span class="muted">读取中…</span>';
 const match=candidate&&info?.queried?.tenantKey?(candidate.tenantKey===info.queried.tenantKey?'<span class="bot-chip">与平台查询一致</span>':'<span class="bot-record-error">与平台查询不一致，请核实</span>'):'';
 let body:string;
 if(tenantState==='locked')body=`<p>${lfT('已确认企业：','Confirmed organization: ')}<b data-i18n-skip>${escapeHTML(bot.tenantName||'')}</b> <code>${escapeHTML(bot.tenantKey||'')}</code></p><p class="muted bot-hint">${lfT('只接收该企业的消息。更换应用或企业请新建配置。','Only messages from this organization are accepted. To change the app or organization, create a new configuration.')}</p><div class="bot-save-row"><button type="button" class="button primary" data-bot-step="3" ${botUI.busy?'disabled':''}>${lfT('下一步：通知接收人','Next: notification recipient')}</button></div>`;
 else if(tenantState==='conflict')body=`<p class="bot-record-error">${lfT(`收到了两个不同企业的消息：<code>${escapeHTML(candidate?.tenantKey||'')}</code> 与 <code>${escapeHTML(candidate?.conflict||'')}</code>。请核实应用发布范围后重新发现。`,`Messages arrived from two different organizations: <code>${escapeHTML(candidate?.tenantKey||'')}</code> and <code>${escapeHTML(candidate?.conflict||'')}</code>. Check the app’s release scope, then rediscover.`)}</p><div class="bot-save-row"><button type="button" class="button ghost" id="botTenantRediscover" ${manage&&!botUI.busy?'':'disabled'}>${botBusyLabel('tenant','refresh','重新发现','处理中…')}</button></div>`;
 else if(!candidate)body=`<p>${lfT(`等待第一条消息。请让测试成员在${escapeHTML(botChannelLabel(bot.channel))}中给机器人发送一条单聊消息，收到后这里会显示候选范围。`,`Waiting for the first message. Have a test member direct-message this bot in ${escapeHTML(botChannelLabel(bot.channel))}; the candidate workspace/server will appear here.`)}</p><p class="muted bot-hint">${lfT('确认前机器人只回复“正在完成确认”的提示，不会处理业务。','Before confirmation, the bot only sends a pending-confirmation notice and will not run requests.')}</p>`;
 else body=`<p>${lfT('候选企业标识：','Candidate organization ID: ')}<code>${escapeHTML(candidate.tenantKey)}</code> ${match}</p><p class="muted bot-hint">${lfT(`来自 ${escapeHTML(new Date(candidate.receivedAt).toLocaleString())} 收到的消息。确认后只接收该企业的消息。`,`From a message received at ${escapeHTML(new Date(candidate.receivedAt).toLocaleString())}. Once confirmed, only messages from this organization are accepted.`)}</p><div class="bot-save-row"><button type="button" class="button primary" id="botTenantConfirm" ${manage&&!botUI.busy?'':'disabled'}>${botBusyLabel('tenant','check',lfT('确认企业','Confirm organization'),'确认中…')}</button><button type="button" class="button ghost" id="botTenantRediscover" ${manage&&!botUI.busy?'':'disabled'}>重新发现</button></div>`;
 return `<div class="bot-summary"><span class="muted">状态</span><span>${botTenantBadge(tenantState)}</span><span class="muted">${lfT('平台查询','Platform lookup')}</span><span>${queried}</span></div>${body}<div class="bot-save-row"><button type="button" class="hui-icon-btn" id="botTenantRefresh" title="刷新" aria-label="${lfT('刷新企业信息','Refresh organization info')}">${botIcon('refresh')}</button><button type="button" class="button ghost" data-bot-back ${botUI.busy?'disabled':''}>${lfT('返回列表','Back to list')}</button></div>`;
}
function botDingTalkTenantPaneHTML(bot:BotRecord,manage:boolean):string{
 const tenantState=bot.tenantState||'awaiting_confirmation',candidate=bot.tenantCandidate;
 let body:string;
 if(tenantState==='locked')body=`<p>${lfT(`已确认企业 <code>${escapeHTML(bot.tenantKey||'')}</code>，只接收该企业的消息。`,`Confirmed organization <code>${escapeHTML(bot.tenantKey||'')}</code>. Only messages from it are accepted.`)}</p><p class="muted bot-hint">${lfT('更换应用或企业请新建配置。','To change the app or organization, create a new configuration.')}</p><div class="bot-save-row"><button type="button" class="button primary" data-bot-step="3" ${botUI.busy?'disabled':''}>${lfT('下一步：通知接收人','Next: notification recipient')}</button></div>`;
 else if(tenantState==='conflict')body=`<p class="bot-record-error">${lfT(`收到的消息来自企业 <code>${escapeHTML(candidate?.conflict||'')}</code>，与填写的 CorpId <code>${escapeHTML(bot.tenantExpected||'')}</code> 不一致，已停止处理。`,`A message came from organization <code>${escapeHTML(candidate?.conflict||'')}</code>, which doesn’t match the entered CorpId <code>${escapeHTML(bot.tenantExpected||'')}</code>. Processing stopped.`)}</p><p class="muted bot-hint">${lfT('核实后在第①步改正 CorpId 并保存，或点“重新发现”重新检查下一条消息。','Check it, then correct the CorpId in step 1 and save, or click “Rediscover” to check the next message.')}</p><div class="bot-save-row"><button type="button" class="button ghost" id="botTenantRediscover" ${manage&&!botUI.busy?'':'disabled'}>${botBusyLabel('tenant','refresh','重新发现','处理中…')}</button></div>`;
 else body=`<p>${lfT(`等待第一条消息。请让测试成员在钉钉中给机器人发一条单聊消息；企业与 <code>${escapeHTML(bot.tenantExpected||'')}</code> 一致时自动确认，这条消息也会正常处理。`,`Waiting for the first message. Have a test member send the bot a direct message in DingTalk. If it comes from <code>${escapeHTML(bot.tenantExpected||'')}</code>, the organization is confirmed automatically and the message is handled normally.`)}</p>`;
 return `<div class="bot-summary"><span class="muted">状态</span><span>${botTenantBadge(tenantState)}</span><span class="muted">${lfT('填写的 CorpId','Entered CorpId')}</span><span><code>${escapeHTML(bot.tenantExpected||'')}</code></span></div>${body}<div class="bot-save-row"><button type="button" class="hui-icon-btn" id="botTenantRefresh" title="刷新" aria-label="${lfT('刷新企业信息','Refresh organization info')}">${botIcon('refresh')}</button><button type="button" class="button ghost" data-bot-back ${botUI.busy?'disabled':''}>${lfT('返回列表','Back to list')}</button></div>`;
}
function botTargetPaneHTML(bot:BotRecord,manage:boolean):string{
 const changed=!!bot._targetChanged;
 return `<fieldset ${!manage||botUI.busy?'disabled':''}><div class="bot-bar"><b>接收会话</b><button type="button" class="button ghost small" id="botRefreshSessions" ${bot.id?'':'disabled'}>${botBusyLabel('sessions','refresh','刷新可发送列表','刷新中…')}</button></div><p class="muted bot-hint">只展示机器人当前可通知的最近会话。找不到目标时，请先在企业微信与 Bot 互动，再刷新。</p><div class="bot-current">${bot.target?`当前目标：<span class="bot-chip">${botTypeLabel(bot.target.type)}</span> ${escapeHTML(bot.target.name)}<button type="button" class="button ghost small" id="botClearTarget">清除目标</button>`:'尚未绑定接收会话'}</div><input class="input" id="botSessionSearch" type="search" placeholder="搜索已获取的联系人或群名" value="${escapeHTML(botUI.query)}"><div id="botSessionList" class="bot-sessions">${botSessionHTML()}</div><div class="bot-save-row"><button type="button" class="button primary" id="botSaveTarget" ${changed||bot.target?'':'disabled'}>${changed?botBusyLabel('target','','保存接收会话','保存中…'):'下一步'}</button></div></fieldset>`;
}
// Feishu/DingTalk notifications go to a member who bound a platform account
// in a private chat with this Bot; saving sends a trial message first.
function botPushTargetPaneHTML(bot:BotRecord,manage:boolean):string{
 const ch=botChannel(bot),changed=!!bot._targetChanged,verified=!!bot.target?.verifiedAt&&!changed,name=botChannelInfo(bot).name,supportsGroups=botChannelInfo(bot).supportsGroups&&ch!=='wecom';
 const current=bot.target?`${lfT('当前接收目标：','Current recipient: ')}<span data-i18n-skip>${escapeHTML(bot.target.name)}</span> ${verified?`<span class="bot-chip">${lfT('试发成功','Trial sent')}</span>`:`<span class="bot-record-error">${lfT('未验证或已解绑，请重新试发','Not verified or unlinked. Send a trial again.')}</span>`}<button type="button" class="button ghost small" id="botClearTarget">清除</button>`:lfT('尚未选择通知接收人','No notification target selected');
 const result=botUI.testResult?`<div class="bot-result-fold"><div class="bot-result" role="status">${botIcon('check-draw')}<span>${lfT(`试发消息已发送到 ${escapeHTML(botUI.testResult)}，可在「记录 → 发送记录」查看。`,`Trial message sent to ${escapeHTML(botUI.testResult)}. Check Records → Deliveries.`)}</span></div></div>`:'';
 const groupPlaceholder=ch==='slack'?'C012AB3CD':ch==='discord'?'123456789012345678':ch==='custom_bridge'?'!room:matrix.org':'-1001234567890';
 const manualGroup=supportsGroups?`<div class="bot-manual-group"><label>${lfT(`或手动填写 ${escapeHTML(botChannelLabel(bot.channel))} 群组/频道 ID`,`Or enter a ${escapeHTML(botChannelLabel(bot.channel))} group/channel ID manually`)}<input class="input" id="botManualGroupId" placeholder="${groupPlaceholder}" autocomplete="off"></label><label>${lfT('群组显示名称（可选）','Channel/group label (optional)')}<input class="input" id="botManualGroupName" placeholder="${lfT('例如：发布通知群','e.g. Release Alerts')}" autocomplete="off"></label><div class="bot-save-row"><button type="button" class="button ghost" id="botVerifyManualGroup">${botBusyLabel('target','send',lfT('试发并保存频道/群组','Test & Save Channel/Group'),lfT('试发中…','Testing…'))}</button></div></div>`:'';
 return `<fieldset ${!manage||botUI.busy?'disabled':''}><div class="bot-bar"><b>${supportsGroups?lfT('通知接收目标','Notification target'):'通知接收人'}</b><button type="button" class="button ghost small" id="botRefreshSessions" ${bot.id?'':'disabled'}>${botBusyLabel('sessions','refresh',supportsGroups?lfT('刷新列表','Refresh list'):'刷新成员列表','刷新中…')}</button></div><p class="muted bot-hint">${supportsGroups?lfT('可选择已绑定账号的成员单聊、已发现的频道/群组，或在下方手动填写群组/频道 ID。保存前会先发送一条试发消息确认送达。','Pick a linked user DM, a discovered group/channel, or enter a channel/group ID below. A trial message is sent before saving.'):lfT(`只列出在${escapeHTML(name)}中与本 Bot 单聊并完成账号绑定的成员。保存时先向该成员发送一条试发消息，平台确认送达后才会保存；LOOP 的完成、失败和待处理通知会以单聊发送给他。关闭“启用对话”后通知仍可发送。`,`Only members who have a direct chat with this bot in ${escapeHTML(botChannelLabel(bot.channel))} and have linked their account are listed. Saving first sends them a trial message and saves once the platform confirms delivery. LOOP completion, failure and pending notifications go to them as direct messages. Notifications still send when chat is turned off.`)}</p><div class="bot-current">${current}</div><input class="input" id="botSessionSearch" type="search" placeholder="${supportsGroups?lfT('搜索成员或频道','Search members or channels'):'搜索成员'}" value="${escapeHTML(botUI.query)}"><div id="botSessionList" class="bot-sessions">${botSessionHTML()}</div>${manualGroup}${result}<div class="bot-save-row"><button type="button" class="button primary" id="botSaveTarget" ${changed?'':'disabled'}>${bot.target?botBusyLabel('target','send','试发并保存','试发中…'):botBusyLabel('target','','保存','保存中…')}</button><button type="button" class="button ghost" id="botSendTest" ${verified&&bot.enabled&&!botUI.busy?'':'disabled'}>${botBusyLabel('test','send','重新试发','发送中…')}</button><button type="button" class="button ghost" data-bot-back ${botUI.busy?'disabled':''}>${lfT('返回列表','Back to list')}</button></div></fieldset>`;
}
function botTestPaneHTML(bot:BotRecord,manage:boolean):string{
 const ready=!!(bot.enabled&&bot.target);
 const result=botUI.testResult?`<div class="bot-result-fold"><div class="bot-result" role="status">${botIcon('check-draw')}<span>${lfT(`测试通知已发送到 ${escapeHTML(botUI.testResult)}，可在「记录 → 发送记录」查看。`,`Test notification sent to ${escapeHTML(botUI.testResult)}. Check Records → Deliveries.`)}</span></div></div>`:'';
 return `<div class="bot-summary"><span class="muted">Bot</span><b>${escapeHTML(bot.name)}</b><span class="muted">接收会话</span><span>${bot.target?`${botTypeLabel(bot.target.type)} · ${escapeHTML(bot.target.name)}`:'尚未绑定接收会话'}</span><span class="muted">状态</span><span>${botEnabledBadge(bot.enabled)}</span></div>${bot.enabled?'':'<p class="muted bot-hint">Bot 未启用，请回到第①步启用并保存后再发送测试。</p>'}${result}<div class="bot-save-row"><button type="button" class="button primary" id="botSendTest" ${manage&&ready&&!botUI.busy?'':'disabled'}>${botBusyLabel('test','send','发送测试通知','发送中…')}</button><button type="button" class="button ghost" data-bot-back ${botUI.busy?'disabled':''}>完成，返回列表</button></div>`;
}
function botSessionHTML():string{
 const chats=filteredBotSessions(botUI.sessions,botUI.query);
 if(!botUI.sessions.length)return botChannel(botUI.selected)==='wecom'?'<p class="muted bot-empty">点击刷新获取可发送会话；列表为空时，先与 Bot 互动。</p>':'<p class="muted bot-empty">点击刷新获取成员；列表为空时，请成员先在单聊中向 Bot 发送“绑定账号”完成绑定。</p>';
 if(!chats.length)return '<p class="muted bot-empty">没有匹配的会话，尝试其他名称。</p>';
 return '<span class="bot-session-hl" aria-hidden="true"></span>'+chats.map(chat=>`<label class="bot-session"><input type="radio" name="targetId" value="${escapeHTML(chat.id)}" ${botUI.selected?.target?.id===chat.id?'checked':''}><span><b>${escapeHTML(chat.name||'未命名会话')}</b><small>${escapeHTML(chat.lastMessageTime||'')}</small></span><span class="bot-chip">${chat.verifiedAt?'已试发 · ':''}${botTypeLabel(chat.type)}</span></label>`).join('');
}
function botRecordTabsHTML(active:string):string{const item=(id:string,label:string)=>{const on=id==='interactions'?active==='interactions':active!=='interactions';return `<button type="button" role="tab" aria-selected="${on}" class="${on?'active':''}" data-bot-records="${id}">${label}</button>`};return `<div class="bot-record-tabs" role="tablist" aria-label="记录类型">${item('deliveries','发送记录')}${item('interactions','对话记录')}</div>`}
function botRecordsHTML():string{
 const deliveries=botUI.recordsTab!=='interactions';
 return `<div class="bot-subbar">${botRecordTabsHTML(botUI.recordsTab)}${deliveries?'<span class="bot-subbar-hint">保留最近 100 条</span>':''}</div><div class="bot-record-pane">${deliveries?botDeliveryHTML():botInteractionPanelHTML()}</div>`;
}
function botDeliveryExtraHTML(item:BotDeliveryRecord):string{
 const followUp=item.eventType==='waiting_reminder'&&item.status==='pending'&&!item.attempts&&item.nextAttemptAt;
 const due=followUp&&item.nextAttemptAt?escapeHTML(new Date(item.nextAttemptAt).toLocaleString()):'';
 return `${due?`<small class="bot-source-label" data-i18n-data>${lfT(`预计 ${due} 发送`,`Scheduled for ${due}`)}</small>`:''}${item.reportModel?`<small class="bot-source-label">${escapeHTML(item.reportModel)}</small>`:''}${item.reportError?`<small class="bot-record-error">${escapeHTML(item.reportError)}</small>`:''}${item.lastError?`<small class="bot-record-error">${escapeHTML(item.lastError)}</small>`:''}`;
}
// send_unknown: the administrator checks the chat, then confirms receipt or
// sends again (a new generation and key).
function botDeliveryActionHTML(item:BotDeliveryRecord):string{const bot=botUI.items.find(b=>b.id===item.botId);if(!bot||!canManageBot(bot)||item.contentSource==='invalid'||item.contentSource==='purged')return '';const id=escapeHTML(item.id);if(item.status==='send_unknown')return `<button type="button" class="button small hui-btn-soft" data-delivery-confirm="${id}">${botIcon('check')}${lfT('确认已收到','Confirm received')}</button><button type="button" class="button small hui-btn-soft" data-delivery-retry="${id}">${botIcon('refresh')}${lfT('再次发送','Resend')}</button>`;return ['failed','awaiting_authorization','target_unavailable'].includes(item.status)?`<button type="button" class="button small hui-btn-soft" data-delivery-retry="${id}">${botIcon('refresh')}${lfT('重试','Retry')}</button>`:''}
function botDeliveryHTML():string{
 if(!botUI.deliveries.length)return '<p class="bot-empty">暂无发送记录。Agent 节点触发通知后，会在这里展示发送状态。</p>';
 return `<div class="bot-table-wrap"><table class="bot-table bot-record-table"><thead><tr><th>时间</th><th class="bot-col-sub">Bot</th><th class="bot-col-sub">接收会话</th><th>来源 / 触发条件</th><th>状态</th><th></th></tr></thead><tbody>${botUI.deliveries.map(item=>{const bot=botUI.items.find(b=>b.id===item.botId);return `<tr data-delivery-row="${escapeHTML(item.id)}"><td class="bot-nowrap bot-time">${escapeHTML(new Date(item.createdAt).toLocaleString())}</td><td class="bot-col-sub">${escapeHTML(bot?.name||'已删除的 Bot')}</td><td class="bot-col-sub">${escapeHTML(item.targetName)}</td><td>${escapeHTML(item.sourceName||'')}<small class="bot-source-label">${escapeHTML(({schedule_job:'定时任务',assistant_task:'AI 助手任务',run:'流程'})[item.sourceType]||'流程')} · ${escapeHTML(({succeeded:'完成',failed:'失败',waiting:'人工处理',waiting_reminder:lfT('待确认超时提醒','Overdue approval reminder'),test:'测试通知'})[item.eventType]||item.eventType)}</small>${item.contentSource&&item.contentSource!=='template'?`<small class="bot-source-label">${escapeHTML(({ai:'AI 内容',simulated_ai:'模拟 AI 内容',result_fallback:'执行结果回退',context_fallback:'状态摘要回退',invalid:'内容格式异常',fallback:'标准消息回退',purged:'正文已按保留期清理'})[item.contentSource]||item.contentSource)}</small>`:''}</td><td data-delivery-status>${botStatusBadge(item.status)}<span data-delivery-extra>${botDeliveryExtraHTML(item)}</span></td><td class="bot-nowrap" data-delivery-action>${botDeliveryActionHTML(item)}</td></tr>`}).join('')}</tbody></table></div>`;
}
function botInteractionBots():BotRecord[]{return botUI.items.filter(bot=>canManageBot(bot))}
function botInteractionPanelHTML():string{
 const bots=botInteractionBots();
 if(!bots.length)return '<p class="bot-empty">暂无可查看对话的 Bot。仅创建者或项目管理员可查看对话记录。</p>';
 const bot=bots.find(b=>b.id===botUI.interactionBotId)||bots[0],data=botUI.interaction,connection=data?.connection?.state||'offline';
 const messages=(data?.messages||[]).filter(m=>m.action!=='notification').slice(0,12);
 const count=data?`<span class="bot-subbar-hint">${lfT(`最近对话 · ${data.conversations?.length||0} 个聊天`,`Recent chats · ${data.conversations?.length||0}`)}</span>`:'';
 const body=botUI.interactionError?`<p class="bot-record-error">${escapeHTML(botUI.interactionError)}</p>`:!data&&botUI.interactionLoading?botSkeletonHTML(2):messages.map(m=>`<div class="bot-entry"><div class="bot-entry-meta"><small>${escapeHTML(new Date(m.createdAt).toLocaleString())} · ${escapeHTML(m.senderId||'')}</small>${botMessageBadge(m.status)}</div><p>${m.bodyPurgedAt?'<span class="muted">正文已按保留期清理</span>':escapeHTML(m.content||m.action||'')}</p>${m.terminalReason&&BOT_TERMINAL_REASON[m.terminalReason]?`<small class="bot-source-label">${escapeHTML(BOT_TERMINAL_REASON[m.terminalReason])}${m.receiptSource==='manual'?' · 人工确认':''}</small>`:m.receiptSource==='manual'?'<small class="bot-source-label">人工确认已收到</small>':''}${m.lastError?`<small class="bot-record-error">${escapeHTML(m.lastError)}</small>`:''}${m.reply?`<p class="bot-entry-reply">${escapeHTML(m.reply.slice(0,240))}</p>`:''}${botInteractionActionsHTML(m,bot)}</div>`).join('')||'<p class="bot-empty">还没有对话记录</p>';
 return `<div class="bot-conv"><div class="bot-conv-bar"><span class="bot-interaction-pick"><label><span class="bot-sr">Bot</span><select class="select" id="botInteractionBot" aria-label="选择 Bot">${bots.map(b=>`<option value="${escapeHTML(b.id)}" ${b.id===bot.id?'selected':''} data-i18n-skip>${escapeHTML(b.name)}</option>`).join('')}</select></label>${botConnectionBadge(connection)}</span><span class="bot-head-spacer"></span>${count}<button type="button" class="hui-icon-btn" id="botRefreshInteractions" title="刷新对话记录" aria-label="刷新对话记录" ${botUI.interactionLoading?'disabled':''}>${botUI.interactionLoading?'<span class="bot-icon bot-spin" data-bot-icon="spinner" aria-hidden="true"></span>':botIcon('refresh')}</button></div>${data?.connection?.lastError?`<p class="bot-record-error">${escapeHTML(data.connection.lastError)}</p>`:''}${body}</div>`;
}
// Manual handling of a reply whose delivery is unknown or failed. The
// action key makes a repeated click return the same result.
function botInteractionActionsHTML(m:BotInteractionMessage,bot:BotRecord):string{
 if(!canManageBot(bot))return '';
 const id=escapeHTML(m.id),buttons:string[]=[];
 // Text removed by the retention cleanup cannot be sent again.
 if(m.bodyPurgedAt)return '';
 if(m.status==='reply_unknown')buttons.push(`<button type="button" class="button small hui-btn-soft" data-interaction-confirm="${id}">${botIcon('check')}${lfT('确认已收到','Confirm received')}</button>`);
 if((m.status==='reply_unknown'||m.status==='reply_failed')&&m.terminalReason!=='route_expired'&&!String(m.terminalReason||'').startsWith('bot_deleted'))buttons.push(`<button type="button" class="button small hui-btn-soft" data-interaction-resend="${id}">${botIcon('refresh')}${lfT('再次发送','Resend')}</button>`);
 // An expired DingTalk reply can go out as a proactive private message to
 // its original sender once that member passed a trial send.
 if(botChannel(bot)==='dingtalk'&&m.status==='reply_failed'&&m.terminalReason==='route_expired')buttons.push(m.pushResendAvailable?`<button type="button" class="button small hui-btn-soft" data-interaction-push-resend="${id}">${botIcon('send')}${lfT('改用主动单聊发送','Send via direct message')}</button>`:`<button type="button" class="button small hui-btn-soft" data-interaction-push-verify="${escapeHTML(m.senderId||'')}">${botIcon('send')}${lfT('试发给原发送者','Send trial to sender')}</button>`);
 return buttons.length?`<div class="bot-entry-actions">${buttons.join('')}</div>`:'';
}
async function botInteractionAction(id:string,kind:string,button:HTMLButtonElement):Promise<void>{
 if(kind==='resend'&&!await afConfirm({message:'再次发送会把已保存的回复重新发给对方，对方可能收到重复消息。确定继续？',confirmText:'再次发送'}))return;
 if(kind==='push-resend'&&!await afConfirm({message:'会话回复授权已过期。改用主动单聊，会把已保存的回复以 Bot 单聊消息发给原发送者。确定继续？',confirmText:'改用主动单聊发送'}))return;
 button.disabled=true;
 try{
  await api(`/api/bot-interactions/${encodeURIComponent(id)}/${kind}`,{method:'POST',body:JSON.stringify({actionKey:botNewKey(),reason:kind==='resend'?'记录页再次发送':kind==='push-resend'?'会话回复已过期，记录页改用主动单聊':''})});
  toast(kind==='confirm'?'已标记为已收到':'已重新加入发送队列','ok');loadBotInteractions();
 }catch(e){toast((e as Error).message,'err');button.disabled=false}
}
async function botVerifySender(sender:string,button:HTMLButtonElement):Promise<void>{
 const bot=botInteractionBots().find(b=>b.id===botUI.interactionBotId)||botInteractionBots()[0];if(!bot?.id)return;
 button.disabled=true;
 try{await api(`/api/notification-bots/${encodeURIComponent(bot.id)}/targets/verify`,{method:'POST',body:JSON.stringify({targetId:sender})});toast('试发成功，现在可以改用主动单聊发送','ok');loadBotInteractions()}
 catch(e){toast((e as Error).message,'err');button.disabled=false}
}
function botSkeletonHTML(rows=3):string{return `<div class="bot-skeleton-rows" aria-hidden="true">${'<div class="bot-skeleton"></div>'.repeat(rows)}</div>`}
function botLoadingShell():string{return `<section class="bot-panel" data-bot-panel="${botUI.tab}">${botPanelHeadHTML()}<div class="bot-panel-body is-loading" role="status" aria-label="正在读取机器人">${botSkeletonHTML()}</div></section>`}

// One-shot motion: state transitions register an intent, the next render consumes it.
// Ordinary re-renders (typing, busy toggles, background refreshes) carry no intent and never replay entrances.
function botMotion(kind:'tab'|'rows'|'flash'|'records'|'entries'|'sessions'|'step'|'check'|'result'|'pick',payload:boolean|number|string|{dir:number;from:number}=true):void{
 const motion=botUI.motion||(botUI.motion={});
 if(kind==='tab')motion.tab=typeof payload==='number'?payload:0;
 else if(kind==='rows')motion.rows=Boolean(payload);
 else if(kind==='flash')motion.flash=String(payload);
 else if(kind==='records')motion.records=Boolean(payload);
 else if(kind==='entries')motion.entries=Boolean(payload);
 else if(kind==='sessions')motion.sessions=Boolean(payload);
 else if(kind==='step'&&typeof payload==='object')motion.step=payload;
 else if(kind==='check')motion.check=typeof payload==='number'?payload:undefined;
 else if(kind==='result')motion.result=Boolean(payload);
 else if(kind==='pick')motion.pick=Boolean(payload);
}
function botReducedMotion():boolean{return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches}
function botToken(name:string,fallback:string):string{const host=document.querySelector('#botsContent');return (host&&getComputedStyle(host).getPropertyValue(name).trim())||fallback}
function botEase(name:string):string{return botToken('--bot-'+name,'ease')}
function botDuration(name:string):number{return parseFloat(botToken('--bot-t-'+name,'280ms'))||280}
function botTrack(animation:Animation):Animation{botUI.animations.push(animation);animation.finished?.then(()=>{botUI.animations=botUI.animations.filter(a=>a!==animation)},()=>{});return animation}
function botCancelMotion():void{botUI.animations.splice(0).forEach(a=>{try{a.cancel()}catch{}})}
function botPlayIcon(svg:SVGElement|HTMLElement|null):void{if(!svg)return;svg.dataset.iconMotion='idle';requestAnimationFrame(()=>{if(!svg.isConnected)return;svg.dataset.iconMotion='once';setTimeout(()=>{if(svg.dataset.iconMotion==='once')svg.dataset.iconMotion='idle'},1500)})}
function renderBotIcons(host:Element):void{const icons=window.AgentFlowHarnessIcons;if(icons?.render)host.querySelectorAll<HTMLElement>('[data-bot-icon]').forEach(el=>icons.render?.(el,el.dataset.botIcon))}
function botPlaceSessionHighlight(host:Element):void{
 const list=host.querySelector<HTMLElement>('#botSessionList'),hl=list?.querySelector<HTMLElement>('.bot-session-hl');if(!hl||!list)return;
 const label=list.querySelector<HTMLElement>('input[name="targetId"]:checked')?.closest<HTMLElement>('.bot-session');
 if(!label){hl.style.opacity='0';delete hl.dataset.y;return}
 hl.style.opacity='1';hl.style.height=label.offsetHeight+'px';hl.style.transform=`translateY(${label.offsetTop}px)`;hl.dataset.y=String(label.offsetTop);
}
function botFoldOpen(el:HTMLElement|null):void{
 if(!el?.animate)return;const height=el.offsetHeight;el.classList.add('is-folding');
 const animation=botTrack(el.animate([{height:'0px',opacity:0},{height:height+'px',opacity:1}],{duration:botDuration('fold'),easing:botEase('fold')}));
 const done=()=>el.classList.remove('is-folding');animation.onfinish=done;animation.oncancel=done;
}
function botAnimateStep(host:Element,{dir,from}:{dir:number;from:number},oldHeight:number):void{
 const span=Math.max(1,botSteps(botUI.selected).length-1);
 host.querySelector('.bot-step-pane')?.classList.add(dir>0?'bot-enter-r':'bot-enter-l');
 const fill=host.querySelector<HTMLElement>('.bot-step-track i'),fold=host.querySelector<HTMLElement>('.bot-step-fold');
 if(fill?.animate&&from)botTrack(fill.animate([{width:`${(from-1)/span*100}%`},{width:`${(botUI.step-1)/span*100}%`}],{duration:botDuration('indicator'),easing:botEase('spring')}));
 if(!fold?.animate||!oldHeight)return;
 const height=fold.offsetHeight;if(Math.abs(height-oldHeight)<2)return;
 fold.classList.add('is-folding');
 const animation=botTrack(fold.animate([{height:oldHeight+'px'},{height:height+'px'}],{duration:botDuration('fold'),easing:botEase('fold')}));
 const done=()=>fold.classList.remove('is-folding');animation.onfinish=done;animation.oncancel=done;
}
function botAnimateErrorExit(host:Element,text:string):void{
 const ghost=document.createElement('div');ghost.className='bot-message-bar bot-error is-folding';ghost.setAttribute('aria-hidden','true');ghost.textContent=text;host.prepend(ghost);
 const style=getComputedStyle(ghost);if(!ghost.animate){ghost.remove();return}
 const animation=botTrack(ghost.animate([{height:ghost.offsetHeight+'px',marginBottom:style.marginBottom,opacity:1},{height:'0px',paddingTop:'0px',paddingBottom:'0px',marginBottom:'0px',opacity:0}],{duration:botDuration('fold'),easing:botEase('exit')}));
 const done=()=>ghost.remove();animation.onfinish=done;animation.oncancel=done;
}
function applyBotMotion(host:Element,motion:BotMotionIntent,before:BotMotionBefore):void{
 botPlaceSessionHighlight(host);
 const count=botUI.items.length,bump=!botUI.loading&&botUI.shownCount!==null&&botUI.shownCount!==count;
 if(!botUI.loading)botUI.shownCount=count;
 const error=botUI.error;botUI.shownError=error;
 if(botReducedMotion())return;
 const add=(el:Element|null|undefined,name:string)=>el?.classList.add(name),stagger=(items:NodeListOf<HTMLElement>,name:string)=>items.forEach((el,i)=>{el.style.setProperty('--i',String(Math.min(i,7)));el.classList.add(name)});
 if(bump)add(host.querySelector('[data-bot-count]'),'bump');
 if(motion.tab!==undefined)add(host.querySelector('.bot-panel-body'),motion.tab>0?'bot-enter-r':motion.tab<0?'bot-enter-l':'bot-enter-f');
 if(motion.rows){stagger(host.querySelectorAll<HTMLElement>('.bot-panel tbody tr'),'bot-row-in');const guide=host.querySelector('.bot-guide');if(guide){guide.classList.add('bot-guide-in');botPlayIcon(guide.querySelector<SVGElement>('.bot-guide-icon svg'))}}
 if(motion.flash)add([...host.querySelectorAll<HTMLElement>('[data-bot-row]')].find(row=>row.dataset.botRow===motion.flash),'bot-row-flash');
 if(motion.records)add(host.querySelector('.bot-record-pane'),'bot-enter-f');
 if(motion.entries)stagger(host.querySelectorAll<HTMLElement>('.bot-entry'),'bot-entry-in');
 if(motion.sessions)stagger(host.querySelectorAll<HTMLElement>('.bot-session'),'bot-row-in');
 if(motion.step)botAnimateStep(host,motion.step,before.fold);
 if(motion.check)add(host.querySelector(`[data-bot-step="${motion.check}"] .bot-step-n`),'draw');
 if(motion.result){const fold=host.querySelector<HTMLElement>('.bot-result-fold');botFoldOpen(fold);add(fold?.querySelector('.bot-result'),'draw')}
 const hl=host.querySelector<HTMLElement>('.bot-session-hl');
 if(motion.pick&&hl?.animate&&before.hl!==undefined&&hl.dataset.y!==undefined&&Number(hl.dataset.y)!==before.hl)botTrack(hl.animate([{transform:`translateY(${before.hl}px)`},{transform:`translateY(${hl.dataset.y}px)`}],{duration:botDuration('select'),easing:botEase('flow')}));
 if(error&&!before.error)botFoldOpen(host.querySelector<HTMLElement>('.bot-message-bar.bot-error'));
 else if(!error&&before.error)botAnimateErrorExit(host,before.error);
}
function botShake(inputs:HTMLElement[]):void{
 inputs.forEach(input=>{input.classList.remove('bot-shake');input.setAttribute('aria-invalid','true');void input.offsetWidth;input.classList.add('bot-shake')});
 inputs[0]?.focus({preventScroll:true});
}
function botCollapseRow(row:HTMLTableRowElement|null):Promise<void>{
 if(!row?.animate||botReducedMotion())return Promise.resolve();
 const duration=botDuration('fold'),easing=botEase('fold'),animations:Animation[]=[];
 for(const cell of row.children){
  const style=getComputedStyle(cell),inner=document.createElement('div');inner.className='bot-collapse';inner.append(...cell.childNodes);cell.append(inner);
  animations.push(inner.animate([{height:inner.offsetHeight+'px'},{height:'0px'}],{duration,easing,fill:'forwards'}),cell.animate([{paddingTop:style.paddingTop,paddingBottom:style.paddingBottom},{paddingTop:'0px',paddingBottom:'0px',borderBottomColor:'transparent'}],{duration,easing,fill:'forwards'}));
 }
 animations.push(row.animate([{opacity:1},{opacity:0}],{duration:botDuration('exit'),easing:botEase('exit'),fill:'forwards'}));
 return Promise.allSettled(animations.map(a=>botTrack(a).finished)).then(()=>{});
}

// Keep revision: loadBots() has already taken its number, and resetting it would discard that load as stale.
function botResetProject():void{
 clearTimeout(botUI.watchTimer);
 Object.assign(botUI,{items:[],deliveries:[],selected:null,sessions:[],query:'',tab:'list',step:1,recordsTab:'deliveries',interactionBotId:'',interaction:null,interactionLoading:false,interactionError:'',testResult:'',flashId:'',motion:null,shownCount:null,watchTimer:0,watchCount:0,tenant:null});
}
function botReconcileSelection(fresh:boolean):void{
 const selected=botUI.selected;
 if(selected?.id){
  const stored=botUI.items.find(b=>b.id===selected.id);
  if(!stored){botUI.selected=null;botUI.step=1;botUI.testResult='';if(botUI.tab==='edit')botUI.tab='list'}
  else if(fresh){botUI.selected=structuredClone(stored);if(!botStepAllowed(botUI.selected,botUI.step))botUI.step=1}
 }
 if(botUI.interactionBotId&&!botUI.items.some(b=>b.id===botUI.interactionBotId)){botUI.interactionBotId='';botUI.interaction=null}
}
async function loadBots(options:{silent?:boolean}={}):Promise<void>{
 const projectId=state.projectFilter||'',changed=projectId!==botUI.projectId,silent=!!options.silent&&!changed,revision=++botUI.revision;
 if(changed)botResetProject();
 botUI.projectId=projectId;
 if(!silent){botUI.loading=true;botUI.error='';renderBots()}
 if(!projectId){botUI.loading=false;renderBots();return}
 try{
  const [_,bots,deliveries]=await Promise.all([loadBotModels().catch(()=>{}),api<BotRecord[]>(`/api/notification-bots?projectId=${encodeURIComponent(projectId)}`,{silent}),api<BotDeliveryRecord[]>(`/api/notification-deliveries?projectId=${encodeURIComponent(projectId)}`,{silent})]);
  if(revision!==botUI.revision||state.projectFilter!==projectId)return;
  botUI.items=bots;botUI.deliveries=deliveries;botReconcileSelection(!silent);
  if(!silent)botMotion('rows');
 }catch(e){if(revision===botUI.revision&&!silent)botUI.error=(e as Error).message}
 finally{
  if(revision===botUI.revision){
   botUI.loading=false;
   if(!silent&&botUI.tab==='records'&&botUI.recordsTab==='interactions')loadBotInteractions();
   renderBots();botWatchDeliveries();
  }
 }
}
function renderBots():void{
 const host=$('#botsContent');if(!host)return;
 const motion=botUI.motion||{};botUI.motion=null;
 const list=host.querySelector('#botSessionList'),hl=list?.querySelector<HTMLElement>('.bot-session-hl');
 const before:BotMotionBefore={fold:motion.step?host.querySelector<HTMLElement>('.bot-step-fold')?.offsetHeight||0:0,hl:hl?.dataset.y!==undefined?Number(hl.dataset.y):undefined,sessionScroll:list?.scrollTop||0,error:botUI.shownError};
 botCancelMotion();
 if(botUI.tab==='edit'&&!botUI.selected)botUI.tab='list';
 renderBotHeading();
 if(!state.projectFilter){host.innerHTML='<div class="empty-properties"><b>请先选择项目</b><p>机器人和通知目标按项目管理。</p></div>';botUI.shownError='';return}
 const error=botUI.error?`<div class="bot-message-bar bot-error" role="alert">${escapeHTML(botUI.error)}</div>`:'';
 if(botUI.loading){host.innerHTML=error+botLoadingShell();renderBotIcons(host);bindBots(host);applyBotMotion(host,{},before);return}
 const content=botUI.tab==='edit'?botEditTabHTML(botUI.selected):botUI.tab==='records'?botRecordsHTML():botListHTML(botUI.items);
 host.innerHTML=`${error}<section class="bot-panel" data-bot-panel="${botUI.tab}">${botPanelHeadHTML()}<div class="bot-panel-body">${content}</div></section>`;
 renderBotIcons(host);
 bindBots(host);
 const sessions=host.querySelector('#botSessionList');if(sessions&&before.sessionScroll)sessions.scrollTop=before.sessionScroll;
 applyBotMotion(host,motion,before);
}

// The heading owns the page's solid "添加 Bot"; on an empty list the guide's "开始添加" replaces it.
// The editor has its own primary action, and reopening it here would drop unsaved edits.
function renderBotHeading():void{
 const add=$('#botNew') as HTMLButtonElement|null;if(!add)return;
 add.hidden=!state.projectFilter||botUI.tab==='edit'||(!botUI.items.length&&!botUI.loading);
 add.disabled=botUI.busy||botUI.loading||!canCreateBot();
 add.onclick=()=>botOpenEditor(null);
}
function botSwitchTab(tab:string):void{
 if(!(BOT_TABS as readonly string[]).includes(tab)||tab===botUI.tab||botUI.busy)return;
 const from=BOT_TABS.indexOf(botUI.tab as (typeof BOT_TABS)[number]),to=BOT_TABS.indexOf(tab as (typeof BOT_TABS)[number]);
 botUI.tab=tab;botUI.error='';botMotion('tab',to>from?1:-1);
 if(tab==='list'){botMotion('rows');if(botUI.flashId){botMotion('flash',botUI.flashId);botUI.flashId=''}}
 if(tab==='records'){botMotion('rows');if(botUI.recordsTab==='interactions'){botMotion('entries');loadBotInteractions()}}
 renderBots();
}
function botOpenEditor(bot:BotRecord|null):void{
 if(botUI.busy||(!bot&&!canCreateBot()))return;
 const defCh:BotChannelId=typeof document!=='undefined'&&document.documentElement?.lang?.toLowerCase().startsWith('en')?'telegram':'wecom';
 botUI.selected=bot?structuredClone(bot):{name:'',botId:'',channel:defCh,writeApproval:'readonly',enabled:true,projectId:state.projectFilter};
 Object.assign(botUI,{step:1,sessions:[],query:'',testResult:'',error:''});
 if(botUI.tab==='edit'){botMotion('tab',0);renderBots()}else botSwitchTab('edit');
}
function botGoStep(step:number,options:{render?:boolean}={}):boolean{
 const bot=botUI.selected;if(!bot||botUI.busy||step===botUI.step)return false;
 if(step===2&&botNeedsTenant(bot)&&bot.id)loadBotTenant(bot.id);
 if(!botStepAllowed(bot,step)){toast(bot.id?'请先选择并保存接收会话':'请先保存凭据','warn');return false}
 if(botUI.step===1&&bot.id&&botCredentialsDirty(bot)){toast('凭据有未保存的修改，请先保存','warn');return false}
 botMotion('step',{dir:step>botUI.step?1:-1,from:botUI.step});botUI.step=step;botUI.testResult='';
 if(options.render!==false)renderBots();
 return true;
}
function botSwitchRecords(tab:string):void{
 if(tab===botUI.recordsTab)return;
 botUI.recordsTab=tab;botMotion('records');botMotion('rows');
 if(tab==='interactions'){botMotion('entries');loadBotInteractions()}
 renderBots();
}
function bindBots(host:Element):void{
 host.querySelectorAll<HTMLElement>('[data-bot-tab]').forEach(el=>el.onclick=()=>botSwitchTab(el.dataset.botTab||'list'));
 host.querySelectorAll<HTMLElement>('[data-bot-back]').forEach(el=>el.onclick=()=>botSwitchTab('list'));
 host.querySelector('[data-bot-refresh]')?.addEventListener('click',()=>loadBots());
 host.querySelectorAll<HTMLElement>('[data-bot-new]').forEach(el=>el.onclick=()=>botOpenEditor(null));
 host.querySelectorAll<HTMLElement>('[data-bot-edit]').forEach(el=>el.onclick=()=>{const bot=botUI.items.find(b=>b.id===el.dataset.botEdit);if(bot)botOpenEditor(bot)});
 host.querySelectorAll<HTMLElement>('[data-bot-delete]').forEach(el=>el.onclick=()=>{const bot=botUI.items.find(b=>b.id===el.dataset.botDelete);if(bot)botDelete(bot,el.closest<HTMLTableRowElement>('tr'))});
 host.querySelectorAll<HTMLElement>('[data-bot-step]').forEach(el=>el.onclick=()=>botGoStep(Number(el.dataset.botStep)));
 host.querySelectorAll<HTMLElement>('[data-bot-records]').forEach(el=>el.onclick=()=>botSwitchRecords(el.dataset.botRecords||'deliveries'));
 bindBotRetry(host);
 bindBotEditor(host);
 host.querySelector('#botInteractionBot')?.addEventListener('change',event=>{botUI.interactionBotId=(event.target as HTMLSelectElement).value;botUI.interaction=null;botMotion('entries');loadBotInteractions();renderBots()});
 host.querySelector('#botRefreshInteractions')?.addEventListener('click',()=>{loadBotInteractions();renderBots()});
 host.querySelectorAll<HTMLButtonElement>('[data-interaction-confirm]').forEach(el=>el.onclick=()=>botInteractionAction(el.dataset.interactionConfirm||'','confirm',el));
 host.querySelectorAll<HTMLButtonElement>('[data-interaction-resend]').forEach(el=>el.onclick=()=>botInteractionAction(el.dataset.interactionResend||'','resend',el));
 host.querySelectorAll<HTMLButtonElement>('[data-interaction-push-resend]').forEach(el=>el.onclick=()=>botInteractionAction(el.dataset.interactionPushResend||'','push-resend',el));
 host.querySelectorAll<HTMLButtonElement>('[data-interaction-push-verify]').forEach(el=>el.onclick=()=>botVerifySender(el.dataset.interactionPushVerify||'',el));
}
function botFormInput(form:HTMLFormElement,name:string):HTMLInputElement|null{
 const el=form.elements.namedItem(name);
 return el as HTMLInputElement|null;
}
function captureBotDraft(host:Element):void{
 const form=host.querySelector<HTMLFormElement>('#botForm');if(!form||!botUI.selected)return;
 const bot=botUI.selected,channel=botFormInput(form,'channel')?.value;
 if(channel&&channel!==botChannel(bot)){bot.channel=channel;bot.writeApproval='readonly';botUI.motion=null;queueMicrotask(renderBots)}
 bot.name=botFormInput(form,'name')?.value||'';
 const botIdEl=botFormInput(form,'botId');if(botIdEl)bot.botId=botIdEl.value;
 bot.enabled=!!botFormInput(form,'enabled')?.checked;
 bot.model=botFormInput(form,'model')?.value||bot.model||'';
 bot.interactionEnabled=!!botFormInput(form,'interactionEnabled')?.checked;
 bot._secret=botFormInput(form,'secret')?.value||'';
 const writeApprovalEl=botFormInput(form,'writeApproval');if(writeApprovalEl)bot.writeApproval=writeApprovalEl.value;
 const tenantKeyEl=botFormInput(form,'tenantKey');if(tenantKeyEl)bot._tenantKey=tenantKeyEl.value;
 const cardTemplateEl=botFormInput(form,'cardTemplateId');if(cardTemplateEl)bot._cardTemplateId=cardTemplateEl.value;
 const whUrlEl=botFormInput(form,'webhookUrl');if(whUrlEl)bot._webhookUrl=whUrlEl.value;
 const whSigEl=botFormInput(form,'webhookSigningSecret');if(whSigEl)bot._signingSecret=whSigEl.value;
 const whClearSigEl=botFormInput(form,'webhookClearSigningSecret');if(whClearSigEl)bot._clearSigningSecret=!!whClearSigEl.checked;
 const whHdrEl=form.elements.namedItem('webhookHeaders') as HTMLTextAreaElement|null;if(whHdrEl)bot._headersText=whHdrEl.value;
 const whClearHdrEl=botFormInput(form,'webhookClearHeaders');if(whClearHdrEl)bot._clearHeaders=!!whClearHdrEl.checked;
 const whTplEl=form.elements.namedItem('webhookBodyTemplate') as HTMLTextAreaElement|null;if(whTplEl)bot._bodyTemplate=whTplEl.value;
 const allowedEl=form.elements.namedItem('allowedChatIds') as HTMLTextAreaElement|null;if(allowedEl)bot._allowedChatIdsText=allowedEl.value;
 const langEl=form.elements.namedItem('defaultLanguage') as HTMLSelectElement|null;if(langEl)bot.defaultLanguage=langEl.value;
 const sbEl=botFormInput(form,'slackBotToken');if(sbEl)bot._slackBotToken=sbEl.value;
 const saEl=botFormInput(form,'slackAppToken');if(saEl)bot._slackAppToken=saEl.value;
 const brUrlEl=botFormInput(form,'bridgeOutboundUrl');if(brUrlEl)bot._bridgeOutboundUrl=brUrlEl.value;
 const brOutEl=botFormInput(form,'bridgeOutboundSecret');if(brOutEl)bot._bridgeOutboundSecret=brOutEl.value;
 const brInEl=botFormInput(form,'bridgeInboundSecret');if(brInEl)bot._bridgeInboundSecret=brInEl.value;
 const brClearOutEl=botFormInput(form,'bridgeClearOutboundSecret');if(brClearOutEl)bot._bridgeClearOutboundSecret=!!brClearOutEl.checked;
 const brHdrEl=form.elements.namedItem('bridgeHeaders') as HTMLTextAreaElement|null;if(brHdrEl)bot._bridgeHeadersText=brHdrEl.value;
 const brClearHdrEl=botFormInput(form,'bridgeClearHeaders');if(brClearHdrEl)bot._bridgeClearHeaders=!!brClearHdrEl.checked;
}
function parseBotWebhookHeaders(raw:string|undefined):Record<string,string>|undefined{
 const lines=String(raw||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(!lines.length)return undefined;
 const out:Record<string,string>={};
 for(const line of lines){const idx=line.indexOf(':');if(idx>0)out[line.slice(0,idx).trim()]=line.slice(idx+1).trim()}
 return Object.keys(out).length?out:undefined;
}
function parseBotAllowedChatIDs(raw:string|undefined):string[]{
 return String(raw||'').split(/[\s,]+/).map(s=>s.trim()).filter(Boolean);
}
function botSaveSelected(saved:BotRecord):void{const index=botUI.items.findIndex(b=>b.id===saved.id);if(index<0)botUI.items.push(saved);else botUI.items[index]=saved;botUI.selected=structuredClone(saved);botUI.error='';nodeBotCache.delete(botUI.projectId)}
function bindBotEditor(host:Element):void{
 host.querySelector('#botDelete')?.addEventListener('click',()=>botDelete(botStoredBot(botUI.selected)||botUI.selected,null));
 host.querySelector('#botTenantConfirm')?.addEventListener('click',()=>botTenantAction(false));
 host.querySelector('#botTenantRediscover')?.addEventListener('click',()=>botTenantAction(true));
 host.querySelector('#botTenantRefresh')?.addEventListener('click',()=>{if(botUI.selected?.id)loadBotTenant(botUI.selected.id)});
 const form=host.querySelector<HTMLFormElement>('#botForm');
 if(form){
  const fieldset=form.querySelector<HTMLFieldSetElement>('fieldset');
  const ready=window.AgentFlowAssistantModels?.bindFeaturePicker(form.querySelector('#botModelPicker'),{
    // Only a level the user picks (or a model change, which resets it) is
    // sent: a catalog that fails or lacks the saved level keeps it.
    model:botUI.selected?.model,effort:botUI.selected?.effort||'',onEffortChange:level=>{if(botUI.selected){botUI.selected.effort=level;botUI.selected._effortTouched=true}},keepSaved:true,readOnly:fieldset?.disabled
  });
  form.oninput=event=>{(event.target as Element|null)?.removeAttribute?.('aria-invalid');captureBotDraft(host)};form.onchange=()=>captureBotDraft(host);
  form.querySelector('#botGenerateBridgeSecret')?.addEventListener('click',()=>{
   const input=botFormInput(form,'bridgeInboundSecret');if(!input||!botUI.selected)return;
   const gen=botNewKey();input.value=gen;botUI.selected._bridgeInboundSecret=gen;input.removeAttribute('aria-invalid');
  });
  form.onsubmit=async event=>{
   event.preventDefault();
   await ready;
   if(!form.isConnected||botUI.busy||!botUI.selected)return;
   captureBotDraft(host);
   const bot=botUI.selected,projectId=botUI.projectId,revision=botUI.revision,creating=!bot.id;
   const ch=botChannel(bot),dingtalk=ch==='dingtalk',genericWH=ch==='webhook',slack=ch==='slack',discord=ch==='discord',bridge=ch==='custom_bridge';
   const secretInputs=slack?['slackBotToken','slackAppToken']:bridge?['bridgeOutboundUrl','bridgeInboundSecret']:genericWH?['webhookUrl']:['secret'];
   const requiredFields=['name',...(botNeedsAppId(bot)?['botId']:[]),...(creating?secretInputs:[]),...(creating&&dingtalk?['tenantKey']:[])];
   const missing=requiredFields.map(name=>botFormInput(form,name)).filter((input):input is HTMLInputElement=>!!input&&!input.value.trim());
   if(missing.length){
    botShake(missing);
    const c=botChannelInfo(bot);
    const credentials=dingtalk?`${c.app}, ${c.secret}, and the organization’s CorpId`:`${c.app}, and ${c.secret}`;
    const message=botWebhook(bot)
     ?lfT(creating?'请填写名称和 Webhook 地址':'请填写名称',creating?'Enter a name and the webhook address.':'Enter a name.')
     :!botNeedsAppId(bot)
     ?lfT(creating?`请填写名称和 ${c.secret}`:'请填写名称',creating?`Enter a name and ${c.secret}.`:'Enter a name.')
     :creating
     ?lfT(`请填写名称、${c.app}、${c.secret}${dingtalk?' 和企业 CorpId':''}`,`Enter a credential name, ${credentials}.`)
     :lfT(`请填写名称和 ${c.app}`,`Enter a credential name and ${c.app}.`);
    toast(message,'warn');
    return;
   }
   if(bot.interactionEnabled&&!botStoredBot(bot)?.interactionEnabled&&!window.AgentFlowAssistantModels?.concreteModelId(bot.model)){
    form.querySelector<HTMLElement>('#botModelPicker [data-feature-model]')?.focus();
    toast('请先选择模型','warn');return;
   }
   const stored=botStoredBot(bot);
   const payload:{
    projectId:string;
    name:string;
    channel:BotChannelId;
    botId:string;
    enabled:boolean;
    model:string|undefined;
    effort?:string;
    interactionEnabled:boolean|undefined;
    writeApproval:string;
    secret:string;
    configVersion?:number;
    tenantKey?:string;
    cardTemplateId?:string;
    targetId?:string;
    defaultLanguage?:string;
    allowedChatIds?:string[];
    webhook?:{url?:string;signingSecret?:string;headers?:Record<string,string>;bodyTemplate?:string;clearSigningSecret?:boolean;clearHeaders?:boolean};
    slack?:{botToken?:string;appToken?:string};
    bridge?:{outboundUrl?:string;outboundSecret?:string;inboundSecret?:string;headers?:Record<string,string>;clearOutboundSecret?:boolean;clearHeaders?:boolean};
   }={projectId,name:bot.name,channel:ch,botId:bot.botId,enabled:bot.enabled,model:bot.model,...(bot._effortTouched||!bot.id?{effort:bot.effort||''}:{}),interactionEnabled:bot.interactionEnabled,writeApproval:botWriteApproval(bot),secret:botFormInput(form,'secret')?.value||''};
   if(stored)payload.configVersion=stored.configVersion;
   if(dingtalk){payload.tenantKey=(botFormInput(form,'tenantKey')?.value||'').trim();payload.cardTemplateId=(botFormInput(form,'cardTemplateId')?.value||'').trim()}
   if(slack||discord){
    const tk=botFormInput(form,'tenantKey')?.value;
    if(tk!==undefined)payload.tenantKey=tk.trim();
   }
   if(ch==='telegram'||slack||discord||bridge){
    payload.defaultLanguage=bot.defaultLanguage||'';
    if(bot._allowedChatIdsText!==undefined)payload.allowedChatIds=parseBotAllowedChatIDs(bot._allowedChatIdsText);
   }
   if(slack){
    payload.slack={
     botToken:(bot._slackBotToken||'').trim(),
     appToken:(bot._slackAppToken||'').trim(),
    };
   }
   if(bridge){
    const headers=parseBotWebhookHeaders(bot._bridgeHeadersText);
    payload.bridge={
     outboundUrl:(bot._bridgeOutboundUrl||'').trim(),
     outboundSecret:(bot._bridgeOutboundSecret||'').trim(),
     inboundSecret:(bot._bridgeInboundSecret||'').trim(),
     ...(headers?{headers}:{}),
     clearOutboundSecret:!!bot._bridgeClearOutboundSecret,
     clearHeaders:!!bot._bridgeClearHeaders,
    };
   }
   if(genericWH){
    const headers=parseBotWebhookHeaders(bot._headersText);
    payload.webhook={
     url:(bot._webhookUrl||'').trim(),
     signingSecret:(bot._signingSecret||'').trim(),
     ...(headers?{headers}:{}),
     bodyTemplate:bot._bodyTemplate??'',
     clearSigningSecret:!!bot._clearSigningSecret,
     clearHeaders:!!bot._clearHeaders,
    };
   }
   if(bot.id&&!payload.secret&&bot.botId===botStoredBot(bot)?.botId&&bot._targetChanged)payload.targetId=bot.target?.id||'';
   if(bot._targetChanged&&(payload.secret||!bot.id)){toast('请先保存凭据，再刷新并选择目标','warn');return}
   botUI.busy=true;botUI.busyAction='save';renderBots();
   let saved:BotRecord|null=null;
   try{
    saved=await api<BotRecord>(bot.id?`/api/notification-bots/${encodeURIComponent(bot.id)}`:'/api/notification-bots',{method:bot.id?'PUT':'POST',body:JSON.stringify(payload)});
    if(revision!==botUI.revision||projectId!==state.projectFilter){saved=null;return}
    botSaveSelected(saved);if(creating)botUI.flashId=saved.id||'';toast('机器人设置已保存','ok');
   }catch(e){if(revision===botUI.revision)botUI.error=(e as Error).message}
   finally{botUI.busy=false;botUI.busyAction='';if(saved&&botUI.tab==='edit'&&botUI.selected?.id===saved.id&&botGoStep(2,{render:false}))botMotion('check',1);renderBots()}
  };
 }
 host.querySelector('#botSessionSearch')?.addEventListener('input',event=>{botUI.query=(event.target as HTMLInputElement).value;const listEl=host.querySelector('#botSessionList');if(listEl)listEl.innerHTML=botSessionHTML();bindBotSessionSelection(host);botPlaceSessionHighlight(host)});
 bindBotSessionSelection(host);
 host.querySelector('#botRefreshSessions')?.addEventListener('click',async()=>{
  if(botUI.busy||!botUI.selected?.id)return;
  if(botCredentialsDirty(botUI.selected)){toast('请先保存新的凭据','warn');return}
  const id=botUI.selected.id,revision=botUI.revision;botUI.busy=true;botUI.busyAction='sessions';botUI.sessions=[];renderBots();
  try{const result=await api<{sessions:BotTargetRecord[];total:number}>(`/api/notification-bots/${encodeURIComponent(id)}/sessions`);if(revision!==botUI.revision||botUI.selected?.id!==id)return;botUI.sessions=result.sessions;botUI.error='';botUI.selected.health='ready';const stored=botUI.items.find(b=>b.id===id);if(stored)stored.health='ready';botMotion('sessions');toast(lfT(`已刷新 ${result.total} 个可发送会话`,`Refreshed ${result.total} available chats`),'ok')}
  catch(e){if(revision===botUI.revision)botUI.error=(e as Error).message}
  finally{botUI.busy=false;botUI.busyAction='';renderBots()}
 });
 host.querySelector('#botClearTarget')?.addEventListener('click',()=>{if(!botUI.selected)return;botUI.selected.target=null;botUI.selected._targetChanged=!!botStoredBot(botUI.selected)?.target;renderBots()});
 host.querySelector('#botSaveTarget')?.addEventListener('click',async()=>{
  const bot=botUI.selected;if(botUI.busy||!bot?.id)return;
  if(!bot._targetChanged){botGoStep(3);return}
  const stored=botStoredBot(bot),projectId=botUI.projectId,revision=botUI.revision;if(!stored)return;
  if(botCredentialsDirty(bot)){toast('请先保存凭据，再刷新并选择目标','warn');return}
  botUI.busy=true;botUI.busyAction='target';renderBots();
  let saved:BotRecord|null=null;const wecom=botChannel(stored)==='wecom';
  const put=(pendingTargetAction:string)=>api<BotRecord>(`/api/notification-bots/${encodeURIComponent(bot.id||'')}`,{method:'PUT',body:JSON.stringify({projectId,name:stored.name,channel:botChannel(stored),botId:stored.botId,enabled:stored.enabled,model:stored.model,interactionEnabled:stored.interactionEnabled,writeApproval:botWriteApproval(stored),secret:'',targetId:bot.target?.id||'',targetType:bot.target?.type||'',targetName:bot.target?.name||'',configVersion:stored.configVersion,pendingTargetAction})});
  try{
   try{saved=await put('')}
   catch(e){
    const err=e as Error&{code?:string};
    if(err.code!=='pending_deliveries')throw e;
    // Queued notifications of the previous recipient need an explicit choice.
    const action=await afConfirm({title:'原接收人还有待发通知',message:err.message+'。改发后这些通知会发给新接收人。',confirmText:'改发到新接收人',cancelText:'不改发'})?'migrate':await afConfirm({danger:true,title:'取消待发通知',message:'不改发时，原接收人的待发通知会被取消，并在发送记录中注明原因。',confirmText:'取消这些通知并切换',cancelText:lfT('返回','Back')})?'cancel':'';
    if(!action)return;
    saved=await put(action);
   }
   if(revision!==botUI.revision||projectId!==state.projectFilter){saved=null;return}
   botSaveSelected(saved);toast(saved.target?(wecom?'接收会话已保存':lfT(`试发成功，已保存接收人 ${saved.target.name}`,`Trial message sent. Saved recipient ${saved.target.name}`)):(wecom?'已清除接收会话':'已清除接收人'),'ok',2600,{data:!!saved.target&&!wecom});
   if(!wecom&&saved.target)botUI.testResult=saved.target.name;
  }catch(e){if(revision===botUI.revision)botUI.error=(e as Error).message}
  finally{botUI.busy=false;botUI.busyAction='';if(wecom&&saved?.target&&botUI.tab==='edit'&&botUI.selected?.id===saved.id&&botGoStep(3,{render:false}))botMotion('check',2);renderBots()}
 });
 host.querySelector('#botVerifyManualGroup')?.addEventListener('click',async()=>{
  const bot=botUI.selected,stored=botStoredBot(bot);if(botUI.busy||!bot?.id||!stored)return;
  const groupId=(host.querySelector<HTMLInputElement>('#botManualGroupId')?.value||'').trim();
  const groupName=(host.querySelector<HTMLInputElement>('#botManualGroupName')?.value||'').trim();
  if(!groupId){toast(lfT('请填写 Telegram 群组 Chat ID','Enter a Telegram group chat ID'),'warn');return}
  const projectId=botUI.projectId,revision=botUI.revision;
  botUI.busy=true;botUI.busyAction='target';renderBots();
  try{
   const saved=await api<BotRecord>(`/api/notification-bots/${encodeURIComponent(bot.id)}`,{method:'PUT',body:JSON.stringify({projectId,name:stored.name,channel:botChannel(stored),botId:stored.botId,enabled:stored.enabled,model:stored.model,interactionEnabled:stored.interactionEnabled,writeApproval:botWriteApproval(stored),secret:'',targetId:groupId,targetType:'group',targetName:groupName,configVersion:stored.configVersion})});
   if(revision!==botUI.revision||projectId!==state.projectFilter)return;
   botSaveSelected(saved);botUI.testResult=saved.target?.name||groupId;
   toast(lfT(`试发成功，已保存群组 ${botUI.testResult}`,`Trial message sent. Saved group ${botUI.testResult}`),'ok',2600,{data:true});
  }catch(e){if(revision===botUI.revision)botUI.error=(e as Error).message}
  finally{botUI.busy=false;botUI.busyAction='';renderBots()}
 });
 host.querySelector('#botSendTest')?.addEventListener('click',async()=>{
  const bot=botUI.selected;if(botUI.busy||!bot?.id)return;
  if(bot._targetChanged||botCredentialsDirty(bot)){toast('请先保存设置，再发送测试通知','warn');return}
  const id=bot.id,projectId=botUI.projectId,revision=botUI.revision;botUI.busy=true;botUI.busyAction='test';botUI.testResult='';renderBots();
  try{const result=await api<{targetName?:string}>(`/api/notification-bots/${encodeURIComponent(id)}/test`,{method:'POST'});toast(lfT(`测试通知已发送到 ${result.targetName}`,`Test notification sent to ${result.targetName}`),'ok');if(revision===botUI.revision&&botUI.selected?.id===id){botUI.testResult=result.targetName||bot.target?.name||'';botUI.error='';botMotion('result')}try{const records=await api<BotDeliveryRecord[]>(`/api/notification-deliveries?projectId=${encodeURIComponent(projectId)}`,{silent:true});if(revision===botUI.revision){botUI.deliveries=records;botUI.watchCount=0;botWatchDeliveries()}}catch{}}
  catch(e){if(revision===botUI.revision)botUI.error=(e as Error).message}finally{botUI.busy=false;botUI.busyAction='';renderBots()}
 });
}
async function loadBotTenant(id:string):Promise<void>{
 const revision=botUI.revision;
 try{const info=await api<Omit<BotTenantInfo,'botId'>>(`/api/notification-bots/${encodeURIComponent(id)}/tenant`,{silent:true});if(revision!==botUI.revision||botUI.selected?.id!==id)return;botUI.tenant={...info,botId:id};const bot=botUI.selected;bot.tenantState=info.tenantState;bot.tenantCandidate=info.candidate;const stored=botStoredBot(bot);if(stored){stored.tenantState=info.tenantState;stored.tenantCandidate=info.candidate;stored.configVersion=info.configVersion}}
 catch(e){if(revision===botUI.revision)botUI.tenant={botId:id,queryError:(e as Error).message}}
 finally{if(revision===botUI.revision)renderBots()}
}
async function botTenantAction(rediscover:boolean):Promise<void>{
 const bot=botUI.selected,stored=botStoredBot(bot);if(botUI.busy||!bot?.id||!stored)return;
 const projectId=botUI.projectId,revision=botUI.revision;botUI.busy=true;botUI.busyAction='tenant';renderBots();
 try{
  const saved=await api<BotRecord>(`/api/notification-bots/${encodeURIComponent(bot.id)}/tenant/confirm`,{method:'POST',body:JSON.stringify({tenantKey:bot.tenantCandidate?.tenantKey||'',configVersion:stored.configVersion,rediscover})});
  if(revision!==botUI.revision||projectId!==state.projectFilter)return;
  botSaveSelected(saved);toast(rediscover?'已重新开始企业发现':'企业已确认','ok');
 }catch(e){if(revision===botUI.revision)botUI.error=(e as Error).message}
 finally{botUI.busy=false;botUI.busyAction='';renderBots()}
}
function bindBotSessionSelection(host:Element):void{host.querySelectorAll<HTMLInputElement>('[name="targetId"]').forEach(el=>el.onchange=()=>{if(!botUI.selected)return;botUI.selected.target=structuredClone(botUI.sessions.find(chat=>chat.id===el.value)||null);botUI.selected._targetChanged=botStoredBot(botUI.selected)?.target?.id!==el.value;botMotion('pick');renderBots()})}
async function botDelete(bot:BotRecord|null|undefined,row:HTMLTableRowElement|null):Promise<void>{
 if(!bot?.id||botUI.busy||botUI.deletingId===bot.id)return;
 if(!await afConfirm(lfT(`确定删除「${bot.name}」？已有节点绑定将无法继续发送。`,`Delete “${bot.name}”? Existing step bindings will stop sending notifications.`)))return;
 if(botUI.deletingId===bot.id)return;
 const projectId=botUI.projectId,revision=botUI.revision;botUI.deletingId=bot.id;
 try{await botDeleteRequest(bot,row,projectId,revision)}
 finally{if(botUI.deletingId===bot.id)botUI.deletingId=''}
}
async function botDeleteRequest(bot:BotRecord,row:HTMLTableRowElement|null,projectId:string,revision:number):Promise<void>{
 const id=bot.id||'';
 try{await api(`/api/notification-bots/${encodeURIComponent(id)}`,{method:'DELETE'})}
 catch(e){if(revision===botUI.revision){botUI.error=(e as Error).message;renderBots()}return}
 nodeBotCache.delete(projectId);toast('机器人已删除','ok');
 if(revision!==botUI.revision)return;
 botUI.error='';
 if(row?.isConnected){row.inert=true;await botCollapseRow(row)}
 botUI.items=botUI.items.filter(b=>b.id!==id);
 if(botUI.selected?.id===id){botUI.selected=null;botUI.step=1;botUI.testResult='';if(botUI.tab==='edit'){botUI.tab='list';botMotion('tab',-1)}}
 if(botUI.interactionBotId===id){botUI.interactionBotId='';botUI.interaction=null}
 renderBots();loadBots({silent:true});
}
function bindBotRetry(host:Element):void{host.querySelectorAll<HTMLButtonElement>('[data-delivery-retry]').forEach(el=>el.onclick=()=>botRetryDelivery(el.dataset.deliveryRetry||'',el));host.querySelectorAll<HTMLButtonElement>('[data-delivery-confirm]').forEach(el=>el.onclick=()=>botConfirmDelivery(el.dataset.deliveryConfirm||'',el))}
async function botConfirmDelivery(id:string,button:HTMLButtonElement):Promise<void>{
 button.disabled=true;
 try{
  await api(`/api/notification-deliveries/${encodeURIComponent(id)}/confirm?projectId=${encodeURIComponent(state.projectFilter)}`,{method:'POST'});toast('已记录为收到','ok');
  const item=botUI.deliveries.find(d=>d.id===id);if(item){item.status='sent';item.receiptSource='manual';item.lastError='管理员已确认收到'}
  const host=$('#botsContent');if(host&&item)botPatchDeliveryRow(host,item);
 }catch(e){toast((e as Error).message,'err');button.disabled=false}
}
async function botRetryDelivery(id:string,button:HTMLButtonElement):Promise<void>{
 button.disabled=true;
 try{
  await api(`/api/notification-deliveries/${encodeURIComponent(id)}/retry?projectId=${encodeURIComponent(state.projectFilter)}`,{method:'POST'});toast('已加入重试队列','ok');
  const item=botUI.deliveries.find(d=>d.id===id);if(item){item.status='pending';item.lastError=''}
  const host=$('#botsContent');if(host&&item)botPatchDeliveryRow(host,item);
  botUI.watchCount=0;botWatchDeliveries();
 }catch(e){toast((e as Error).message,'err');button.disabled=false}
}
// Status changes patch the badge in place so its colour can transition instead of being replaced.
function botPatchDeliveryRow(host:Element,item:BotDeliveryRecord):void{
 const row=[...host.querySelectorAll<HTMLElement>('[data-delivery-row]')].find(el=>el.dataset.deliveryRow===item.id);if(!row)return;
 const badge=row.querySelector<HTMLElement>('[data-delivery-status] .hui-badge');
 if(badge&&badge.querySelector('.hui-badge-label')?.textContent!==botStatusLabel(item.status)){
  const fresh=document.createElement('template');fresh.innerHTML=botStatusBadge(item.status);const next=fresh.content.firstElementChild as HTMLElement|null;
  if(next){badge.className=next.className;badge.dataset.tone=next.dataset.tone;badge.replaceChildren(...next.childNodes);renderBotIcons(badge)}
 }
 const extra=row.querySelector('[data-delivery-extra]'),action=row.querySelector<HTMLElement>('[data-delivery-action]'),actionHTML=botDeliveryActionHTML(item);
 if(extra)extra.innerHTML=botDeliveryExtraHTML(item);
 if(action&&action.dataset.html!==actionHTML){action.dataset.html=actionHTML;action.innerHTML=actionHTML;renderBotIcons(action);bindBotRetry(action)}
}
function botWatchDeliveries():void{
 clearTimeout(botUI.watchTimer);botUI.watchTimer=0;
 if(!botUI.deliveries.some(d=>['pending','sending'].includes(d.status))||botUI.watchCount>=24)return;
 botUI.watchTimer=window.setTimeout(async()=>{
  botUI.watchTimer=0;botUI.watchCount++;
  const projectId=botUI.projectId,revision=botUI.revision;
  if(!projectId||!$('#botsView')?.classList.contains('active'))return;
  try{
   const next=await api<BotDeliveryRecord[]>(`/api/notification-deliveries?projectId=${encodeURIComponent(projectId)}`,{silent:true});
   if(revision!==botUI.revision||projectId!==botUI.projectId)return;
   const same=next.length===botUI.deliveries.length&&next.every((d,i)=>d.id===botUI.deliveries[i].id),host=$('#botsContent');
   botUI.deliveries=next;
   if(same&&host)next.forEach(item=>botPatchDeliveryRow(host,item));else if(botUI.tab==='records'&&!botUI.busy)renderBots();
  }catch{}
  botWatchDeliveries();
 },2500);
}
async function loadBotInteractions():Promise<void>{
 const bots=botInteractionBots(),bot=bots.find(b=>b.id===botUI.interactionBotId)||bots[0];
 if(!bot?.id){botUI.interaction=null;return}
 const revision=botUI.revision;botUI.interactionBotId=bot.id;botUI.interactionLoading=true;botUI.interactionError='';
 const current=()=>revision===botUI.revision&&botUI.interactionBotId===bot.id;
 try{const result=await api<BotInteractionResult>(`/api/notification-bots/${encodeURIComponent(bot.id)}/interactions`,{silent:true});if(!current())return;if(!botUI.interaction)botMotion('entries');botUI.interaction=result}
 catch(e){if(current())botUI.interactionError=(e as Error).message}
 finally{if(current()){botUI.interactionLoading=false;renderBots()}}
}
