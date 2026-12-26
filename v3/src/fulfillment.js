const states={pending:'待验收',accepted:'已验收',cancelled:'已取消'}
const when=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const status=o=>tag(states[o.state],o.state==='accepted'?'green':o.state==='cancelled'?'gray':'orange')
const fail=s=>{throw new Error(s)}
function runTask(r,mode){
 let sheets=[],title='',details=[],evidence=[],stats=[]
 if(r.task==='sensors'){
  const items=E.sensors(r)
  const mark=b=>b===true?'符合':b===null?'无完整依据':'不满足要求'
  const short=mode===2
  sheets.push({name:'规格对比',headers:['型号','误差上限 (°C)','判定',...(short?[]:['适用温区','手册来源']),'要求温区','允许误差 (°C)','供电 (V)'],rows:items.map(x=>[x.name,x.max??'未覆盖',mark(x.pass),...(short?[]:[x.range,`${x.source} 第 ${x.page} 页`]),`${r.low} 至 ${r.high} °C`,r.limit,3.3])})
  if(!mode){
   sheets.push({name:'原文证据',headers:['型号','手册','页码','适用条件','查看原文'],rows:items.map(x=>[x.name,x.source,x.page,x.note,x.url])})
   sheets.push({name:'核验明细',headers:['型号','需求','核对结果','判定'],rows:items.map(x=>[x.name,sensorRule(r),x.max==null?'无单条范围覆盖':`${x.range}，${x.max.toFixed(2)} ${x.pass?'≤':'>'} ${r.limit.toFixed(2)} °C`,mark(x.pass)])})
  }
  if(!short)evidence=items
  const ok=items.filter(x=>x.pass)
  title=`${ok.length} / 3 个型号符合条件`
  details.push(ok.length?`手册支持的型号为 ${ok.map(x=>x.name).join('、')}。`:'当前所选温区与误差限制下，没有型号能由给定条目确认达标。')
  if(items[0].max!==.2&&r.low< -10&&!short)details.push('TMP116 的 0.20 °C 上限从 −10 °C 开始适用，不能用于整个目标温区。')
  details.push('依据内置的两份 TI 手册条目判定，只采用能单独覆盖全温区的规格。未进行实物测试。')
  stats=items.map(x=>[x.name,x.max===null?'—':x.max.toFixed(2)+' °C',x.pass])
 }else{
  const t=E.parse(r.raw)
  const log=[]
  if(r.task==='clean'){
   const c=E.clean(t)
   sheets.push({name:'清洗结果',headers:c.headers,rows:c.rows})
   title=`保留 ${c.rows.length} 行，去除 ${c.removed} 条重复记录`
   details.push(`清理 ${c.trimmed} 处首尾空格，保留 ${c.missing} 处空白单元格。`)
   if(!mode){
    const seen=new Map()
    t.rows.forEach((row,i)=>{
     const fixed=row.map(x=>x.trim()),code=JSON.stringify(fixed),msg=[]
     if(seen.has(code))msg.push(`与第 ${seen.get(code)} 条重复，移除`)
     else{seen.set(code,i+1);msg.push('保留')}
     const fields=fixed.map((v,j)=>v!==row[j]?j+1:0).filter(Boolean)
     if(fields.length)msg.push('去空格列 '+fields.join('、'))
     log.push([i+1,msg.join('，'),fixed.filter(x=>!x).length])
    })
    sheets.push({name:'变更明细',headers:['原始记录序号','处理结果','空字段数'],rows:log})
   }
  }else{
   const a=E.aggregate(t,r.group,r.amount)
   if(!a.rows.length)fail('指定的数值列没有可汇总数据，请修改分组列或数值列。')
   sheets.push({name:'分组汇总',headers:[t.headers[r.group],t.headers[r.amount]+'合计','有效行数'],rows:a.rows.map(x=>[x.name,x.value,x.count])})
   title=`汇总 ${a.rows.length} 组，计入 ${t.rows.length-a.skipped} 行`
   details.push(`跳过 ${a.skipped} 行缺少分组或数值无效的记录。仅汇总同单位数据，不换算货币。`)
   if(!mode){
    t.rows.forEach((row,i)=>{const a=E.aggregate({headers:t.headers,rows:[row]},r.group,r.amount);log.push([i+1,row[r.group],row[r.amount],a.skipped?'跳过':'计入'])})
    sheets.push({name:'计入明细',headers:['原始记录序号','分组','原值','处理结果'],rows:log})
   }
  }
  if(!mode)sheets.push({name:'原始数据',headers:t.headers,rows:t.rows})
 }
 return {title,details,evidence,sheets,stats}
}
function confirmation(p){
 if(!p||p.warnings.length)fail('请重新选择符合要求的方案。')
 if(req.task==='aggregate')runTask(req,p.mode)
 chosen=p
 const m=modes[p.mode]
 modal('确认采购',`<div class="heading">${avatar(p.idx)}<div><h3>${esc(p.name)} · ${m.name}</h3><p>${m.desc[req.task]}</p></div></div>
 <dl><dt>采购任务</dt><dd>${tasks[req.task]}</dd><dt>任务资料</dt><dd>${esc(req.filename)} · ${esc(formats(req))}</dd><dt>验收条件</dt><dd>${esc(rule(req))}</dd><dt>交付内容</dt><dd>${m.file} · ${m.rev} 次修订</dd><dt>模拟交期</dt><dd>${p.time} 分钟</dd></dl>
 <div class="rowspread cost"><b>模拟订单金额</b><h2>¥${money(p.price)}</h2></div>
 ${info('本地规则将生成参考交付，支持另行导入主表核对。不会向商家发送文件或扣费。订单保存在本机浏览器。')}`,btn('close','返回','soft')+btn('run','确认并执行'+ico('arrow'),'primary'))
}
function runOrder(){
 const p=chosen
 if(!p||p.warnings.length)fail('方案已变化，请重新选择。')
 const first=evaluated(req,p.mode,'首次交付')
 const now=Date.now(),o={id:'AT-'+now.toString(36).toUpperCase(),state:'pending',time:now,provider:p,request:{...req},versions:[first]}
 // Keep the decision reproducible even if a custom service is removed later.
 o.quotes=quotes().map(({name,id,price,time,mode,warnings,kind,note})=>({name,id,price,time,mode,warnings,kind,note}))
 o.sort=sort
 orders.unshift(o);persist();chosen=null;closeModal();go('detail',o)
}
function showQuotes(){
 const o=current,r=o.request
 if(isModelOrder(o))return
 const names={balanced:'综合推荐',price:'价格优先',speed:'速度优先'}
 const rows=o.quotes.map((p,i)=>[p.name,'¥'+money(p.price),p.time+' 分钟',modes[p.mode].file,p.id===o.provider.id?'已选择':p.warnings.length?p.warnings.join('、'):i===0?'推荐':'可选'])
 const description='预算 ¥'+money(r.budget)+' · '+r.due+' 分钟内 · '+(r.required?'要求核验明细':'不强制核验明细')
 modal('下单时的报价',`<p>${description}</p><h4>${names[o.sort]} · ${o.quotes.length} 个模拟方案</h4>${table(['方案','总价','交期','交付','选择结果'],rows)}${info('保留订单创建时的全部方案与排序。后续修订、报价调整或移除不会改变原记录。')}`,btn('close','返回订单','primary'),true)
}
let version=0,sheetIndex=0
function detail(){
 const o=current,p=o.provider,m=modes[p.mode],v=o.versions[version],r=v.request||o.request,t=v.result
 const selected=t.sheets[sheetIndex]
 const last=version===o.versions.length-1,live=o.state==='pending'&&last
 const trial=isModelOrder(o),rev=trial?0:m.rev-revUsed(o)
 const heading=trial
  ? `${esc(p.name)}<br>${trialSource(v)} · ${trialTime(v)} · 未报价　建单于 ${when(o.time)}`
  : `${esc(p.name)} · ${m.name}　${when(o.time)}　模拟金额 ¥${money(p.price)}`
 const inspection=trial
  ? live?'只保留试单创建时的主表和响应。验收不产生费用。':when(o.finished)+' · 模型试单，未报价'
  : live?`可用修订 ${rev} 次 · 交付记录仅保存在本机`:!last?'请切换至最新版本处理订单。':when(o.finished)+' · 模拟订单，无资金变动'
 const confirm=live&&v.audit?.passed
  ? (rev?btn('revise','申请修订','soft'):'')+btn('accept',ico('check')+'确认验收','primary')
  : live&&!trial?btn('restore','恢复本地结果','soft')+btn('review-file','提交修正版','primary'):''
 $('#app').innerHTML=`<section class="wrap delivery">
 <div class="breadcrumb">${btn('go:orders',ico('left')+'我的订单','link muted')} <span>/</span> ${o.id}</div>
 <div class="rowspread tasktop"><div><h2>${tasks[r.task]}${trial?' · 模型试单':''} ${status(o)}</h2><p style="overflow-wrap:anywhere">${heading}</p></div>
 <div class="buttonline">${!trial&&o.quotes?btn('quotes','报价记录','link muted'):''}${btn('archive',ico('orders',15)+'采购档案','link muted')}${trial?btn('go:lab','返回模型页','soft'):btn('reuse','再次询价','soft')}${btn('download',ico('download')+'下载 '+(p.mode===2?'CSV':'Excel'),'primary')}</div></div>
 <div class="panel result">
 <div class="rowspread"><h3>${esc(t.title)}</h3>${trial?tag(trialSource(v),v.modelRun?.manual?'orange':v.modelRun?.replay?'gray':'green'):select('version',o.versions.map((v,i)=>[i,'V'+(i+1)+(v.example?' 演示错例':v.external?' 外部主表':i===0?' 首次交付':' 重新交付')]),version,'交付版本')}</div>
 <p>${esc(rule(r))}</p>
 ${v.modelRun?.manual?'<p>这份响应由用户录入，无法验证模型身份与响应来源。</p>':''}
 ${version>0?'<div class="changeNote"><span>'+esc(v.note)+'</span>'+btn('delta','对比上一版','link small')+'</div>':''}
 ${auditBox(v,live&&!trial)}
 ${t.stats.length?`<div class="metrics">${t.stats.map(([n,x,b])=>`<div><b>${n}</b><strong>${x}</strong>${tag(b===true?'符合':b===null?'无完整依据':'不满足',b===true?'green':'gray')}</div>`).join('')}</div>`:''}
 <div class="tabs">${t.sheets.map((s,i)=>btn('sheet:'+i,esc(s.name),i===sheetIndex?'active':'')).join('')}</div>
 ${table(selected.headers,selected.rows)}
 <div class="observations">${t.details.map(s=>`<p>${esc(s)}</p>`).join('')}</div>
 ${trial?trialRecord(v):''}
 ${t.evidence.length?`<h4>手册依据</h4>${t.evidence.map(x=>`<details><summary>${x.name} <span>${x.source} · 第 ${x.page} 页</span></summary><p>${esc(x.note)}</p><a href="${esc(x.url)}" target="_blank" rel="noreferrer">打开 TI 原文 ${ico('outside',13)}</a></details>`).join('')}`:''}
 </div>
 <div class="panel inspection"><div><h3>${live?(trial?'验收模型试单':'验收本次交付'):!last?'历史交付版本':o.state==='accepted'?'已确认验收':'订单已取消'}</h3><p>${inspection}</p></div>
 <div class="buttonline">${live?btn('cancel','取消订单','link muted')+confirm:!last?btn('latest','返回最新版本','soft'):btn('go:home','继续采购'+ico('arrow'),'primary')}</div></div>
 <div class="delete">${btn('delete',ico('trash',14)+'删除本地订单','link muted small')}</div></section>`
}
function download(){
 const v=current.versions[version],s=v.result.sheets,csv=current.provider.mode===2
 const blob=new Blob([csv?E.csv(s[0].headers,s[0].rows):W.create(s)],{type:csv?'text/csv;charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
 const a=document.createElement('a');a.download=`${tasks[current.request.task]}_${current.id}_V${version+1}.${csv?'csv':'xlsx'}`
 const url=URL.createObjectURL(blob);a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
