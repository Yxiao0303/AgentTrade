const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine.js');
require('../src/audit.js');
const E = globalThis.TradeEngine, A = globalThis.TradeAudit;
const request = {task:'sensors', low:-20, high:50, limit:0.2};
const headers = ['型号','误差上限 (°C)','判定','要求温区','允许误差 (°C)','供电 (V)'];
function baseline() {
  return [{name:'规格对比',headers:[...headers],rows:[
    ['TMP116',0.25,'不满足要求','-20 至 50 °C',0.2,3.3],
    ['TMP116N',0.30,'不满足要求','-20 至 50 °C',0.2,3.3],
    ['TMP117',0.10,'符合','-20 至 50 °C',0.2,3.3]
  ]}];
}

test('3.3 V 轻量表重算准确，导出 CSV 可直接回读，数值末尾补零不误报', () => {
  const sheets = baseline();
  const checked = A.inspect(request, 2, sheets);
  assert.equal(checked.passed, true);
  assert.equal(checked.checked, 18);
  const text = E.csv(headers, sheets[0].rows).replace('"0.3"', '"0.300"');
  const result = A.csv(request, 2, sheets, text);
  assert.equal(result.passed, true);
  assert.equal(result.sheet.rows[1][1], '0.300');
  assert.equal(A.csv(request, 2, sheets, text.replace('0.300', '0.30000000000000001')).passed, false);
});

test('误取局部温区、误判、填错供电时分别指出 Excel 的行号和字段', () => {
  const sheets = baseline();
  sheets[0].rows[0][1] = 0.20;
  sheets[0].rows[0][2] = '符合';
  sheets[0].rows[2][5] = 5;
  const a = A.inspect(request, 2, sheets);
  assert.equal(a.passed, false);
  assert.deepEqual(a.defects.map(x => [x.row,x.field]), [[2,headers[1]],[2,headers[2]],[4,headers[5]]]);
  assert.equal(a.defects[0].expected, '0.25');
  assert.equal(a.totalDefects, 3);
});

test('外部交付缺列、错表头、空值、漏行和多余行均拦截', () => {
  const sheets = baseline(), rows = sheets[0].rows;
  const check = (h,r) => A.csv(request, 2, sheets, E.csv(h,r));
  assert.equal(check(headers.slice(1), rows.map(row => row.slice(1))).passed, false);
  assert.equal(check(['商品',...headers.slice(1)], rows).defects[0].row, 1);
  assert.equal(check(headers, rows.slice(0,2)).passed, false);
  assert.equal(check(headers, [...rows, rows[0]]).passed, false);
  const copy = structuredClone(rows);
  copy[1][2] = '';
  assert.equal(check(headers, copy).checks.find(c=>c.title.includes('必填')).pass, false);
});

test('清洗按原始输入重查，识别料号前导零、重复、空格和擅自补空', () => {
  const r = {task:'clean',raw:' 编号 ,内容\n001, A\n001,A\n002,\n003,=123'};
  const c = E.clean(E.parse(r.raw));
  assert.equal(A.inspect(r,1,[c]).passed,true);
  assert.equal(A.csv(r,1,[c],E.csv(c.headers,c.rows)).passed,true);
  const bad = {headers:c.headers, rows:[['1',' A'],['002','补充'],['003','=123'],['003','=123']]};
  assert.equal(A.inspect(r,1,[bad]).totalDefects,4);
});

test('分组需核对各组合计及参与行数，深度档必带计入明细与原始数据', () => {
  const r = {task:'aggregate',raw:'组,数\n甲,3\n乙,8\n甲,2.5\n乙,无',group:0,amount:1};
  const main = {name:'分组汇总',headers:['组','数合计','有效行数'],rows:[['乙',8,1],['甲',5.5,2]]};
  const source = {...E.parse(r.raw),name:'原始数据'};
  const log = {name:'计入明细',headers:['原始记录序号','分组','原值','处理结果'],
    rows:source.rows.map(([key,value],i)=>[i+1,key,value,i===3?'跳过':'计入'])};
  assert.equal(A.inspect(r,0,[main,log,source]).passed,true);
  assert.equal(A.inspect(r,0,[main]).passed,false);
  assert.equal(A.csv(r,0,[main],E.csv(main.headers,main.rows)).passed,true);
  main.rows[0][2]=2;
  main.rows[1][1]=5;
  log.rows[3][3]='计入';
  assert.equal(A.inspect(r,0,[main,log,source]).totalDefects,3);
});

test('问题列表最多 50 条且值有长度上限，问题总数仍完整', () => {
  const r = {task:'clean',raw:'ID\n'+Array.from({length:70},(_,i)=>'item'+i).join('\n')};
  const bad = {headers:['ID'],rows:Array.from({length:70},()=>['x'.repeat(1000)])};
  const a = A.inspect(r,1,[bad]);
  assert.equal(a.totalDefects,70);
  assert.equal(a.defects.length,50);
  assert.ok(a.defects.every(d => d.actual.length<=56));
});

test('结构异常给出中文错误', () => {
  assert.throws(()=>A.csv(request,2,baseline(),'a,b\n单'),/列/);
  assert.throws(()=>A.csv(request,2,baseline(),'\0'),/UTF-8/);
  assert.throws(()=>A.csv(request,2,baseline(),'x'.repeat(500001)),/文件过大/);
  assert.throws(()=>A.csv(request,2,[],'a\nb'),/主表/);
});
