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
// Corresponde à validação do par em painel_private.validate_snapshot.
let readingFiles=false;
const importRowLimit=150000;
const importByteLimit=20*1024*1024;
function importSummary(next){
 const bb=next?.bb?.length||0, crm=next?.gec?.length||0;
 const fmt=n=>n.toLocaleString('pt-BR');
 const lines=n=>fmt(n)+(n===1?' linha':' linhas');
 const summary='BB: '+lines(bb)+' · CRM: '+lines(crm)+' · Total: '+fmt(bb+crm)+'.';
 if(!bb||!crm)throw Error(summary+' Selecione as duas bases com pelo menos uma linha de dados em cada.');
 if(bb+crm>importRowLimit)throw Error(summary+' O limite é de '+fmt(importRowLimit)+' linhas somando as duas bases. Nada foi enviado. Confira o período e as linhas extras das exportações.');
 // O JSONB do PostgreSQL inclui espaços e pode ser maior que o JSON compacto do navegador.
 if(new Blob([JSON.stringify(next)]).size>importByteLimit)throw Error(summary+' As bases processadas ultrapassam 20 MiB. Nada foi enviado. Revise o período das exportações.');
 return summary;
}
function importError(res,p){
 if(res.status===413)return 'O servidor não aceitou o tamanho do envio. Confira o volume das duas bases.';
 if(p?.code==='57014')return 'O servidor excedeu o tempo de validação. Recarregue a página e confira a última carga antes de tentar novamente.';
 if(p?.code!=='22023')return '';
 const msg=p?.message;
 if(msg==='Importe duas bases entre 1 e 50.000 linhas')return 'O servidor ainda usa o limite anterior de 50.000 linhas por base. Recarregue o painel antes de tentar novamente.';
 if(msg==='Carga superior ao limite da demonstração')return 'Os dados processados no banco excederam o limite de 20 MiB. Revise o período das exportações.';
 if(msg==='As duas bases juntas ultrapassam 100.000 linhas.')return 'O servidor ainda está na versão de 100.000 linhas. Recarregue o painel e confira a versão antes de tentar novamente.';
 if(msg==='As duas bases juntas ultrapassam 150.000 linhas.'||msg==='Importe as duas bases com pelo menos uma linha de dados em cada.')return msg;
 if(msg==='Data CRM inválida')return 'Confira as datas de acionamento do CRM. Há uma data inválida.';
 if(msg==='Chaves inválidas')return 'Confira as chaves das duas bases. Não foram encontradas chaves válidas em ambas.';
 if(msg==='Campo CRM inválido'||msg==='Linha CRM inválida')return 'Verifique o layout do CRM, os horários e os tamanhos dos campos.';
 if(msg==='Dimensão BB inválida'||msg==='Linha BB inválida')return 'Verifique o layout BB, as chaves e os tamanhos dos campos.';
 return 'Confira as colunas e os formatos das duas bases. O servidor recusou a validação.';
}
async function request(path,body,token){
 if(!configured())throw Error('Ambiente ainda não configurado.');
 const headers={'apikey':cfg.publishableKey,'Content-Type':'application/json'};
 if(token)headers.Authorization='Bearer '+token;
 const res=await fetch(cfg.url+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
 const p=await res.json().catch(()=>null);
 if(!res.ok){
  const detail=path==='/rest/v1/rpc/painel_import'?importError(res,p):'';
  const err=Error(detail||(res.status===401?'Sessão inválida ou credenciais incorretas.':res.status===403||p?.code==='42501'?'Seu perfil não está autorizado a realizar esta ação.':p?.code==='40001'?'Outra atualização ocorreu. Recarregue a página antes de tentar novamente.':p?.code==='22023'?'A carga ou meta não atende aos requisitos definidos.':'Não foi possível concluir a solicitação.'));
  err.status=res.status;err.code=p?.code;throw err;
 }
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
 $('saveSnapshot').hidden=true; $('doImport').disabled=!allow||readingFiles; $('checkImport').disabled=!allow||readingFiles;
 $('goalEditor').hidden=shared.role!=='admin';
 $('logout').hidden=isDemo();
 if(!allow)$('importStatus').textContent=isDemo()?'Demonstração somente leitura. Nenhum dado interno é acessado.':'Seu perfil tem permissão de leitura. Solicite atualização a um administrador ou assistente.';
 if(isDemo()){
  $('modeNotice').classList.remove('hidden');$('modeNotice').textContent='DEMONSTRAÇÃO PÚBLICA — dados, carteiras e operadores totalmente fictícios.';
 }
}
async function publishSnapshot(next){
 if(!['admin','assistente'].includes(shared.role))throw Error('Seu perfil não pode importar.');
 const summary=importSummary(next);
 if(!confirm(summary+'\n\nConfirme: estas duas bases são inteiramente fictícias e substituem a última carga de teste.'))throw Error(summary+' Atualização cancelada na confirmação. Nada foi enviado.');
 $('importStatus').textContent=summary+' Validando no servidor…';
 busy=true;
 try{
  let p;
  try{p=await api('/api/import',{state:next,revision:shared.revision});}
  catch(e){throw Error(summary+' '+e.message);}
  applyPayload(p);resetQueue();update();
 }finally{busy=false;}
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
