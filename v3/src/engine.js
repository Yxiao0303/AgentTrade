(function () {
  'use strict';

  // TI Electrical Characteristics：只保留 3.3 V 下适用的最大误差，单位均为 °C。
  // 每条候选值必须独自覆盖整个区间，不能用典型值或多个局部区间拼接。
  const models = [
    {
      name: 'TMP116', file: 'tmp116', revision: 'A', page: 5,
      limits: [[-10, 85, 0.2], [-40, 105, 0.25], [105, 125, 0.3], [-40, 125, 0.4], [-55, -40, 0.75]],
      note: '3.3 V，8 次平均，1 Hz，油浴测量。±0.20 °C 仅适用于 −10 至 85 °C。'
    },
    {
      name: 'TMP116N', file: 'tmp116', revision: 'A', page: 5,
      limits: [[-25, 85, 0.3], [-40, 125, 0.4], [-55, -40, 0.75]],
      note: '3.3 V，8 次平均，1 Hz，油浴测量。N 型号的 ±0.30 °C 适用于 −25 至 85 °C。'
    },
    {
      name: 'TMP117', file: 'tmp117', revision: 'D', page: 6,
      limits: [[-20, 50, 0.1], [-40, 70, 0.15], [-40, 100, 0.2], [-55, 125, 0.25], [-55, 150, 0.3]],
      note: '3.3 V，8 次平均，1 Hz。DRV 散热焊盘未焊接，I²C 低、高电平分别不高于电源的 5%、不低于 95%。'
    }
  ];

  const temperature = value => String(value).replace('-', '−');

  function sensors({low, high, limit}) {
    if (![low, high, limit].every(Number.isFinite) || low > high || limit < 0) {
      throw new Error('请输入有效温区和非负误差上限，最低温度不能高于最高温度。');
    }
    return models.map(model => {
      const match = model.limits.find(([start, end]) => start <= low && high <= end);
      const max = match ? match[2] : null;
      return {
        name: model.name,
        max,
        pass: match ? max <= limit : null,
        range: match ? temperature(match[0]) + ' 至 ' + temperature(match[1]) + ' °C' : '无完整覆盖',
        source: model.file.toUpperCase() + ' · Rev. ' + model.revision,
        url: 'https://www.ti.com/lit/ds/symlink/' + model.file + '.pdf#page=' + model.page,
        page: model.page,
        note: match ? model.note : '3.3 V 下没有单条精度规格覆盖该温区，无法判定。'
      };
    });
  }

  // 在表头的引号外识别分隔符，避免把 TSV 表头里的逗号当成列边界。
  function delimiter(text) {
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') quoted = !quoted;
      if (!quoted && ch === '\t') return '\t';
      if (!quoted && ch === '\n') break;
    }
    return ',';
  }

  function parse(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('请先粘贴或导入表格数据。');
    const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '');
    const sep = delimiter(input);
    const rows = [];
    let headers, row = [], value = '', quoted = false, closed = false, line = 1;
    // 末尾补一个换行，统一处理有或没有行尾换行的文件。
    for (let i = 0; i <= input.length; i++) {
      const ch = input[i] ?? '\n';
      if (quoted) {
        if (ch === '"') {
          if (input[i + 1] === '"') { value += '"'; i++; }
          else { quoted = false; closed = true; }
        } else {
          value += ch;
          if (ch === '\n') line++;
        }
        continue;
      }
      if (ch === sep || ch === '\n') {
        if (ch === '\n' && !row.length && !closed && !value.trim()) {
          value = '';
          line++;
          continue;
        }
        row.push(value);
        if (row.length > 20) throw new Error('表格最多支持 20 列。');
        value = '';
        closed = false;
        if (ch === '\n') {
          if (!headers) headers = row;
          else {
            if (row.length !== headers.length) throw new Error('第 ' + line + ' 行有 ' + row.length + ' 列，表头有 ' + headers.length + ' 列。');
            if (rows.length >= 500) throw new Error('表格最多支持 500 行数据，不含表头。');
            rows.push(row);
          }
          row = [];
          line++;
        }
      } else if (ch === '"' && !value && !closed) {
        quoted = true;
      } else if (closed && ch === ' ') {
        continue;
      } else if (closed || ch === '"') {
        throw new Error('第 ' + line + ' 行的双引号格式不正确。');
      } else value += ch;
    }
    if (quoted) throw new Error('有未闭合的双引号，请检查表格。');
    if (!rows.length) throw new Error('请提供表头和至少一行数据。');
    return {headers, rows};
  }

  function clean(table) {
    const seen = new Set();
    let trimmed = 0, missing = 0;
    function trim(value) {
      const result = value.trim();
      if (value !== result) trimmed++;
      return result;
    }
    const headers = table.headers.map(trim);
    const rows = [];
    for (const row of table.rows) {
      const cells = row.map(trim);
      const key = JSON.stringify(cells);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(cells);
      missing += cells.filter(cell => !cell).length;
    }
    return {headers, rows, removed: table.rows.length - rows.length, trimmed, missing};
  }

  // 只接收完整数值，不能把“123件”按 123 计入。金额按原单位汇总，不做汇率换算。
  function amount(cell) {
    const value = cell.trim().replace(/，/g, ',').replace(/−/g, '-');
    const match = /^([+-]?)\s*(?:[¥￥$£€]|CNY|RMB|USD)?\s*([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*(?:元)?$/i.exec(value);
    if (!match || (match[1] && match[2])) return null;
    const [whole, fraction = ''] = match[3].replace(/,/g, '').split('.');
    if (whole.length > 309 || fraction.length > 324) return null;
    return {units: BigInt((match[1] || match[2]) + whole + fraction), scale: fraction.length};
  }

  function aggregate({headers, rows}, groupIndex, numberIndex) {
    if (![groupIndex, numberIndex].every(i => Number.isInteger(i) && i >= 0 && i < headers.length)) {
      throw new Error('请选择有效的分组列和数值列。');
    }
    if (groupIndex === numberIndex) throw new Error('分组列和数值列不能相同。');
    const groups = new Map();
    let skipped = 0;
    for (const row of rows) {
      const name = row[groupIndex].trim();
      const value = amount(row[numberIndex]);
      if (!name || value === null) { skipped++; continue; }
      if (!groups.has(name)) {
        if (groups.size >= 50) throw new Error('分组超过 50 个，请更换分组列或缩小数据范围。');
        groups.set(name, {name, units: 0n, scale: 0, count: 0});
      }
      const group = groups.get(name);
      // 先对齐小数位再以整数求和，避免 0.1 + 0.2 − 0.3 得到非零金额。
      const scale = Math.max(group.scale, value.scale);
      group.units = group.units * 10n ** BigInt(scale - group.scale)
        + value.units * 10n ** BigInt(scale - value.scale);
      group.scale = scale;
      group.count++;
    }
    const result = [...groups.values()].map(({name, units, scale, count}) => {
      const value = Number(units + 'e-' + scale);
      if (!Number.isFinite(value)) throw new Error('汇总数值超出可计算范围。');
      return {name, value, count};
    });
    return {rows: result.sort((a, b) => b.value - a.value), skipped};
  }

  function csv(headers, rows) {
    function quote(cell) {
      let text = String(cell ?? '');
      // 禁止表格软件把导入的文本当公式，正常负数仍可参与数字运算。
      if (/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(text) && !/^-?\d+(?:\.\d+)?$/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return '\ufeff' + [headers, ...rows].map(row => row.map(quote).join(',')).join('\r\n');
  }

  function sensorLimits(name) {
    const model = models.find(item => item.name === name);
    return model ? model.limits.map(row => [...row]) : [];
  }

  globalThis.TradeEngine = Object.freeze({sensors, sensorLimits, parse, clean, aggregate, csv});
})();
