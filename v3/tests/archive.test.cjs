'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
require('../src/workbook.js');
require('../src/archive.js');
const {sheets,ledger}=globalThis.TradeArchive;
const build=globalThis.TradeBook.create;
const lookup=(sheets,name)=>sheets.find(s=>s.name===name);
const objects=sheet=>sheet.rows.map(row=>Object.fromEntries(sheet.headers.map((h,i)=>[h,row[i]])));
const memo=sheets=>Object.fromEntries(lookup(sheets,'采购档案').rows);
const fixture=()=>{
  const request={task:'sensors',low:-20,high:50,limit:.2,budget:50,due:30,required:true,raw:'隐私原文'};
  const provider={name:'演示服务',price:29,time:8,mode:0,id:'u1',kind:'exchange',note:'手动录入'};
  const audit={passed:true,checked:2,totalDefects:0,checks:[{title:'主表',pass:true,detail:'2 项'}]};
  const main={headers:['型号','误差'],rows:[['TMP116',.25]]};
  const result={title:'测试交付',sheets:[main,{name:'原始数据',headers:['内容'],rows:[['另一段原文']]}]};
  return {id:'AT-T1',request,provider,state:'pending',sort:'price',time:1700000000000,
    quotes:[provider,{id:'x',name:'另一服务',price:33,time:20,mode:2,warnings:['缺少明细']}],
    versions:[{time:1700000000001,note:'首次交付',result,audit}]};
};
test('采购档案保留报价与选择参考，排除原文件及非主表内容',()=>{
  const o=fixture(), archive=sheets(o), meta=memo(archive);
  assert.equal(meta['状态'],'待验收');
  assert.equal(meta['最新版本自动复核'],'通过');
  assert.match(meta['说明'],/未付款.*非交易凭证/);
  assert.doesNotMatch(JSON.stringify(archive),/隐私原文|另一段原文/);
  const q=objects(lookup(archive,'报价快照'));
  assert.deepEqual(q.map(r=>r['选择结果']),['已选','不可选']);
  assert.equal(q[0]['来源'],'询价回复');
  assert.equal(q[0]['选择参考'],'价格优先首位');
  assert.equal(q[1]['选择参考'],'缺少明细');
  assert.equal(lookup(archive,'最新交付主表').rows[0][1],.25);
  assert.ok(build(archive).length>0);
});
test('不同版本保留修订原因、外部复核失败与最新交付，差异明细按版限 50 条',()=>{
  const o=fixture(),orig=o.versions[0];
  const defects=Array.from({length:61},(_,i)=>({row:i+2,field:'型号',expected:'A',actual:'B',reason:'型号错误'}));
  const audit={passed:false,checked:65,totalDefects:61,defects,checks:[{title:'型号',pass:false}]};
  o.versions.push({external:true,filename:'外部.csv',note:'更正温区',request:{...o.request,low:-10},
    result:{sheets:[{headers:['型号','误差'],rows:[['TMP116',.2]]}]},audit});
  const before=JSON.stringify(o), archive=sheets(o), history=objects(lookup(archive,'交付版本'));
  assert.equal(history[0]['版本状态'],'历史版本');
  assert.equal(history[1]['自动复核'],'未通过');
  assert.equal(history[1]['说明或修订原因'],'更正温区');
  assert.equal(history[1]['提交文件名'],'外部.csv');
  assert.match(history[1]['本版条件'],/-10/);
  assert.equal(history[1]['上版条件'],history[0]['本版条件']);
  assert.equal(history[1]['差异总数'],61);
  assert.equal(lookup(archive,'差异明细').rows.length,50);
  assert.equal(lookup(archive,'自动复核').rows.length,2);
  assert.equal(lookup(archive,'最新交付主表').rows[0][1],.2);
  assert.equal(orig.result.sheets[0].rows[0][1],.25);
  assert.equal(JSON.stringify(o),before);
  assert.ok(build(archive).length>0);
});
test('空台账和未完成订单可导出，不把缺失复核或报价当成通过或零元',()=>{
  const none=ledger([]);
  assert.equal(lookup(none,'订单台账').rows.length,0);
  assert.deepEqual(lookup(none,'台账汇总').rows.map(r=>r[1]),[0,0,0]);
  const o={id:'incomplete',state:'pending',request:{task:'aggregate',group:0,amount:2}};
  const archive=sheets(o);
  assert.equal(memo(archive)['最新版本来源'],'未交付');
  assert.equal(memo(archive)['最新版本自动复核'],'未复核');
  assert.match(memo(archive)['原始条件'],/第 1 列.*第 3 列/);
  assert.equal(lookup(archive,'最新交付主表'),undefined);
  assert.equal(lookup(ledger([o]),'台账汇总').rows[1][3],1);
  assert.ok(build(archive).length>0);
  assert.ok(build(none).length>0);
});
test('模拟金额按分累加，按状态分列，修订不重复计价',()=>{
  const orders=[['accepted',.1],['accepted',.2],['pending',.03],['cancelled',19.99]].map(([state,price],i)=>{
    const o=fixture();
    o.id='AT-'+i;o.state=state;o.provider.price=price;
    o.versions.push({...o.versions[0],note:'二次交付'});
    return o;
  });
  const all=ledger(orders);
  assert.deepEqual(lookup(all,'台账汇总').rows.map(r=>r.slice(0,3)),[['已验收',2,.3],['待验收',1,.03],['已取消',1,19.99]]);
  assert.equal(lookup(all,'订单台账').rows.length,4);
  assert.ok(build(all).length>0);
});
