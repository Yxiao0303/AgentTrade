const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine.js');
const {sensors, parse, clean, aggregate, csv} = globalThis.TradeEngine;

test('示例条件按手册最大误差判定，证据链接可定位到原页', () => {
  const result = sensors({low: -20, high: 50, limit: 0.20});
  assert.deepEqual(result.map(({name, max, pass}) => [name, max, pass]), [
    ['TMP116', 0.25, false], ['TMP116N', 0.30, false], ['TMP117', 0.10, true]
  ]);
  for (const entry of result) {
    assert.match(entry.url, /^https:\/\/www\.ti\.com\/lit\/ds\/symlink\/tmp11[67]\.pdf#page=[56]$/);
    assert.ok(entry.url.endsWith('#page=' + entry.page));
    assert.ok(entry.note && entry.source && entry.range);
  }
});

test('边界温度和最大允许误差取等，温区扩大则重新查表', () => {
  assert.equal(sensors({low: -10, high: 85, limit: 0.2})[0].pass, true);
  assert.equal(sensors({low: -10.01, high: 85, limit: 0.2})[0].pass, false);
  assert.deepEqual(sensors({low: -40, high: 125, limit: 0.5}).map(r => r.max), [0.4, 0.4, 0.25]);
  assert.deepEqual(sensors({low: -55, high: 150, limit: 0.3}).map(r => r.pass), [null, null, true]);
  assert.ok(sensors({low: -60, high: 175, limit: 0.8}).every(r => r.max === null && r.pass === null));
  for (const bad of [{low: 1, high: -1, limit: 0}, {low: NaN, high: 1, limit: 0.2}, {low: 0, high: 1, limit: -1}]) {
    assert.throws(() => sensors(bad), /温区/);
  }
});

test('CSV 支持 BOM、双引号转义、跨行引号、CRLF 和空行', () => {
  const source = '\uFEFF\r\n品牌,备注,标价\r\n甲,"说明 ""A,B""\r\n第二行","¥1,230"\r\n\r\n乙,,0';
  assert.deepEqual(parse(source), {
    headers: ['品牌', '备注', '标价'],
    rows: [['甲', '说明 "A,B"\n第二行', '¥1,230'], ['乙', '', '0']]
  });
});

test('TSV 支持横向制表符、含逗号的列名与金额、尾部空列', () => {
  const table = parse('品名,短码\t单价\t备注\nA\t1,230.00\t\nB\t5\t"折扣\t已扣"\n');
  assert.deepEqual(table.rows, [['A', '1,230.00', ''], ['B', '5', '折扣\t已扣']]);
  assert.deepEqual(parse('a,b\n,\n').rows, [['', '']]);
});

test('空白、列数不符、引号错位或不闭合时给出可读错误', () => {
  assert.throws(() => parse(' '), /导入/);
  assert.throws(() => parse('单列标题'), /一行数据/);
  assert.throws(() => parse('x,y\nA,1\nB'), /第 3 行/);
  assert.throws(() => parse('x,y\n"A,1'), /未闭合/);
  assert.throws(() => parse('x,y\n"A"xxx,1'), /双引号/);
});

test('严格限制 500 个数据行与 20 列', () => {
  const line = Array(20).fill('A').join(',');
  assert.equal(parse(Array(501).fill(line).join('\n')).rows.length, 500);
  assert.throws(() => parse(Array(502).fill(line).join('\n')), /500/);
  assert.throws(() => parse(line + ',B\n' + line + ',C'), /20/);
});

test('清洗只去首尾空格和整行重复，计数不修改原输入', () => {
  const table = parse(' 分组,数据\n A ,1\nA,1\nA, \nB,\nB, 2 3');
  const result = clean(table);
  assert.deepEqual(result, {
    headers: ['分组', '数据'], rows: [['A', '1'], ['A', ''], ['B', ''], ['B', '2 3']],
    removed: 1, trimmed: 4, missing: 2
  });
  assert.equal(table.rows[0][0], ' A ');
  assert.equal(clean(result).removed, 0);
});

test('汇总识别千分位和币种标记，跳过缺失、空值和错误数字，按和降序', () => {
  const table = parse('部门,数额\n A ,"￥1,300"\nB,2.25\nA,-¥100.50\nB,0.1\nB,0.2\nC,\n,30\nD,"1,23"\nD,8元起\nE,0\nF,-2元');
  assert.deepEqual(aggregate(table, 0, 1), {
    rows: [
      {name: 'A', value: 1199.5, count: 2}, {name: 'B', value: 2.55, count: 3},
      {name: 'E', value: 0, count: 1}, {name: 'F', value: -2, count: 1}
    ], skipped: 4
  });
  assert.deepEqual(aggregate(parse('x,y\nz,abc'), 0, 1), {rows: [], skipped: 1});
  assert.equal(aggregate(parse('x,y\nA,0.1\nA,+0.2\nA,-.30'), 0, 1).rows[0].value, 0);
});

test('汇总限制分组数量，校验列索引，安全处理对象属性名', () => {
  const table = parse('a,b\n' + Array.from({length: 51}, (_, i) => i + ',42').join('\n'));
  assert.throws(() => aggregate(table, 0, 1), /50/);
  assert.throws(() => aggregate(table, 0, 0), /相同/);
  assert.throws(() => aggregate(table, 0, 2), /有效/);
  assert.equal(aggregate(parse('a,b\n__proto__,10'), 0, 1).rows[0].value, 10);
});

test('CSV 导出带 UTF-8 BOM 并处理文本公式，数值和多行文本可再导入', () => {
  const text = csv(['=标题', '值'], [['甲,"乙"\n丙', -2.5], ['\t=1+1', null], ['@test', '+cmd'], [' -cmd', '＝1+2']]);
  assert.equal(text[0], '\uFEFF');
  const table = parse(text);
  assert.equal(table.headers[0], "'=标题");
  assert.deepEqual(table.rows, [
    ['甲,"乙"\n丙', '-2.5'], ["'\t=1+1", ''], ["'@test", "'+cmd"], ["' -cmd", "'＝1+2"]
  ]);
});
