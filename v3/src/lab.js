const strategies={direct:'直接作答',evidence:'附依据核对'}
const naming=i=>String.fromCharCode(65+i)
const labKey=r=>JSON.stringify(r.task==='sensors'?[r.task,r.low,r.high,r.limit]:[r.task,r.raw,...(r.task==='clean'?[]:[r.group,r.amount])])
const sampleRuns=()=>demoRuns.filter(x=>labKey(x.request)===labKey(req)).map(x=>({...x,replay:true}))
const labSessions=new Map(),showExamples=new Set()
let labRows=[],labModels=[],labBusy=null
function assessRecord(x){
 try{
  if(x.error)fail(x.error)
  return {...x,...TradeBench.evaluate(x)}
 }catch(e){return {...x,error:e.message}}
}
const firstRuns=()=>labRows.filter(x=>!x.parentTime)
const firstFor=x=>labRows.find(r=>r.time===x.parentTime)
const childOf=x=>labRows.find(r=>r.parentTime===x.time)
const runSource=x=>x.manual?'手动录入':x.replay?'历史实测':'本次实测'
const seconds=n=>Number.isFinite(n)?(n/1000).toFixed(2)+' s':'—'
const loadingTime=n=>Number.isFinite(n)&&n<1000?n+' ms':seconds(n)
const runStatus=x=>x.error?tag(x.content?'格式异常':'未完成','orange'):x.audit.passed?tag(ico('check',14)+'通过验收','green'):tag('未通过','orange')
function cacheRows(rows){
 const key=labKey(req)
 showExamples.delete(key);labSessions.set(key,{key,rows})
}
function temperatureSwitch(){
 return '<div class="tempranges" role="group" aria-label="温区样题">'+[-10,-20].map(low=>btn('lab-range:'+low,'−'+(-low)+' 至 50 °C','small','aria-pressed="'+(req.low===low&&req.high===50&&req.limit===.2)+'"')).join('')+'</div>'
}
function labHero(){
 return `<div class="wrap hero2 labhero"><div class="htext"><h1>模型实测台</h1><p>用同一份任务，比较实际交付。</p>
 <div class="buttonline">${onDevice?btn('lab-local',ico('spark',16)+'运行本机模型','whitebtn'):btn('lab-manual',ico('plus',17)+'录入模型回答','whitebtn')}
 ${onDevice?btn('lab-manual',ico('plus',16)+'录入其他回答','glassbtn'):btn('lab-local',ico('brief',16)+'如何实测','glassbtn')}</div></div>
 <div class="artbox">${$('#art').innerHTML}</div></div>`
}
function labTile(x,i){
 const idx=labRows.indexOf(x),retry=childOf(x),pass=x.audit?.passed
 const actions=btn('lab-view:'+idx,'核验详情'+ico('right',14),'link small')
 const next=pass?btn('lab-order:'+idx,'保存试单'+ico('arrow',14),'primary small'):retry?btn('lab-view:'+labRows.indexOf(retry),'查看复交'+ico('redo',14),'secondary small'):
    !x.error&&!x.manual&&onDevice?btn('lab-feedback:'+idx,'退回重做','secondary small'):btn('lab-manual','录入新回答','secondary small')
 return `<article class="panel labcard">
 <div class="rowspread"><div class="labname"><div class="method ${x.strategy}">${naming(i)}</div><div><h3>${strategies[x.strategy]}</h3><p title="${esc(x.model)}">${esc(x.model||'未载入')}</p></div></div>${runStatus(x)}</div>
 <div class="rundata"><div><small>验收差异</small><strong class="${pass?'pass':'mismatch'}">${x.audit?.totalDefects??'—'} <i>处</i></strong></div><div><small>总耗时</small><strong>${seconds(x.elapsedMs).replace(' s','<i> s</i>')}</strong></div><div><small>输出词元</small><strong>${x.outputTokens??'—'}</strong></div></div>
 <div class="rowspread runorigin"><span>${ico('clock',14)} ${runSource(x)}</span><span>${x.manual?'来源待核实':x.error&&!x.content?'请求未完成':'含加载 '+loadingTime(x.loadMs)}</span></div>
 <div class="rowspread cardfoot">${actions}${next}</div></article>`
}
function remark(x){
 if(x.error)return x.error
 if(x.audit.passed){
  if(req.task==='clean')return `清洗后保留 ${x.sheet.rows.length} 行，顺序、字段与空值均符合要求。`
  return req.task==='sensors'?`主表通过核验，${x.sheet.rows.filter(r=>r[2]==='符合').map(r=>r[0]).join('、')||'没有型号'}符合要求。`:'主表与当前验收规则一致。'
 }
 const {field,expected,actual,row,reason}=x.audit.defects.find(d=>d.reason.includes('不存在这条引用'))||x.audit.defects[0]
 if(req.task==='aggregate'){
  const a=x.sheet.rows,b=runTask(req,2).sheets[0].rows
  if(a.length===b.length&&a.map(v=>JSON.stringify(v)).sort().join('|')===b.map(v=>JSON.stringify(v)).sort().join('|'))
   return '各组合计和计数正确，交付顺序未按合计降序排列。'
 }
 if(reason.includes('不存在这条引用'))return `${field} ${actual}，原表没有这条规格。`
 const key=req.task==='sensors'?E.sensors(req)[row-2]?.name:'第 '+row+' 行'
 return `${key||'交付'} · ${field} 应为 ${expected}，交付为 ${actual}。`
}
function conclusion(runs){
 const passed=runs.filter(x=>x.audit?.passed)
 const headline=passed.length?`${passed.length} 份交付符合要求，可保存试单`:
 runs.every(x=>!x.audit)?'暂无可验收的交付':'本轮未通过，暂不采纳'
 return `<section class="panel labconclusion"><div class="rowspread"><h3>${ico(passed.length?'safe':'info',19)}${headline}</h3>${btn('lab-standard','验收基准'+ico('right',13),'link small')}</div>
 ${runs.map((x,i)=>`<div class="labline"><b>${naming(i)}</b><span>${esc(remark(x))}</span></div>`).join('')}</section>`
}
function labPage(){
 saveDraft()
 const key=labKey(req),prev=labSessions.get(key),examples=sampleRuns()
 labRows=(prev&&!showExamples.has(key)?prev.rows:examples).map(assessRecord)
 const runs=firstRuns(),base=runs.filter(r=>!r.manual),replay=base.length&&base.every(r=>r.replay)
 const meta=base.length?`${replay?'历史实测':'本次实测'} · ${new Date(base[0].time).toLocaleDateString('zh-CN')}`:runs.length?'手动录入':'等待交付'
 const same=base.length>1&&new Set(base.map(x=>x.model)).size===1
 const foot=[same?'两种策略使用同一模型。':'',base.length?'单次耗时包含加载，不能据此给模型排名。':'',runs.some(x=>x.manual)?'手动录入的来源未经核实。':'',req.task!=='sensors'&&runs.some(x=>x.strategy==='evidence')?'附带的文字说明需人工检查。':''].join('')
 $('#app').innerHTML=labHero()+`<div class="wrap work labgrid"><aside>${config(true)}</aside><section class="labmain">
 <div class="rowspread labhead"><h2>交付对比 ${tag(meta,'gray')}</h2><div class="buttonline">${examples.length&&prev?.key===labKey(req)?btn('lab-history',showExamples.has(key)?'返回本次':'回看样本','link small'):''}
 ${runs.length?btn('lab-report',ico('download',15)+'导出对比','secondary small'):''}</div></div>
 ${runs.length?`<div class="labcards">${runs.map(labTile).join('')}</div>
 ${conclusion(runs)}
 <div class="labfoot">${ico('info',14)}<span>${foot||'本轮只验收当前资料。'}</span></div>`:
 `<div class="panel empty labblank">${ico('stack',34)}<h3>这份任务还没有交付记录</h3><p>资料已更新。可以提交本机实测，或下载任务后手动录入其他模型的回答。</p><div class="buttonline">${btn('lab-local',onDevice?'运行本机模型':'如何实测','primary')}${btn('lab-manual','录入模型回答','secondary')}</div></div>`}
 <div class="labextra">${btn('lab-samples',ico('grid',15)+'全部样本','link small muted')}${btn('lab-help',ico('help',15)+'验收说明','link small muted')}</div>
 </section></div>`
}
function labStandard(){
 const t=runTask(req,2).sheets[0]
 modal('验收基准',`<p>${esc(rule(req))}</p><h4>按当前输入重新计算</h4>${table(t.headers,t.rows)}${req.task==='sensors'?`<h4>内置候选规格 · 3.3 V</h4>${table(['型号','温度下限 °C','温度上限 °C','误差上限 °C'],E.sensors(req).flatMap(s=>E.sensorLimits(s.name).map(a=>[s.name,...a])))}<p>每个型号独立选择能覆盖完整要求温区且误差上限最小的一条规格。仅核对内置条目，未做实物测量。</p>`:''}`,
 (req.task==='sensors'?btn('source','查看手册来源','secondary'):'')+btn('close','返回对比','primary'),true)
}
function promptFor(x){
 return x.parentTime?TradeFeedback.revision(firstFor(x)):TradeTask.build(x.request,x.strategy)
}
function runView(idx){
 const x=labRows[idx],prev=firstFor(x),retry=childOf(x)
 const first=firstRuns().indexOf(prev||x)
 const summary=t=>t.audit?t.audit.totalDefects+' 处差异':'未完成验收'
 const note=prev?info(`首轮 ${summary(prev)} → 复交 ${summary(x)}。复交时提供原答和问题位置，未提供标准答案。`):''
 const {system,prompt}=promptFor(x)
 const html=`<div class="rowspread"><h3>${esc(x.model)} · ${strategies[x.strategy]}</h3>${runStatus(x)}</div>
 <p class="labmeta">${runSource(x)} · ${when(x.time)}${x.manual?' 录入 · 未核实来源与用时':` · 总计 ${seconds(x.elapsedMs)} · 加载 ${loadingTime(x.loadMs)} · 输入 / 输出词元 ${x.promptTokens??'—'} / ${x.outputTokens??'—'}`}</p>
 ${note}${x.error?info(esc(x.error),'warn'):`<h4>交付主表 · ${esc(x.sheet.name)}</h4>${table(x.sheet.headers,x.sheet.rows)}
 ${x.notes.length?'<h4>模型附带的依据'+(req.task==='sensors'?'':' · 需人工检查')+'</h4>'+x.notes.map(n=>`<p>${esc(n)}</p>`).join(''):''}
 ${errorsHTML(x.audit)}<h4>逐项验收</h4>${checksHTML(x.audit)}`}
 <details class="runlog"><summary>原始回答</summary><pre>${esc(x.content||'未收到模型输出')}</pre></details>
 <details class="runlog"><summary>${x.manual?'本题提示词模板':'运行提示词'}</summary><pre>${esc(system+'\n\n'+prompt)}</pre></details>`
 const next=x.manual?btn('lab-hide:'+idx,'移出对比','link muted'):retry?btn('lab-view:'+labRows.indexOf(retry),'查看复交','primary'):prev?btn('lab-view:'+labRows.indexOf(prev),'查看首轮','secondary'):''
 modal(`${naming(first)} · ${prev?'复交记录':'首轮核验'}`,html,btn('close','返回对比','soft')+next+
  (x.audit?.passed?btn('lab-order:'+idx,'保存试单','primary'):x.audit&&!x.parentTime&&!retry&&onDevice&&!x.manual?btn('lab-feedback:'+idx,'退回重做','primary'):''),true)
}
function adoptRun(idx){
 const x=labRows[idx]
 if(!x?.audit?.passed||labKey(x.request)!==labKey(req))fail('这份结果未通过当前任务的验收。')
 const existing=orders.find(o=>o.versions[0]?.modelRun?.time===x.time&&o.state!=='cancelled')
 if(existing)return go('detail',existing)
 const time=Date.now(),request={...req}
 const {request:original,sheet,notes,audit,...extra}=x
 const modelRun={...extra,notes}
 const provider={name:x.model+' · '+strategies[x.strategy],kind:'model',id:'model',idx:3,mode:2,minutes:0,price:0,time:0}
 const details=[runSource(x)+'，仅记录本次交付主表。试单不涉及报价、付款或外部派单。']
 if(x.parentTime)details.push('本次为复交版本。初次交付于 '+when(x.parentTime)+'，请另存对比报告以保留两轮记录。')
 if(x.manual)details.push('模型名称和原始回答均为手动录入，无法据此核实供应商身份。')
 const result={title:sheet.name+' · '+sheet.rows.length+' 行',details,stats:[],evidence:[],sheets:[sheet]}
 const o={id:'AI-'+time.toString(36).toUpperCase(),provider,time,state:'pending',request,versions:[{time,note:runSource(x),request,result,audit,modelRun}]}
 orders.unshift(o);persist();go('detail',o)
}
function allExamples(){
 const cases=[['sensors','规格对比 · −10 至 50 °C'],['wide','规格对比 · −20 至 50 °C'],['clean',tasks.clean],['aggregate',tasks.aggregate]]
 const rows=demoRuns.map(x=>assessRecord({...x,replay:true}))
 const mark=rec=>!rec?'—':rec.audit?.passed?'通过':rec.audit?rec.audit.totalDefects+' 处差异':'格式异常'
 modal('样本记录',`<p>本机 ${esc(rows[0].model)} 的 4 道样题。首轮按两种策略各运行一次，未通过的回答各复交一次。仅反映这批任务。</p>
 ${cases.map(([task,title])=>`<div class="rowspread exampletitle"><h3>${title}</h3>${btn('lab-example:'+task,'载入样题'+ico('right',14),'link small')}</div>
 ${table(['策略','首轮','复交','首轮用时'],rows.filter(x=>!x.parentTime&&(x.request.task==='sensors'?x.request.low===-20?'wide':'sensors':x.request.task)===task).map(x=>[strategies[x.strategy],mark(x),mark(rows.find(y=>y.parentTime===x.time)),seconds(x.elapsedMs)]))}`).join('')}
 <p class="labmeta">载入样题会切换当前任务。未保存的自定义对比仅在当前页面保留，切换前建议导出。</p>`,
 btn('close','返回','soft')+btn('lab-all',ico('download',15)+'完整报告','primary'),true)
}
function labHelp(){
 modal('验收说明',`<h3>先核对交付，再决定是否采纳</h3><p>模型只收到题目、输入资料和返回格式。验收程序根据输入独立计算基准，逐列、逐行核对。差异按单元格、引用或结构问题计数，同一排序问题可能影响多个单元格。</p>
 <h4>直接作答与附依据核对</h4><p>两种策略都要交主表。附依据策略还要写明数据来源或处理说明。规格题会核对引用的三元组。表格题的文字说明需人工查看。验收通过只表示符合这里列出的规则。</p>
 <h4>复交</h4><p>首轮未通过时，可让本机模型再做一次。复交会带上原始回答、前 12 条问题的位置和说明。初次记录不会被改写。历史实测可以直接回看复交结果。</p>
 <h4>试单与采购单</h4><p>通过后生成未报价的本地试单。正式询价演示在“智能采购”中单独进行。模型名称不能证明服务商身份。这里没有支付或真实派单。</p>
 <h4>保存范围</h4><p>新实测和手动回答只保留在当前页面，刷新前请导出。订单另存于当前浏览器。报告包含输入资料和模型原文，请勿公开敏感数据。</p>`,btn('close','知道了','primary'))
}
function modelBrief(strategy){
 const t=TradeTask.build(req,strategy)
 return [t.system,t.prompt,'严格按此 JSON Schema 只返回 JSON，不要包含代码块。',JSON.stringify(t.schema)].join('\n\n')
}
function manualForm(){
 const choices=Object.entries(strategies)
 modal('录入模型回答',`<p>用同一份任务测试其他模型。打开或下载下方题目，自行交给有权使用的模型，再把 JSON 回答粘贴回来。</p>
 <div class="double field"><div><label for="modelName">模型名称</label><input id="modelName" maxlength="48" placeholder="按实际来源填写"></div><div><label for="manualKind">回答策略</label>${select('manualKind',choices,'direct','回答策略')}</div></div>
 <div class="rowspread exampletitle"><b>当前题目</b>${btn('lab-brief',ico('download',14)+'下载题目','link small')}</div>
 <textarea readonly class="raw labbrief" aria-label="当前题目" id="labbrief">${esc(modelBrief('direct'))}</textarea>
 <div class="field"><label for="manualText">原始回答 · JSON</label><textarea id="manualText" class="raw" maxlength="20000" placeholder="粘贴模型返回的完整 JSON 对象"></textarea></div>
 ${info('手动记录不计用时和词元。题目含当前资料，向其他服务提供数据前请确认已获授权。此页面不会替你发送。')}`,btn('close','取消','soft')+btn('lab-add','加入对比','primary'),true)
 $('#manualKind').onchange=()=>{$('#labbrief').value=modelBrief($('#manualKind').value)}
}
function addManual(){
 const model=$('#modelName').value.trim()
 if(!model||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(model))fail('请填写有效的模型名称。')
 const content=$('#manualText').value.trim().replace(/^```(?:json)?\s*\n([\s\S]+?)\s*```$/i,'$1')
 if(!content)fail('请粘贴模型返回的 JSON。')
 const rec={model,manual:true,strategy:$('#manualKind').value,request:{...req},time:Date.now(),content,elapsedMs:null,loadMs:null,outputTokens:null,promptTokens:null}
 TradeBench.evaluate(rec)
 if(firstRuns().filter(x=>x.manual).length>=4)fail('最多同时比较 4 份手动回答。可在核验详情中移出已有记录。')
 cacheRows([...labRows,rec]);closeModal();labPage();toast('已按同一套规则核对手动回答')
}
function localInfo(){
 modal('使用本机模型',`<h3>当前是离线版</h3><p>可查看历史实测，或手动录入其他模型的回答。要实时运行，请完整解压本机版，双击「启动AgentTrade_V3.cmd」，在自动打开的页面中点击「运行本机模型」。</p>
 <h4>运行环境</h4><p>需要 Node.js、Ollama 和已安装的本地文本模型。程序不会下载模型或使用付费 API。首次加载可能需要几十秒。</p><h4>只有一个模型也能对比</h4><p>可以比较一个模型的两种作答策略。若有多个本机模型，可在 A 和 B 栏选择不同模型并用相同策略运行。</p>`,btn('close','知道了','primary'))
}
async function chooseLocal(){
 if(!onDevice)return localInfo()
 TradeTask.build(req,'direct')
 modal('运行本机模型','<p id="probing" role="status">正在读取本机 Ollama 模型列表…</p>',btn('close','返回','soft'))
 const node=$('#probing')
 try{
  const res=await fetch('/api/models',{cache:'no-store',signal:AbortSignal.timeout(6500)})
  const data=await res.json()
  if(!node.isConnected||!$('#dialog').open)return
  labModels=data.models||[]
  if(!labModels.length||!res.ok)fail(data.message||data.error||'未发现可用的本地模型。请检查 Ollama 和本地模型列表。')
  const opts=labModels.map(m=>[m.name,m.name])
  const head=`<p>两次请求按 A、B 顺序执行，分别计时。本题资料只提交给本机 Ollama。${labModels.length===1?'当前只有一个模型，将比较两种策略。':'选同一策略可对比不同模型。'}</p>`
  modal('运行本机模型',head+[0,1].map(i=>`<div class="double field"><div><label for="labModel${i}">${naming(i)} · 本机模型</label>${select('labModel'+i,opts,opts[i]?.[0]||opts[0][0],naming(i)+' 模型')}</div>
  <div><label for="labStrategy${i}">策略</label>${select('labStrategy'+i,Object.entries(strategies),i&&opts.length===1?'evidence':'direct',naming(i)+' 策略')}</div></div>`).join('')+
  `<div class="field">${info('新实测会替换本题上次实测，保留当前手动回答和已保存的订单。每次运行最多等待 120 秒，总耗时含模型加载。')}</div>`,btn('close','取消','soft')+btn('lab-execute',ico('spark')+'开始实测','primary'))
 }catch(e){
  if(!node.isConnected||!$('#dialog').open)return
  modal('暂时无法实测',`<p>${esc(e.message)}</p><p>检查启动窗口是否仍在运行。离线样本和手动录入可继续使用。</p>`,btn('close','返回','soft')+btn('lab-local','刷新列表','primary'))
 }
}
function retryForm(idx){
 const x=labRows[idx]
 if(!x?.audit||x.audit.passed||x.manual||x.parentTime||childOf(x))return
 modal('退回重做',`<p>把原题、${esc(x.model)} 的上次回答和问题清单交回同一个本机模型，再核验一次。两次回答均保留。</p>${table(['行号','问题字段','提示'],x.audit.defects.slice(0,12).map(d=>[d.row,d.field,d.reason]))}`,btn('close','返回','soft')+btn('lab-retry:'+idx,'提交复核','primary'))
}
async function executeLocal(parent){
 if(!onDevice||labBusy)fail('请先打开本机版或等待当前任务结束。')
 const jobs=parent?[{model:parent.model,strategy:parent.strategy}]:[0,1].map(i=>({model:$('#labModel'+i).value,strategy:$('#labStrategy'+i).value}))
 if(!parent&&jobs[0].model===jobs[1].model&&jobs[0].strategy===jobs[1].strategy)fail('已选同一模型，请选择两种不同的策略。')
 const request={...req}
 const specs=jobs.map(j=>parent?TradeFeedback.revision(parent):TradeTask.build(request,j.strategy))
 const abort=new AbortController(),fresh=[]
 labBusy=abort
 const dialog=$('#dialog')
 const cancel=()=>abort.abort()
 dialog.addEventListener('cancel',cancel,{once:true})
 try{
  for(const [i,j] of jobs.entries()){
   if(abort.signal.aborted)break
   modal('本机模型运行中',`<div class="labwait" role="status"><span></span><div><h3>${parent?'复交':(i+1)+' / 2'} · ${esc(j.model)}</h3><p>${strategies[j.strategy]} · ${tasks[req.task]}</p></div></div>
   <p>首次加载模型可能需要几十秒。停止后将保留先前的对比。</p>`,btn('lab-stop','停止运行','soft'))
   const x={...j,request}
   if(parent)x.parentTime=parent.time
   try{
    const res=await fetch('/api/run',{method:'POST',signal:abort.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({model:j.model,...specs[i]})})
    const data=await res.json()
    if(!res.ok)fail(data.error||'本机推理请求失败。')
    Object.assign(x,data)
   }catch(e){if(abort.signal.aborted)return;x.error=e.message==='Failed to fetch'?'未接通本机服务，请检查启动窗口。':e.message}
   x.time=Date.now();fresh.push(x)
  }
  if(abort.signal.aborted)return
  cacheRows(parent?[...labRows,...fresh]:[...fresh,...labRows.filter(r=>r.manual)])
  closeModal();labPage()
  if(parent)runView(labRows.length-1)
  else toast(fresh.every(x=>x.error)?'运行未完成，请查看详情':'本次实测已完成，已自动核验')
 }finally{dialog.removeEventListener('cancel',cancel);labBusy=null}
}
function labAction(a,id){
 const i=Number(id)
 switch(a){
 case 'lab-standard':return labStandard()
 case 'lab-view':return runView(i)
 case 'lab-order':return adoptRun(i)
 case 'lab-help':return labHelp()
 case 'lab-local':return chooseLocal().catch(problem)
 case 'lab-execute':return executeLocal(null).catch(problem)
 case 'lab-feedback':return retryForm(i)
 case 'lab-retry':return executeLocal(labRows[i]).catch(problem)
 case 'lab-stop':labBusy?.abort();return closeModal()
 case 'lab-manual':return manualForm()
 case 'lab-brief':return saveBlob(new Blob([$('#labbrief').value],{type:'text/plain;charset=utf-8'}),'AgentTrade_'+tasks[req.task]+'.txt')
 case 'lab-add':return addManual()
 case 'lab-hide':{if(!labRows[i]?.manual)return;cacheRows(labRows.filter((r,k)=>k!==i));closeModal();labPage();return toast('已移出手动记录')}
 case 'lab-history':{const k=labKey(req);if(showExamples.has(k))showExamples.delete(k);else showExamples.add(k);return labPage()}
 case 'lab-range':req={...req,low:Number(id),high:50,limit:.2};return labPage()
 case 'lab-example':req={...(id==='wide'?{...draft(),low:-20}:draft(id)),budget:req.budget,due:req.due,required:req.required};showExamples.add(labKey(req));return go('lab')
 case 'lab-samples':return allExamples()
 case 'lab-all':return excel(TradeReport.sheets(demoRuns.map(x=>({...x,replay:true}))),'AgentTrade_全部样本')
 case 'lab-report':return excel(TradeReport.sheets(labRows),'AgentTrade_'+tasks[req.task]+'_交付对比')
 }
}
