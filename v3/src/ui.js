'use strict'
const $ = (q, root=document)=>root.querySelector(q)
const esc = s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const glyph={
  brief:'M4 7h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM8 7V5q0-2 2-2h4q2 0 2 2v2M2 12q10 4 20 0m-11 2v2h2v-2',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  orders:'M8 5H5q-1 0-1 2v13q0 1 1 1h14q1 0 1-1V7q0-2-1-2h-3M8 3h8v4H8zM8 12h8M8 16h6',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2.22q-2 1.2-2 2.55M12 17.1v.1',
  down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',arrow:'M4 12h16m-6-6 6 6-6 6',
  upload:'M12 16V3m-5 5 5-5 5 5M3 16v4q0 1 2 1h14q2 0 2-1v-4',
  edit:'m5 14 11-11q1-1 2 0l3 3q1 1 0 2L10 19l-7 2 2-7ZM14 5l5 5',
  sliders:'M3 6h4m4 0h10M3 18h10m4 0h4M9 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM15 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  stack:'m2 7 10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  redo:'M3 3v6h6M3 9a9 9 0 1 1 .2 7',
  updown:'M8 20V4L4 8M16 4v16l4-4',plus:'M12 4v16M4 12h16',
  check:'m4 12 5 5L20 6',x:'M6 6l12 12M18 6 6 18', info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v5m0-9v.15',
  chart:'M3 3v18h18M8 16v-5m5 5V4m5 12V8',
  doc:'M13 2H6Q4 2 4 4v16q0 2 2 2h12q2 0 2-2V9l-7-7Zm0 0v7h7M8 13h8m-8 4h5',
  spark:'M11 3q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9M19 1v5m-2.5-2.5h5',
  download:'M12 3v13m-5-5 5 5 5-5M3 16v4q0 1 2 1h14q2 0 2-1v-4',
  safe:'M12 2q5 3 9 3v6q-.2 7-9 11-9-4-9-11V5q5 0 9-3Zm-4 10 3 3 5-6',
  outside:'M14 3h7v7m0-7L10 14M9 5H4q-1 0-1 2v12q0 2 2 2h12q2 0 2-2v-4',
  eye:'M1.5 12q10.5-17 21 0-10.5 17-21 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  file:'M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4q0-2 2-2M8 10h8v8H8zM8 14h8m-4-4v8',
  money:'M3 7q0-2 2-2h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7Zm12 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  star:'m12 2 3 6.4 7 1-5 5 1.2 7L12 18l-6.2 3.4 1.2-7-5-5 7-1Z'
}
function ico(k,z=16){return `<svg width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyph[k]}"/></svg>`}
const brand=`<svg width="37" height="37" viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="M2 31 15 6q4-6.5 8.5 0l4 7.5L17 34H4q-3 .2-2-3Z" fill="#5851ee"/><path d="m20 12 3.5-6L38 31q1.5 3-2 3h-8.2L16.6 18.6Z" fill="#8c84ff"/><path d="M20 12 9.3 33.9h7.8l6.6-14.3Z" fill="#3834ce"/></svg><b>AgentTrade</b>`
const symbols=[
 `<path d="M31 6 53 18 32 30 10 18Z" fill="#fff"/><path d="m10 22 20 11v22L10 43Z" fill="#d2ccff"/><path d="M54 22 34 33v22l20-12Z" fill="#f9f8ff"/><path d="m17 18 14-8 14 8-14 8Z" fill="#dcd8ff"/>`,
 `<path d="M34 7 11 32q-3 4 3 4h13l-3 17q0 5 4 1l25-27q2-4-3-4H37l3-15q0-5-6-1Z" fill="#fff"/><path d="M24 53l4-17h13L26 54Z" fill="#cbffeb"/>`,
 `<path d="M32 9C47-1 62 14 51 29L31 50C18 64 0 47 12 33Z" fill="#fff"/><path d="M33 53C47 65 63 48 51 35L31 14C17 0 2 16 13 30Z" fill="#ffefd5" opacity=".96"/><path d="M32 14 50 32 32 50 14 32Z" fill="white"/><path d="m32 24 8 8-8 8-8-8Z" fill="#ff9f38"/>`,
 `<path d="m32 6 22 12v26L32 56 10 44V18Z" fill="#fff"/><path d="M19 32h26M32 19v26" stroke="#548ee9" stroke-width="6" stroke-linecap="round"/>`
]
function avatar(i){return `<span class="avatar a${i}"><svg viewBox="0 0 64 64" aria-hidden="true">${symbols[i]}</svg></span>`}
function btn(act,text,style='',attrs=''){return `<button type="button" class="btn ${style}" data-do="${act}" ${attrs}>${text}</button>`}
function select(id,opts,value,label=''){return `<div class="select"><select id="${id}" aria-label="${esc(label||id)}">${opts.map(([v,t])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(t)}</option>`).join('')}</select>${ico('down',15)}</div>`}
function tag(text,cls=''){return `<span class="tag ${cls}">${text}</span>`}
function info(text,klass=''){return `<div class="notice ${klass}">${ico('info')}<div>${text}</div></div>`}
function table(headers,rows){return `<div class="tablewrap"><table><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`}
function modal(title,html,actions='',wide=false){
 const d=$('#dialog')
 d.className=wide?'wide':''
 d.innerHTML=`<div class="dhead"><h2 id="dialogtitle">${esc(title)}</h2>${btn('close',ico('x',21),'iconbtn','aria-label="关闭"')}</div><div class="dbody">${html}<div id="formerror" role="alert"></div></div>${actions?`<div class="dfoot">${actions}</div>`:''}`
 if(!d.open)d.showModal()
 $('.dbody').scrollTop=0
}
function closeModal(){if($('#dialog').open)$('#dialog').close()}
let toastTimer
function toast(msg){const t=$('#toast'); t.textContent=msg; t.hidden=false; clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,3100)}
function problem(e){const msg=e.message||String(e);if($('#dialog').open){$('#formerror').textContent=msg;$('#formerror').scrollIntoView({block:'nearest'})}else toast(msg)}
