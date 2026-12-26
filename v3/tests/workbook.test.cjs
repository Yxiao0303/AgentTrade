const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/workbook.js');
const { create } = globalThis.TradeBook;

function filesOf(bytes) {
  const data = Buffer.from(bytes), files = {};
  let p = 0;
  while (data.readUInt32LE(p) === 0x04034b50) {
    assert.equal(data.readUInt16LE(p + 8), 0);
    const size = data.readUInt32LE(p + 18), n = data.readUInt16LE(p + 26);
    const name = data.toString('utf8', p + 30, p + 30 + n);
    p += 30 + n + data.readUInt16LE(p + 28);
    files[name] = data.toString('utf8', p, p + size);
    p += size;
  }
  assert.equal(data.readUInt32LE(p), 0x02014b50);
  assert.equal(data.readUInt32LE(data.length - 22), 0x06054b50);
  assert.equal(data.readUInt32LE(data.length - 6), p);
  assert.equal(data.readUInt16LE(data.length - 12), Object.keys(files).length);
  return files;
}

test('editable bilingual workbook, formatted and filtered, no implicit formulas', () => {
  const sheets = [
    { name: '参数/对比', headers: ['型号', '最大误差'], rows: [['TMP117', 0.1], ['=1+2', '0012']] },
    { name: '参数:对比', headers: ['证据'], rows: [['+<x>\n&"证据"'], ['@SUM(A1)']] },
  ];
  const bytes = create(sheets);
  assert.ok(bytes instanceof Uint8Array);
  const files = filesOf(bytes);
  assert.ok(files['xl/workbook.xml'].includes('name="参数 对比 (2)"'));
  assert.ok(files['xl/styles.xml'].includes('wrapText="1"'));
  const a = files['xl/worksheets/sheet1.xml'], b = files['xl/worksheets/sheet2.xml'];
  assert.match(a, /autoFilter ref="A1:B3"/);
  assert.match(a, /topLeftCell="A2".+state="frozen"/);
  assert.match(a, /t="n"><v>0\.1<\/v>/);
  assert.match(a, />=1\+2<\/t>/);
  assert.match(a, />0012<\/t>/);
  assert.match(b, /\+&lt;x&gt;\n&amp;&quot;证据&quot;/);
  assert.doesNotMatch(a + b, /<f[ >]/);
});

test('handles empty sheets, long names and columns beyond Z', () => {
  const name = '重'.repeat(30) + '😀';
  const headers = Array.from({ length: 28 }, (_, i) => i);
  const files = filesOf(create([{ name, headers, rows: [] }, { name, headers, rows: [[]] }]));
  assert.ok(files['xl/workbook.xml'].includes('name="' + '重'.repeat(27) + ' (2)"'));
  assert.match(files['xl/worksheets/sheet1.xml'], /autoFilter ref="A1:AB1"/);
  assert.match(files['xl/worksheets/sheet2.xml'], /r="AB2"/);
});

test('reject invalid dimensions and accidental truncation', () => {
  assert.throws(() => create([]));
  assert.throws(() => create([{ headers: [], rows: [] }]));
  assert.throws(() => create([{ headers: ['A'], rows: [['x', 'y']] }]));
  assert.throws(() => create([{ headers: ['A'], rows: [['x'.repeat(32768)]] }]));
});
