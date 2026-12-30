"use strict";
const $=id=>document.getElementById(id);
const N=n=>Number(n||0).toLocaleString('pt-BR');
const P=(a,b)=>b?(100*a/b).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%':'—';
const M=n=>n===null||n===undefined?'—':Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const S=v=>String(v??'').trim();
const norm=v=>S(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const day=v=>v? v.split('-').reverse().join('/'):'—';
const digits=v=>{
 let x=S(v);
 const sci=x.match(/^(\d+)(?:\.(\d+))?[eE]\+?(\d+)$/);
 if(sci){const a=sci[1],b=sci[2]||'',exp=Number(sci[3]);if(exp>30)return '';const digits=a+b,pos=a.length+exp;if(pos<digits.length&&/[^0]/.test(digits.slice(pos)))return '';x=digits.slice(0,pos).padEnd(pos,'0')}
 if(/^\d+\.0+$/.test(x))x=x.split('.')[0];
 if(!/^[\d. /-]+$/.test(x))return '';
 return x.replace(/\D/g,'')
};
const key=v=>digits(v).replace(/^0+/,'');
const bbKey=v=>{const k=key(v);return k?k+'000':''};
const op=v=>['','0','#N/A','-'].includes(S(v))?'':S(v);
const bad=m=>!!(m&32);
const flags=m=>[1,2,4,8,16].map(x=>!!(m&x));
const stageNames=['Sem acionamento','Acionado sem Alô','Alô sem CPC','CPC sem acordo','Acordo / proposta','Extinto','Sem classificação'];
const stageColors=['#bc4050','#d99532','#4a9cc7','#2b69b5','#168b7c','#6d8496','#99a6b2'];
const stageClasses=['red','amber','blue','blue','teal','gray','gray'];
const priorities=[
 ['Validar acordo / evento faturável','Pesquisa de acordo/proposta sinalizada no CRM; conferir documentação e evento elegível.','#14877a'],
 ['Avançar negociação','CPC ou sinal de negociação no Gecobi; revisar próximos passos.','#236db9'],
 ['Qualificar contato','Alô registrado sem CPC; confirme a parte e a viabilidade.','#459bc6'],
 ['Acionar carteira','Sem sinal de acionamento nas linhas reconhecidas do CRM; confirmar antes de atuar.','#bd4250'],
 ['Revisar canal de contato','Acionado sem Alô; revisar canal e estratégia de contato.','#c68b26'],
 ['Validar base','Sem vínculo, categoria não mapeada ou múltiplos lotes; revisar a origem.','#828fa1'],
 ['Validar encerramento','Pesquisa EXTINTO registrada no CRM; conferir encerramento e eventual elegibilidade.','#6c879b']
];
const stageOf=(m,valid)=>!valid?6:m&16?5:m&8?4:m&4?3:m&2?2:m&1?1:0;
const actionOf=r=>{
 if(r.stage===5)return 6;if(r.stage===6)return 5;if(r.stage===4)return 0;
 const q=norm(r.g?.[3]); if(r.stage===3||q.includes('NEGOCIACAO EM ANDAMENTO')||q.includes('PROPOSTA FORMALIZADA')||q.includes('NEGOCIACAO FECHADA'))return 1;
 return r.stage===2?2:r.stage===0?3:4;
};
const age=(ref,date)=>date&&ref?Math.max(0,Math.round((Date.parse(ref+'T00:00:00Z')-Date.parse(date+'T00:00:00Z'))/86400000)):null;
const formatAge=a=>a===null?'Sem data':N(a)+' d';
const known=(r,bit)=>!!(r.mask&bit);
const group=(rows,field)=>{const map=new Map; for(const r of rows){const k=field(r)||'Não informado';map.set(k,(map.get(k)||0)+1)}return [...map].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]),'pt-BR'))};
const label=(v,c='gray')=>'<span class="label '+c+'">'+E(v)+'</span>';
const table=(headers,rows)=>'<table><thead><tr>'+headers.map((h,i)=>'<th class="'+(i?'num':'')+'">'+E(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((x,i)=>'<td class="'+(i?'num':'')+'">'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
const safeTable=(headers,rows)=>table(headers,rows.length?rows:[['Nenhum dado',...headers.slice(1).map(()=> '—')]]);
const count=(arr,f)=>arr.reduce((n,x)=>n+(f(x)?1:0),0);
let state=JSON.parse($('seed').textContent), model, currentPage='overview', queuePage=0, filtered=[], queueRows=[];
const pageSize=50;
function buildModel(){
 const bm=new Map,gm=new Map;
 let badG=0,noBB=0,noG=0,ref='',min='',missingValue=0,auditGCnt=0,auditGDiff=0,auditBBCnt=0,auditBBDiff=0,auditBBExactDiff=0,auditKeyCnt=0,auditKeyDiff=0;
 const auditByFlag=[0,0,0,0,0];
 for(const a of state.bb){
  if(a[6]===null)missingValue++;
  if(a[9]){auditKeyCnt++;if(a[9]!==a[0])auditKeyDiff++}
  if(!a[0]){noBB++;continue}
  let r=bm.get(a[0]);
  if(!r){r={key:a[0],r:a,rows:0,lots:new Set,legacyMasks:[]};bm.set(a[0],r)}
  r.rows++;if(norm(a[1]))r.lots.add(norm(a[1]));
  if(typeof a[7]==='number')r.legacyMasks.push(a[7]);
  if(a[6]!==null&&(r.r[6]===null||a[6]>r.r[6]))r.r=a;
 }
 const unknownCategories=new Map;
 for(const g of state.gec){
  g[7]=classifyCRM(g[2],g[3]);
  if(typeof g[10]==='number'){auditGCnt++;if((g[7]&31)!==g[10])auditGDiff++}
  if(bad(g[7])){
   badG++;
   const name=g[3]?'PESQUISA: '+g[3]:'ULT_ACION: '+(g[2]||'(vazio)');
   unknownCategories.set(name,(unknownCategories.get(name)||0)+1);
  }
  if(g[4]){if(g[4]>ref)ref=g[4];if(!min||g[4]<min)min=g[4]}
  if(!g[0]){noG++;continue}
  if(!gm.has(g[0]))gm.set(g[0],[]);gm.get(g[0]).push(g);
 }
 const rows=[];
 for(const r of bm.values()){
  const a=r.r;
  Object.assign(r,{lot:a[1]||'Não informado',legal:a[2]||'Não informado',nature:a[3]||'Não informado',matter:a[4]||'Não informado',value:a[6],polo:a[5]||'Não informado',operatorBB:''});
  const gs=gm.get(r.key)||[];
  r.gRows=gs.length;r.accepted=gs.length;r.gValid=0;r.gUnknown=0;r.g=null;r.mask=0;r.exactMask=0;r.exactCount=0;r.normalizedCount=0;
  r.hasProposal=false;r.hasClosed=false;r.hasGenerated=false;
  const signals=new Set();
  for(const g of gs){
   const exact=g[9]===r.key;
   if(exact)r.exactCount++;else r.normalizedCount++;
   if(bad(g[7]))r.gUnknown++;
   else{
    // Equivalent to five SUMIFS >= 1 formulas, including simultaneous signals.
    r.mask|=g[7]&31;r.gValid++;signals.add(g[7]&31);
    if(exact)r.exactMask|=g[7]&31;
   }
   const c=crmCategory(g[2],g[3]);
   if(c==='ACORDO PROPOSTA FORMALIZADA'||c==='PESQUISAS ACORDO PROPOSTA FORMALIZADA')r.hasProposal=true;
   if(c==='ACORDO NEGOCIACAO FECHADA'||c==='PESQUISAS ACORDO NEGOCIACAO FECHADA')r.hasClosed=true;
   if(c==='GERACAO DE ACORDO')r.hasGenerated=true;
   const sort=g[4]?g[4]+'T'+g[5]:'',old=r.g?.[4]?r.g[4]+'T'+r.g[5]:'';
   if(!r.g||sort>old)r.g=g;
  }
  r.matchMode=!gs.length?'Sem vínculo':r.exactCount&&r.normalizedCount?'Exato + normalizado':r.exactCount?'Exato':'Normalizado';
  r.link=!gs.length?'Sem vínculo':r.lots.size>1?'NPJ em múltiplos lotes':r.matchMode;
  r.reason=!gs.length?'Sem FATURA correspondente':r.lots.size>1?'NPJ em múltiplos lotes BB':r.gUnknown?'Categoria CRM não mapeada':'Classificação válida';
  r.valid=!!gs.length&&!r.gUnknown&&r.lots.size<=1;
  r.stage=stageOf(r.mask,r.valid);
  r.mixed=signals.size>1;
  r.legacyDiff=r.legacyMasks.length?r.legacyMasks.some(m=>m!==r.mask):null;
  for(const m of r.legacyMasks){
   auditBBCnt++;
   if(m!==r.mask){auditBBDiff++;for(let j=0;j<5;j++)if((m^r.mask)&(1<<j))auditByFlag[j]++}
   if(m!==r.exactMask)auditBBExactDiff++;
  }
  r.age=age(ref,r.g?.[4]);r.priority=actionOf(r);
  rows.push(r);
 }
 model={rows,ref,min,bbKeys:bm.size,gKeys:gm.size,noBB,noG,badG,missingValue,rawMatch:count(rows,r=>r.gRows>0),foreignKeys:count([...gm.keys()],k=>!bm.has(k)),multiBB:count(rows,r=>r.rows>1),multiG:count([...gm.values()],a=>a.length>1),multiLotBB:count(rows,r=>r.lots.size>1),unknownCategories:[...unknownCategories].sort((a,b)=>b[1]-a[1]),auditGCnt,auditGDiff,auditBBCnt,auditBBDiff,auditBBExactDiff,auditKeyCnt,auditKeyDiff,auditByFlag};
 $('refDate').textContent=day(ref);
}
function setOptions(id,items,placeholder='Todos',preserve=true){
 const el=$(id), prev=preserve?el.value:'';
 el.innerHTML='<option value="">'+E(placeholder)+'</option>'+items.map(x=>'<option value="'+E(x[0])+'">'+E(x[1])+'</option>').join('');
 if([...el.options].some(o=>o.value===prev))el.value=prev;
}
function initFilters(){
 for(const field of ['lot','polo','matter','legal'])setOptions(field,[...new Set(model.rows.map(r=>r[field]))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(v=>[v,v]));
 setOptions('priority',priorities.map((p,i)=>[i,p[0]]),'Todas');
 setOptions('stage',stageNames.map((p,i)=>[i,p]),'Todos');
}
function getFiltered(){
 return model.rows.filter(r=>['lot','polo','matter','legal'].every(f=>!$(f).value||$(f).value===r[f]));
}
function metric(title,value,sub,color='blue'){return '<div class="card metric '+color+'"><div class="k-title">'+E(title)+'</div><div class="value">'+E(value)+'</div><div class="k-sub">'+E(sub)+'</div></div>'}
function barRow(name,value,base,color,action='',suffix=''){
 const pct=base?Math.min(100,100*value/base):0;
 return '<button type="button" class="bar-row" '+(action?'data-action="'+E(action)+'"':'disabled style="cursor:default;opacity:1"')+' aria-label="'+E(name+': '+N(value))+'"><span>'+E(name)+'</span><span class="track"><span class="fill" style="width:'+pct+'%;background:'+color+'"></span></span><span class="bar-num">'+N(value)+(suffix?' '+E(suffix):'')+'</span></button>';
}
function groupBars(el,groups,base,color='#2b79ba',max=8){
 $(el).innerHTML=groups.length?groups.slice(0,max).map(([k,v])=>barRow(k,v,base,color)).join(''):'<p class="empty">Nenhum registro disponível.</p>';
}
function update(){
 filtered=getFiltered();
 $('scope').textContent=N(filtered.length)+' de '+N(model.rows.length)+' NPJ BB distintos no recorte · '+N(filtered.reduce((a,r)=>a+r.rows,0))+' linhas BB';
 if(currentPage==='overview') renderOverview();
 if(currentPage==='queue') renderQueue();
 if(currentPage==='diagnostic') renderDiagnostic();
 if(currentPage==='import') renderSources();
 if(currentPage==='performance' && typeof renderPerformance==='function')renderPerformance();
}
function renderOverview(){
 const n=filtered.length, stages=stageNames.map((_,i)=>count(filtered,r=>r.stage===i)), p=priorities.map((_,i)=>count(filtered,r=>r.priority===i));
 const cA=count(filtered,r=>known(r,1)), cAl=count(filtered,r=>known(r,2)), cC=count(filtered,r=>known(r,4)), cAc=count(filtered,r=>known(r,8)), matches=count(filtered,r=>r.accepted>0);
 $('kpis').innerHTML=[
  metric('NPJ únicos BB',N(n),N(filtered.reduce((a,r)=>a+r.rows,0))+' linhas do analítico','blue'),
  metric('Cobertura de acionamento',P(cA,n),N(cA)+' com sinal calculado','teal'),
  metric('Oportunidades avançadas',N(p[1]),'Negociação / CPC sem sinal de acordo','amber'),
  metric('Acordos a validar',N(p[0]),'Sinal de acordo ou proposta, a validar','teal'),
  metric('Sem acionamento',N(stages[0]),N(stages[6])+' NPJ pendentes de classificação','red'),
  metric('Alô registrado',P(cAl,n),N(cAl)+' NPJ · sinal CRM','blue'),
  metric('CPC registrado',P(cC,n),N(cC)+' NPJ · sinal CRM','blue'),
  metric('Vínculo com Gecobi',P(matches,n),N(matches)+' NPJ com FATURA correspondente','teal')
 ].join('');
 $('stageBars').innerHTML=stageNames.map((k,i)=>barRow(k,stages[i],n,stageColors[i],'stage:'+i)).join('');
 $('priorityList').innerHTML=priorities.slice(0,5).map(([name,desc,c],i)=>'<button class="priority-row" data-action="priority:'+i+'"><span class="stripe" style="background:'+c+'"></span><span><strong>'+E(name)+'</strong><small>'+E(desc)+'</small></span><span class="quantity">'+N(p[i])+'<small>NPJ</small></span></button>').join('');
 const lots=group(filtered,r=>r.lot).map(([k,v])=>{const rr=filtered.filter(r=>r.lot===k);return [E(k),N(v),N(count(rr,r=>r.stage===0)),P(count(rr,r=>known(r,1)),v),P(count(rr,r=>known(r,2)),v),P(count(rr,r=>known(r,4)),v),N(count(rr,r=>known(r,8))),N(count(rr,r=>r.priority===1)),N(count(rr,r=>r.priority===0)),P(count(rr,r=>r.accepted>0),v)]});
 $('lotTable').innerHTML=safeTable(['Lote','NPJ','Sem ação','Acionamento','Alô','CPC','Acordo','Avançar negociação','Validar acordo','Vínculo Gecobi'],lots);
 const leg=group(filtered,r=>r.legal).map(([k,v])=>{const a=filtered.filter(r=>r.legal===k);return [E(k),N(v),N(count(a,r=>r.priority===3)),N(count(a,r=>r.priority===4)),N(count(a,r=>r.priority===2)),N(count(a,r=>r.priority===1)),N(count(a,r=>r.priority===0))]});
 $('legalTable').innerHTML=safeTable(['Situação representativa','NPJ','Acionar','Revisar contato','Qualificar','Negociar','Validar acordo'],leg);
 const biggest=[0,1,2,3,6].sort((a,b)=>stages[b]-stages[a])[0];
  $('topInsight').innerHTML=n?(stages[biggest]?'<strong>Maior gargalo por volume: '+E(stageNames[biggest])+'</strong><br>'+N(stages[biggest])+' NPJ ('+E(P(stages[biggest],n))+') no estágio. Direcione a análise por lote e situação, sem interpretar o volume como valor financeiro.':'Nenhum NPJ nos estágios iniciais ou pendentes. Revise os sinais de acordo e extinção.'):state.bb.length?'Nenhum NPJ no recorte selecionado.':'Nenhuma base BB carregada. Selecione Atualizar bases para importar os analíticos.';

 const open=filtered.filter(r=>r.stage!==4&&r.stage!==5&&r.stage!==6);
 const res=group(open.filter(r=>r.g?.[3]),r=>r.g[3].replace(/^ACORDO - /,'')).slice(0,6);
 groupBars('researchBars',res,Math.max(1,...res.map(a=>a[1])),'#258c82');
 const ages=[['0–6 dias',r=>r.age<7],['7–14 dias',r=>r.age>=7&&r.age<15],['15–29 dias',r=>r.age>=15&&r.age<30],['30 dias ou mais',r=>r.age>=30]];
 const dated=open.filter(r=>r.age!==null);
 $('ageBars').innerHTML=ages.map(([k,f],i)=>barRow(k,count(dated,f),dated.length,['#278f7d','#519bbb','#d19b38','#b74750'][i])).join('');
 $('ageNote').textContent=N(open.length-dated.length)+' NPJ abertos sem data válida (inclui ausência de vínculo). A idade não mede tempo desde todos os contatos.';
}
function queueFilter(){
 const priority=$('priority').value,stage=$('stage').value,aging=$('aging').value,q=norm($('search').value),review=$('review').value;
 const needsReview=r=>!review||(review==='normalized'?r.matchMode==='Normalizado':review==='mixed'?r.matchMode==='Exato + normalizado':review==='unlinked'?!r.gRows:review==='unknown'?!!r.gUnknown:review==='legacy'?r.legacyDiff===true:review==='multilot'?r.lots.size>1:true);
 const data=filtered.filter(r=>needsReview(r)&&(priority===''||r.priority===+priority)&&(stage===''||r.stage===+stage)&&(!aging||(aging==='none'?r.age===null:r.age!==null&&r.age>=+aging))&&(!q||norm(r.key).includes(q)||norm(r.g?.[6]||r.operatorBB).includes(q)));
 const value=r=>r.value===null?-Infinity:r.value;
 const d=(a,b)=>value(b)-value(a)||((b.age??-1)-(a.age??-1))||a.key.localeCompare(b.key);
 const options={priority:(a,b)=>a.priority-b.priority||d(a,b),value:d,oldest:(a,b)=>(b.age??-1)-(a.age??-1)||d(a,b),recent:(a,b)=>(a.age??Infinity)-(b.age??Infinity)||d(a,b),npj:(a,b)=>a.key.localeCompare(b.key,'pt-BR',{numeric:true})};
 return data.sort(options[$('order').value]||options.priority);
}
function renderQueue(){
 queueRows=queueFilter();const pages=Math.max(1,Math.ceil(queueRows.length/pageSize));queuePage=Math.min(queuePage,pages-1);
 const slice=queueRows.slice(queuePage*pageSize,(queuePage+1)*pageSize), knownValue=count(queueRows,r=>r.value!==null);
 $('queueSummary').innerHTML='<span><strong>'+N(queueRows.length)+'</strong> NPJ na fila</span><span><strong>'+N(knownValue)+'</strong> com valor de causa informado</span><span><strong>'+N(count(queueRows,r=>r.age===null))+'</strong> sem data Gecobi</span>';
 $('queueBody').innerHTML=slice.length?slice.map(r=>'<tr><td><button class="table-action" data-key="'+E(r.key)+'">'+E(r.key)+'</button><div class="mini">'+N(r.rows)+' linha(s) BB</div></td><td>'+E(r.lot)+'<div class="mini">'+E(r.legal)+'</div></td><td>'+label(stageNames[r.stage],stageClasses[r.stage])+'</td><td>'+E(priorities[r.priority][0])+'</td><td class="num">'+E(M(r.value))+'</td><td>'+E(r.g?.[2]||'—')+'<div class="mini">'+E(r.g?.[3]||'')+'</div></td><td>'+E(day(r.g?.[4]))+' · '+E(formatAge(r.age))+'<div class="mini">'+E(r.g?.[6]||'Sem operador Gecobi')+'</div></td><td>'+label(r.link,r.link==='Exato'?'teal':r.accepted?'amber':'gray')+(r.stage===6?'<div class="mini">'+E(r.reason)+'</div>':'')+'</td></tr>').join(''):'<tr><td colspan="8" class="empty">Nenhum NPJ corresponde aos filtros.</td></tr>';
 $('pagerLabel').textContent=queueRows.length?'Página '+N(queuePage+1)+' de '+N(pages)+' · '+N(queuePage*pageSize+1)+'–'+N(Math.min(queueRows.length,(queuePage+1)*pageSize))+' de '+N(queueRows.length):'Sem resultados';
 $('prevPage').disabled=queuePage===0;$('nextPage').disabled=queuePage>=pages-1;$('exportCSV').disabled=!queueRows.length||(typeof shared!=='undefined'&&shared.role==='visualizador');
}
function renderDiagnostic(){
 const n=filtered.length,linked=filtered.filter(r=>r.accepted>0),valid=filtered.filter(r=>r.valid),no=count(filtered,r=>!r.gRows),multi=count(filtered,r=>r.gRows&&r.lots.size>1),unknown=count(filtered,r=>r.gRows&&r.lots.size<=1&&r.gUnknown);
 $('qualityKpis').innerHTML=[metric('Vínculos por chave',N(linked.length),P(linked.length,n)+' dos NPJ filtrados','teal'),metric('Sem vínculo',N(no),'NPJ sem FATURA correspondente','red'),metric('Categorias pendentes',N(unknown),'NPJ com códigos CRM não mapeados','amber'),metric('NPJ classificados',N(valid.length),P(valid.length,n)+' do recorte','teal')].join('');
 $('matchBars').innerHTML=[['Classificado',valid.length,'#14877a'],['Sem vínculo',no,'#bc4050'],['Múltiplos lotes',multi,'#c68b26'],['Categoria não mapeada',unknown,'#8293a5']].map(([k,v,c])=>barRow(k,v,n,c,'',P(v,n))).join('');
 $('matchNote').textContent=N(model.rawMatch)+' chaves BB com correspondência Gecobi e '+N(model.foreignKeys)+' chaves Gecobi sem BB em toda a base. O CRM bruto não possui Lote; o vínculo usa NPJ tratado (NPJ + 000) / FATURA. '+N(count(filtered,r=>r.matchMode==='Normalizado'))+' NPJ só vinculam após normalizar formatação.';
 $('conflictTable').innerHTML=safeTable(['Indicador','NPJ com sinal','% carteira'],['Acionamento','Alô','CPC','Acordo / proposta','Extinto'].map((k,i)=>{const c=count(filtered,r=>known(r,1<<i));return [E(k),N(c),P(c,n)]}));
 $('conflictTable').innerHTML+='<h3 style="margin:16px 0 8px">Sinais de negociação (podem coexistir)</h3>'+safeTable(['Sinal','NPJ'],[['Proposta formalizada',N(count(filtered,r=>r.hasProposal))],['Negociação fechada',N(count(filtered,r=>r.hasClosed))],['Geração de acordo',N(count(filtered,r=>r.hasGenerated))]]);
 const actions=group(linked,r=>r.g?.[2]);groupBars('actionBars',actions,Math.max(1,...actions.map(a=>a[1])),'#318ac7');
 const operators=group(linked,r=>r.g?.[6]||'Não identificado').slice(0,15);
 $('operatorTable').innerHTML=safeTable(['Operador','NPJ','% vinculados','CPC','Acordo / proposta'],operators.map(([o,c])=>{const arr=linked.filter(r=>(r.g?.[6]||'Não identificado')===o);return [E(o),N(c),P(c,linked.length),N(count(arr,r=>known(r,4))),N(count(arr,r=>known(r,8)))]}));
 $('integrityTable').innerHTML=safeTable(['Indicador','BB','Gecobi'],[
 ['Linhas de dados',N(state.bb.length),N(state.gec.length)],['Chaves válidas distintas',N(model.bbKeys),N(model.gKeys)],['Linhas sem chave válida',N(model.noBB),N(model.noG)],['Chaves com múltiplas linhas',N(model.multiBB),N(model.multiG)],['Linhas CRM com categorias desconhecidas','—',N(model.badG)],['NPJ BB em mais de um lote',N(model.multiLotBB),'—'],['Linhas BB sem valor da causa atualizado',N(model.missingValue),'—'],['Chaves sem correspondência',N(model.bbKeys-model.rawMatch),N(model.foreignKeys)],['NPJ vinculados só após normalização',N(count(model.rows,r=>r.matchMode==='Normalizado')),'—'],['NPJ com vínculo exato + normalizado',N(count(model.rows,r=>r.matchMode==='Exato + normalizado')),'—'],['Intervalo de datas de acionamento','—',E(day(model.min)+' a '+day(model.ref))]]
 )+(model.unknownCategories.length?'<h3 style="margin:18px 0 8px">Categorias a mapear (base completa)</h3>'+safeTable(['Categoria CRM','Linhas'],model.unknownCategories.map(([k,v])=>[E(k),N(v)])):'');
 renderAudit();
}
function renderAudit(){
 const el=$('auditTable');if(!el)return;
 const m=model;
 if(!m.auditBBCnt&&!m.auditGCnt&&!m.auditKeyCnt){el.innerHTML='<p class="small">As bases brutas não contêm fórmulas anteriores para comparação. Os indicadores foram calculados normalmente.</p>';return}
 const data=[
 ['Chave NPJ tratado',N(m.auditKeyCnt),N(m.auditKeyDiff),P(m.auditKeyCnt-m.auditKeyDiff,m.auditKeyCnt)],
 ['Classificação CRM (cinco flags)',N(m.auditGCnt),N(m.auditGDiff),P(m.auditGCnt-m.auditGDiff,m.auditGCnt)],
 ['Flags BB (somente vínculo exato)',N(m.auditBBCnt),N(m.auditBBExactDiff),P(m.auditBBCnt-m.auditBBExactDiff,m.auditBBCnt)],
 ['Flags BB (inclui normalização de FATURA)',N(m.auditBBCnt),N(m.auditBBDiff),P(m.auditBBCnt-m.auditBBDiff,m.auditBBCnt)]];
 el.innerHTML=safeTable(['Comparação com valores salvos no Excel','Linhas comparadas','Divergências','Concordância'],data)+'<p class="footnote">Chaves normalizadas podem recuperar sinais que o Excel não casou por diferença de formatação. Os valores antigos são apenas referência de auditoria, não insumo do cálculo. Na fila, use o filtro Revisão → Divergência Excel para localizar os NPJ afetados.</p>'+(m.auditBBCnt?'<h3 style="margin:16px 0 8px">Diferenças por indicador BB</h3>'+safeTable(['Indicador','Linhas com diferença'],['Acionamento','Alô','CPC','Acordo','Extinto'].map((name,i)=>[E(name),N(m.auditByFlag[i])])):'');
}
function renderSources(){
 $('sourceDetails').innerHTML=[['bb','Analítico BB',state.bb.length,model.bbKeys],['gec','Analítico Gecobi',state.gec.length,model.gKeys]].map(([k,n,c,u])=>'<div class="data-detail"><h3>'+E(n)+'</h3><p>'+E(state.sources[k])+'</p><p style="margin-top:6px"><strong>'+N(c)+'</strong> linhas · <strong>'+N(u)+'</strong> chaves válidas distintas</p></div>').join('');
}
const pageInfo={performance:['Performance & metas','Acompanhe sinais operacionais, metas e oportunidades da carteira.'],overview:['Visão executiva','Identifique gargalos e direcione a operação para oportunidades de resultado.'],queue:['Fila de atuação','NPJ acionáveis com contexto, prioridade e exportação da lista de trabalho.'],diagnostic:['Diagnóstico da operação','Confira integridade, cobertura e categorias pendentes do CRM.'],import:['Importação & critérios','Importe as duas bases brutas, sem fórmulas.']};
function showPage(page){
 currentPage=page;document.querySelectorAll('.page').forEach(e=>e.classList.toggle('hidden',e.id!==page));
 document.querySelectorAll('.nav button').forEach(e=>{e.classList.toggle('active',e.dataset.page===page);if(e.dataset.page===page)e.setAttribute('aria-current','page');else e.removeAttribute('aria-current')});
 $('pageTitle').textContent=pageInfo[page][0];$('pageSub').textContent=pageInfo[page][1];$('globalFilters').hidden=page==='import';$('scope').hidden=page==='import';update();window.scrollTo(0,0);
}
function resetQueue(){for(const id of ['search','priority','stage','aging','review'])$(id).value='';$('order').value='priority';queuePage=0}
function detail(k){
 const r=model.rows.find(x=>x.key===k);if(!r)return;
 $('detailTitle').textContent='NPJ '+r.key;$('detailSubtitle').textContent=r.lot+' · '+priorities[r.priority][0];
 const fields=[['Estágio calculado',stageNames[r.stage]],['Próxima ação',priorities[r.priority][1]],['Valor causa de referência',M(r.value)],['Linhas BB agrupadas',N(r.rows)],['Situação representativa',r.legal],['Matéria representativa',r.matter],['Polo',r.polo],['Natureza',r.nature],['Gecobi / vínculo',r.link+' · '+N(r.accepted)+' linha(s) aceita(s) de '+N(r.gRows)],['Último acionamento Gecobi',r.g?.[2]||'—'],['Pesquisa Gecobi',r.g?.[3]||'—'],['Data / hora',day(r.g?.[4])+' '+(r.g?.[5]||'')],['Operador Gecobi',r.g?.[6]||'—'],['Tempo sem acionamento',formatAge(r.age)],['Classificação',r.reason],['Tipo de vínculo',r.matchMode],['Proposta formalizada',r.hasProposal?'Sim':'Não'],['Negociação fechada',r.hasClosed?'Sim':'Não'],['Geração de acordo',r.hasGenerated?'Sim':'Não'],['Sinais distintos no CRM',r.mixed?'Sim':'Não'],['Divergência com Excel',r.legacyDiff===null?'Sem referência':r.legacyDiff?'Sim':'Não']];
 $('detailContent').innerHTML=fields.map(([n,v])=>'<div><small>'+E(n)+'</small><strong>'+E(v)+'</strong></div>').join('');$('detailDialog').showModal();
}
function saveFile(data,name,type){const blob=new Blob([data],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000)}
function safeCSV(v){let s=S(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
$('exportCSV').addEventListener('click',()=>{
 const headers=['NPJ tratado','Lote','Situação BB','Polo','Matéria','Estágio calculado','Próxima ação sugerida','Valor da causa de referência (R$)','Última ação Gecobi','Pesquisa Gecobi','Data da última ação','Dias desde última ação','Operador Gecobi','Vínculo','Linhas BB','Linhas Gecobi vinculadas','Classificação','Tipo de vínculo','Proposta formalizada','Negociação fechada','Geração de acordo','Divergência Excel'];
 const records=queueRows.map(r=>[r.key,r.lot,r.legal,r.polo,r.matter,stageNames[r.stage],priorities[r.priority][0],r.value===null?'':r.value.toFixed(2).replace('.',','),r.g?.[2]||'',r.g?.[3]||'',day(r.g?.[4]),r.age??'',r.g?.[6]||'',r.link,r.rows,r.accepted,r.reason,r.matchMode,r.hasProposal?'Sim':'Não',r.hasClosed?'Sim':'Não',r.hasGenerated?'Sim':'Não',r.legacyDiff===null?'Sem referência':r.legacyDiff?'Sim':'Não']);
 saveFile('\uFEFF'+[headers,...records].map(row=>row.map(safeCSV).join(';')).join('\r\n'),'Fila_de_atuacao_BB.csv','text/csv;charset=utf-8');
});
document.addEventListener('click',e=>{
 const nav=e.target.closest('[data-page]');if(nav)showPage(nav.dataset.page);
 const a=e.target.closest('[data-action]');if(a){resetQueue();const [k,v]=a.dataset.action.split(':');$(k).value=v;showPage('queue')}
 const k=e.target.closest('[data-key]');if(k) detail(k.dataset.key);
});
$('closeDetail').onclick=()=>$('detailDialog').close();
$('importShortcut').onclick=()=>showPage('import');
for(const id of ['lot','polo','matter','legal'])$(id).addEventListener('change',()=>{queuePage=0;update()});
$('resetFilters').onclick=()=>{for(const id of ['lot','polo','matter','legal'])$(id).value='';resetQueue();update()};
for(const id of ['priority','stage','aging','order','review'])$(id).onchange=()=>{queuePage=0;update()};
$('search').oninput=()=>{queuePage=0;update()};
$('prevPage').onclick=()=>{queuePage--;renderQueue()};$('nextPage').onclick=()=>{queuePage++;renderQueue()};
// Parser XLSX local: diretório central ZIP + descompressão nativa do navegador.
const xmlDecode=s=>String(s??'').replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(_,e)=>{if(e[0]==='#'){const n=e[1]==='x'?parseInt(e.slice(2),16):parseInt(e.slice(1),10);return n>=0&&n<=0x10ffff?String.fromCodePoint(n):''}return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[e]});
function attrs(x){const out={};for(const m of x.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))out[m[1]]=xmlDecode(m[2]??m[3]);return out}
async function openZip(file){
 const buf=await file.arrayBuffer(),u=new Uint8Array(buf),v=new DataView(buf),decoder=new TextDecoder('utf-8');
 let eocd=-1;for(let i=u.length-22;i>=Math.max(0,u.length-65557);i--){if(v.getUint32(i,true)===0x06054b50){eocd=i;break}}
 if(eocd<0)throw Error('Não foi possível encontrar o diretório ZIP do XLSX.');
 const total=v.getUint16(eocd+10,true),start=v.getUint32(eocd+16,true),entries=new Map();let p=start;
 if(total===65535||start===0xffffffff)throw Error('XLSX ZIP64 não suportado; divida o arquivo ou exporte para CSV.');
 for(let j=0;j<total;j++){
  if(p+46>u.length||v.getUint32(p,true)!==0x02014b50)throw Error('Diretório ZIP inválido.');
  const method=v.getUint16(p+10,true),compressed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),off=v.getUint32(p+42,true),n=decoder.decode(u.subarray(p+46,p+46+nl));
  entries.set(n,{method,compressed,size,off});p+=46+nl+xl+cl;
 }
 return {has:n=>entries.has(n),text:async n=>{
  const f=entries.get(n);if(!f)throw Error('Parte XLSX ausente: '+n);if(f.size>250*1024*1024)throw Error('Aba muito grande; exporte para CSV ou divida a base.');
  const o=f.off;if(v.getUint32(o,true)!==0x04034b50)throw Error('Entrada ZIP inválida.');
  const offset=o+30+v.getUint16(o+26,true)+v.getUint16(o+28,true);const bytes=u.subarray(offset,offset+f.compressed);
  if(f.method===0)return decoder.decode(bytes);
  if(f.method!==8)throw Error('Método de compressão XLSX não suportado.');
  if(typeof DecompressionStream==='undefined')throw Error('Seu navegador não suporta importação XLSX offline. Utilize Chrome/Edge atualizado ou CSV.');
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(stream).text();
 }};
}
function allText(xml){return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x=>xmlDecode(x[1])).join('')}
function getShared(xml){const a=[];for(const m of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g))a.push(allText(m[1]));return a}
function colIndex(ref){let n=0;for(const c of (ref.match(/^[A-Z]+/i)||[''])[0].toUpperCase())n=n*26+c.charCodeAt(0)-64;return n-1}
function* xlsxRows(xml,shared){
 for(const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)){
  const r=[];let last=-1;
  for(const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
   const at=attrs(c[1]),idx=at.r?colIndex(at.r):last+1;last=idx;if(idx<0)continue;
   const b=c[2]||'',vm=b.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/),val=vm?xmlDecode(vm[1]):'';
   if(at.t==='s')r[idx]=shared[Number(val)]??'';
   else if(at.t==='inlineStr')r[idx]=allText(b);
   else if(at.t==='b')r[idx]=val==='1'?'1':'0';
   else if(at.t==='e')r[idx]=val||'#ERRO';
   else r[idx]=val;
  }
  yield r;
 }
}
function csvParse(s){
 s=s.replace(/^\uFEFF/,'');
 const first=s.split(/\r?\n/).slice(0,10).find(l=>l.trim())||'';
 const choices=[';','\t',','];const delimiter=choices.sort((a,b)=>first.split(b).length-first.split(a).length)[0];
 let rows=[],row=[],cell='',quoted=false;
 for(let i=0;i<s.length;i++){
  let c=s[i];if(quoted){if(c==='"'){if(s[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=c}
  else if(c==='"'&&cell===''){quoted=true}
  else if(c===delimiter){row.push(cell);cell=''}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&s[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}
  else cell+=c;
 }
 if(quoted)throw Error('CSV com aspas não fechadas.');
 if(row.length||cell){row.push(cell);rows.push(row)}return rows;
}
function numberBR(v){
 let s=S(v).replace(/R\$\s*/g,'').replace(/\s/g,'');
 if(!s||s==='-'||s.startsWith('#'))return null;
 if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');
 else if(/^[-+]?\d{1,3}(\.\d{3}){2,}$/.test(s))s=s.replace(/\./g,'');
 if(!/^[-+]?\d+(\.\d+)?(?:e[-+]?\d+)?$/i.test(s))return null;
 const n=Number(s);return Number.isFinite(n)?n:null;
}
function dateISO(v,date1904=false){
 const s=S(v);if(!s)return '';
 let iso='';
 if(/^\d{4}-\d{2}-\d{2}/.test(s))iso=s.slice(0,10);
 else if(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)){const [d,m,y]=s.split('/');iso=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')}
 else if(/^\d+(\.\d+)?$/.test(s)&&Number(s)>1000&&Number(s)<100000){const epoch=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30);iso=new Date(epoch+Math.floor(Number(s))*86400000).toISOString().slice(0,10)}
 if(!iso)return '';
 const t=Date.parse(iso+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===iso?iso:'';
}
function timeISO(v){
 const s=S(v);if(/^\d{1,2}:\d{2}/.test(s)){const [h,m]=s.split(':');return Number(h)<24&&Number(m)<60?h.padStart(2,'0')+':'+m:''}
 if(/^0?(\.\d+)?$/.test(s)&&s!==''){const mins=Math.min(1439,Math.floor(Number(s)*1440+0.001));return String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0')}
 return '';
}
// Fonte oficial das regras: aba Auxiliar do Excel fornecido. Cada bit representa um indicador independente.
// A pesquisa tem precedência; quando vazia, usa ULT_ACION. Categorias desconhecidas são sinalizadas (32).
const auxiliaryRules=[
 [
  "VÍNCULO JURÍDICO",
  0
 ],
 [
  "CONTATO COM CLIENTE / ADVERSO",
  3
 ],
 [
  "ENVIO DE EMAIL",
  1
 ],
 [
  "DIVERSOS",
  1
 ],
 [
  "PESQUISAS EXTINTO",
  16
 ],
 [
  "PESQUISAS ACORDO - NEGOCIACAO FECHADA",
  15
 ],
 [
  "ENVIO DE WHATSAPP",
  1
 ],
 [
  "TELEFONE DESLIGADO/CAIXA POSTAL",
  1
 ],
 [
  "RETORNO DE E-MAIL",
  3
 ],
 [
  "DISCAGEM AUTOMATICA FALHOU",
  0
 ],
 [
  "VALIDAÇÃO DE MINUTA",
  7
 ],
 [
  "CONTATO COM O CLIENTE/ADVERSO - INFRUTIFERO",
  0
 ],
 [
  "RETORNO DE WHATSAPP",
  3
 ],
 [
  "DISCAGEM AUTOMATICA",
  0
 ],
 [
  "DIRECIONAMENTO TRANSFERENCIA",
  1
 ],
 [
  "PENDENTE DE CONTATO",
  3
 ],
 [
  "TELEFONE - RECADO",
  3
 ],
 [
  "TELEFONE NÃO ATENDE",
  1
 ],
 [
  "ATUALIZAÇÃO CADASTRAL",
  0
 ],
 [
  "PESQUISAS ACORDO - NEGOCIACAO EM ANDAMENTO",
  7
 ],
 [
  "EMPRESA BAIXADA",
  0
 ],
 [
  "GERAÇÃO DE ACORDO",
  15
 ],
 [
  "PESQUISA - ASSERTIVA",
  3
 ],
 [
  "PESQUISAS ACORDO - SEM RAO",
  3
 ],
 [
  "PESQUISAS ACORDO - PROPOSTA FORMALIZADA",
  15
 ],
 [
  "EXTINTO",
  16
 ],
 [
  "ACORDO - SEM RAO",
  3
 ],
 [
  "ACORDO - NEGOCIACAO FECHADA",
  15
 ],
 [
  "ACORDO - FRUSTRADO IMPOSSIBILIDADE DE CO",
  1
 ],
 [
  "SEM RETORNO",
  1
 ],
 [
  "ACORDO - NEGOCIACAO EM ANDAMENTO",
  7
 ],
 [
  "ACORDO - SEM SUCESSO NO CONTATO",
  1
 ],
 [
  "ACORDO - PROPOSTA FORMALIZADA",
  15
 ],
 [
  "ACORDO - FRUSTRADO NÃO ACEITAÇÃO DO VALO",
  7
 ],
 [
  "ACORDO - FRUSTRADO DESINTERESSE DA PARTE",
  7
 ],
 [
  "ACORDO - CONTRAPROPOSTA DA PARTE",
  7
 ],
 [
  "ACORDO - SEM CONDIÇÕES FINANCEIRAS",
  7
 ]
];
const categoryMap=new Map(auxiliaryRules.map(([category,mask])=>[norm(category),mask]));
function crmCategory(action,research){return norm(research)||norm(action)}
function classifyCRM(action,research){
 const c=crmCategory(action,research);
 if(!c)return 0; // nenhuma categoria registrada, equivalente ao fallback do Excel
 return categoryMap.has(c)?categoryMap.get(c):32;
}
function cachedMask(get){
 const vs=['ACIONAMENTO','ALO','CPC','ACORDO','EXTINTO'].map(name=>S(get(name)));
 if(!vs.every(v=>v==='0'||v==='1'||v==='-'))return null;
 return vs.reduce((m,v,i)=>m|(v==='1'?1<<i:0),0);
}
const headersBB=['NPJ','LOTE','SITUACAO DO PROCESSO','NATUREZA','MATERIA','POLO DO BB','VALOR DA CAUSA ATUALIZADO'];
const headersG=['FATURA','ULT ACION','PESQUISA ACIONAMENTO','DT ACION','OPER ACION'];
function normalizedHeaders(row){return row.map(norm)}
function identify(row){
 const h=normalizedHeaders(row),bb=headersBB.every(x=>h.includes(x)),g=headersG.every(x=>h.includes(x));
 if(bb===g)return null;
 const type=bb?'bb':'gec';return {type,h,idx:n=>h.indexOf(n)};
}
function reportMissing(h){
 const bb=headersBB.filter(x=>!h.includes(x)),g=headersG.filter(x=>!h.includes(x));
 return bb.length<=g.length?'BB: faltam '+bb.join(', '):'Gecobi: faltam '+g.join(', ');
}
function readLayout(iterator,sheet,date1904=false){
 let match=null,output=[],n=0,best=[],bestScore=0;
 for(const row of iterator){
  n++;
  if(!match){
   if(n>30)break;
   match=identify(row);
   if(!match){const h=normalizedHeaders(row),score=Math.max(headersBB.filter(x=>h.includes(x)).length,headersG.filter(x=>h.includes(x)).length);if(score>bestScore){bestScore=score;best=h}}
   continue;
  }
  if(!row.some(v=>S(v)!==''))continue;
  const get=h=>row[match.idx(h)],getS=h=>S(get(h));
  if(match.type==='bb'){
   if(!['NPJ','N DO PROCESSO','LOTE','SITUACAO DO PROCESSO'].some(h=>getS(h)))continue;
   output.push([bbKey(get('NPJ')),getS('LOTE'),getS('SITUACAO DO PROCESSO'),getS('NATUREZA'),getS('MATERIA'),getS('POLO DO BB'),numberBR(get('VALOR DA CAUSA ATUALIZADO')),cachedMask(get),'',key(get('NPJ TRATADO'))]);
  }else{
   if(!['FATURA','SITUACAO','ULT ACION','PESQUISA ACIONAMENTO','DT ACION','CONTRATO','PJ'].some(h=>getS(h)))continue;
   const a=getS('ULT ACION'),p=getS('PESQUISA ACIONAMENTO');
   output.push([key(get('FATURA')),'',a,p,dateISO(get('DT ACION'),date1904),timeISO(get('HR ACION')),op(get('OPER ACION')),classifyCRM(a,p),getS('SITUACAO'),String(get('FATURA')??''),cachedMask(get)]);
  }
 }
 if(!match){if(bestScore>=2)throw Error(sheet+': '+reportMissing(best)+'.');return null}
 if(!output.length)throw Error(sheet+': cabeçalho reconhecido, mas não há linhas de dados.');
 if(!output.some(r=>r[0]))throw Error(sheet+': nenhuma chave válida. Confira NPJ / FATURA.');
 return {type:match.type,rows:output};
}
async function parseWorkbook(file){
 const zip=await openZip(file),wb=await zip.text('xl/workbook.xml'),rels=await zip.text('xl/_rels/workbook.xml.rels');
 const relsMap=new Map;for(const m of rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)){const a=attrs(m[1]);if(a.Id&&a.Target)relsMap.set(a.Id,a.Target.startsWith('/')?a.Target.slice(1):'xl/'+a.Target)}
 const sheets=[];for(const m of wb.matchAll(/<sheet\b([^>]*)\/?\s*>/g)){const a=attrs(m[1]);if(a.name&&relsMap.has(a['r:id']))sheets.push({name:a.name,path:relsMap.get(a['r:id'])})}
 if(!sheets.length)throw Error('Nenhuma aba encontrada no XLSX.');
 const selected=sheets.filter(a=>/ANALITICO (BB|GECOBI)/.test(norm(a.name))),candidates=selected.length?selected:sheets;
 const shared=zip.has('xl/sharedStrings.xml')?getShared(await zip.text('xl/sharedStrings.xml')):[];
 const date1904=/<workbookPr\b[^>]*date1904=["'](?:1|true)["']/.test(wb);
 const result=[];
 for(const sh of candidates){
  let data=readLayout(xlsxRows(await zip.text(sh.path),shared),sh.name,date1904);
  if(data)result.push({...data,name:file.name+' · '+sh.name});
  else if(selected.length)throw Error(sh.name+': o layout não corresponde às colunas obrigatórias do analítico.');
 }
 if(!result.length)throw Error(file.name+': nenhum layout reconhecido. Verifique se a primeira aba contém NPJ (BB) ou FATURA (Gecobi) e os respectivos cabeçalhos brutos.');
 return result;
}
async function parseInput(file){
 if(/\.xlsx$/i.test(file.name))return parseWorkbook(file);
 if(/\.(csv|tsv)$/i.test(file.name)){
  let text=await file.text();
  if(text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(await file.arrayBuffer());
  const parsed=readLayout(csvParse(text),file.name);
  if(!parsed)throw Error(file.name+': cabeçalhos obrigatórios não encontrados.');
  return [{...parsed,name:file.name}];
 }
 throw Error('Formato não suportado: '+file.name+'. Use .xlsx, .csv ou .tsv.');
}
let droppedFiles=null;
function status(text,type=''){
 const el=$('importStatus');el.className='status'+(type?' '+type:'');el.textContent=text;
 if(type)el.scrollIntoView?.({block:'nearest'});
}
function selectedFiles(){
 return droppedFiles||[...($('files').files||[]),...($('secondFile').files||[])];
}
function selectionChanged(){
 const n=selectedFiles().length;
 status(!n?'Nenhum arquivo selecionado.':n===1?'1 arquivo selecionado. Se ele contém apenas uma base, adicione a outra no campo vazio.':N(n)+' arquivos selecionados. Clique em “Conferir sem enviar”.');
}
for(const id of ['files','secondFile'])$(id).onchange=()=>{droppedFiles=null;selectionChanged()};
$('dropZone').ondragover=e=>{e.preventDefault();$('dropZone').classList.add('drag')};
$('dropZone').ondragleave=()=>$('dropZone').classList.remove('drag');
$('dropZone').ondrop=e=>{
 e.preventDefault();$('dropZone').classList.remove('drag');
 if(readingFiles)return;
 droppedFiles=[...e.dataTransfer.files];$('files').value='';$('secondFile').value='';
 selectionChanged();
};
function readCounts(imported){
 return 'BB: '+(imported.bb?N(imported.bb.rows.length)+' linha'+(imported.bb.rows.length===1?'':'s'):'não reconhecido')+' · CRM: '+(imported.gec?N(imported.gec.rows.length)+' linha'+(imported.gec.rows.length===1?'':'s'):'não reconhecido')+'.';
}
async function processFiles(checkOnly){
 if(readingFiles)return;
 if(!['admin','assistente'].includes(shared.role)){status('Seu perfil não pode importar.','error');return}
 const files=selectedFiles();
 if(!files.length){status('Selecione um XLSX com as duas abas ou um arquivo BB e um CRM.','error');return}
 if(files.length>2){status('Há mais de dois arquivos. Selecione apenas o par BB e CRM.','error');return}
 const imported={};let step='Leitura',sent=false;
 readingFiles=true;
 for(const id of ['files','secondFile','doImport','checkImport'])$(id).disabled=true;
 try{
  for(const [i,file] of files.entries()){
   step='Arquivo '+(i+1)+' de '+files.length;
   status(step+' · Lendo no navegador…');await new Promise(r=>setTimeout(r,25));
   for(const d of await parseInput(file)){
    if(imported[d.type])throw Error('Base '+(d.type==='bb'?'BB':'CRM')+' duplicada. Selecione somente uma de cada.');
    imported[d.type]=d;
   }
  }
  step='Conferência';
  if(!imported.bb||!imported.gec)throw Error('Falta a base '+(imported.bb?'CRM (Gecobi)':'BB')+'. Use o campo vazio para adicionar a segunda planilha ou selecione as duas juntas.');
  const next={bb:imported.bb.rows,gec:imported.gec.rows,sources:{bb:imported.bb.name,gec:imported.gec.name}};
  const summary=importSummary(next);
  if(checkOnly){
   status('Conferência local concluída. '+summary+'\nAs duas bases foram reconhecidas. Nada foi enviado nem substituído. A validação final ocorre ao importar.','ok');
   return;
  }
  step='Cruzamento';
  status(summary+' Calculando os vínculos…');await new Promise(r=>setTimeout(r,0));
  const prior=state;state=next;
  try{buildModel()}catch(e){state=prior;buildModel();throw e}
  state=prior;buildModel();
  step='Publicação';await publishSnapshot(next);sent=true;
  const msgs=Object.keys(imported).map(k=>(k==='bb'?'BB':'Gecobi')+': '+N(imported[k].rows.length)+(imported[k].rows.length===1?' linha importada.':' linhas importadas.'));

  if(model.auditBBCnt)msgs.push('Auditoria: '+N(model.auditBBDiff)+' linhas BB com diferença frente às marcações salvas; veja Diagnóstico.');
   if(model.badG)msgs.push('Atenção: '+N(model.badG)+' linhas Gecobi com categorias ainda não mapeadas. Consulte Diagnóstico.');

  msgs.push('Atualização publicada no banco compartilhado. Os demais usuários recebem a nova versão automaticamente.');status(msgs.join('\n'),'ok');
 }catch(e){
  const msg=String(e?.message||e);
  const title=step==='Publicação'?(sent?'Atualização recebida. Recarregue para conferir a versão.':'Importação não concluída. Confira a última carga antes de repetir.'):'Conferência interrompida. Nada foi enviado.';
  const counts=msg.startsWith('BB: ')&&msg.includes(' · CRM: ')?'':readCounts(imported)+'\n';
  status(title+'\n'+step+': '+counts+msg,'error');
 }finally{
  readingFiles=false;
  const allow=['admin','assistente'].includes(shared.role);
  for(const id of ['files','secondFile','doImport','checkImport'])$(id).disabled=!allow;
 }
}
$('checkImport').onclick=()=>processFiles(true);
$('doImport').onclick=()=>processFiles(false);
$('saveSnapshot').disabled=true;
buildModel();initFilters();showPage('overview');

