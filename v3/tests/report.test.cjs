const test = require('node:test');
const assert = require('node:assert/strict');
for (const source of ['engine', 'audit', 'task', 'benchmark', 'feedback', 'workbook', 'report']) {
  require('../src/' + source + '.js');
}
const first = require('../replays.json');
const revisions = require('../revisions.json');
const {TradeReport: R, TradeBook: W, TradeTask: T, TradeFeedback: F} = globalThis;
const history = [...first, ...revisions].map(r => ({...r, replay: true}));
const passage = (raw, id, key) => {
  const rows = raw.rows.filter(row => row[0] === id && row[5].startsWith(key));
  assert.ok(rows.length, id + ' ' + key);
  rows.forEach((row, i) => {
    assert.equal(row[6], i + 1);
    assert.equal(row[7], rows.length);
  });
  const text = rows.map(row => row[8]).join('');
  return rows[0][5].endsWith('（JSON 转义）') ? JSON.parse(text) : text;
};
const find = (summary, source, item) => summary.rows.find(row => row[0] === source && row[1] === item);

test('合并 6 条首轮和 4 条复交，按原始交付复核，保留关联编号、实测用时和 42 处差异', () => {
  const shuffled = history.slice().reverse();
  const original = JSON.stringify(shuffled);
  const sheets = R.sheets(shuffled);
  assert.equal(JSON.stringify(shuffled), original);
  assert.deepEqual(sheets.map(s => s.name), ['验收摘要', '逐条验收', '验收差异', '输入与原文']);
  for (const s of sheets) assert.ok(s.rows.every(line => line.length === s.headers.length));
  const [summary, detail, defects, raw] = sheets;
  assert.equal(find(summary, '历史实测', '首轮')[2], '2 / 6 通过');
  assert.equal(find(summary, '历史实测', '复交')[2], '0 / 4 通过');
  assert.match(find(summary, '统计说明', '时间与用量')[3], /含加载/);
  assert.deepEqual(detail.rows.map(row => row[8]), [2, 5, 0, 0, 8, 6, 2, 6, 7, 6]);
  assert.deepEqual(detail.rows.slice(6).map(row => row[3]), ['R01', 'R02', 'R05', 'R06']);
  assert.deepEqual(detail.rows[0].slice(9, 13), [49499, 23667, 473, 106]);
  assert.equal(defects.rows.length, 42);
  assert.ok(defects.rows.some(row => row[6] === 'TMP116 引用依据' && row[8] === '[-20,50,0.2]'));
  history.forEach((record, i) => {
    const [id, , stage] = detail.rows[i];
    const parent = first.find(x => x.time === record.parentTime);
    assert.equal(stage, parent ? '复交' : '首轮');
    const built = parent ? F.revision(parent) : T.build(record.request, record.strategy);
    assert.deepEqual(JSON.parse(passage(raw, id, '任务输入')), record.request);
    assert.equal(passage(raw, id, '系统指令'), built.system);
    assert.equal(passage(raw, id, '任务提示词'), built.prompt);
    assert.deepEqual(JSON.parse(passage(raw, id, '输出结构')), built.schema);
    assert.equal(passage(raw, id, '交付原文'), record.content);
  });
  assert.ok(W.create(sheets) instanceof Uint8Array);
});

