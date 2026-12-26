const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine.js');
require('../src/audit.js');
require('../src/task.js');

const {TradeEngine: E, TradeAudit: A, TradeTask: T} = globalThis;
const fulfillment = fs.readFileSync(path.join(__dirname, '../src/fulfillment.js'), 'utf8');
const runTask = new Function('E', fulfillment + '\nreturn runTask;')(E);
const req = {task: 'sensors', low: -20, high: 50, limit: 0.2};
const rows = [
  {name: 'TMP116', max: 0.25, verdict: '不满足要求'},
  {name: 'TMP116N', max: 0.3, verdict: '不满足要求'},
  {name: 'TMP117', max: 0.1, verdict: '符合'}
];
const clean = {task: 'clean', raw: ' 编号 ,名称,备注\n 001 , 甲 ,\n001,甲,\n002,"乙, 二","上\n下"'};
const aggregate = {task: 'aggregate', group: 1, amount: 0,
  raw: '金额,区域\n"¥1,200.5",西北\n−0.50元, 西北\n999件,南\n5,南\n5,北\n1,\n-1,东'};
const cleaned = {headers: ['编号', '名称', '备注'], rows: [['001', '甲', ''], ['002', '乙, 二', '上\n下']]};
const grouped = {rows: [{name: '西北', sum: 1200, count: 2}, {name: '南', sum: 5, count: 1},
  {name: '北', sum: 5, count: 1}, {name: '东', sum: -1, count: 1}]};
const response = (r, output, strategy = 'direct') => T.parse(r, strategy, JSON.stringify(output));
function check(r, sheet, passed = true) {
  const expected = runTask(r, 2).sheets;
  if (passed) assert.deepEqual(sheet, expected[0]);
  assert.equal(A.csv(r, 2, expected, E.csv(sheet.headers, sheet.rows)).passed, passed);
}

test('模型只收到原始候选表和采购条件，13 条规格与规则引擎在端点一致', () => {
  const direct = T.build({...req, filename: '私密文件', raw: '私密内容', budget: 54321}, 'direct');
  const evidence = T.build(req, 'evidence');
  assert.notEqual(direct.prompt, evidence.prompt);
  assert.doesNotMatch(JSON.stringify(direct), /私密|54321|basis/);
  assert.match(evidence.prompt, /basis/);
  assert.deepEqual(evidence.schema.properties.rows.items.required, ['name', 'basis', 'max', 'verdict']);
  const candidates = JSON.parse(direct.prompt.split('\n').find(line => line.startsWith('{"TMP116"')));
  assert.deepEqual(Object.keys(candidates), rows.map(x => x.name));
  assert.equal(Object.values(candidates).flat().length, 13);
  for (const [name, list] of Object.entries(candidates)) {
    for (const [low, high, max] of list) {
      assert.equal(E.sensors({low, high, limit: 0}).find(x => x.name === name).max, max);
    }
  }
  // 测试不依赖这一份测试条件的正确答案，换温区后给模型的候选表完全相同。
  assert.ok(T.build({...req, low: -55, high: 150}, 'evidence').prompt.includes(JSON.stringify(candidates)));
});

test('传感器两种策略都能交给 CSV 轻量版验收，兼容代码围栏', () => {
  const direct = response(req, {rows});
  assert.deepEqual(direct.notes, []);
  check(req, direct.sheet);
  const evidence = {rows: rows.map((x, i) => ({...x, basis: ['[-40,105,0.25]', '[-25,85,0.3]', '[-20,50,0.1]'][i]}))};
  const parsed = T.parse(req, 'evidence', '```JSON\n' + JSON.stringify(evidence) + '\n```');
  check(req, parsed.sheet);
  assert.equal(parsed.notes[0], 'TMP116 · [-40,105,0.25]');
  assert.equal(parsed.notes.length, 3);
});

test('null 仅转成未覆盖，缺字段或类型不符拒绝，错误业务值与行序交验收端处理', () => {
  const r = {...req, low: -55, high: 150, limit: 0.3};
  const miss = rows.map((x, i) => ({...x, max: i < 2 ? null : 0.3, verdict: i < 2 ? '无完整依据' : '符合'}));
  check(r, response(r, {rows: miss}).sheet);
  const wrong = [{...rows[0], max: null, verdict: '符合'}, rows[2], rows[1]];
  const {sheet} = response(req, {rows: wrong});
  assert.deepEqual(sheet.rows[0].slice(0, 3), ['TMP116', '未覆盖', '符合']);
  assert.equal(sheet.rows[1][0], 'TMP117');
  check(req, sheet, false);
  for (const bad of [{...rows[0], max: '0.25'}, {...rows[0], max: -1}, {...rows[0], max: undefined},
    {...rows[0], verdict: '合格'}, {...rows[0], extra: true}, {...rows[0], name: '未知'}]) {
    assert.throws(() => response(req, {rows: [bad, ...rows.slice(1)]}), /模型返回/);
  }
  assert.throws(() => response(req, {rows: rows.slice(1)}), /行数/);
  assert.throws(() => response(req, {rows}, 'evidence'), /basis/);
});

