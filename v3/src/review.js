const revUsed=o=>o.versions.filter(v=>v.revision).length
function evaluated(r,mode,note,revision=false){
 const result=runTask(r,mode)
 return {note,revision,time:Date.now(),request:{...r},result,audit:Audit.inspect(r,mode,result.sheets)}
}
function checksHTML(a){
 return `<div class="checks">${a.checks.map(c=>`<div class="${c.pass?'':'bad'}">${ico(c.pass?'check':'x',16)}<b>${esc(c.title)}</b><span>${esc(c.detail)}</span></div>`).join('')}</div>`
}
function errorsHTML(a){
 return a.totalDefects?`<h4>差异明细 · ${a.totalDefects} 处${a.totalDefects>50?'（显示前 50 处）':''}</h4>
 ${table(['行号','字段','应交内容','实际内容','处理建议'],a.defects.map(d=>[d.row,d.field,d.expected,d.actual,d.reason]))}`:''
}
function trialRecord(v){
 const run=v.modelRun
 if(!run)return ''
 const notes=Array.isArray(run.notes)?run.notes:[]
 const usage=[run.loadMs!=null?'加载 '+run.loadMs+' 毫秒':'',run.promptTokens!=null?'输入 '+run.promptTokens+' token':'',run.outputTokens!=null?'输出 '+run.outputTokens+' token':''].filter(Boolean)
 return `<details style="overflow-wrap:anywhere"><summary>${notes.length?'模型依据与原始响应':'模型原始响应'} <span>${trialTime(v)}</span></summary>
 <p>${esc(run.model)} · ${trialSource(v)} · ${when(run.time)}${usage.length?'<br>'+esc(usage.join(' · ')):''}</p>
 ${notes.length?'<h4>模型提供的依据</h4>'+notes.map(n=>'<p>'+esc(n)+'</p>').join(''):''}
 <h4>原始响应</h4><p style="white-space:pre-wrap;max-height:260px;overflow:auto">${esc(run.content)}</p>
 <p>采购档案会保存模型响应，其中可能包含输入内容，请检查后再分享。</p></details>`
}
function auditBox(v,live){
 const a=v.audit
 if(!a)return ''
 const from=v.modelRun?trialSource(v):v.external?'导入 CSV':v.example?'演示错例':'本地生成'
 return `<section class="auditbox ${a.passed?'':'bad'}"><div class="rowspread">
 <div class="auditname">${ico(a.passed?'safe':'info',22)}<b>${a.passed?'规则核对通过':`发现 ${a.totalDefects} 处差异`}</b><small>主表 ${a.checked} 格 · ${from}</small></div>
 <div class="buttonline">${btn('read-audit','查看报告','link small')}${live&&!v.modelRun?btn('review-file',ico('file',14)+'核对主表','secondary small'):''}</div></div>
 ${a.passed?'':`<p>第 ${a.defects[0].row} 行 · ${esc(a.defects[0].field)}，应为“${esc(a.defects[0].expected)}”，交付为“${esc(a.defects[0].actual)}”。请修正后再验收。</p>`}</section>`
}
function showAudit(){
 const v=current.versions[version],a=v.audit
 const notes=v.modelRun?Archive.trialScope(v)
  :v.external||v.example?'这里只比较所提交的主表与同一需求下本机生成的参考表。附表由本机生成，不属于外部核验范围。':'与内置参考数据和处理规则比较。通过仅表示交付满足当前规则，不代表工程实测或第三方认证。'
 modal('核对报告 · V'+(version+1),`<div class="rowspread"><h3>主表核对 ${a.checked} 格</h3>${tag(a.passed?'规则通过':'需要修正',a.passed?'green':'orange')}</div>
 ${v.modelRun?`<p>${esc(current.provider.name)} · ${trialSource(v)} · ${trialTime(v)} · 未报价</p>`:''}
 ${checksHTML(a)}${errorsHTML(a)}${trialRecord(v)}${info(notes)}`,
 btn('close','返回订单','soft')+btn('archive','导出采购档案','primary'),true)
}
let comparison=null
function compareFile(){
 if(isModelOrder(current)||current.state!=='pending'||version!==current.versions.length-1)return
 const o=current,r=o.versions.at(-1).request||o.request
 const base=runTask(r,o.provider.mode)
 comparison={order:o,request:r,base,filename:'',example:false}
 modal('核对交付主表',`<p>按列名、行序和数值逐格比对。可先下载参考表再编辑，或导入用相同格式制作的 UTF-8 CSV。只核对主表，订单附表沿用本机版本。</p>
 <div class="actionrow">${btn('ref-csv',ico('download')+'参考主表','soft')}${btn('bad-example',ico('info')+'载入错例','soft')}${btn('actual-csv',ico('upload')+'导入 CSV','primary')}</div>
 <input id="reviewFile" type="file" accept=".csv,.tsv,.txt" hidden><div id="finding">${info('未提交前不影响订单。提交有差异的主表后会阻止验收，可以再传修正版或恢复本地结果。')}</div>`,
 btn('close','返回','soft')+btn('attach','记入交付版本','primary','id="attach" disabled'),true)
 $('#reviewFile').onchange=async e=>{
  const input=e.target,file=input.files[0]
  input.value=''
  if(!file)return
  $('#attach').disabled=true;$('#formerror').textContent='';$('#finding').innerHTML=''
  try{
   if(file.size>1000000)fail('文件大于 1 MB，请缩小后再导入。')
   const raw=await file.text()
   if(input.isConnected)checkUpload(raw,file.name,false)
  }catch(e){if(input.isConnected)problem(e)}
 }
}
function exampleCSV(incorrect){
 if(isModelOrder(current)||comparison?.order!==current)return
 const s=comparison.base.sheets[0],rows=s.rows.map(row=>row.slice())
 if(incorrect){
  if(comparison.request.task==='sensors'){
   rows[0][1]=rows[0][1]===0.2?0.25:0.2
   rows[0][2]=rows[0][2]==='符合'?'不满足要求':'符合'
  }else if(comparison.request.task==='aggregate')rows[0][1]='错误值'
  else rows[0][0]=rows[0][0]+'（错例）'
 }
 const text=E.csv(s.headers,rows)
 if(incorrect)checkUpload(text,'人为改错的演示数据',true)
 else saveBlob(new Blob([text],{type:'text/csv;charset=utf-8'}),current.id+'_参考主表.csv')
}
function checkUpload(text,name,example){
 const c=comparison
 if(isModelOrder(current)||c?.order!==current)return
 $('#formerror').textContent=''
 const {sheet,...audit}=Audit.csv(c.request,current.provider.mode,c.base.sheets,text)
 // Only reverse safety escaping in values that match the exact exported reference.
 const ref=c.base.sheets[0],safe=E.parse(E.csv(ref.headers,ref.rows))
 const normalize=(v,expected,quoted)=>v===quoted&&typeof expected==='string'&&v==="'"+expected?expected:v
 sheet.headers=sheet.headers.map((v,j)=>normalize(v,ref.headers[j],safe.headers[j]))
 sheet.rows=sheet.rows.map((row,i)=>row.map((v,j)=>normalize(v,ref.rows[i]?.[j],safe.rows[i]?.[j])))
 if(sheet.headers.some(h=>h.length>250)||sheet.rows.some(row=>row.some(v=>v.length>6000)))fail('列名或单元格过长，请检查文件内容。')
 Object.assign(c,{sheet,audit,filename:name,example})
 $('#finding').innerHTML=`<div class="rowspread"><b>${esc(name)}</b>${tag(audit.passed?'主表一致':'需修正',audit.passed?'green':'orange')}</div>
 ${errorsHTML(audit)}${checksHTML(audit)}${info('提交后会保留当前版本，并把这份主表作为下一版。'+(audit.passed?'':'差异解决之前不能确认验收。'))}`
 $('#attach').disabled=false
}
function attachSheet(){
 const c=comparison,o=current
 if(isModelOrder(o)||!c?.sheet||o!==c.order||o.state!=='pending'||version!==o.versions.length-1)return
 const result={...c.base,sheets:[c.sheet,...c.base.sheets.slice(1)],title:c.audit.passed?'交付主表与参考表一致':'主表差异待处理',stats:[],details:['当前主表来自'+(c.example?'人为改错的演示数据':'导入的文件')+'。原始参考信息和其他附表由本机生成，查看核对报告了解差异。']}
 o.versions.push({time:Date.now(),request:c.request,filename:c.filename,note:c.example?'演示错例，非真实交付':'核对外部主表 · '+c.filename,example:c.example,external:!c.example,audit:c.audit,result})
 comparison=null;persist();go('detail',o)
}
function restoreInternal(){
 const o=current,v=o.versions.at(-1)
 if(isModelOrder(o)||o.state!=='pending'||v.audit.passed)return
 o.versions.push(evaluated(v.request||o.request,o.provider.mode,'重新按当前条件生成本地结果，保留原差异记录'))
 persist();go('detail',o)
}
function comparisonView(){
 const v=current.versions[version],prev=current.versions[version-1]
 if(!prev)return
 const old=prev.result.sheets[0],now=v.result.sheets[0]
 const changes=[]
 let total=0
 const a=[old.headers,...old.rows],b=[now.headers,...now.rows]
 for(let i=0;i<Math.max(a.length,b.length);i++){
  const x=a[i]||[],y=b[i]||[]
  for(let j=0;j<Math.max(x.length,y.length);j++){
   if(String(x[j]??'')===String(y[j]??'')&&j<x.length&&j<y.length)continue
   total++;if(changes.length<40)changes.push([i+1,now.headers[j]||old.headers[j],x[j]??'〔无〕',y[j]??'〔无〕'])
  }
 }
 modal(`主表变更 · V${version} → V${version+1}`,`<p>${esc(v.note)}</p><h4>按行列位置对比，共 ${total} 处变化${total>40?'（前 40 处）':''}</h4>${total?table(['行号','字段','上一版','本版'],changes):'<p>两版主表内容一致。</p>'}`,btn('close','返回订单','primary'),true)
}
