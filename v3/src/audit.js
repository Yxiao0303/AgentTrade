(function () {
  'use strict';

  // 以订单输入重算基准。程序复核交付是否与内置数据和规则一致，不验证厂商文件本身。
  const E = globalThis.TradeEngine;
  const label = (max, limit) => max === null ? '无完整依据' : max <= limit ? '符合' : '不满足要求';
  function reference(r, mode) {
    if (![0, 1, 2].includes(mode)) throw new Error('未知的交付规格。');
    if (r.task === 'sensors') {
      const sensors = E.sensors(r);
      const full = mode !== 2;
      const headers = ['型号', '误差上限 (°C)', '判定', ...(full ? ['适用温区', '手册来源'] : []),
        '要求温区', '允许误差 (°C)', '供电 (V)'];
      const rows = sensors.map(s => [s.name, s.max ?? '未覆盖', label(s.max, r.limit),
        ...(full ? [s.range, s.source + ' 第 ' + s.page + ' 页'] : []),
        r.low + ' 至 ' + r.high + ' °C', r.limit, 3.3]);
      return {name: '规格对比', headers, rows, sensors};
    }
    const input = E.parse(r.raw);
    if (r.task === 'clean') {
      const rows = [], seen = new Set();
      for (const row of input.rows) {
        const clean = row.map(x => x.trim());
        const key = JSON.stringify(clean);
        if (!seen.has(key)) rows.push(clean);
        seen.add(key);
      }
      return {name: '清洗结果', headers: input.headers.map(x => x.trim()), rows, input};
    }
    if (r.task !== 'aggregate') throw new Error('未知的采购任务。');
    const groups = E.aggregate(input, r.group, r.amount);
    if (!groups.rows.length) throw new Error('没有可验收的有效分组。');
    return {name: '分组汇总', headers: [input.headers[r.group], input.headers[r.amount] + '合计', '有效行数'],
      rows: groups.rows.map(g => [g.name, g.value, g.count]), input};
  }

  // 仅对规范中明确为数值的字段做数值比较。料号 001 与 1 必须区分。
  function decimal(text) {
    const parts = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(text);
    if (!parts) return null;
    const [whole, fraction = ''] = parts[2].split('.');
    const digits = (whole + fraction).replace(/^0+/, '');
    if (!digits) return '0';
    const significant = digits.replace(/0+$/, '');
    const exponent = Number(parts[3] || 0) + digits.length - significant.length - fraction.length;
    return (parts[1] === '-' ? '-' : '') + significant + 'e' + exponent;
  }
  function same(expected, actual, exported) {
    if (actual === expected || (exported !== undefined && exported === actual)) return true;
    if (typeof expected !== 'number' || typeof actual !== 'string') return false;
    return decimal(actual.trim()) === decimal(String(expected));
  }
  function brief(value) {
    const text = String(value ?? '〔缺失〕').replace(/[\x00-\x1f]/g, ' ');
    return text.length > 56 ? text.slice(0, 55) + '…' : text;
  }
  function report() {
    const out = {checks: [], defects: [], totalDefects: 0, checked: 0};
    function defect(row, field, want, got, reason) {
      out.totalDefects++;
      if (out.defects.length < 50) out.defects.push({
        row, field: brief(field), expected: brief(want), actual: brief(got), reason
      });
    }
    function check(title, pass, detail) { out.checks.push({title, pass, detail}); }
    function finish() { return {...out, passed: !out.totalDefects && out.checks.every(c => c.pass)}; }
    return {out, check, defect, finish};
  }

  const titles = {sensors: '型号、误差与判定', clean: '首尾空格、去重与原值', aggregate: '分组、合计与有效行数'};
  function compare(a, task, wanted, supplied, external) {
    const {headers, rows} = wanted;
    const got = Array.isArray(supplied?.rows) ? supplied.rows : [];
    const names = Array.isArray(supplied?.headers) ? supplied.headers : [];
    // E.csv 会为可能被表格软件当作公式的文本加单引号，接受这种可逆的转义形式。
    const safe = external ? E.parse(E.csv(headers, rows)) : null;
    for (let j = 0; j < Math.max(headers.length, names.length); j++) {
      if (!same(headers[j], names[j], safe?.headers[j]))
        a.defect(1, '第 ' + (j + 1) + ' 列', headers[j], names[j], '表头缺失、多余或顺序不符');
    }
    a.check('列名与顺序', !a.out.totalDefects, '要求 ' + headers.length + ' 列，交付 ' + names.length + ' 列');
    let missing = 0, required = 0, wrong = 0, conditions = 0;
    for (let i = 0; i < Math.max(rows.length, got.length); i++) {
      const row = Array.isArray(got[i]) ? got[i] : [];
      if (i >= rows.length) {
        a.defect(i + 2, '整行', '无多余记录', row[0], '超出约定行数');
        continue;
      }
      if (row.length > headers.length) a.defect(i + 2, '列数', headers.length, row.length, '多余单元格');
      for (let j = 0; j < headers.length; j++) {
        a.out.checked++;
        const want = rows[i][j], actual = row[j];
        if (want !== '') {
          required++;
          if (actual == null || String(actual).trim() === '') missing++;
        }
        if (same(want, actual, safe?.rows[i]?.[j])) continue;
        const isCondition = task === 'sensors' && j >= 3;
        if (isCondition) conditions++; else wrong++;
        let reason = isCondition ? '核对适用温区、供电与证据出处' :
          task === 'sensors' ? '核对型号与全温区误差上限' :
          task === 'aggregate' ? '核对分组顺序及有效数值' : '按首条保留，空值不补写';
        if (actual == null || actual === '') reason = '缺失应交内容';
        a.defect(i + 2, headers[j] || '第 ' + (j + 1) + ' 列', want, actual, reason);
      }
    }
    a.check('行数与必填项', got.length === rows.length && !missing,
      '交付 ' + got.length + ' / ' + rows.length + ' 行，非空必填项 ' + (required - missing) + ' / ' + required);
    a.check(titles[task], !wrong, wrong ? wrong + ' 处与基准不符' : '主表对应值一致');
    if (task === 'sensors') a.check('温区与测试条件', !conditions,
      conditions ? conditions + ' 处与订单或手册不符' : '已核对本档包含的工况字段');
  }

  function extras(a, ref, sheets, request) {
    const sensors = ref.sensors;
    const expectedLength = sensors ? sensors.length : ref.input.rows.length;
    function verify(index, name, cols, matches) {
      const sheet = sheets[index];
      const before = a.out.totalDefects;
      if (sheet?.name !== name || !Array.isArray(sheet?.headers) || !Array.isArray(sheet?.rows)
          || sheet.rows.length !== expectedLength || sheet.headers.length !== cols) {
        a.defect(1, name, expectedLength + ' 行，' + cols + ' 列', sheet?.name, '附表名称、行数或列数不符');
      } else {
        sheet.rows.forEach((row, i) => {
          if (!Array.isArray(row) || row.length !== cols || !matches(row, i))
            a.defect(i + 2, name, '对应原始记录', '未匹配', '附表关键项不一致');
        });
      }
      const pass = a.out.totalDefects === before;
      a.check(name, pass, pass ? expectedLength + ' 行关键项已核对' : '请补齐或更正附表');
    }
    if (sensors) {
      verify(1, '原文证据', 5, ([name, source, page, note, url], i) => {
        const s = sensors[i];
        return name === s.name && source === s.source && page === s.page && note === s.note && url === s.url;
      });
      verify(2, '核验明细', 4, ([name, rule, detail, verdict], i) =>
        name === sensors[i].name && !!rule && !!detail && verdict === ref.rows[i][2]);
    } else {
      const raw = ref.input;
      if (request.task === 'clean') verify(1, '变更明细', 3, ([n, note, blanks], i) =>
        n === i + 1 && !!note && blanks === raw.rows[i].filter(x => !x.trim()).length);
      else verify(1, '计入明细', 4, ([n, key, value, status], i) =>
        n === i + 1 && key === raw.rows[i][request.group] && value === raw.rows[i][request.amount]
        && status === (E.aggregate({headers: raw.headers, rows: [raw.rows[i]]}, request.group, request.amount).skipped ? '跳过' : '计入'));
      verify(2, '原始数据', raw.headers.length, (row, i) => row.every((cell, j) => cell === raw.rows[i][j]));
    }
  }

  function inspect(request, mode, sheets) {
    const ref = reference(request, mode), a = report();
    compare(a, request.task, ref, sheets?.[0], false);
    if (mode === 0) extras(a, ref, sheets || [], request);
    return a.finish();
  }

  function csv(request, mode, expectedSheets, text) {
    const ref = expectedSheets?.[0];
    if (!ref?.rows?.length || !ref.headers?.length || !Object.hasOwn(titles, request.task)
        || ![0, 1, 2].includes(mode)) throw new Error('找不到对应的主表验收标准。');
    if (typeof text !== 'string' || text.includes('\0') || text.includes('\uFFFD'))
      throw new Error('请导入 UTF-8 编码的交付文件。');
    if (text.length > 500000) throw new Error('交付文件过大，请缩小到 50 万字符以内。');
    const sheet = {name: ref.name, ...E.parse(text)}, a = report();
    compare(a, request.task, ref, sheet, true);
    return {...a.finish(), sheet};
  }

  globalThis.TradeAudit = Object.freeze({inspect, csv});
})();
