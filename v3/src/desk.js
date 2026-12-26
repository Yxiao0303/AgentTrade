// Buyer-side bridge. External quotations are valid only within the corresponding public RFQ.
const Audit=globalThis.TradeAudit,Archive=globalThis.TradeArchive
function deskBanner(){
 return `<div class="wrap hero2"><div class="htext"><h1>智能采购工作台</h1><p id="focusBid">用同一个任务，比较不同的交付方案。</p>
 <div class="buttonline">${btn('go:lab',ico('spark',17)+'模型实测','whitebtn')}${btn('trial',ico('stack',16)+'同题试跑','glassbtn')}</div></div>
 <div class="artbox">${$('#art').innerHTML}</div></div>`
}
function registerSellerBid(p){
 if(!p||!/^u[a-z0-9_-]{1,96}$/i.test(p.id)||p.kind!=='exchange'||p.scoped!==sellerKey(req)||p.idx!==3)
  fail('报价内容或询价范围有误，请确认报价单与当前采购需求一致。')
 const {name,base,minutes,mode,note}=p
 SellerProtocol.checkQuote({name,base,minutes,mode,note})
 if(all().some(x=>x.id===p.id||((!x.scoped||x.scoped===p.scoped)&&x.name.trim().toLowerCase()===p.name.trim().toLowerCase())))fail('同一询价已存在此服务名或报价。请先在服务市场移除旧报价，或使用新名称。')
 locals.push({id:p.id,name:p.name.trim(),idx:3,base:p.base,minutes:p.minutes,mode:p.mode,kind:'exchange',scoped:p.scoped,note:p.note||''})
 persist();go('home');if(saved)toast('已收到报价，当前采购需求下可比较。')
 return true
}
function scopedDetail(p,q){
 const m=modes[p.mode]
 modal('应标方案',`<div class="heading">${avatar(3)}<div><h3>${esc(p.name)}</h3><p>${m.name} · ${m.file} · ${m.rev} 次修订</p></div></div>
 <h4>服务说明</h4><p>${esc(p.note||'服务方未填写补充说明。')}</p>
 <h4>应标总价 ¥${money(q.price)} · ${q.time} 分钟</h4>
 ${info(q.warnings.join('、')||'符合当前预算、交期与明细要求。',q.warnings.length?'warn':'')}
 <p class="micro">服务方自报的信息未经验证。可以试跑对应的本地模板，或在订单中导入对方的主表核验。</p>`,
 btn('remove:'+p.id,'移除报价','link danger')+btn('close','关闭','soft')+(q.warnings.length?'':btn('choose:'+p.id,page==='home'?'选择方案':'去询价','primary')))
}
function validBudget(){const el=$('#budget');if(el&&(!el.value||!el.checkValidity())){el.focus();fail('请先输入有效预算。')}}
function trial(){
 validBudget()
 const eligible=quotes().filter(p=>!p.warnings.length)
 if(!eligible.length)return modal('当前没有可试跑的方案',info('请放宽预算、交期或核验明细要求，再发起同题试跑。','warn'),btn('close','返回','soft')+btn('relax','恢复默认条件','primary'))
 const cache=new Map()
 const results=eligible.map(p=>{
  if(!cache.has(p.mode)){
   const t=runTask(req,p.mode)
   cache.set(p.mode,{t,a:Audit.inspect(req,p.mode,t.sheets)})
  }
  return {p,...cache.get(p.mode)}
 })
 const ordered=results.map(({p,t,a},i)=>`<article class="trialitem">
 <div class="rowspread"><div class="heading">${avatar(p.idx)}<div><h3>${esc(p.name)}</h3><p>${modes[p.mode].name} · ${p.time} 分钟</p></div></div>
 <b>¥${money(p.price)}</b></div>
 <div class="tdata"><span>${ico('file',15)}${modes[p.mode].file}</span><span>${ico('redo',15)}${modes[p.mode].rev} 次修订</span>${tag(a.passed?'规则通过':'需要复核',a.passed?'green':'orange')}</div>
 <div class="rowspread"><span>${t.sheets[0].headers.length} 个字段 · 核对 ${a.checked} 格</span>${btn('choose:'+p.id,'选择方案'+ico('arrow',14),i===0?'primary':'secondary',a.passed?'':'disabled')}</div>
 <details><summary>预览交付与核验项</summary><p>${esc(t.title)}</p>${table(t.sheets[0].headers,t.sheets[0].rows.slice(0,3))}${checksHTML(a)}<p>含 ${t.sheets.map(s=>esc(s.name)).join('、')}。最多预览 3 行。</p></details></article>`).join('')
 modal('同题试跑',`<p class="trialhint"><b>${tasks[req.task]}</b>　${esc(rule(req))}</p>
 ${info('同一批资料在本机按各自的交付规格试跑。所有方案使用相同的计算规则。报价与交期仅供比较，检查结果只针对本次样例。')}
 <div class="triallist">${ordered}</div>`,btn('close','返回采购','soft'),true)
 $('#dialog').classList.add('trialdialog')
}
function tour(){
 modal('从询价到验收',`<div class="stepguide">${[
  ['买家准备资料','用默认的温度传感器案例，或切换到表格清洗、分组汇总。输入预算、交期，按需勾选核验明细。'],
  ['让另一人独立报价','点“导出询价单”，把 JSON 发给对方。对方用这份网页的“服务商工作台”打开询价单并导出报价。买家保持条件一致，点“导入报价”。也可以一台电脑切换角色体验。'],
  ['比较交付或实测模型','同题试跑比较模板和报价。“模型实测”可以回看实际运行记录，或启动本机版比较 Ollama 输出。通过后可以用原始结果建立试单。'],
  ['核对外部交付','在待验收订单里点“核对主表”，可加载错例或导入同格式的 CSV。提交有错的版本后，必须修正再验收。外部主表需另行提供，平台不发送资料。'],
  ['保留采购记录','对比修订前后版本，验收并下载采购档案。订单记录保存在当前浏览器，删除订单前请先导出。']].map(([h,t],i)=>`<div><span>${i+1}</span><section><b>${h}</b><p>${t}</p></section></div>`).join('')}</div>`,btn('close','开始体验','primary'))
}
function orderStats(){
 if(!orders.length)return ''
 const ok=orders.filter(o=>o.state==='accepted'),sum=ok.filter(o=>!isModelOrder(o)).reduce((n,o)=>n+Math.round(o.provider.price*100),0)/100
 return `<section class="panel statsbar">${[['采购单 / 模型试单',orders.filter(o=>!isModelOrder(o)).length+' / '+orders.filter(isModelOrder).length],['待验收',orders.filter(o=>o.state==='pending').length],['已验收',ok.length],['已验收模拟金额','¥'+money(sum)]].map(([t,n])=>`<div><small>${t}</small><b>${n}</b></div>`).join('')}${btn('ledger',ico('download')+'导出台账','secondary')}</section>`
}
function saveBlob(blob,filename){
 const a=document.createElement('a'),url=URL.createObjectURL(blob)
 a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000)
}
function excel(sheets,name){
 saveBlob(new Blob([W.create(sheets)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name+'.xlsx')
}
function saveDraft(){
 try{sessionStorage.setItem('at-v3-draft',JSON.stringify({req,sort}))}catch{}
}
function loadDraft(){
 try{
  const d=JSON.parse(sessionStorage.getItem('at-v3-draft')||'{}')
  if(!d.req||!Object.hasOwn(tasks,d.req.task)||!['balanced','price','speed'].includes(d.sort))return
  if(![d.req.low,d.req.high,d.req.limit,d.req.budget,d.req.due].every(Number.isFinite))return
  runTask(d.req,1);req=d.req;sort=d.sort
 }catch{}
}
