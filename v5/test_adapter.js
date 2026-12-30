"use strict";
// Testes de integração do adaptador de autenticação e dados com respostas simuladas.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
let elements=new Map(), remote={state:{bb:[],gec:[],sources:{}},goals:[],version:0,revision:0,updated_at:null}, role='admin';
let handlers={},poll,reloads=0,calls=[];
const $=id=>{
 if(!elements.has(id))elements.set(id,{value:'',textContent:'',hidden:id==='operationalShell',classList:{remove(){}},addEventListener(event,fn){handlers[id+':'+event]=fn;}});
 return elements.get(id);
};
const ctx=vm.createContext({Blob,document:{getElementById:$,body:{dataset:{mode:'supabase-dev'}}},window:{PAINEL_CONFIG:{url:'https://mock.supabase.co',publishableKey:'sb_publishable_fake'}},$,location:{reload(){reloads++}},setInterval(fn){poll=fn},confirm:()=>true, Date,console,buildModel(){},initFilters(){},update(){},resetQueue(){},setOptions(){},fetch:async(url,opt)=>{
 const body=JSON.parse(opt.body); calls.push({url, auth:opt.headers.Authorization,body});
 let p,ok=true,status=200;
 if(url.includes('/auth/v1/token?'))p={access_token:'mock-token',refresh_token:'mock-refresh',expires_in:3600,user:{email:'teste@example.invalid'}};
 else if(url.endsWith('/painel_version'))p={version:remote.version,role};
 else if(url.endsWith('/painel_import')){
  if(role==='visualizador'){p={code:'42501'};ok=false;status=403;}
  else{remote={...remote,state:body.p_state,version:remote.version+1,revision:remote.revision+1};p={...remote,role};}
 }
 else if(url.endsWith('/painel_goals')){
  if(role!=='admin'){p={code:'42501'};ok=false;status=403;}
  else{remote={...remote,goals:body.p_goals,version:remote.version+1};p={...remote,role};}
 }else if(url.endsWith('/painel_snapshot'))p={...remote,role};
 else if(url.endsWith('/auth/v1/logout'))p={};
 return {ok,status,json:async()=>p};
}});
(async()=>{
 vm.runInContext('let state={};',ctx);
 vm.runInContext(fs.readFileSync(path.join(fs.existsSync(path.join(__dirname,'operacional'))?__dirname:path.resolve(__dirname,'..'),'operacional/assets/shared.js'),'utf8'),ctx);
 $('email').value='teste@example.invalid';$('password').value='mock-password';
 await handlers['supabaseLogin:submit']({preventDefault(){}});
 assert.equal($('operationalShell').hidden,false);
 assert.equal($('password').value,'');
 assert.equal($('goalEditor').hidden,false);
 assert.equal($('importShortcut').hidden,false);
 assert.equal(calls[0].auth,undefined);
 assert.equal(calls[1].auth,'Bearer mock-token');
 await vm.runInContext('publishSnapshot({bb:[[1]],gec:[[2]],sources:{}})',ctx);
 // A carga é integral: ambas preenchidas, limite compartilhado, sem publicar cortes.
 const rpcCount=()=>calls.filter(c=>c.url.endsWith('/painel_import')).length;
 const before=rpcCount();
 assert.match(vm.runInContext('importSummary({bb:[[]],gec:Array(50001).fill([])})',ctx),/50\.001/);
 assert.match(vm.runInContext('importSummary({bb:Array(85000).fill([]),gec:Array(65000).fill([])})',ctx),/150\.000/);
 await assert.rejects(vm.runInContext('publishSnapshot({bb:Array(50001).fill([]),gec:Array(100000).fill([])})',ctx),/150\.001.*150\.000/);
 await assert.rejects(vm.runInContext('publishSnapshot({bb:[],gec:[[1]]})',ctx),/duas bases/);
 await assert.rejects(vm.runInContext("publishSnapshot({bb:[['x'.repeat(20*1024*1024)]],gec:[[1]]})",ctx),/20 MiB/);
 assert.equal(rpcCount(),before);
 assert.match(vm.runInContext("importError({status:400},{code:'22023',message:'Carga superior ao limite da demonstração'})",ctx),/20 MiB/);
 assert(!vm.runInContext("importError({status:400},{code:'22023',message:'contato-privado'})",ctx).includes('contato-privado'));
 ctx.confirm=()=>false;
 await assert.rejects(vm.runInContext('publishSnapshot({bb:[[1]],gec:[[2]]})',ctx),/cancelada/);
 assert.equal(rpcCount(),before);
 ctx.confirm=()=>true;
 assert.equal(remote.revision,1);
 await vm.runInContext("submitGoals([{scope:'lot',name:'Demo',metric:'cpc',target:2}])",ctx);
 assert.equal(remote.goals.length,1);
 role='visualizador';await poll();
 assert.equal($('importShortcut').hidden,true);
 assert.equal($('goalEditor').hidden,true);
 await assert.rejects(vm.runInContext('publishSnapshot({})',ctx),/perfil/);
 await assert.rejects(vm.runInContext("api('/api/import',{state:{},revision:1})",ctx),/autorizado/);
 await $('logout').onclick();
 assert.equal(reloads,1);
 console.log('OK — adaptador: autenticação, token, publicação, metas, mudança de perfil, bloqueio simulado e logout.');
})().catch(e=>{console.error(e);process.exitCode=1});
