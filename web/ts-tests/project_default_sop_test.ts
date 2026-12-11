"use strict";
import assert = require("node:assert/strict");
import fs = require("node:fs");
import vm = require("node:vm");
const source = fs.readFileSync(process.argv[2], "utf8");
const requests: Array<{ url: string; body: { workflowId?: string } }> = [];
const notices: string[] = [];
const project = {id:"pay",key:"PAY",name:"Payments",workflowId:"deleted-sop",members:[],ownerId:1};
const htmlEntities: Record<string, string> = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"};
interface ProjectCtx extends vm.Context {
  state: { projectFilter: string; projectDraft: null; data: { projects: Array<typeof project>; repositories: unknown[]; workflows: Array<Record<string, unknown>> } };
  projectDefaultSOPField?: (p: Record<string, unknown>) => string;
  applyProjectDefaultSOP?: (p: Record<string, unknown>, id: string) => void;
  saveProjectAdmin?: (ev: { preventDefault: () => void; currentTarget: unknown }) => Promise<void>;
}
const ctx: ProjectCtx = {
  projectCacheRevisions:new Map(),
  state:{projectFilter:"pay",projectDraft:null,data:{projects:[project],repositories:[],workflows:[
    {id:"new-sop",name:"New LOOP",projectId:"pay"},
    {id:"foreign",name:"Foreign",projectId:"other"},
    {id:"generic-backend-delivery",name:"Backend",generic:true},
  ]}},
  escapeHTML:(s: unknown)=>String(s).replace(/[&<>"]/g,c=>htmlEntities[c] ?? c),
  lfT:(zh: string)=>zh, // boot.js fallback: the page always defines it
  clone:(v: unknown)=>JSON.parse(JSON.stringify(v)),captureRepoRows:()=>{},invalidateProjectJoinMembers:()=>{},
  toast:(s: string)=>notices.push(s),renderAll:()=>{},localStorage:{setItem:()=>{}},
  api:async(url: string, init: { body: string })=>{const body=JSON.parse(init.body) as { workflowId?: string };requests.push({url,body});return body;},
};
vm.createContext(ctx);
for(const name of ["canManageProjectSettings","workflowDisplayName","projectDefaultSOPField","applyProjectDefaultSOP","buildProjectPayload","validateProjectPayload","storeSavedProject","persistProject","saveProjectAdmin"]){
  const start=source.search(new RegExp("^(?:async )?function "+name+"\\(","m"));
  assert.ok(start>=0,name);
  const rest=source.slice(start),next=/\n(?:async )?function \w+\(/.exec(rest);
  vm.runInContext(next?rest.slice(0,next.index):rest,ctx);
}
const html=ctx.projectDefaultSOPField!(project);
assert.match(html,/select name="workflowId"/);
assert.match(html,/已失效：deleted-sop/);
assert.match(html,/value="new-sop"/);
assert.match(html,/value="generic-backend-delivery"/);
assert.ok(!html.includes('value="foreign"'));
assert.match(ctx.projectDefaultSOPField!({}),/value="generic-backend-delivery" selected/);

const targets: Array<{ workflowId?: string; sopBindings?: Array<{ workflowId: string; order: number }>; sopPlaybooks?: Array<{ default: boolean; bindings: Array<{ workflowId: string; order: number }> }> }> = [
  {sopBindings:[{workflowId:"old",order:1},{workflowId:"next",order:2}]},
  {sopPlaybooks:[{default:true,bindings:[{workflowId:"old",order:1},{workflowId:"next",order:2}]}]},
];
for(const p of targets){
  ctx.applyProjectDefaultSOP!(p,"new-sop");
  const bindings=p.sopBindings||p.sopPlaybooks![0].bindings;
  assert.equal(p.workflowId,"new-sop");
  assert.equal(bindings[0].workflowId,"new-sop");
  assert.equal(bindings[1].workflowId,"next");
}

(async()=>{
  const fields={id:"pay",key:"PAY",name:"Payments",description:"",color:"#536dfe",ownerId:"1",defaultRepositoryId:"",workflowId:"new-sop"};
  const form={elements:Object.fromEntries(Object.entries(fields).map(([k,value])=>[k,{value}]))};
  await ctx.saveProjectAdmin!({preventDefault(){},currentTarget:form});
  assert.equal(requests.length,1,notices.join("; "));
  assert.equal(requests[0].body.workflowId,"new-sop","saving must replace the old project default");
  assert.equal(ctx.state.data.projects[0].workflowId,"new-sop");
  console.log("project default LOOP passed");
})().catch(err=>{console.error(err);process.exitCode=1;});
