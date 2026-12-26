const onDevice=location.origin==='http://127.0.0.1:41816'
const E=globalThis.TradeEngine, W=globalThis.TradeBook
const tasks={sensors:'产品规格对比',clean:'表格清洗去重',aggregate:'分组统计汇总'}
const sample={
 clean:'物料编号,品名,类别,备注\nAT-10, 温度传感器 ,传感器,样件\nAT-12,控制板, 主控,待复核\nAT-10,温度传感器,传感器,样件\nAT-24,杜邦线,连接件,\nAT-26,排针,连接件,通用\nAT-12,控制板,主控,待复核',
 aggregate:'项目,材料,数量\n机翼,碳杆,6\n机身,连接件,4\n尾翼,碳杆,2\n机翼,连接件,8\n机身,碳杆,3\n尾翼,连接件,2\n起落架,螺丝,6'
}
const providers=[
 {id:'prism',name:'Prism',idx:0,mode:0,base:39,minutes:12},
 {id:'flash',name:'Flash',idx:1,mode:1,base:29,minutes:3},
 {id:'moss',name:'Moss',idx:2,mode:2,base:16,minutes:8}]
const modes=[
 {name:'深度核验',file:'Excel · 3 张表',rev:2,desc:{sensors:'核对型号与温区，附手册出处及逐项核验说明。',clean:'保留原表，附清洗结果和逐行变更明细。',aggregate:'汇总各组数值，附原始表和逐行计入明细。'}},
 {name:'极速交付',file:'Excel · 1 张表',rev:1,desc:{sensors:'快速对比关键参数，标注适用温区和手册页码。',clean:'清除首尾空格和重复行，导出可编辑的工作表。',aggregate:'按选定字段汇总，按合计值降序输出明细。'}},
 {name:'轻量处理',file:'CSV 文件',rev:0,desc:{sensors:'提取各型号的误差上限与判定结果，适合初筛。',clean:'修剪空格并去重，导出轻量 CSV 文件。',aggregate:'按分组输出合计与有效行数，便于二次处理。'}}
]
const key='agent-trade-demo-3'
let orders=[],locals=[],saved=true
try{const store=JSON.parse(localStorage.getItem(key)||'{}');orders=store.orders||[];locals=store.locals||[]}catch{saved=false}
function persist(){try{localStorage.setItem(key,JSON.stringify({orders,locals}));saved=true}catch{saved=false;toast('浏览器存储空间不足或不可用，新更改仅在本页保留。')}}
const all=()=>[...providers,...locals]
const service=id=>all().find(p=>p.id===id)
const draft=(task='sensors')=>({task,low:-10,high:50,limit:.2,budget:50,due:30,raw:sample[task]||'',filename:task==='sensors'?'TI 温度传感器规格书':'示例数据.csv',group:0,amount:2,custom:false,required:false})
let req=draft(),sort='balanced',page='home',filter='all',current=null,editing=null,sourceDraft=null,chosen=null
const nav=[['lab','模型实测'],['home','智能采购'],['services','服务市场'],['orders','我的订单'],['seller','服务商工作台']]
const dataSize=r=>r.task==='sensors'?3:E.parse(r.raw).rows.length
const money=x=>Number(x).toFixed(2)
const sensorRule=r=>`3.3 V 供电，温区 ${r.low} 至 ${r.high} °C，最大绝对误差不超过 ${r.limit.toFixed(2)} °C。`
function rule(r){
 if(r.task==='sensors')return sensorRule(r)
 if(r.task==='clean')return '去除单元格首尾空格，保留首次出现的整行，缺失值留空。'
 const h=E.parse(r.raw).headers
 return `按「${h[r.group]}」分组，对「${h[r.amount]}」求和，降序排列。`
}
const formats=r=>r.task==='sensors'?'2 份公开手册 · 3 个型号':`${dataSize(r)} 行 · ${E.parse(r.raw).headers.length} 列${r.custom?' · 本地数据':' · 示例数据'}`
function quote(p,r=req){
 const extra=p.scoped?0:Math.max(0,Math.ceil(dataSize(r)/50)-1),price=+(p.base+extra*[3,2,1][p.mode]).toFixed(2),time=p.minutes+extra
 const warnings=[]
 if(p.scoped&&sellerKey(r)!==p.scoped)warnings.push('适用其他询价')
 if(price>r.budget)warnings.push('超过预算')
 if(time>r.due)warnings.push('超出时限')
 if(r.required&&p.mode!==0)warnings.push('缺少明细')
 return {...p,price,time,warnings,score:price*.36+time*.65+[0,14,25][p.mode]}
}
function quotes(){
 const arr=all().filter(p=>!p.scoped||p.scoped===sellerKey(req)).map(p=>quote(p))
 const by={balanced:'score',price:'price',speed:'time'}[sort]
 return arr.sort((a,b)=>Number(!!a.warnings.length)-Number(!!b.warnings.length)||a[by]-b[by]||a.price-b.price)
}
function renderBar(){
 $('#bar').innerHTML=`<button data-do="go:lab" class="brand">${brand}<sup>V3</sup></button><nav>${nav.map(([k,t])=>`<button data-do="go:${k}" ${page===k||page==='detail'&&k==='orders'?'aria-current="page"':''}>${t}${k==='orders'&&orders.some(o=>o.state==='pending')?'<i></i>':''}</button>`).join('')}</nav><div class="util">${btn('help',ico('help',18)+'<span>使用指南</span>','link','aria-label="使用指南"')}<span class="vr"></span>${btn('about','<i></i>'+(onDevice?'本机版':'离线版'),'localpill')}</div>`
}
function hero(title,desc,small=false){return `<section class="mast ${small?'short':''}"><div class="wrap mastin"><div><h1>${title}</h1><p>${desc}</p></div>${small?'':$('#art').innerHTML}</div></section>`}
function config(lab=false){
 return `<div class="panel settings"><div class="rowspread"><h2>${ico('sliders',19)}采购需求</h2>${btn('reset',ico('redo',14)+'重置','link muted small')}</div>
 <div class="field"><label for="task">任务类型</label>${select('task',Object.entries(tasks),req.task,'任务类型')}</div>
 <div class="field"><div class="rowspread"><label>任务资料</label>${req.task!=='sensors'?btn('source',ico('upload',14)+'导入数据','link small'):''}</div>
 <button class="source" data-do="source"><span class="filebadge ${req.task==='sensors'?'pdf':''}">${ico(req.task==='sensors'?'doc':'file',22)}</span><span><b>${esc(req.filename)}</b><small>${esc(formats(req))}</small></span>${ico('right',16)}</button></div>
 <div class="field"><div class="rowspread"><label>验收条件</label>${req.task==='clean'?'':btn('rule',ico('edit',13)+'修改','link small')}</div><div class="conditions">${esc(rule(req))}</div>${lab&&req.task==='sensors'?temperatureSwitch():''}</div>
 ${lab?`<div class="taskextra"><p>${req.task==='sensors'?'可切换温区，比较两组记录。':'实测上限为 12 行、6 列、1200 字符。'}</p>${btn('go:home',ico('brief')+'设置采购条件','soft full')}</div></div>`:`<div class="double field"><div><label for="budget">预算上限</label><div class="fieldmoney"><span>¥</span><input id="budget" type="number" inputmode="decimal" min="0" max="99999" step=".01" value="${req.budget}"></div></div>
 <div><label for="due">交付时限</label>${select('due',[3,5,10,15,30,60,120].map(t=>[t,t+' 分钟']),req.due,'交付时限')}</div></div>
 <label class="checkline"><input type="checkbox" id="required" ${req.required?'checked':''}>必须附带核验明细</label>
 <div id="budgetError" role="alert"></div>
 ${btn('rfq',ico('upload',16)+'导出询价单','primary full large','id="refresh"')}</div>`}`
}
function offer(p,best,market=false){
 const m=modes[p.mode],block=p.warnings.length&&!market
 return `<article class="panel offer ${best?'best':''} ${block?'excluded':''}">
 <div class="heading">${avatar(p.idx)}<div class="txt"><div class="offerTitle"><h3>${esc(p.name)} <span>${m.name}</span></h3>${best?tag(ico('spark',13)+({balanced:'推荐',price:'价格优先',speed:'用时优先'}[sort])):''}${p.scoped?tag('应标','green'):p.idx===3?tag('自定义','gray'):''}</div>
 <p>${p.scoped&&p.note?esc(p.note):m.desc[market?'sensors':req.task]}</p></div></div>
 <div class="price"><small>¥</small>${Math.floor(p.price)}<span>.${money(p.price).split('.')[1]}</span>${market&&!p.scoped?'<em> 起</em>':''}</div>
 <div class="features"><span>${ico('clock')} ${p.time} 分钟</span><span>${ico('file')} ${m.file}</span><span>${ico('redo',15)}${m.rev?m.rev+' 次修订':'无修订'}</span></div>
 <div class="pick">${block?`<strong>${p.warnings.join(' · ')}</strong>`:''}${btn('show:'+p.id,block?'查看原因':market?'查看服务':'方案详情','link small muted')}
 ${block?'':btn('choose:'+p.id,(market?'去询价':'选择方案')+ico('arrow',15),best?'primary':'secondary')}</div></article>`
}
function offers(){
 saveDraft()
 const list=quotes(),usable=list.filter(p=>!p.warnings.length)
 const infoBox=$('#focusBid');if(infoBox)infoBox.textContent=usable.length?'查看 '+usable.length+' 份可选报价，比较交付差异':'没有匹配报价，试试放宽限制'
 $('#offerlist').innerHTML=(!usable.length?`<div class="notice warn">${ico('info',18)}<div>当前条件下无可选方案。可提高预算、放宽时限或调整明细要求。</div>${btn('relax','恢复默认条件','link small')}</div>`:'')+list.map(p=>offer(p,p===usable[0])).join('')
 $('#total').textContent=usable.length===list.length?`${list.length} 个方案`:`${usable.length} / ${list.length} 可选`
}
function home(){
 $('#app').innerHTML=deskBanner()+`<div class="wrap work"><aside>${config()}</aside><section class="bids"><div class="rowspread bidhead"><div><h2>服务报价</h2><span id="total"></span></div>
 <div class="sorttools">${btn('bid-import',ico('download',15)+'导入报价','link small')}<div class="sortby">${ico('updown',15)}${select('sort',[['balanced','综合推荐'],['price','价格优先'],['speed','速度优先']],sort,'报价排序')}</div></div></div>
 <div id="offerlist"></div><div class="hint">${ico('info',15)}<span>本地演示 · 预设报价为模拟值，手填报价未经身份核实，不扣款。</span>${btn('logic','报价规则','link small')}</div></section></div>`
 offers()
}
function services(){
 $('#app').innerHTML=hero('服务市场','管理通用模拟方案与本次询价收到的独立报价。',true)+`<section class="wrap content">
 <div class="rowspread"><h2>全部服务 · ${all().length}</h2>${btn('add',ico('plus')+'录入报价','primary')}</div>
 ${info('“录入报价”创建通用预设。若要按本次需求报价，请前往服务商工作台。应标方案只对匹配的询价生效。')}
 <div class="market">${all().map(p=>offer(quote(p,p.scoped?req:draft()),false,true)).join('')}</div></section>`
}
function ordersPage(){
 let rows=orders.filter(o=>filter==='all'||filter===o.state)
 $('#app').innerHTML=hero('我的订单','复查交付版本和报价记录，导出本地采购档案。',true)+`<section class="wrap content">${orderStats()}<div class="rowspread"><div class="filters">${Object.entries({all:'全部',...states}).map(([k,t])=>btn('filter:'+k,t,k===filter?'active':'')).join('')}</div>${btn('go:home',ico('plus')+'新建任务','primary')}</div>
 ${saved?'':info('本机存储不可用，刷新可能丢失新订单。请及时导出成果。','warn')}
 ${rows.length?rows.map(o=>`<button class="panel orderRow" data-do="order:${o.id}">${avatar(o.provider.idx)}<div class="ot"><b>${tasks[o.request.task]} · ${esc(o.provider.name)}</b><p>${o.id}　${when(o.time)}${isModelOrder(o)?` · ${trialSource(o.versions[0])} · ${trialTime(o.versions[0])}`:""}</p></div>${o.state==='pending'&&!o.versions.at(-1).audit?.passed?tag('有差异','orange'):status(o)}<b>${isModelOrder(o)?"未报价":"¥"+money(o.provider.price)}</b>${ico('right')}</button>`).join(''):`<div class="panel empty">${ico('orders',40)}<h3>${filter==='all'?'还没有订单':'当前分类下暂无订单'}</h3><p>选择一个服务方案，就能在本地生成交付文件。</p>${btn('go:home','去采购'+ico('arrow'),'primary')}</div>`}</section>`
}
function showMarket(id){
 let p=service(id),m=modes[p.mode],q=quote(p)
 if(p.scoped)return scopedDetail(p,q)
 modal(p.name+' · '+m.name,`<div class="heading">${avatar(p.idx)}<div><b>${m.file}　${m.rev} 次修订</b><p>本地模拟服务 · ${p.idx===3?'手动报价':'预设方案'}</p></div></div>
 ${Object.entries(tasks).map(([k,t])=>`<h4>${t}</h4><p>${m.desc[k]}</p>`).join('')}
 <h4>报价明细</h4><p>基础价 ¥${money(p.base)}，用时 ${p.minutes} 分钟。每多 50 行加收 ¥${[3,2,1][p.mode]}，用时增加 1 分钟，不足 50 行按 50 行计。</p>
 ${page==='home'?info(`本次模拟报价 ¥${money(q.price)}，交期 ${q.time} 分钟。${q.warnings.join('、')||'符合当前的预算、交期与明细要求。'}`,q.warnings.length?'warn':''):''}`,
 `${p.idx===3?btn('remove:'+p.id,ico('trash')+'移除报价','link danger'):''}${btn('close','关闭','soft')}${q.warnings.length&&page==='home'?'':btn('choose:'+id,page==='home'?'选择方案':'去询价','primary')}`)
}
