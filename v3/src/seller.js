/* Only pricing metadata crosses the boundary. A key identifies equal terms, not
   identities or the underlying dataset. Do not derive it from raw source text. */
const SellerProtocol=(()=>{
  const requireValue=(ok,msg)=>{if(!ok)throw new Error(msg)}
  function keys(x,allowed){
    requireValue(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===allowed.length&&allowed.every(k=>Object.hasOwn(x,k)),'缺少必要字段或包含额外内容，请使用本版导出的文件。')
  }
  function num(x,from,to,label,scale=1){
    requireValue(Number.isFinite(x)&&x>=from&&x<=to&&x===Math.round(x*scale)/scale,`${label}超出范围或精度有误。`)
    return x
  }
  function plain(x,limit,label,required=false){
    requireValue(typeof x==='string'&&x.length<=limit&&!/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(x)&&(!required||x.trim().length>0),`请填写有效的${label}，最多 ${limit} 个字符。`)
    return x.trim()
  }
  function checkedSummary(obj){
    const task=obj?.task
    requireValue(['sensors','clean','aggregate'].includes(task),'无法识别任务类型。')
    const fields=task==='sensors'?['low','high','limit']:task==='clean'?['rows','columns']:['rows','columns','group','amount']
    keys(obj,['task','budget','due','required',...fields])
    const budget=num(obj.budget,0,99999,'预算',100),due=num(obj.due,1,1440,'交期')
    requireValue(typeof obj.required==='boolean','核验明细要求必须为布尔值。')
    const summary={task,budget,due,required:obj.required}
    if(task==='sensors'){
      summary.low=num(obj.low,-55,150,'最低温度',10)
      summary.high=num(obj.high,obj.low,150,'最高温度',10)
      summary.limit=num(obj.limit,0,10,'误差上限',100)
    }else{
      summary.rows=num(obj.rows,1,500,'行数')
      summary.columns=num(obj.columns,1,20,'列数')
      if(task==='aggregate'){
        summary.group=num(obj.group,1,obj.columns,'分组列')
        summary.amount=num(obj.amount,1,obj.columns,'求和列')
        requireValue(obj.group!==obj.amount,'分组列与求和列重复。')
      }
    }
    return summary
  }
  function summarize(r){
    const {task,budget,due,required}=r
    const summary={task,budget,due,required}
    if(task==='sensors')Object.assign(summary,{low:r.low,high:r.high,limit:r.limit})
    else{
      const t=E.parse(r.raw)
      Object.assign(summary,{rows:t.rows.length,columns:t.headers.length})
      if(task==='aggregate')Object.assign(summary,{group:r.group+1,amount:r.amount+1})
    }
    return checkedSummary(summary)
  }
  // Canonical, reversible composite key. No hash collision or signature claims.
  function key(summary){return ['AT2',...Object.values(checkedSummary(summary))].join('|')}
  function checkQuote(raw){
    keys(raw,['name','base','minutes','mode','note'])
    const name=plain(raw.name,14,'服务名称',true)
    requireValue(!/[<>]/.test(name),'服务名称不能含有尖括号。')
    return {name,base:num(raw.base,0.01,99999,'总价',100),minutes:num(raw.minutes,1,1440,'交付分钟数'),mode:num(raw.mode,0,2,'交付档位'),note:plain(raw.note,160,'能力说明',true)}
  }
  function pack(summary,quote=null,remark=''){
    const summaryData=checkedSummary(summary)
    return {type:quote?'AgentTrade.Bid':'AgentTrade.RFQ',version:2,summary:summaryData,scope:key(summaryData),...(quote?{quote:checkQuote(quote)}:remark?{remark:plain(remark,100,'授权备注')}:{})}
  }
  function read(text,bid){
    let data
    try{data=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw new Error('无法解析 JSON，请确认文件完整且为 UTF-8 编码。')}
    requireValue(data?.type===(bid?'AgentTrade.Bid':'AgentTrade.RFQ')&&data.version===2,`请选择 AgentTrade V2 导出的${bid?'报价':'询价'}单。`)
    keys(data,bid?['type','version','summary','scope','quote']:['type','version','summary','scope',...(Object.hasOwn(data,'remark')?['remark']:[])])
    const summary=checkedSummary(data.summary)
    requireValue(data.scope===key(summary),'需求标识与文件内容不一致，请重新导出。')
    return pack(summary,bid?checkQuote(data.quote):null,bid||!Object.hasOwn(data,'remark')?'':plain(data.remark,100,'授权备注'))
  }
  function compare(a,b){
    const out=[]
    if(a.task!==b.task)out.push('任务类型')
    else if(a.task==='sensors'){
      if(a.low!==b.low||a.high!==b.high)out.push('目标温区')
      if(a.limit!==b.limit)out.push('误差上限')
    }else{
      if(a.rows!==b.rows||a.columns!==b.columns)out.push('行列数')
      if(a.group!==b.group||a.amount!==b.amount)out.push('分组或求和列')
    }
    if(a.budget!==b.budget)out.push('预算')
    if(a.due!==b.due)out.push('交期')
    if(a.required!==b.required)out.push('核验明细要求')
    return out
  }
  return {summarize,key,pack,read,compare,checkQuote}
})()
function sellerKey(r){return SellerProtocol.key(SellerProtocol.summarize(r))}

