'use strict'

// Local static page and narrowly scoped Ollama bridge. There is no cloud fallback.
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const {spawn} = require('node:child_process')
const {setTimeout: wait} = require('node:timers/promises')

const ADDRESS = '127.0.0.1'
const PORT = 41816
const PRIVATE_PORT = 41817
const HOST = ADDRESS + ':' + PORT
const ORIGIN = 'http://' + HOST
const HTML = path.join(__dirname, '..', 'AgentTrade_V3.html')
const MAX_BODY = 65536
const offline = '没有连接到本机 Ollama。请启动 Ollama 后刷新模型列表，或继续使用离线演示。'

class LocalError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
function requireValid(condition, message, status = 400) {
  if (!condition) throw new LocalError(status, message)
}
function json(text) {
  try { return JSON.parse(text) }
  catch { throw new LocalError(400, '请求内容不是有效的 JSON。') }
}
function validate(obj) {
  requireValid(obj && Object.keys(obj).sort().join(',') === 'model,prompt,schema,system', '请提供模型、系统指令、任务和格式约定。')
  const {model, prompt, system, schema} = obj
  requireValid(typeof model === 'string' && model.length > 0 && model.length <= 200, '请从本机列表选择模型。')
  requireValid(typeof system === 'string' && system.length <= 4096, '系统指令最多 4096 个字符。')
  requireValid(typeof prompt === 'string' && prompt.trim() && prompt.length <= 16384, '请提供不超过 16384 个字符的任务。')
  requireValid(schema && ['object', 'array'].includes(schema.type), '输出格式须使用对象或数组的 JSON Schema。')
  function checkTree(node, level) {
    requireValid(level < 32, '输出格式层次过深。')
    if (node && typeof node === 'object') {
      for (const key of Object.keys(node)) {
        requireValid(!['$ref', '$dynamicRef', '$recursiveRef'].includes(key), '输出格式须内联定义。')
        checkTree(node[key], level + 1)
      }
    }
  }
  checkTree(schema, 0)
  requireValid(Buffer.byteLength(JSON.stringify(schema)) <= 24576, '输出格式超过 24 KiB。')
  return {model, prompt, system, schema}
}
function localModels(data) {
  requireValid(Array.isArray(data?.models), offline, 503)
  return data.models.filter(m =>
    typeof m?.name === 'string' && /^[\w./:-]{1,200}$/.test(m.name) && !/cloud/i.test(m.name) &&
    !m.remote_host && !m.remote_model && !m.remote && !m.cloud &&
    (!m.model || m.model === m.name) && Number.isSafeInteger(m.size) && m.size > 0 &&
    !/cloud|remote/i.test(m.details?.format || '')
  ).map(({name, size}) => ({name, size}))
}

// http.request with no shared agent prevents proxy inheritance and redirect following.
function callOllama(port, body, signal) {
  const payload = body ? JSON.stringify(body) : null
  return new Promise((resolve, reject) => {
    const request = http.request({
      hostname: ADDRESS, port, agent: false, signal,
      path: payload ? '/api/chat' : '/api/tags',
      method: payload ? 'POST' : 'GET',
      headers: payload ? {'content-type':'application/json','content-length':Buffer.byteLength(payload)} : {}
    }, res => {
      const chunks = []
      let length = 0
      res.on('error', reject)
      res.on('data', chunk => {
        length += chunk.length
        if (length > 2 * 1024 * 1024) res.destroy(new LocalError(502, '本机模型的返回内容过大。'))
        else chunks.push(chunk)
      })
      res.on('end', () => {
        try {
          requireValid(res.statusCode === 200, body ? '本机模型拒绝了请求，请检查模型兼容性、结构化输出支持与可用内存。' : offline, 502)
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch (error) { reject(error) }
      })
    })
    request.on('error', reject)
    request.end(payload)
  })
}

async function infer(input, upstream, signal) {
  const {model, prompt, system, schema} = validate(input)
  // Check the current local list again for every generation, not only at page load.
  const models = localModels(await upstream(null, signal))
  requireValid(models.some(m => m.name === model), '模型不在已安装的本机列表中，请刷新后重选。', 400)
  const start = performance.now()
  const answer = await upstream({
    model, messages:[{role:'system',content:system}, {role:'user',content:prompt}],
    stream:false, think:false, format:schema, keep_alive:'2m',
    options:{temperature:0, seed:42, num_ctx:4096, num_predict:1200}
  }, signal)
  const elapsedMs = Math.round(performance.now() - start)
  requireValid(answer?.done_reason !== 'length', '输出超过生成上限，请减少本次任务的数据量。', 502)
  requireValid(answer?.done === true && !answer.remote_model && !answer.remote_host &&
    typeof answer.message?.content === 'string' && answer.message.content.trim(),
    '本机模型未返回完整内容，请重试或切换模型。', 502)
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null
  return {model, content:answer.message.content, elapsedMs,
    promptTokens:count(answer.prompt_eval_count), outputTokens:count(answer.eval_count),
    loadMs:count(answer.load_duration) === null ? null : Math.round(answer.load_duration / 1e6)}
}
async function readBody(req) {
  requireValid(Number(req.headers['content-length'] || 0) <= MAX_BODY, '请求超过 64 KiB。', 413)
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length
    requireValid(size <= MAX_BODY, '请求超过 64 KiB。', 413)
    chunks.push(chunk)
  }
  return json(Buffer.concat(chunks).toString('utf8'))
}

