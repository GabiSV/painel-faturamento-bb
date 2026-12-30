"use strict";
const fs=require("fs"),vm=require("vm"),assert=require("assert").strict;
const root=require('node:path').resolve(__dirname,'..','operacional');
const html=fs.readFileSync(root+'/index.html','utf8');
for(const id of ['files','secondFile','doImport','checkImport','importStatus'])assert.ok(html.includes('id="'+id+'"'));
const seed=html.match(/<script id="seed" type="application\/json">([^<]*)<\/script>/)[1];
const els=new Map(),hooks={},modal=[],imports=[];
const get=id=>{if(!els.has(id))els.set(id,{value:'',hidden:id==='operationalShell',textContent:id==='seed'?seed:'',innerHTML:'',options:[],classList:{add(){},remove(){},toggle(){}},addEventListener(name,cb){hooks[id+':'+name]=cb},removeAttribute(){},setAttribute(){}});return els.get(id)};
const doc={body:{dataset:{mode:'supabase-dev'}},getElementById:get,addEventListener(){},querySelectorAll(){return []}};
let role='assistente',confirmar=true,fail=null,active={state:JSON.parse(seed),revision:2,version:2,goals:[],updated_at:null};
const c=vm.createContext({document:doc,window:{scrollTo(){},PAINEL_CONFIG:{url:'https://mock.supabase.co',publishableKey:'sb_publishable_fake'}},console,TextDecoder,TextEncoder,Blob,Response,DecompressionStream,Date,Map,Set,File,setTimeout,setInterval(){},confirm:s=>(modal.push(s),confirmar),fetch:async(url,o)=>{
 let r,ok=true,status=200;
 if(url.includes('/auth/v1/token?'))r={access_token:'fake',refresh_token:'fake-refresh',expires_in:3600,user:{email:'teste@example.invalid'}};
 else if(url.endsWith('/painel_import')){
  const tx=JSON.parse(o.body);imports.push([tx.p_state.bb.length,tx.p_state.gec.length,tx.p_revision]);
  if(fail){r=fail;ok=false;status=400}else{assert.equal(tx.p_revision,active.revision);active={...active,state:tx.p_state,revision:active.revision+1,version:active.version+1};r={...active,role}}
 }else if(url.endsWith('/painel_snapshot'))r={...active,role};
 else throw Error('Chamada inesperada');
 return {status,ok,json:async()=>r};
}});
const run=src=>vm.runInContext(src,c);
run(fs.readFileSync(root+'/assets/app.js','utf8'));run(fs.readFileSync(root+'/assets/shared.js','utf8'));
const bb=run('headersBB.join(";")'),crm=run('headersG.join(";")');

// Executar com Node 22+. Nenhuma conexão ou arquivo externo.
const fileBB=new File([bb+'\n876;A;Ativo;Civil;Teste;Ativo;100\n'],'teste-bb.csv');
const fileCRM=new File([crm+'\n876000;TESTE;;2026-12-01;Demo\n'],'teste-crm.csv');
function choose(id,...files){get(id).files=files;get(id).onchange()}
async function check(pattern){
 const before=JSON.stringify(active),calls=imports.length,confirms=modal.length;
 await get('checkImport').onclick();
 assert.match(get('importStatus').textContent,pattern);
 assert.equal(JSON.stringify(active),before);assert.equal(imports.length,calls);assert.equal(modal.length,confirms);
}
(async()=>{
 await hooks['supabaseLogin:submit']({preventDefault(){}});
 choose('files',fileBB);await check(/Falta a base CRM/);
 choose('secondFile',fileBB);await check(/duplicada/);
 choose('secondFile',fileCRM);await check(/Total: 2\./);
 assert(!get('importStatus').textContent.includes('teste-bb.csv'));
 await get('doImport').onclick();assert.deepEqual(imports,[[1,1,2]]);assert.equal(active.revision,3);
 choose('secondFile');choose('files',fileCRM);await check(/Falta a base BB/);
 choose('files',fileCRM,fileBB);await check(/Nada foi enviado/);
 confirmar=false;await get('doImport').onclick();assert.match(get('importStatus').textContent,/cancelada/);assert.equal(imports.length,1);
 choose('files',new File([bb+'\n','876;A;Ativo;Civil;Teste;Ativo;100\n'.repeat(38802)],'carteira.csv'),
  new File([crm+'\n','876000;TESTE;;2026-12-01;Demo\n'.repeat(64548)],'crm.csv'));
 await check(/38\.802.*64\.548.*103\.350/);
 assert.equal(get('importStatus').className,'status ok');
 choose('files',fileBB,new File([crm+'\n','876000;TESTE;;2026-12-01;Demo\n'.repeat(150000)],'grande.csv'));
 await check(/150\.001.*150\.000/);
 choose('files',fileBB,fileCRM);run("shared.role='visualizador';permissionUI()");
 assert.ok(get('checkImport').disabled);assert.ok(get('doImport').disabled);
 await check(/perfil não pode/);await get('doImport').onclick();assert.equal(imports.length,1);
 console.log('OK: seleção em dois campos e simultânea, ausência e duplicidade, limite, conferência sem envio, confirmação, perfil.');
})().catch(err=>{console.error(err);process.exitCode=1});
