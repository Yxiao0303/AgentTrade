const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine.js');
require('../src/audit.js');
require('../src/task.js');
require('../src/benchmark.js');
const records = require('../replays.json');
const {TradeEngine: E, TradeTask: T, TradeAudit: A, TradeBench: B} = globalThis;
const request = {task: 'sensors', low: -20, high: 50, limit: 0.2};
const rows = [
  {name: 'TMP116', basis: '[-40,105,0.25]', max: 0.25, verdict: '不满足要求'},
  {name: 'TMP116N', basis: '[-25,85,0.3]', max: 0.3, verdict: '不满足要求'},
  {name: 'TMP117', basis: '[-20,50,0.1]', max: 0.1, verdict: '符合'}
];
const evaluate = (data, req = request) => B.evaluate({request: req, strategy: 'evidence', content: JSON.stringify({rows: data})});

test('六个本地回放的交付表、文字依据均保持原值，自动验收仅通过两次清洗', () => {
  const cases = [
    ['sensors', 'direct', 2], ['sensors', 'evidence', 5],
    ['clean', 'direct', 0], ['clean', 'evidence', 0],
    ['aggregate', 'direct', 8], ['aggregate', 'evidence', 6]
  ];
  for (const [task, strategy, count] of cases) {
    const record = records.find(r => r.request.task === task && r.strategy === strategy);
    const original = T.parse(record.request, strategy, record.content);
    const {sheet, notes, audit} = B.evaluate(record);
    assert.deepEqual({sheet, notes}, original);
    assert.equal(audit.passed, count === 0);
    assert.equal(audit.totalDefects, count);
    assert.equal(audit.defects.length, count);
    if (task !== 'sensors' || strategy !== 'evidence') {
      assert.deepEqual(audit, A.inspect(record.request, 2, [sheet]));
    } else {
      assert.equal(audit.checked, 18);
      assert.equal(audit.checks.at(-1).pass, false);
      assert.match(audit.checks.at(-1).detail, /1 \/ 3/);
      assert.match(audit.defects[3].reason, /不存在/);
      assert.equal(audit.defects[3].expected, '[-40,105,0.25]');
      assert.match(audit.defects[4].reason, /更小/);
      assert.equal(audit.defects[4].expected, '[-20,50,0.1]');
    }
  }
});

test('候选规格副本与送入模型的原始表一致，外部写入不影响验收', () => {
  const prompt = T.build(request, 'evidence').prompt;
  const candidates = JSON.parse(prompt.split('\n').find(line => line.startsWith('{"TMP116"')));
  for (const [name, expected] of Object.entries(candidates)) {
    const copy = E.sensorLimits(name);
    assert.deepEqual(copy, expected);
    copy[0][2] = 999;
    copy.pop();
    assert.deepEqual(E.sensorLimits(name), expected);
  }
  assert.deepEqual(E.sensorLimits('unknown'), []);
  const {audit} = evaluate(rows);
  assert.equal(audit.passed, true);
  assert.match(audit.checks.at(-1).detail, /3 \/ 3/);
});

test('主表完全正确时，跨型号借用、局部覆盖、多条引用、精度错误仍逐条拦截', () => {
  for (const [basis, reason] of [
    ['[-25,85,0.3]', /不存在/],
    ['[-10,85,0.2]', /未覆盖/],
    ['[-40,125,0.4]', /更小/],
    ['[-40,105,0.25] 或 [-10,85,0.2]', /一条规格/],
    ['[-40,105,0.250000000000000000001]', /不存在/],
    ['[null,105,0.25]', /一条规格/]
  ]) {
    const {sheet, notes, audit} = evaluate([{...rows[0], basis}, ...rows.slice(1)]);
    assert.equal(A.inspect(request, 2, [sheet]).passed, true);
    assert.equal(audit.passed, false);
    assert.equal(audit.totalDefects, 1);
    assert.equal(audit.defects[0].row, 2);
    assert.equal(audit.defects[0].actual, basis);
    assert.match(audit.defects[0].reason, reason);
    assert.equal(notes[0], 'TMP116 · ' + basis);
  }
  assert.equal(evaluate([{...rows[0], basis: '［−40， 105， 0.250］'}, ...rows.slice(1)]).audit.passed, true);
});

test('正确引用不能消除主表判定错误，引用与主表数值矛盾时列出两处差异', () => {
  const wrongVerdict = evaluate([{...rows[0], verdict: '符合'}, ...rows.slice(1)]).audit;
  assert.equal(wrongVerdict.passed, false);
  assert.equal(wrongVerdict.totalDefects, 1);
  assert.equal(wrongVerdict.checks.at(-1).pass, true);
  const wrongMax = evaluate([{...rows[0], max: 0.4}, ...rows.slice(1)]).audit;
  assert.equal(wrongMax.totalDefects, 2);
  assert.match(wrongMax.defects[1].reason, /不一致/);
});

test('不存在完整覆盖时保留未覆盖说明，标记需人工复核', () => {
  const req = {...request, low: -55, high: 150, limit: 0.3};
  const output = rows.map((x, i) => i === 2 ? {...x, basis: '[-55,150,0.30]', max: 0.3} :
    {...x, basis: '高温端 150 °C 未覆盖', max: null, verdict: '无完整依据'});
  const {sheet, notes, audit} = evaluate(output, req);
  assert.equal(A.inspect(req, 2, [sheet]).passed, true);
  assert.equal(audit.passed, false);
  assert.equal(audit.totalDefects, 2);
  assert.ok(audit.defects.every(d => d.reason.includes('人工复核')));
  assert.match(audit.checks.at(-1).detail, /2 条需人工复核/);
  assert.equal(notes[0], 'TMP116 · 高温端 150 °C 未覆盖');
});

test('使用原始类型验收，不把 CSV 公式转义识别为等值，不自动审核清洗文字依据', () => {
  const req = {task: 'clean', raw: '公式,数量\n=1+2,1'};
  const run = cell => B.evaluate({request: req, strategy: 'evidence',
    content: JSON.stringify({headers: ['公式', '数量'], rows: [[cell, '1']], basis: '说明文字待复核'})});
  assert.equal(run('=1+2').audit.passed, true);
  assert.equal(run("'=1+2").audit.passed, false);
  assert.throws(() => B.evaluate({...records[0], content: '{'}), /JSON/);
});
