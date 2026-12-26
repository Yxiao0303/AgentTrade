'use strict'

const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
for(const script of ['engine','workbook','audit','archive','task','benchmark'])require('../src/'+script+'.js')
const {sheets,ledger}=globalThis.TradeArchive
const byName=(book,name)=>book.find(s=>s.name===name)
const kv=(book,name)=>Object.fromEntries(byName(book,name).rows)
const values=sheet=>sheet.rows.map(row=>Object.fromEntries(sheet.headers.map((key,i)=>[key,row[i]])))

// Synthetic test data. The real parser and auditor check the mock response.
function fixture(flags={}) {
  const request={task:'clean',raw:'物料,编号\n探头,009\n探头,009',budget:75,due:15}
  const content=JSON.stringify({headers:['物料','编号'],rows:[['探头','009']],basis:'第 2 行重复 <img src=x>'})
  const {sheet,notes,audit}=globalThis.TradeBench.evaluate({request,strategy:'evidence',content})
  assert.equal(audit.passed,true)
  const time=1700500000000
  const modelRun={model:'mock:1b',strategy:'evidence',time:time-60000,elapsedMs:1362,loadMs:0,
    promptTokens:125,outputTokens:53,content,notes,replay:false,...flags}
  const provider={kind:'model',name:'mock:1b · 附依据核对',idx:3,id:'model',price:0,time:0,minutes:0,mode:2}
  const result={title:'清洗结果',details:[],stats:[],evidence:[],sheets:[sheet]}
  return {id:'AI-TEST',state:'pending',time,request,provider,versions:[{time,note:'试单',request,result,audit,modelRun}]}
}
const manual={manual:true,elapsedMs:null,loadMs:null,promptTokens:null,outputTokens:null}

test('采购档案分开记录建单时间、实测时间、来源、依据和原始响应，不写入模拟报价',()=>{
  for(const replay of [true,false]){
    const order=fixture({replay}),source=replay?'历史实测':'本次实测'
    const snapshot=JSON.stringify(order),book=sheets(order)
    const meta=kv(book,'采购档案'),record=kv(book,'模型记录')
    assert.equal(meta['最新版本来源'],source)
    assert.equal(meta['报价'],'未报价')
    assert.equal(meta['用时（秒）'],1.362)
    assert.notEqual(meta['建单时间（本地）'],record['实测时间（本地）'])
    assert.equal(meta['模拟金额（元）'],undefined)
    assert.equal(byName(book,'报价快照'),undefined)
    assert.equal(record['来源'],source)
    assert.equal(record['加载耗时（毫秒）'],0)
    assert.equal(record['输出 token'],53)
    assert.equal(record['模型依据 1'],order.versions[0].modelRun.notes[0])
    assert.equal(record['原始响应'],order.versions[0].modelRun.content)
    assert.equal(values(byName(book,'交付版本'))[0]['来源'],source)
    assert.equal(byName(book,'最新交付主表').rows[0][1],'009')
    assert.ok(globalThis.TradeBook.create(book).length)
    assert.equal(JSON.stringify(order),snapshot)
  }
})

test('长响应按码点切分，能按原顺序复原文本',()=>{
  const o=fixture(),run=o.versions[0].modelRun
  run.content='a'.repeat(599)+'🛩'.repeat(4300)+'\n尾行'
  const rows=byName(sheets(o),'模型记录').rows.filter(([label])=>label.startsWith('原始响应'))
  assert.equal(rows.map(([,value])=>value).join(''),run.content)
  assert.ok(rows.every(([,value])=>value.isWellFormed()))
})

test('采购档案按实际核对项区分传感器引用和未验证的文字依据',()=>{
  const o=fixture(manual),v=o.versions[0]
  assert.match(kv(sheets(o),'模型记录')['复核范围'],/文字依据请自行复核/)
  const request={task:'sensors',low:-20,high:50,limit:.2}
  const content=JSON.stringify({rows:[
    {name:'TMP116',max:.25,verdict:'不满足要求',basis:'[-40,105,0.25]'},
    {name:'TMP116N',max:.3,verdict:'不满足要求',basis:'[-25,85,0.3]'},
    {name:'TMP117',max:.1,verdict:'符合',basis:'[-20,50,0.1]'}
  ]})
  const {sheet,notes,audit}=globalThis.TradeBench.evaluate({request,strategy:'evidence',content})
  assert.equal(audit.passed,true)
  o.request=v.request=request;v.result.sheets=[sheet];v.audit=audit
  Object.assign(v.modelRun,{notes,content})
  assert.match(kv(sheets(o),'模型记录')['复核范围'],/引用的规格.*未验证模型身份/)
})

