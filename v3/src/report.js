;(function () {
  'use strict';

  const tasks = {sensors: '产品规格对比', clean: '表格清洗去重', aggregate: '分组统计汇总'};
  const strategies = {direct: '直接作答', evidence: '附依据核对'};
  const origin = r => r.manual ? '手动录入' : r.replay ? '历史实测' : '本次实测';
  const revision = r => r.parentTime != null;
  const measure = n => Number.isSafeInteger(n) && n >= 0 ? n : '';
  const brief = value => {
    const text = String(value ?? '');
    return text.length > 160 ? text.slice(0, 159).replace(/[\ud800-\udbff]$/, '') + '…' : text;
  };
  function stamp(time) {
    if (!Number.isSafeInteger(time)) return '';
    const date = new Date(time + 8 * 3600000);
    return Number.isFinite(date.getTime()) ? date.toISOString().replace('T', ' ').replace('Z', '') : '';
  }

  // TradeBook 始终用 inlineStr 写文本。保留以等号开头的原文，不插入可能改变证据的引号。
  // 按 Excel 可显示的行高拆段，原文不删节，合并时无需额外换行。
  function segments(value) {
    let text = String(value ?? '');
    const encoded = /[\x00-\x08\x0b-\x1f\ufffe\uffff\ud800-\udfff]/u.test(text);
    if (encoded) text = JSON.stringify(text).replace(/\ufffe/g, '\\ufffe').replace(/\uffff/g, '\\uffff');
    const parts = [];
    let part = '', lines = 1, width = 0;
    for (const ch of text) {
      const size = ch.charCodeAt(0) >= 0x2e80 || ch === '\t' ? 2 : 1;
      if (ch === '\n' || width + size > 48) { lines++; width = 0; }
      if (lines > 16) {
        parts.push(part);
        part = '';
        lines = 1;
        if (ch === '\n') lines++;
      }
      part += ch;
      if (ch !== '\n') width += size;
    }
    parts.push(part);
    return {parts, encoded};
  }

  function evaluate(record, index) {
    const {request, strategy} = record;
    const row = {
      record, id: 'R' + String(index + 1).padStart(2, '0'), source: origin(record),
      stage: revision(record) ? '复交' : '首轮', task: request?.task==='sensors'?`规格对比 · ${request.low} 至 ${request.high} °C · ≤ ${request.limit} °C`:tasks[request?.task] || '未知任务',
      strategy: strategies[strategy] || '未知策略'
    };
    if (record.error && !record.content) return {...row, status: '调用失败', error: String(record.error)};
    try {
      const {audit, notes} = globalThis.TradeBench.evaluate(record);
      return {...row, status: audit.passed ? '通过' : '未通过', audit, notes};
    } catch (e) {
      return {...row, status: '无法验收', error: e.message};
    }
  }

  function summary(entries) {
    const rows = [];
    for (const source of new Set(entries.map(x => x.source))) {
      const batch = entries.filter(x => x.source === source);
      const models = new Set(batch.map(x => x.record.model).filter(Boolean));
      rows.push([source, '记录范围', `${batch.length} 条记录`, models.size ? brief([...models].join('、')) : '未提供模型名']);
      for (const stage of ['首轮', '复交']) {
        const group = batch.filter(x => x.stage === stage);
        if (!group.length) continue;
        const count = (status, list = group) => list.filter(x => x.status === status).length;
        const ratio = list => `${count('通过', list)} / ${list.length} 通过`;
        rows.push([source, stage, ratio(group),
          `${count('未通过')} 条未通过，${count('调用失败')} 条调用失败，${count('无法验收')} 条无法验收`]);
        for (const task of new Set(group.map(x => x.task))) {
          const items = group.filter(x => x.task === task);
          const breakdown = [...new Set(items.map(x => x.strategy))].map(strategy =>
            strategy + ' ' + ratio(items.filter(x => x.strategy === strategy)));
          rows.push([source, stage + ' · ' + task, ratio(items), breakdown.join('，')]);
        }
      }
      const orphans = batch.filter(x => x.stage === '复交' && !x.parent);
      if (orphans.length) rows.push([source, '关联提示', `${orphans.length} 条无法关联首轮`, '仍按任务输入验收，缺少对应的复交提示词。']);
    }
    rows.push(
      ['统计说明', '通过数 / 记录数', '首轮与复交分开统计', '分母含失败记录。复交与首轮通过编号关联，同一任务可能有多条记录。'],
      ['统计说明', '来源', '各来源分开统计', '历史实测为已有记录，本次实测为本次调用。手动录入仅检查粘贴内容，无法核实外部模型、用时或用量。'],
      ['统计说明', '时间与用量', '毫秒，Token', '总用时由本地服务计时，含加载。模型报告的加载时间无需再加。缺失指标留空。'],
      ['统计说明', '模型与策略', '按模型名区分', '同一模型使用不同提示词，仍按一个模型理解。单次用时受模型是否已加载影响。'],
      ['验收说明', '差异计数', '按位置逐格比较', '首个数据行为第 2 行。排序错误可引起多处差异。每条记录最多列出 50 处，较长的值请查原文。'],
      ['验收说明', '依据', '限定内置样例和规则', '规格引用按型号、温区与误差核对。清洗、统计的文字说明未自动核验。结果仅适用于所列任务。'],
      ['查阅说明', '提示词', '按当前规则重建', '复交提示词由首轮交付与问题位置重建。手动录入的提示词仅作参考，实际发送内容未核实。'],
      ['查阅说明', '输入与原文', '按记录和字段查阅', '长文本按分段号直接拼接。标注 JSON 转义的字段需拼接后再解码一次。任务输入可能包含原始表格。']
    );
    return {name: '验收摘要', headers: ['来源或说明', '项目', '结果或口径', '明细与说明'], rows};
  }

  function sheets(records) {
    if (!Array.isArray(records) || !records.length) throw new Error('请先选择要导出的模型记录。');
    const entries = [...records].sort((a, b) => Number(revision(a)) - Number(revision(b)) ||
      (measure(a.time) || 0) - (measure(b.time) || 0)).map(evaluate);
    const detail = {name: '逐条验收', headers: ['记录编号', '来源', '轮次', '首轮编号', '任务', '策略', '模型', '验收结果',
      '差异数', '总用时 (ms)', '其中加载 (ms)', '输入 Token', '输出 Token', '记录时间 (UTC+8)', '检查结果', '模型说明'], rows: []};
    const defects = {name: '验收差异', headers: ['记录编号', '来源', '轮次', '任务', '策略', '交付行号', '字段', '应交值', '实际值', '原因'], rows: []};
    const raw = {name: '输入与原文', headers: ['记录编号', '来源', '轮次', '任务', '策略', '字段', '分段号', '总段数', '文本内容'], rows: []};
    for (const item of entries) {
      const {record: r, id, source, stage, task, strategy, status, audit, notes, error} = item;
      if (revision(r)) {
        const first = entries.filter(x => x.stage === '首轮' && x.record.time === r.parentTime &&
          x.record.strategy === r.strategy && x.record.request?.task === r.request?.task);
        if (first.length === 1) item.parent = first[0];
      }
      const keys = [id, source, stage, task, strategy];
      const metric = key => r.manual ? '' : measure(r[key]);
      const checks = audit?.checks.map(x => `${x.pass ? '通过' : '未通过'} · ${x.title}，${x.detail}`).join('\n');
      detail.rows.push([id, source, stage, item.parent?.id || (revision(r) ? '未关联' : ''), task, strategy,
        brief(r.model), status, audit?.totalDefects ?? '', metric('elapsedMs'), metric('loadMs'), metric('promptTokens'),
        metric('outputTokens'), stamp(r.time), checks || brief(error), notes?.join('\n') || '']);
      if (error) defects.rows.push([...keys, '', status, '', '', brief(error)]);
      for (const d of audit?.defects || []) defects.rows.push([...keys, d.row, d.field, d.expected, d.actual, d.reason]);
      function append(label, value) {
        const {parts, encoded} = segments(value);
        parts.forEach((part, i) => raw.rows.push([...keys, label + (encoded ? '（JSON 转义）' : ''), i + 1, parts.length, part]));
      }
      append('记录信息', JSON.stringify({time: r.time, parentTime: r.parentTime, model: r.model, strategy: r.strategy, source}));
      append('任务输入', JSON.stringify(r.request));
      try {
        if (revision(r) && !item.parent) throw new Error('无法唯一关联首轮记录，未重建复交提示词。');
        const spec = revision(r) ? globalThis.TradeFeedback.revision(item.parent.record) :
          globalThis.TradeTask.build(r.request, r.strategy);
        append('系统指令', spec.system);
        append('任务提示词', spec.prompt);
        append('输出结构', JSON.stringify(spec.schema));
      } catch (e) { append('提示词重建异常', e.message); }
      append('交付原文', r.content);
      if (error) append(status, error);
    }
    return [summary(entries), detail, defects, raw];
  }

  globalThis.TradeReport = Object.freeze({sheets});
})();
