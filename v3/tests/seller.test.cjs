const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
require('../src/engine.js')
const read=name=>fs.readFileSync(path.resolve(__dirname,'../src/'+name+'.js'),'utf8')
// Exercise the exact same browser fragment without adding a global to the app.
const {protocol:P,key,report}=new Function('E','money',read('seller')+'\nreturn {protocol:SellerProtocol,key:sellerKey,report:sellerReport}')(globalThis.TradeEngine,x=>x.toFixed(2))
const req={task:'sensors',low:-20,high:50,limit:0.2,budget:50,due:30,required:false}
const summary=P.summarize(req)
const quote={name:'资料校对',base:29.55,minutes:5,mode:0,note:'逐项核对文件来源。'}
test('报价交换保留报价条件，不回传买方备注',()=>{
  const rfq=P.pack(summary,null,'仅用于估价')
  assert.deepEqual(P.read(JSON.stringify(rfq),false),rfq)
  const bid=P.pack(rfq.summary,quote)
  assert.equal('remark' in bid,false)
  assert.equal(bid.scope,key(req))
  assert.deepEqual(P.read('\uFEFF'+JSON.stringify(bid),true).quote,quote)
  assert.throws(()=>P.read(JSON.stringify(rfq),true))
  assert.throws(()=>P.read(JSON.stringify(bid),false))
})
test('文件中只保留行列规模与列号，原始内容、列名、文件名均不出机',()=>{
  const x={...req,raw:'地区,订单额\n样本,100',filename:'报价.csv',amount:1,group:0}
  for(const task of ['clean','aggregate']){
    const s=P.summarize({...x,task})
    assert.doesNotMatch(JSON.stringify(P.pack(s)),/地区|订单额|样本|报价.csv/)
    assert.equal(s.columns,2);assert.equal(s.rows,1)
    if(task==='aggregate'){assert.equal(s.group,1);assert.equal(s.amount,2)}
    assert.equal(key({...x,task}),key({...x,task,raw:'x,y\na,2'}))
    assert.notEqual(key({...x,task}),key({...x,task,raw:'x,y\na,2\na,3'}))
  }
})
test('预算、交期、核验要求和温区变更会使原报价失效',()=>{
  for(const change of [{budget:49},{due:5},{required:true},{high:51},{low:-10},{limit:0.12}]){
    const r={...req,...change}
    assert.notEqual(key(req),key(r))
    assert.equal(P.compare(summary,P.summarize(r)).length,1)
  }
  assert.equal(report({...quote,base:52,minutes:37,mode:1},{...summary,required:true}).length,3)
})
test('损坏、类型错误、伪造字段和越界值均拒绝导入',()=>{
  const bid=P.pack(summary,quote)
  for(const extra of [{type:'other'},{version:3},{scope:'x'},{arbitrary:'extra'},{summary:{...summary,file:'x'}}]){
    assert.throws(()=>P.read(JSON.stringify({...bid,...extra}),true))
  }
  for(const extra of [{base:0},{base:1.003},{minutes:0},{minutes:'1'},{mode:4},{note:' '},{name:'<img>'},{id:'u2'}]){
    assert.throws(()=>P.read(JSON.stringify({...bid,quote:{...quote,...extra}}),true))
  }
  assert.throws(()=>P.read('bad json',false))
  assert.throws(()=>P.pack({...summary,low:100}))
})
