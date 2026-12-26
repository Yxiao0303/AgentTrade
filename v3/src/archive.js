(function () {
  'use strict';

  // Input sheets stay out of both exports. A model trial's individual archive
  // also keeps its response, which can repeat parts of the input.
  const tasks = {sensors:'产品规格对比', clean:'表格清洗去重', aggregate:'分组统计汇总'};
  const states = {accepted:'已验收', pending:'待验收', cancelled:'已取消'};
  const sorts = {balanced:'综合推荐', price:'价格优先', speed:'速度优先'};
  const modes = ['深度核验', '极速交付', '轻量处理'];
  const note = '本地演示 · 未付款 · 非交易凭证';
  const trialNote = '模型试单 · 未报价 · 不计入模拟订单和金额';
  const sheet = (name, headers, rows) => ({name, headers, rows});
  const status = state => states[state] || '状态未记录';
  const outcome = b => b === true ? '通过' : b === false ? '未通过' : '未复核';
  const review = v => outcome(v?.audit?.passed);
  const isModelOrder = o => o?.provider?.kind === 'model' || list(o?.versions).some(v=>v?.modelRun);
  const trialSource = v => !v?.modelRun ? '缺少模型记录' : v.modelRun.manual ? '手动录入' : v.modelRun.replay ? '历史实测' : '本次实测';
  const strategy = run => ({direct:'直接作答',evidence:'附依据核对'})[run?.strategy] || '未记录';
  const seconds = v => !v?.modelRun?.manual && Number.isFinite(v?.modelRun?.elapsedMs) ? v.modelRun.elapsedMs/1000 : '用时未知';
  function trialTime(v) {
    const duration=seconds(v);
    return typeof duration==='number' ? duration+' 秒' : duration;
  }
  const source = v => !v ? '未交付' : v.modelRun ? trialSource(v) : v.example ? '演示错例' : v.external ? '外部提交' : '本地生成';
  const amount = p => Number.isFinite(p?.price) ? p.price : '';
  const list = xs => Array.isArray(xs) ? xs : [];
  const count = audit => audit?.totalDefects ?? (audit ? list(audit.defects).length : '');
  function trialScope(v) {
    if (!v?.audit) return '未记录复核结果。';
    const citations=list(v?.audit?.checks).some(c=>c.title==='型号与引用规格');
    const text=citations ? '核对主表及各型号引用的规格。' :
      list(v?.modelRun?.notes).length ? '核对主表，文字依据请自行复核。' : '核对交付主表。';
    return text+(v?.modelRun?.manual?'未验证模型身份和响应来源。':'');
  }
  function time(t) {
    if (t == null || t === '') return '';
    const date = new Date(t);
    if (!Number.isFinite(date.getTime())) return '';
    const pad = n => String(n).padStart(2,'0');
    return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }
  function terms(r) {
    const column = n => Number.isInteger(n) ? n + 1 : '未知';
    if (r.task === 'sensors') return `3.3 V，${r.low} 至 ${r.high} °C，最大绝对误差 ≤ ${r.limit} °C`;
    if (r.task === 'clean') return '清理首尾空格，整行去重保留首条，空值留空';
    if (r.task === 'aggregate') return `按第 ${column(r.group)} 列分组，对第 ${column(r.amount)} 列求和并降序排列`;
    return '未记录';
  }
  function snapshots(o,p) {
    const qs = list(o.quotes);
    const best = qs.find(q => !list(q.warnings).length);
    return qs.map((q,i) => {
      const blocked = list(q.warnings).join('、');
      const chosen = q.id != null && q.id === p.id;
      const rank = q === best ? (sorts[o.sort] || '当时排序')+'首位' : '';
      return [i+1, q.name, q.kind === 'exchange' ? '询价回复' : String(q.id).startsWith('u') ? '自定义' : '预设',
        modes[q.mode], amount(q), q.time, chosen ? '已选' : blocked ? '不可选' : '未选',
        blocked || rank || '符合条件', q.note || (chosen ? p.note : '') || ''];
    });
  }
  function trialSheet(v) {
    const run=v?.modelRun || {};
    const rows=[
      ['来源',trialSource(v)],[run.manual?'录入时间（本地）':'实测时间（本地）',time(run.time)],['模型',run.model],['策略',strategy(run)],
      ['用时（秒）',seconds(v)],['加载耗时（毫秒）',run.loadMs ?? '未记录'],
      ['输入 token',run.promptTokens ?? '未记录'],['输出 token',run.outputTokens ?? '未记录'],
      ['报价','未报价'],['自动复核',review(v)],['复核范围',trialScope(v)]
    ];
    // Keep long responses readable and below Excel's cell limit. Never split a surrogate pair.
    function append(label, text) {
      const chunks=String(text ?? '').match(/[\s\S]{1,600}/gu) || ['未记录'];
      chunks.forEach((part,i)=>rows.push([chunks.length===1 ? label : label+' '+(i+1)+'/'+chunks.length,part]));
    }
    list(run.notes).forEach((text,i)=>append('模型依据 '+(i+1),text));
    append('原始响应',run.content);
    return sheet('模型记录',['项目','内容'],rows);
  }
  function sheets(order) {
    if (!order || typeof order !== 'object') throw new Error('请选择一笔订单。');
    const o=order, r=o.request || {}, p=o.provider || {}, versions=list(o.versions);
    const last=versions.at(-1), main=last?.result?.sheets?.[0], trial=isModelOrder(o);
    const history=[], checks=[], issues=[];
    let before=r;
    versions.forEach((v,i) => {
      const after=v.request || before, label=`V${i+1}`, audit=v.audit;
      history.push([label,time(v.time),source(v),v.filename || '',v.note || '',
        i ? terms(before) : trial ? '模型试单' : '初始询价',terms(after),
        after.raw !== before.raw ? '有变化' : '无变化',
        i < versions.length-1 ? '历史版本' : status(o.state), review(v),
        audit?.checked ?? '',count(audit),v.result?.title || '']);
      for (const item of list(audit?.checks)) {
        checks.push([label,item.title,outcome(item.pass),item.detail || '']);
      }
      for (const err of list(audit?.defects).slice(0,50)) {
        issues.push([label,err.row,err.field,err.expected,err.actual,err.reason]);
      }
      before=after;
    });
    const result=[
      sheet('采购档案',['项目','内容'],[
        ['说明',trial ? trialNote : note],['订单号',o.id],['任务',tasks[r.task] || '未记录'],['状态',status(o.state)],
        [trial ? '建单时间（本地）' : '下单时间（本地）',time(o.time)],['结束时间（本地）',time(o.finished)],
        ['原始条件',terms(r)],
        ...(trial ? [
          ['选定模型',last?.modelRun?.model],['策略',strategy(last?.modelRun)],['报价','未报价'],
          [last?.modelRun?.manual?'录入时间（本地）':'实测时间（本地）',time(last?.modelRun?.time)],['用时（秒）',seconds(last)]
        ] : [
          ['预算上限（元）',r.budget],['交付时限（分钟）',r.due],
          ['核验明细',r.required ? '必须提供' : '不强制'],['排序偏好',sorts[o.sort] || '未记录'],
          ['选定服务',p.name],['交付方案',modes[p.mode]],['服务说明',p.note || ''],
          ['模拟金额（元）',amount(p)],['承诺用时（分钟）',p.time]
        ]),
        ['交付版本数',versions.length],
        ['最新版本来源',source(last)],['最新版本自动复核',review(last)],
        ['差异明细范围','每版最多列出前 50 条，完整数量见「交付版本」'],
        ['归档范围',trial ? '包含主表、复核记录和模型原始响应。响应可能含输入内容，分享前请检查。' : '仅含最新交付主表，历史版本保留条件与复核记录。自动复核与买家验收分别记录。']
      ]),
      trial ? trialSheet(last) : sheet('报价快照',['当时排序','服务','来源','方案','模拟报价（元）','承诺用时（分钟）',
        '选择结果','选择参考','服务说明'],snapshots(o,p)),
      sheet('交付版本',['版本','本地时间','来源','提交文件名','说明或修订原因','上版条件','本版条件',
        '输入资料','版本状态','自动复核','核对单元格数','差异总数','交付摘要'],history),
      sheet('自动复核',['版本','复核项','结果','说明'],checks),
      sheet('差异明细',['版本','原表行号','字段','应交值','提交值','原因'],issues)
    ];
    if (main?.headers?.length && Array.isArray(main.rows)) {
      result.push(sheet('最新交付主表',main.headers.slice(),main.rows.map(row=>row.slice())));
    }
    return result;
  }

  function ledger(orders) {
    const groups=new Map(Object.values(states).map(name=>[name,{orders:0,cents:0,missing:0}]));
    const all=list(orders), trials=all.filter(isModelOrder);
    const rows=all.filter(o=>!isModelOrder(o)).map(o=>{
      const p=o.provider || {}, versions=list(o.versions), last=versions.at(-1);
      const state=status(o.state);
      if (!groups.has(state)) groups.set(state,{orders:0,cents:0,missing:0});
      const g=groups.get(state);
      // No floating-point accumulation. Each order contributes once, regardless of revisions.
      g.orders++;
      if (amount(p) === '') g.missing++;
      else g.cents += Math.round(p.price*100);
      return [o.id,time(o.time),tasks[o.request?.task] || '未记录',p.name,state,amount(p),versions.length,
        source(last),review(last),count(last?.audit),last?.result?.title || '',time(o.finished),note];
    });
    const result=[
      sheet('台账汇总',['订单状态','订单数','模拟报价合计（元）','金额未记录单数','统计说明'],
        Array.from(groups,([name,g])=>[name,g.orders,g.cents/100,g.missing,trials.length?note+' · 模型试单另表列出':note])),
      sheet('订单台账',['订单号','下单时间（本地）','任务','选定服务','订单状态','模拟金额（元）',
        '交付版本数','最新版本来源','最新版本自动复核','差异总数','最新交付摘要','结束时间（本地）','说明'],rows)
    ];
    if (trials.length) {
      result.push(sheet('模型试单',['试单号','建单时间（本地）','任务','模型','策略','来源','记录时间（本地）',
        '用时（秒）','报价','试单状态','自动复核','差异总数','结束时间（本地）','说明'],trials.map(o=>{
          const v=list(o.versions).at(-1), run=v?.modelRun;
          return [o.id,time(o.time),tasks[o.request?.task] || '未记录',run?.model,strategy(run),trialSource(v),
            time(run?.time),seconds(v),'未报价',status(o.state),review(v),count(v?.audit),time(o.finished),trialNote];
        })));
    }
    return result;
  }

  globalThis.TradeArchive=Object.freeze({sheets,ledger,isModelOrder,trialSource,trialTime,trialScope});
})();
const {isModelOrder,trialSource,trialTime}=globalThis.TradeArchive;
