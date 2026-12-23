"use strict";
let session=null, refreshTask=null, pollBusy=false;
const loginForm=document.getElementById('supabaseLogin');
const cfg=window.PAINEL_CONFIG||{};
const configured=()=>/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cfg.url||'') && /^sb_publishable_[A-Za-z0-9_-]+$/.test(cfg.publishableKey||'');
function loginMessage(text){$('message').textContent=text}
function clearSession(message){
 session=null;
 // Reload to discard details, transient files, filters and tokens from memory.
 if(!$('operationalShell').hidden){location.reload();return;}
 loginMessage(message||'Faça login novamente.');
}
async function request(path,body,token){
 if(!configured())throw Error('Ambiente ainda não configurado.');
 const headers={'apikey':cfg.publishableKey,'Content-Type':'application/json'};
 if(token)headers.Authorization='Bearer '+token;
 const res=await fetch(cfg.url+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
 const p=await res.json().catch(()=>null);
 if(!res.ok){const err=Error(res.status===401?'Sessão inválida ou credenciais incorretas.':res.status===403||p?.code==='42501'?'Seu perfil não está autorizado a realizar esta ação.':p?.code==='40001'?'Outra atualização ocorreu. Recarregue a página antes de tentar novamente.':p?.code==='22023'?'A carga ou meta não atende aos requisitos definidos.':'Não foi possível concluir a solicitação.');err.status=res.status;err.code=p?.code;throw err;}
 return p;
}
function setSession(p){
 if(!p?.access_token||!p?.refresh_token)throw Error('Sessão não recebida.');
 session={access:p.access_token,refresh:p.refresh_token,expires:Date.now()+Number(p.expires_in||3600)*1000,email:p.user?.email||session?.email||$('email').value};
}
async function accessToken(){
 if(!session)throw Error('Entre com sua conta.');
 if(Date.now()<session.expires-60000)return session.access;
 if(!refreshTask)refreshTask=(async()=>{
  try{const p=await request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh});setSession(p);return session.access;}
  catch(e){clearSession('Sessão expirada. Entre novamente.');throw e;}
  finally{refreshTask=null;}
 })();
 return refreshTask;
}
let shared={role:'loading',username:'',mode:'private',csrf:'',revision:0,version:0,goals:[]}, busy=false;
const metricFlags={acionamento:1,alo:2,cpc:4,acordo:8,extinto:16};
const metricNames={acionamento:'Acionamento',alo:'Alô',cpc:'CPC',acordo:'Acordo / proposta',extinto:'Extinto'};
const isDemo=()=>false;
async function api(path,body){
 const methods={
  '/api/state':['painel_snapshot',{}],
  '/api/version':['painel_version',{}],
  '/api/import':['painel_import',{p_state:body?.state,p_revision:body?.revision}],
  '/api/goals':['painel_goals',{p_goals:body?.goals,p_version:body?.version}]
 };
 if(!methods[path])throw Error('Operação não reconhecida.');
 const [rpc,args]=methods[path];let p;
 try{p=await request('/rest/v1/rpc/'+rpc,args,await accessToken());}
 catch(e){if(e.status===401||e.code==='42501'&&path==='/api/version')clearSession('Acesso encerrado. Entre novamente.');throw e;}
 if(path==='/api/version')return p;
 return {...p,username:session.email,mode:'private'};
}
function applyPayload(p){
 shared={...shared,...p}; state=shared.state;buildModel();initFilters();update();permissionUI();
 $('syncInfo').textContent=shared.updated_at?'Carga: '+new Date(shared.updated_at).toLocaleString('pt-BR'):isDemo()?'Dados inventados para demonstração':'Nenhuma carga publicada';
}
function permissionUI(){
 const allow=['admin','assistente'].includes(shared.role);
 $('sessionInfo').textContent=shared.username+' · '+(isDemo()?'modo fictício':shared.role);
 $('dropZone').hidden=!allow; $('importShortcut').hidden=!allow;
 $('saveSnapshot').hidden=true; $('doImport').disabled=!allow;
 $('goalEditor').hidden=shared.role!=='admin';
 $('logout').hidden=isDemo();
 if(!allow)$('importStatus').textContent=isDemo()?'Demonstração somente leitura. Nenhum dado interno é acessado.':'Seu perfil tem permissão de leitura. Solicite atualização a um administrador ou assistente.';
 if(isDemo()){
  $('modeNotice').classList.remove('hidden');$('modeNotice').textContent='DEMONSTRAÇÃO PÚBLICA — dados, carteiras e operadores totalmente fictícios.';
 }
}
async function publishSnapshot(next){
 if(!['admin','assistente'].includes(shared.role))throw Error('Seu perfil não pode importar.');
 if(!confirm('Confirme: estas duas bases são inteiramente fictícias e substituem a última carga de teste.'))throw Error('Atualização cancelada.');
 busy=true;try{const p=await api('/api/import',{state:next,revision:shared.revision});applyPayload(p);resetQueue();update();}finally{busy=false;}
}
function renderPerformance(){
 if(typeof $!=='function'||!$('goalTable'))return;
 const rows=filtered;
 const summary=[['NPJ no recorte',rows.length],['Com acionamento',count(rows,r=>known(r,1))],['Com CPC',count(rows,r=>known(r,4))],['Acordo / proposta',count(rows,r=>known(r,8))]];
 $('performanceKpis').innerHTML=summary.map(([name,v])=>metric(name,N(v),'NPJ distintos · base atual')).join('');
 const groupTable=(field)=>{
  let groups=new Map();
  for(const r of rows){let k=field(r)||'Não identificado';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
  return safeTable(['Grupo','NPJ','Vínculo','Acionados','Alô','CPC','Acordo / proposta','Extinto'],[...groups].sort((a,b)=>b[1].length-a[1].length).map(([name,rr])=>[E(name),N(rr.length),P(count(rr,r=>r.gRows>0),rr.length),...[1,2,4,8,16].map(m=>N(count(rr,r=>known(r,m))))]));
 };
 $('performanceLots').innerHTML=groupTable(r=>r.lot);
 $('performanceOperators').innerHTML=groupTable(r=>r.g?.[6]);
 const goals=shared.goals||[];
 $('goalTable').innerHTML=safeTable(['Grupo','Indicador','Realizado','Meta','Atingimento','Faltam',...(shared.role==='admin'?['Ação']:[])],goals.map((g,i)=>{
  const rr=model.rows.filter(r=>g.scope==='lot'?r.lot===g.name:r.g?.[6]===g.name);
  const actual=count(rr,r=>known(r,metricFlags[g.metric]));
  return [E((g.scope==='operator'?'Operador: ':'Carteira: ')+g.name),E(metricNames[g.metric]),N(actual),N(g.target),P(actual,g.target),N(Math.max(g.target-actual,0)),...(shared.role==='admin'?['<button class="btn" data-delete-goal="'+i+'">Remover</button>']:[])];
 }));
 updateGoalNames();
}
function updateGoalNames(){
 if(typeof $!=='function'||!$('goalName'))return;
 const scope=$('goalScope').value;let names=[...new Set(model.rows.map(r=>scope==='lot'?r.lot:r.g?.[6]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
 setOptions('goalName',names.map(n=>[n,n]),'Selecione');
}
async function submitGoals(goals){
 busy=true;try{applyPayload(await api('/api/goals',{goals,version:shared.version}));$('goalStatus').textContent='Metas atualizadas.';}catch(e){$('goalStatus').textContent=e.message;}finally{busy=false;}
}
if(loginForm){
 // Deny interface actions until server confirms the role. API enforces roles independently.
 permissionUI();
 $('logout').onclick=async()=>{try{if(session)await request('/auth/v1/logout',{},session.access);}catch(e){}finally{clearSession();}};
 $('goalScope').onchange=updateGoalNames;
 $('goalForm').onsubmit=async e=>{
  e.preventDefault();if(busy||shared.role!=='admin')return;
  let g={scope:$('goalScope').value,name:$('goalName').value,metric:$('goalMetric').value,target:Number($('goalTarget').value)};
  await submitGoals([...shared.goals.filter(x=>!(x.scope===g.scope&&x.name===g.name&&x.metric===g.metric)),g]);
 };
 $('goalTable').addEventListener('click',async e=>{
  let b=e.target.closest('[data-delete-goal]');if(!b||busy||shared.role!=='admin')return;
  if(confirm('Remover esta meta?'))await submitGoals(shared.goals.filter((_,i)=>i!==Number(b.dataset.deleteGoal)));
 });
 if(!configured()){
  $('loginButton').disabled=true;
  loginMessage('Integração pendente: o projeto Supabase precisa ser conectado e configurado.');
 }
 loginForm.addEventListener('submit',async e=>{
  e.preventDefault();const btn=$('loginButton');btn.disabled=true;loginMessage('Verificando acesso…');
  try{
   setSession(await request('/auth/v1/token?grant_type=password',{email:$('email').value.trim(),password:$('password').value}));
   $('password').value='';
   applyPayload(await api('/api/state'));
   $('loginScreen').hidden=true;$('operationalShell').hidden=false;loginMessage('');
  }catch(err){session=null;$('password').value='';loginMessage(err.message||'Não foi possível entrar.');}
  finally{btn.disabled=!configured();}
 });
 setInterval(async()=>{
  if(!session||busy||pollBusy||$('doImport').disabled&&['admin','assistente'].includes(shared.role))return;
  pollBusy=true;
  try{const result=await api('/api/version');if(result.version!==shared.version||result.role!==shared.role)applyPayload(await api('/api/state'));}
  catch(e){$('syncInfo').textContent='Conexão indisponível. Dados podem estar desatualizados.';}
  finally{pollBusy=false;}
 },30000);
}
