(function () {
  'use strict';

  // 只接受单条完整引用。保留十进制文本精度，避免过长小数舍入成另一条规格。
  function citation(basis) {
    const text = basis.trim().replace(/−/g, '-').replace(/，/g, ',');
    if (!/^[\[［].+[\]］]$/.test(text)) return null;
    const cells = text.slice(1, -1).split(',').map(s => s.trim());
    if (cells.length !== 3 || !cells.every(s => /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s))) return null;
    return cells.map(s => s.replace(/^\+/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
  }

  function checkEvidence(request, sheet, notes, audit) {
    const E = globalThis.TradeEngine;
    const reference = E.sensors(request);
    let matched = 0, review = 0;
    sheet.rows.forEach(([name, max], i) => {
      const basis = notes[i].slice((name + ' · ').length);
      const ref = reference.find(item => item.name === name);
      const candidates = E.sensorLimits(name);
      const expected = candidates.find(([lo, hi, value]) => lo <= request.low && hi >= request.high && value === ref.max);
      const tuple = citation(basis);
      const actual = tuple && candidates.find(row => row.every((value, j) => String(value) === tuple[j]));
      let reason;
      if (!expected) {
        review++;
        reason = '没有单条规格覆盖要求温区，文字依据需人工复核';
      } else if (!tuple) reason = '请用 [温度下限,温度上限,最大绝对误差] 引用一条规格';
      else if (!actual) reason = '该型号的内置规格表中不存在这条引用';
      else if (actual[0] > request.low || actual[1] < request.high) reason = '引用的规格未覆盖整个要求温区';
      else if (actual !== expected) reason = '有覆盖整个要求温区且误差上限更小的规格';
      else if (max !== actual[2]) reason = '引用的误差上限与交付主表不一致';
      else { matched++; return; }
      audit.totalDefects++;
      if (audit.defects.length < 50) audit.defects.push({
        row: i + 2, field: name + ' 引用依据',
        expected: expected ? JSON.stringify(expected) : '说明未覆盖的端点并人工复核',
        actual: basis, reason
      });
    });
    const pass = matched === sheet.rows.length;
    audit.checks.push({
      title: '型号与引用规格', pass,
      detail: `${matched} / ${sheet.rows.length} 条与内置规格和主表一致` + (review ? `，${review} 条需人工复核` : '')
    });
    // checked 只计主表单元格。引用为附加检查，不能覆盖先前验收的失败状态。
    audit.passed = audit.passed && pass;
  }

  function evaluate(record) {
    const {request, strategy, content} = record || {};
    const {sheet, notes} = globalThis.TradeTask.parse(request, strategy, content);
    const audit = globalThis.TradeAudit.inspect(request, 2, [sheet]);
    if (request.task === 'sensors' && strategy === 'evidence') checkEvidence(request, sheet, notes, audit);
    return {sheet, notes, audit};
  }

  globalThis.TradeBench = Object.freeze({evaluate});
})();
