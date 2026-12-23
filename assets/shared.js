"use strict";
const loginForm=document.getElementById('login');
if(loginForm){
 loginForm.addEventListener('submit',async e=>{
   e.preventDefault();const btn=loginForm.querySelector('button');btn.disabled=true;
   try{
    const res=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:document.getElementById('username').value,password:document.getElementById('password').value})});
    const p=await res.json();if(!res.ok)throw Error(p.error);location.assign('/');
   }catch(err){document.getElementById('message').textContent=err.message||'Não foi possível entrar.';btn.disabled=false;}
 });
}
let shared={role:'loading',username:'',mode:'private',csrf:'',revision:0,version:0,goals:[]}, busy=false;
const metricFlags={acionamento:1,alo:2,cpc:4,acordo:8,extinto:16};
const metricNames={acionamento:'Acionamento',alo:'Alô',cpc:'CPC',acordo:'Acordo / proposta',extinto:'Extinto'};
const isDemo=()=>String(document.body.dataset.mode||'').startsWith('demo');
async function api(path,body){
 const opt={cache:'no-store',credentials:'same-origin'};
 if(body!==undefined)Object.assign(opt,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':shared.csrf},body:JSON.stringify(body)});
 const res=await fetch(path,opt);
 if(res.status===401&&!isDemo()){location.assign('/');throw Error('Sessão expirada.');}
 const p=await res.json();if(!res.ok)throw Error(p.error||'Falha de comunicação.');return p;
}
function applyPayload(p){
 shared={...shared,...p}; state=shared.state;buildModel();initFilters();update();permissionUI();
 $('syncInfo').textContent=shared.updated_at?'Carga: '+new Date(shared.updated_at).toLocaleString('pt-BR')+' · '+shared.updated_by:isDemo()?'Dados inventados para demonstração':'Nenhuma carga publicada';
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
  $('modeNotice').classList.remove('hidden');$('modeNotice').textContent='DEMONSTRAÇÃO PÚBLICA V4 — dados, carteiras e operadores totalmente fictícios.';
 }
}
async function publishSnapshot(next){
 if(!['admin','assistente'].includes(shared.role))throw Error('Seu perfil não pode importar.');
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
if(!loginForm&&document.body.dataset.mode){
 // Deny interface actions until server confirms the role. API enforces roles independently.
 permissionUI();
 $('logout').onclick=async()=>{await api('/api/logout',{});location.assign('/');};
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
 (async()=>{
  try{if(document.body.dataset.mode==='demo-static'){applyPayload({mode:'demo',role:'demo',username:'Demonstração',state:JSON.parse($('seed').textContent),goals:JSON.parse($('demoGoals').textContent),version:0,revision:0});}else{applyPayload(await api(isDemo()?'/api/demo':'/api/state'));}}
  catch(e){$('modeNotice').classList.remove('hidden');$('modeNotice').textContent='Não foi possível carregar a sessão: '+e.message;}
 })();
 if(!isDemo())setInterval(async()=>{
  if(busy||$('doImport').disabled&&['admin','assistente'].includes(shared.role))return;
  try{const result=await api('/api/version');if(result.version!==shared.version)applyPayload(await api('/api/state'));}
  catch(e){$('syncInfo').textContent='Conexão indisponível. Dados exibidos podem estar desatualizados.';}
 },30000);
}