test('单任务导出保留失败的调用和无法解析的输出，外部手动录入独立统计且始终隐藏耗时和用量', () => {
  const r = first[2];
  const sheets = R.sheets([
    {...r, manual: true, replay: true, model: '=1+1', time: 1},
    {...r, replay: true, time: 2},
    {...r, time: 3, error: '服务暂不可用', content: '', elapsedMs: 0, loadMs: null},
    {...r, time: 4, content: '@SUM(A1)+<x>&"abc"', error: '模型输出格式异常'}
  ]);
  const [summary, detail, defects, raw] = sheets;
  assert.equal(find(summary, '手动录入', '首轮')[2], '1 / 1 通过');
  assert.equal(find(summary, '历史实测', '首轮')[2], '1 / 1 通过');
  assert.equal(find(summary, '本次实测', '首轮')[2], '0 / 2 通过');
  assert.match(find(summary, '本次实测', '首轮')[3], /1 条调用失败，1 条无法验收/);
  assert.deepEqual(detail.rows[0].slice(9, 13), ['', '', '', '']);
  assert.deepEqual(detail.rows[2].slice(8, 11), ['', 0, '']);
  assert.deepEqual(defects.rows.map(row => row[6]), ['调用失败', '无法验收']);
  assert.equal(passage(raw, 'R03', '调用失败'), '服务暂不可用');
  assert.equal(passage(raw, 'R04', '交付原文'), '@SUM(A1)+<x>&"abc"');
  const xml = Buffer.from(W.create(sheets)).toString('utf8');
  assert.match(xml, />=1\+1<\/t>/);
  assert.match(xml, /@SUM\(A1\)\+&lt;x&gt;&amp;&quot;abc&quot;/);
  assert.doesNotMatch(xml, /<f[ >]|<hyperlink/);
});

test('长文本无损分段，代理对不拆开，Excel 不可显示的控制符可复原', () => {
  const content = '飞机😀\n'.repeat(8200) + '\r\n\u0000\uFFFF';
  const sheets = R.sheets([{...first[0], content, manual: true}]);
  const raw = sheets[3];
  assert.equal(passage(raw, 'R01', '交付原文'), content);
  for (const line of raw.rows) {
    assert.ok(line[8].length < 32767);
    assert.doesNotMatch(line[8], /[\ud800-\udfff]/u);
  }
  assert.ok(W.create(sheets) instanceof Uint8Array);
});

test('单任务合并时缺少关联首轮不虚构提示词，仍独立校验复交结果', () => {
  const [summary, detail, , raw] = R.sheets([revisions[0]]);
  assert.equal(find(summary, '本次实测', '关联提示')[2], '1 条无法关联首轮');
  assert.equal(detail.rows[0][3], '未关联');
  assert.equal(detail.rows[0][7], '未通过');
  assert.match(passage(raw, 'R01', '提示词重建异常'), /无法唯一关联/);
  assert.ok(!raw.rows.some(row => row[5] === '任务提示词'));
  const duplicate = R.sheets([first[0], first[0], revisions[0]]);
  assert.equal(duplicate[1].rows[2][3], '未关联');
});

test('全部通过时保留空差异表，未选择记录时清晰提示', () => {
  const sheets = R.sheets(first.filter(r => r.request.task === 'clean'));
  assert.equal(sheets[2].rows.length, 0);
  assert.ok(W.create(sheets) instanceof Uint8Array);
  assert.throws(() => R.sheets([]), /选择/);
});
test('四道样题分组统计，保留 8 条首轮和 5 条复交',()=>{
  const cases=[...history,...require('../temperature.json').map(x=>({...x,replay:true}))]
  const [summary,detail,errors,raw]=R.sheets(cases)
  assert.equal(find(summary,'历史实测','首轮')[2],'3 / 8 通过')
  assert.equal(find(summary,'历史实测','复交')[2],'0 / 5 通过')
  assert.equal(new Set(detail.rows.map(r=>r[4])).size,4)
  assert.equal(errors.rows.length,50)
  for(const row of detail.rows){
    assert.equal(row[1],'历史实测')
    const item=JSON.parse(passage(raw,row[0],'记录信息'))
    const rec=cases.find(x=>x.time===item.time)
    assert.equal(passage(raw,row[0],'交付原文'),rec.content)
    if(item.parentTime){
      const earlier=detail.rows.find(r=>r[0]===row[3])
      assert.equal(JSON.parse(passage(raw,earlier[0],'记录信息')).time,item.parentTime)
      assert.equal(earlier[4],row[4])
      assert.equal(earlier[5],row[5])
    }
  }
})