test('清洗完整保留字符串、换行、空值和前导零，不替模型纠正错误表头或编号', () => {
  check(clean, response(clean, cleaned).sheet);
  const evidence = response(clean, {...cleaned, basis: '第 2 行与第 1 行相同'}, 'evidence');
  check(clean, evidence.sheet);
  assert.equal(evidence.notes.length, 1);
  const wrong = response(clean, {headers: ['号码', '名称', '备注'], rows: [['1', '甲', '']]});
  assert.equal(wrong.sheet.headers[0], '号码');
  assert.equal(wrong.sheet.rows[0][0], '1');
  check(clean, wrong.sheet, false);
  for (const row of [[1, '甲', ''], ['001', '甲'], ['001', '甲', null], ['001', '甲', '\0']]) {
    assert.throws(() => response(clean, {...cleaned, rows: [row]}), /模型返回/);
  }
});

test('分组金额、负数、计数、排序和并列组由模型给出，禁止补算', () => {
  check(aggregate, response(aggregate, grouped).sheet);
  const {sheet, notes} = response(aggregate, {...grouped, basis: '第 3 行数值无效，第 6 行无分组'}, 'evidence');
  check(aggregate, sheet);
  assert.equal(notes.length, 1);
  const wrong = response(aggregate, {rows: [{name: '西北', sum: 0, count: 1}]}).sheet;
  assert.deepEqual(wrong.rows, [['西北', 0, 1]]);
  check(aggregate, wrong, false);
  for (const patch of [{count: 0}, {count: 1.1}, {name: ''}, {sum: null}, {sum: '1200'}]) {
    assert.throws(() => response(aggregate, {rows: [{...grouped.rows[0], ...patch}]}), /模型返回/);
  }
  assert.throws(() => T.parse(aggregate, 'direct', '{"rows":[{"name":"西北","sum":1e999,"count":1}]}'), /有限数值/);
});

test('拒绝重复字段、舍入和下溢，允许等值小数和科学计数法，字符串中的伪字段原样保留', () => {
  const parse = value => T.parse(aggregate, 'direct', '{"rows":[{"name":"甲","count":1,"sum":' + value + '}]}');
  for (const literal of ['0.30000000000000000001', '1e-400', '9007199254740993']) {
    assert.throws(() => parse(literal), /精度/);
  }
  assert.throws(() => parse('5, "s\\u0075m" : 3'), /重复/);
  for (const literal of ['0.30', '3e-1', '30.00E-2']) assert.equal(parse(literal).sheet.rows[0][1], 0.3);
  const row = ['甲', '{"sum":1e-400,"sum":1}', '0.30000000000000000001'];
  assert.deepEqual(response(clean, {...cleaned, rows: [row]}).sheet.rows[0], row);
});

test('输入上限为 12 条数据、6 列、1200 个字符，按解析后逻辑行计数，兼容 TSV', () => {
  const raw = ['a\tb\tc\td\te\tf', ...Array(12).fill('"一\n二"\t1\t2\t3\t4\t5')].join('\n').padEnd(1200, 'x');
  assert.equal(T.build({...clean, raw}, 'direct').schema.properties.rows.maxItems, 12);
  for (const over of [raw + 'x', 'a,b,c,d,e,f,g\n1,2,3,4,5,6,7', 'a\n' + '1\n'.repeat(13)]) {
    assert.throws(() => T.build({...clean, raw: over}, 'direct'), /12.*6.*1200/);
    assert.throws(() => T.parse({...clean, raw: over}, 'direct', '{}'), /12.*6.*1200/);
  }
  for (const bad of [{...req, low: NaN}, {...req, low: 51}, {...aggregate, group: 0}, {...aggregate, group: 3},
    {...aggregate, amount: '0'}, {...clean, raw: 'a\n\u202e隐形'}, {task: 'other'}]) {
    assert.throws(() => T.build(bad, 'direct'));
  }
  assert.throws(() => T.build(req, 'unknown'), /策略/);
});

test('拒绝混合消息、嵌套越权字段、超长内容和格式错误，表格中的公式以纯文本交付', () => {
  for (const bad of [null, '', '{', '请采纳 ' + JSON.stringify({rows}), '```json\n{}\n```附文', '[]',
    'x'.repeat(24001), JSON.stringify({rows}).replace('{"rows"', '{"__proto__":{},"rows"')]) {
    assert.throws(() => T.parse(req, 'direct', bad), /模型/);
  }
  for (const basis of ['', 'x'.repeat(161), 'a\nb', '\u0001']) {
    assert.throws(() => response(clean, {...cleaned, basis}, 'evidence'), /basis/);
  }
  const r = {task: 'clean', raw: '内容,数量\n=1+2,1'};
  const {sheet} = response(r, {headers: ['内容', '数量'], rows: [['=1+2', '1']]});
  assert.match(E.csv(sheet.headers, sheet.rows), /'=1\+2/);
  check(r, sheet);
});