test('台账单列模型试单，排除模拟订单计数、金额和报价缺失项',()=>{
  const a=fixture(),b=fixture({replay:true}),c=fixture(manual)
  a.state='accepted';a.provider.price=99
  b.id='AI-REPLAY';b.state='cancelled'
  c.id='AI-MANUAL'
  const paid={id:'AT-MOCK',state:'accepted',provider:{name:'模拟服务',price:29}}
  const book=ledger([a,b,c,paid])
  assert.deepEqual(byName(book,'台账汇总').rows.map(r=>r.slice(1,4)),[[1,29,0],[0,0,0],[0,0,0]])
  assert.deepEqual(byName(book,'订单台账').rows.map(r=>r[0]),[paid.id])
  const trials=values(byName(book,'模型试单'))
  assert.deepEqual(trials.map(r=>r['来源']),['本次实测','历史实测','手动录入'])
  assert.deepEqual(trials.map(r=>r['用时（秒）']),[1.362,1.362,'用时未知'])
  assert.ok(trials.every(r=>r['报价']==='未报价'))
  assert.ok(!JSON.stringify(book).includes('第 2 行重复'))
  assert.ok(globalThis.TradeBook.create(book).length)
  const archive=sheets(c)
  assert.doesNotMatch(JSON.stringify(archive),/实测/)
  assert.equal(kv(archive,'模型记录')['输入 token'],'未记录')
})

// Exercise the real order actions with a minimal in-memory browser shell.
const appSource=['ui','market','fulfillment','desk','review','actions'].map(name=>
  fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8')).join('\n;\n')
const load=new Function('document','window','location','localStorage','sessionStorage','initial',
  "const {isModelOrder,trialSource,trialTime}=globalThis.TradeArchive;function labPage(){}function sellerPage(){}\n"+
  appSource+'\norders=[initial];go("detail",initial);return {act:doAction,stale:()=>{comparison={sheet:{},order:current}}}')
function app(order){
  const body={},dialog={showModal(){this.open=true},close(){this.open=false}}
  const ui={'#app':body,'#dialog':dialog}
  const document={addEventListener(){},querySelector:q=>ui[q]??={}}
  const storage={getItem(){return null},setItem(){}}
  return {body,dialog,...load(document,{scrollTo(){}},{protocol:'file:'},storage,storage,order)}
}

test('列表、详情和验收报告标明来源与用时，显示原始响应时转义 HTML',()=>{
  for(const [flags,label,duration] of [[{},'本次实测','1.362 秒'],[{replay:true},'历史实测','1.362 秒'],[manual,'手动录入','用时未知']]){
    const {act,body,dialog}=app(fixture(flags))
    const detail=body.innerHTML
    act('read-audit')
    const report=dialog.innerHTML
    act('go','orders')
    for(const html of [body.innerHTML,detail,report]){
      assert.ok(html.includes(label)&&html.includes(duration)&&html.includes('未报价'))
      assert.doesNotMatch(html,/<img src=x>/)
      if(flags.manual)assert.doesNotMatch(html,/本次实测|历史实测/)
    }
    assert.match(detail,/&lt;img src=x&gt;/)
    assert.doesNotMatch(detail,/模拟金额|data-do="(?:review-file|revise|restore|attach|quotes)"/)
    for(const action of ['accept','download','cancel','delete','archive'])assert.ok(detail.includes('data-do="'+action+'"'))
  }
})

test('即使触发旧按钮也无法附加、覆盖或修订试单，仍可确认、取消和删除',()=>{
  const o=fixture(),{act,stale,body,dialog}=app(o)
  const before=JSON.stringify(o.versions)
  stale()
  for(const action of ['review-file','attach','bad-example','ref-csv','revise'])act(action)
  assert.ok(!dialog.open)
  o.versions[0].audit.passed=false
  act('restore')
  assert.throws(()=>act('approve','accept'),/差异/)
  o.versions[0].audit.passed=true
  assert.equal(JSON.stringify(o.versions),before)
  act('approve','accept')
  assert.equal(o.state,'accepted')
  assert.match(body.innerHTML,/已确认验收/)
  act('approve','delete')
  assert.doesNotMatch(body.innerHTML,/AI-TEST/)
  const cancelled=fixture(manual)
  app(cancelled).act('approve','cancel')
  assert.equal(cancelled.state,'cancelled')
})