let sellerActive=null,sellerPending=null
function sellerTerms(s){
  if(s.task==='sensors')return `3.3 V 供电，${s.low} 至 ${s.high} °C 全温区。最大绝对误差不超过 ${s.limit.toFixed(2)} °C。`
  if(s.task==='aggregate')return `按第 ${s.group} 列分组，对第 ${s.amount} 列求和，按总数降序排列。`
  return '清理首尾空格，按整行去重，保留首次出现的记录，空字段不填。'
}
function sellerSummary(packet){
  const s=packet.summary,size=s.task==='sensors'?'2 份公开手册 · 3 个型号':`${s.rows} 行 · ${s.columns} 列`
  return `<div class="seller-summary">
    <div class="seller-head"><span>${ico(s.task==='sensors'?'doc':'file',23)}</span><div><h3>${esc(tasks[s.task])}</h3><p>${size}</p></div></div>
    <div class="seller-numbers"><div><small>预算上限</small><strong>¥${money(s.budget)}</strong></div><div><small>交付时限</small><strong>${s.due} <small>分钟</small></strong></div></div>
    <h4>验收条件</h4><p>${esc(sellerTerms(s))}</p>
    <div class="seller-line">${ico('safe',16)}${s.required?'必须附核验明细，仅深度核验可选':'核验明细可选'}</div>
    ${packet.remark?`<h4>买家授权备注</h4><p>${esc(packet.remark)}</p>`:''}
  </div>`
}
function sellerChooseFile(isBid,cb){
  // Isolated, short-lived input avoids reusing a previous selection.
  const input=document.createElement('input')
  input.type='file';input.accept='.json,application/json'
  const parent=isBid?$('.dbody'):$('#seller-task')
  parent.querySelector('input[data-seller-file]')?.remove()
  input.hidden=true;input.dataset.sellerFile=isBid?'bid':'rfq'
  parent.append(input)
  input.onchange=async()=>{
    const file=input.files[0]
    if(!file)return
    try{
      if(file.size>16384)throw new Error('文件超过 16 KB，请选择 AgentTrade 导出的 JSON 单据。')
      const text=await file.text()
      if(!input.isConnected||isBid&&!$('#dialog').open)return
      if(text.includes('\uFFFD'))throw new Error('请使用 UTF-8 格式的 JSON 文件。')
      cb(SellerProtocol.read(text,isBid))
    }catch(error){problem(error)}
  }
  input.click()
}
function sellerDownload(data){
  const file=new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=UTF-8'})
  const a=document.createElement('a')
  const url=URL.createObjectURL(file)
  a.href=url;a.download=`AgentTrade_${data.quote?'报价':'询价'}单_${data.summary.task}_${Date.now()}.json`
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function rfqExport(){
  const s=SellerProtocol.summarize(req)
  modal('导出询价单',sellerSummary(SellerProtocol.pack(s))+
    `<div class="field"><label for="seller-remark">授权备注（可选，最多 100 字）</label><input id="seller-remark" maxlength="100" placeholder="例如，仅限估价，请勿转交他人"></div>`+
    info('仅导出以上需求摘要和备注，不含样表、列名、原文件名或身份信息。请勿在备注里填写敏感信息。由你决定是否转交下载的 JSON 文件。'),
    btn('close','返回','soft')+btn('seller-export-rfq',ico('download')+'下载询价单','primary'))
}
function bidImport(){
  sellerPending=null
  modal('导入报价单',sellerSummary(SellerProtocol.pack(SellerProtocol.summarize(req)))+
    info('请选取服务商从工作台导出的 JSON 报价单。系统会核对以上条件，确认后才会加入比较。'),
    btn('close','返回','soft')+btn('seller-import-bid',ico('upload')+'选择报价单','primary'))
}
function sellerReport(quote,s){
  const issues=[]
  if(quote.base>s.budget)issues.push(`超预算 ¥${money(quote.base-s.budget)}`)
  if(quote.minutes>s.due)issues.push(`超时 ${quote.minutes-s.due} 分钟`)
  if(s.required&&quote.mode!==0)issues.push('未附核验明细')
  return issues
}
function sellerModeInfo(m,s){
  return `<div class="seller-line">${ico('file')} ${esc(m.file)} <span>·</span> ${m.rev?m.rev+' 次修订':'不含修订'}</div><p>${esc(m.desc[s.task])}</p>`
}
function sellerPreview(packet,source){
  const {summary:s,quote}=packet,m=modes[quote.mode]
  const differs=SellerProtocol.compare(SellerProtocol.summarize(req),s)
  const issues=sellerReport(quote,s),imported=source==='buyer'
  sellerPending=packet
  let message=issues.length?info(issues.join('、')+'。该报价可供比较，暂时无法下单。','warn'):info('总价、时限和交付规格均符合询价要求。')
  if(differs.length)message=info(`与本机采购需求不一致（${differs.join('、')}）。`+(imported?'请恢复原采购条件后重新导入。':'请下载报价单交回询价方，不能提交给本机其他需求。'),'warn')
  const back=imported?btn('seller-repick','重新选择','soft'):btn('close','修改','soft')
  const download=imported?'':btn('seller-export-bid',ico('download',15)+'下载报价单',differs.length?'primary':'secondary')
  const confirm=differs.length?'':btn('seller-submit',imported?'加入比较':'提交至本机','primary')
  modal(imported?'核对报价单':'预览报价单',`<div class="seller-preview">
    <span>${esc(tasks[s.task])} · ${esc(m.name)}</span>
    <div class="rowspread"><h3>${esc(quote.name)}</h3><strong>¥${money(quote.base)}</strong></div>
    <p>${quote.minutes} 分钟交付 · 整单总价</p>
    ${sellerModeInfo(m,s)}
    <h4>服务商说明</h4><p>${esc(quote.note)}</p>
    ${message}
    <small>仅按摘要匹配，不验证原件或服务商身份。确认后仍由本地规则演示交付。</small></div>`,
    back+download+confirm)
}

function sellerPage(packet){
  const fromFile=packet?.type==='AgentTrade.RFQ'
  if(!fromFile)packet=SellerProtocol.pack(SellerProtocol.summarize(req))
  sellerActive=packet
  const s=packet.summary
  $('#app').innerHTML=hero('服务商工作台','读取询价摘要，按整单报价。你可以在本机提交，也可以下载报价单。',true)+
  `<section class="wrap seller-layout">
    <section id="seller-task" class="panel seller-panel">
      <div class="rowspread"><h2>${ico('orders',20)}询价单</h2>${tag(fromFile?'文件导入':'本机需求',fromFile?'green':'')}</div>
      ${sellerSummary(packet)}
      <div class="seller-actions">${btn('seller-import-rfq',ico('upload')+'导入询价单','secondary')}${fromFile?btn('seller-current','读取本机需求','link small'):btn('go:home','修改采购需求','link small')}</div>
      <div class="seller-guide">${ico('safe',18)}<p>询价单只提供任务条件。导入文件不会改变本机买家的采购需求。</p></div>
    </section>
    <section class="panel seller-panel">
      <h2>${ico('edit',20)}填写报价</h2>
      <div class="field"><label for="seller-name">服务名称</label><input id="seller-name" placeholder="输入服务名称，最多 14 字" maxlength="14" required></div>
      <div class="field double">
        <div><label for="seller-price">整单总价（元）</label><input id="seller-price" type="number" inputmode="decimal" placeholder="含全部交付成本" required min="0.01" max="99999" step="0.01"></div>
        <div><label for="seller-time">预计交付（分钟）</label><input id="seller-time" type="number" inputmode="numeric" placeholder="整数分钟" required min="1" max="1440" step="1"></div>
      </div>
      <div class="field"><label for="seller-mode">交付规格</label>${select('seller-mode',modes.map((m,i)=>[i,`${m.name} · ${m.file}`]),0,'交付规格')}</div>
      <div id="seller-promise" aria-live="polite"></div>
      <div class="field"><label for="seller-note">能力说明</label><textarea id="seller-note" maxlength="160" placeholder="说明你如何满足这项任务的验收条件，最多 160 字。" required></textarea></div>
      <div id="seller-error" role="alert"></div>
      ${btn('seller-preview','预览报价单'+ico('arrow'),'primary full large')}
    </section>
    <div class="seller-caption">${ico('info',15)}可离线交换 JSON 文件。演示不连接服务商，不发送原始数据，不会付款。</div>
  </section>`
  function update(){
    const mode=Number($('#seller-mode').value),price=$('#seller-price').valueAsNumber,minutes=$('#seller-time').valueAsNumber
    const issues=sellerReport({base:price,minutes,mode},s)
    $('#seller-promise').innerHTML=sellerModeInfo(modes[mode],s)+(issues.length?`<div class="seller-caution">${esc(issues.join(' · '))}</div>`:'')
    $('#seller-error').textContent=''
  }
  $('.seller-layout').addEventListener('input',update)
  update()
}
function sellerAction(a){
  switch(a){
    case 'seller-current':sellerPage();break
    case 'seller-import-rfq':sellerChooseFile(false,p=>{sellerPage(p);toast('已导入询价摘要')});break
    case 'seller-export-rfq':{
      const data=SellerProtocol.pack(SellerProtocol.summarize(req),null,$('#seller-remark').value.trim())
      sellerDownload(data);closeModal();break
    }
    case 'seller-repick':bidImport();break
    case 'seller-import-bid':sellerChooseFile(true,p=>sellerPreview(p,'buyer'));break
    case 'seller-preview':{
      try{
        const name=$('#seller-name').value,mode=Number($('#seller-mode').value),note=$('#seller-note').value.replace(/[\n\r]+/g,' ')
        const base=$('#seller-price').valueAsNumber,minutes=$('#seller-time').valueAsNumber
        sellerPreview(SellerProtocol.pack(sellerActive.summary,{name,mode,note,base,minutes}),'seller')
      }catch(e){$('#seller-error').textContent=e.message}
      break
    }
    case 'seller-export-bid':sellerDownload(sellerPending);break
    case 'seller-submit':{
      const packet=sellerPending
      if(!packet||packet.scope!==sellerKey(req))throw new Error('需求已更改，请按当前条件重新报价。')
      const id='u'+Array.from(crypto.getRandomValues(new Uint8Array(10)),b=>b.toString(16).padStart(2,'0')).join('')
      const ok=registerSellerBid({...SellerProtocol.checkQuote(packet.quote),id,idx:3,kind:'exchange',scoped:packet.scope})
      if(ok)sellerPending=null
      break
    }
  }
}