function handler(upstream, page, timeout = 120000) {
  let busy = false
  return async function handle(req, res) {
    const send = (status, data, html = false) => {
      if (res.destroyed || res.writableEnded) return
      res.writeHead(status, {
        'Content-Type':html ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        'Cross-Origin-Resource-Policy':'same-origin', 'Referrer-Policy':'no-referrer'
      })
      res.end(html ? data : JSON.stringify(data))
    }
    const stopped = new AbortController()
    const timer = AbortSignal.timeout(req.method === 'GET' ? 3500 : timeout)
    const signal = AbortSignal.any([stopped.signal, timer])
    res.once('close', () => { if (!res.writableEnded) stopped.abort() })
    try {
      const {method, url, headers} = req
      requireValid(headers.host === HOST && (headers.origin === undefined || headers.origin === ORIGIN), '请从本机 AgentTrade 页面访问。', 403)
      if (method === 'GET' && url === '/') return send(200, page, true)
      if (method === 'GET' && url === '/api/models') {
        try {
          const models = localModels(await upstream(null, signal))
          const result = {connected:true, models}
          if (!models.length) result.message = 'Ollama 已连接，尚未发现可用的本地模型。'
          return send(200, result)
        } catch { return send(200, {connected:false, models:[], message:offline}) }
      }
      requireValid(method === 'POST' && url === '/api/run', '没有该接口。', 404)
      requireValid(headers.origin === ORIGIN, '仅接受当前页面发起的试跑。', 403)
      requireValid(/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type'] || ''), '仅支持 application/json。', 415)
      const input = await readBody(req)
      requireValid(!busy, '有模型正在运行，请稍后再试。', 429)
      busy = true
      try { return send(200, await infer(input, upstream, signal)) }
      finally { busy = false }
    } catch (e) {
      if (!req.complete && !req.destroyed) req.resume()
      if (timer.aborted) return send(504, {error:'本机推理超过 120 秒，请减少任务量或切换模型。'})
      if (e instanceof LocalError) return send(e.status, {error:e.message})
      return send(503, {error:offline})
    }
  }
}

async function ready(port) {
  try {
    localModels(await callOllama(port, null, AbortSignal.timeout(800)))
    return true
  } catch { return false }
}
function openBrowser() {
  const args = process.platform === 'win32' ? ['rundll32.exe','url.dll,FileProtocolHandler',ORIGIN+'/']
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', ORIGIN+'/']
  const browser = spawn(args[0], args.slice(1), {stdio:'ignore', windowsHide:true})
  browser.on('error', () => console.log('请手动打开 ' + ORIGIN))
  browser.unref()
}
async function main() {
  const page = fs.readFileSync(HTML)
  let port = 11434
  let child
  const server = http.createServer({requestTimeout:20000,headersTimeout:10000},
    handler((body, signal) => callOllama(port, body, signal), page))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(PORT, ADDRESS, resolve)
  })
  const stopChild = () => {
    if (child?.pid && child.exitCode === null && !child.killed) child.kill()
  }
  process.once('exit', stopChild)
  const stop = () => {
    server.close()
    server.closeAllConnections()
    stopChild()
  }
  for (const event of ['SIGINT','SIGTERM','SIGHUP','SIGBREAK']) process.once(event, stop)
  console.log('AgentTrade V3  ' + ORIGIN + '/   按 Ctrl+C 停止本机服务')
  if (!await ready(port)) {
    if (await ready(PRIVATE_PORT)) port = PRIVATE_PORT
    else if (!process.argv.includes('--no-start') && server.listening) {
      port = PRIVATE_PORT
      const env = {...process.env, OLLAMA_HOST:ADDRESS+':'+port, OLLAMA_NO_CLOUD:'1'}
      child = spawn('ollama', ['serve'], {windowsHide:true, stdio:'ignore', env})
      child.on('error', () => console.log('未能启动 Ollama，可继续使用离线演示。'))
      for (let n = 0; n < 24 && server.listening && child.pid && child.exitCode === null; n++) {
        if (await ready(port)) break
        await wait(250)
      }
      if (!await ready(port)) {
        console.log(offline)
        if (!child.pid || child.exitCode !== null) port = 11434
      }
    }
  }
  if (server.listening && !process.argv.includes('--no-browser')) openBrowser()
}
if (require.main === module) main().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? '端口 41816 已占用，请检查是否已启动 AgentTrade。'
    : error.code === 'ENOENT' ? '缺少 AgentTrade_V3.html，请完整解压后启动。' : '本机服务启动失败，请检查 Node.js 环境。')
  process.exit(1)
})
module.exports = {handler, infer, localModels, validate}
