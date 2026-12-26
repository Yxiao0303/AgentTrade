function go(to,order){
 closeModal();page=to
 if(to==='orders')filter='all'
 if(to==='detail'){current=order;version=order.versions.length-1;sheetIndex=0}
 renderBar();({home,lab:labPage,orders:ordersPage,services,detail,seller:sellerPage})[to]()
 window.scrollTo(0,0)
}
const num=(id,title,value,step=1,min=0,max=9999)=>`<div><label for="${id}">${title}</label><input id="${id}" type="number" value="${value}" step="${step}" min="${min}" max="${max}" required></div>`
function val(id){const el=$('#'+id);if(!el.value.trim()||!el.checkValidity())fail('请检查「'+$('label[for="'+id+'"]').textContent+'」的输入范围与精度。');return el.valueAsNumber}
function sensorForm(r){
 return `<div class="double">${num('lo','最低温度 °C',r.low,.1,-55,150)}${num('hi','最高温度 °C',r.high,.1,-55,150)}</div><div class="field">${num('lim','允许的最大绝对误差 °C',r.limit,.01,0,10)}</div>
 ${info('供电固定为 3.3 V。温度可选 −55 至 150 °C，缺少覆盖整个温区的精度条目时将标记为无完整依据。')}`
}
function groupControls(r){
 let opts=E.parse(r.raw).headers.map((x,i)=>[i,(i+1)+' · '+(x.trim()||'未命名')])
 return `<div class="field double"><div><label for="group">分组列</label>${select('group',opts,r.group,'分组列')}</div><div><label for="amount">求和列</label>${select('amount',opts,r.amount,'求和列')}</div></div><p>请确保数值单位一致，不同币种不会自动换算。</p>`
}
function editDialog(from,revise=false){
 if(revise&&isModelOrder(current))return
 editing=revise?'revise':'edit'
 sourceDraft={...from}
 let sensor=from.task==='sensors'
 const body=sensor?sensorForm(from):`<div class="rowspread"><label for="paste">粘贴 CSV 或从 Excel 复制</label>${btn('file',ico('upload')+'选择文件','link small')}</div>
 <input type="file" hidden id="file" accept=".csv,.tsv,.txt"><textarea spellcheck="false" class="raw" id="paste" maxlength="180000">${esc(from.raw)}</textarea>
 <div class="rowspread"><small>UTF-8 · 最多 500 行、20 列、180 KB</small>${btn('sample','使用示例','link small')}</div>
 <div id="groupFields">${from.task==='aggregate'?groupControls(from):''}</div>`
 modal(revise?'修订交付内容':sensor?'修改验收条件':'编辑任务资料',body+(revise?`<div class="field"><label for="revision">修订记录</label><input id="revision" placeholder="填写调整原因，保留前一版本" maxlength="100"></div>`:''),
 btn('close','取消','soft')+btn('save',revise?'重新交付':page==='lab'?'更新任务':'保存并询价','primary'))
}
function refreshGroups(){
 const s=sourceDraft
 if(s.task!=='aggregate')return
 try{
  const {headers}=E.parse(s.raw)
  s.group=0;s.amount=headers.length-1
  $('#groupFields').innerHTML=groupControls(s)
 }catch{$('#groupFields').innerHTML='<p>请提供完整表头和数据行后选择列。</p>'}
}
function saveForm(){
 let r=sourceDraft
 if(r.task==='sensors'){
  r.low=val('lo');r.high=val('hi');r.limit=val('lim')
  if(r.low>r.high)fail('最低温度不能高于最高温度。')
 }else{
  r.raw=$('#paste').value
  if(new TextEncoder().encode(r.raw).length>180000)fail('表格超过 180 KB，请缩小数据量。')
  const data=E.parse(r.raw)
  if(data.headers.some(h=>h.length>100)||data.rows.some(row=>row.some(c=>c.length>5000)))fail('列名限 100 字符，每个单元格限 5000 字符。')
  if(r.task==='aggregate'){
   r.group=Number($('#group').value);r.amount=Number($('#amount').value)
   runTask(r,1)
  }
 }
 if(editing==='revise'){
  const o=current,p=o.provider
  if(isModelOrder(o)||o.state!=='pending'||revUsed(o)>=modes[p.mode].rev)fail('此订单不可再修订。')
  const before=o.versions.at(-1).request||o.request
  if(r.raw===before.raw&&rule(r)===rule(before)&&r.group===before.group&&r.amount===before.amount)fail('请调整数据或验收条件后再提交。')
  if(p.scoped&&sellerKey(r)!==p.scoped)fail('修订超出服务商应标的范围，请按新条件重新询价。')
  if(quote(p,r).price>p.price)fail('增加的数据量超出原报价，请使用再次询价。')
  const note=$('#revision').value.trim()||'调整资料或验收条件'
  o.versions.push(evaluated(r,p.mode,note,true));persist();go('detail',o)
 }else{if(page==='lab')TradeTask.build(r,'direct');req=r;closeModal();redrawDesk()}
}
function sensorSource(){
 modal('任务资料',`<h3>TI 温度传感器规格书</h3><p>本地已录入以下公开手册的精度条目。点击外链可查看厂商 PDF，修改验收条件后会重新计算。</p>
 ${E.sensors(req).map(x=>`<div class="sourceRow"><h4>${x.name}</h4><p>${x.note}</p><a href="${esc(x.url)}" target="_blank" rel="noreferrer">${x.source} · 第 ${x.page} 页 ${ico('outside',13)}</a></div>`).join('')}`,btn('close','返回','soft')+btn('rule','修改条件','primary'))
}
function addService(){
 modal('录入模拟报价',`<label for="newname">服务名称</label><input id="newname" maxlength="14" placeholder="例如，实验室数据助手">
 <div class="field"><label for="newmode">交付规格</label>${select('newmode',modes.map((m,i)=>[i,m.name+' · '+m.file]),0,'交付规格')}</div>
 <div class="field double">${num('newprice','基础报价（元）',25,.01,.01,9999)}${num('newtime','用时（分钟）',8,1,1,720)}</div>
 ${info('仅录入本地比较方案，使用所选规格的相同处理规则。请选择不含个人信息的名称。')}`,btn('close','返回','soft')+btn('saveprovider','加入比较','primary'))
}
function updateBudget(){
 const el=$('#budget'),good=el.value!==''&&el.checkValidity()
 $('#budgetError').textContent=good?'':'请输入 0 至 99999 元，最多两位小数。'
 $('#refresh').disabled=!good
 if(!good){$('#offerlist').innerHTML=info('请先填写有效的预算上限。');$('#total').textContent='';return}
 req.budget=el.valueAsNumber;offers()
}
function explain(what){
 const sections={
 about:['本地演示说明',`<h3>哪些内容真实运行？</h3><p>传感器规格匹配、表格清洗、分组求和、文件导出都在本机执行。打开 TI 手册链接时，浏览器会访问厂商网站。</p><h4>哪些内容由规则模拟？</h4><p>Prism、Flash、Moss 是三种预设方案。报价、交期和订单状态只用于体验，不代表真实 AI 供应商。不会支付或外部派单。</p><h4>模型从哪里来？</h4><p>离线版可回放实测样本、核对手动录入的模型回复。本机版只在点击运行后向本机 Ollama 提交本题资料。模型名称与服务商身份分开记录，手动录入的信息未经认证。</p><h4>数据放在哪里？</h4><p>当前页草稿保存在标签页会话。生成订单后，输入数据和成果存放在本浏览器，可在订单详情删除。移动或改名 HTML 文件可能影响本地记录，请及时下载成果。</p>`],

 logic:['报价与排序规则',`<h3>本地模拟报价</h3><p>基础价覆盖前 50 行数据，每增加 50 行加 1 分钟。深度核验、极速交付和轻量处理分别加 3、2、1 元，不足 50 行也按一档计算。传感器任务按基础价。</p>
 <h4>先看能不能交付</h4><p>超预算、超过交期或缺少必需明细的方案移至末尾，无法下单。</p><h4>再按偏好比较</h4><p>综合推荐按“价格 × 0.36 ＋ 分钟数 × 0.65 ＋ 交付项扣分”从低到高排列。深度、极速、轻量依次加 0、14、25 分。这些权重仅用于演示，未引用平台销量或服务评分。</p><p>价格优先和速度优先分别按价格、用时升序排列。</p>`]}
 const [title,body]=sections[what];modal(title,body,btn('close','知道了','primary'))
}
const redrawDesk=()=>page==='lab'?labPage():home()
const doAction=(a,id)=>{
 if(a.startsWith('lab-'))return labAction(a,id)
 if(a.startsWith('seller-'))return sellerAction(a,id)
 if((a==='accept'||a==='approve'&&id==='accept')&&(!current?.versions.at(-1).audit?.passed||version!==current.versions.length-1||current.state!=='pending'))fail('请先处理新版本的差异。')
 switch(a){
 case 'go':go(id);break
 case 'trial':trial();break
 case 'rfq':validBudget();rfqExport();break
 case 'bid-import':validBudget();bidImport();break
 case 'review-file':compareFile();break
 case 'actual-csv':$('#reviewFile').click();break
 case 'bad-example':exampleCSV(true);break
 case 'ref-csv':exampleCSV(false);break
 case 'attach':attachSheet();break
 case 'read-audit':showAudit();break
 case 'archive':excel(Archive.sheets(current),current.id+'_采购档案');break
 case 'ledger':excel(Archive.ledger(orders),'AgentTrade_订单台账');break
 case 'restore':restoreInternal();break
 case 'delta':comparisonView();break
 case 'tour':tour();break
 case 'help':tour();break
 case 'logic':case 'about':explain(a);break
 case 'close':labBusy?.abort();closeModal();break
 case 'reset':sort='balanced';req=draft();redrawDesk();break
 case 'relax':Object.assign(req,{budget:50,due:30,required:false});home();break

 case 'source':if(req.task==='sensors')sensorSource();else editDialog(req);break
 case 'rule':editDialog(req);break
 case 'file':$('#file').click();break
 case 'sample':Object.assign(sourceDraft,{raw:sample[sourceDraft.task],custom:false,filename:'示例数据.csv'});$('#paste').value=sourceDraft.raw;refreshGroups();break
 case 'save':saveForm();break
 case 'show':showMarket(id);break
 case 'choose':if(page==='services'){go('home');showMarket(id)}else confirmation(quote(service(id)));break
 case 'run':runOrder();break
 case 'add':addService();break
 case 'saveprovider':{
 const name=$('#newname').value.trim()
 if(!name||all().some(p=>p.name.toLowerCase()===name.toLowerCase()))fail('请输入未使用的服务名称。')
 locals.push({name,idx:3,mode:Number($('#newmode').value),base:val('newprice'),minutes:val('newtime'),id:'u'+Date.now()})
 persist();go('home');toast('已加入本地报价比较');break}
 case 'remove':modal('移除报价',`<p>移除 ${esc(service(id).name)} 的本地报价？已生成的订单会保留。</p>`,btn('close','返回','soft')+btn('drop:'+id,'确认移除','primary'));break
 case 'drop':locals=locals.filter(p=>p.id!==id);persist();go(page);break
 case 'filter':filter=id;ordersPage();break
 case 'order':go('detail',orders.find(o=>o.id===id));break
 case 'sheet':sheetIndex=Number(id);detail();break
 case 'download':download();break
 case 'quotes':showQuotes();break
 case 'latest':go('detail',current);break
 case 'reuse':req={...(current.versions.at(-1).request||current.request)};go('home');break
 case 'revise':editDialog(current.versions.at(-1).request||current.request,true);break
 case 'accept':case 'cancel':case 'delete':{
 const [head,body,ok]={accept:['确认验收','验收后不可再修改本订单，仍可下载全部版本的成果。演示不会扣款。','确认验收'],cancel:['取消订单','取消后将停止修订，已有版本仍可查看。','确认取消'],delete:['删除本地订单','所有版本和输入数据都会从当前订单记录中删除，操作无法撤销。','确认删除']}[a]
 modal(head,`<p>${body}</p>`,btn('close','返回','soft')+btn('approve:'+a,ok,'primary'));break}
 case 'approve':if(id==='delete'){orders=orders.filter(o=>o.id!==current.id);current=null;persist();go('orders')}else{current.state=id==='accept'?'accepted':'cancelled';current.finished=Date.now();persist();go('detail',current)}break
 }
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-do]');if(!b||b.disabled)return
 try{doAction(...b.dataset.do.split(':'))}catch(e){problem(e)}
})
document.addEventListener('input',ev=>{
 const el=ev.target
 if(el.id==='budget')updateBudget()
 if(el.id==='paste'){Object.assign(sourceDraft,{raw:el.value,custom:true,filename:'粘贴的表格'});refreshGroups()}
 if($('#dialog').open)$('#formerror').textContent=''
})
document.addEventListener('change',async ev=>{
 const el=ev.target
 try{
 switch(el.id){
 case 'task':req={...draft(el.value),budget:req.budget,due:req.due,required:req.required};redrawDesk();break
 case 'sort':sort=el.value;updateBudget();break
 case 'due':req.due=Number(el.value);updateBudget();break
 case 'required':req.required=el.checked;updateBudget();break
 case 'version':version=Number(el.value);sheetIndex=0;detail();break
 case 'file':{
 const file=el.files[0];if(!file)return
 el.value=''
 if(file.size>180000)fail('文件大小不能超过 180 KB。')
 const raw=(await file.text()).replace(/^\uFEFF/,'')
 if(!el.isConnected)return
 if(raw.includes('\uFFFD')||raw.includes('\0'))fail('请导入 UTF-8 编码的 CSV 或 TSV 文本。')
 $('#paste').value=raw;Object.assign(sourceDraft,{raw,filename:file.name,custom:true});refreshGroups();$('#formerror').textContent='';break}
 }
 }catch(e){problem(e)}
})
loadDraft()
go('lab')
