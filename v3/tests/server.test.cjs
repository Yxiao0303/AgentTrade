'use strict'

// All requests, responses, timeouts and inference are in memory. No ports or models are opened.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {Readable} = require('node:stream')
const {EventEmitter} = require('node:events')
const {handler, localModels} = require('../server.cjs')

const model = 'qwen3:8b'
const info = {name:model, model, size:4870000000}
const tags = {models:[info]}
const input = {model, system:'系统指令', prompt:'任务', schema:{type:'object', properties:{ok:{type:'boolean'}}}}
const answer = {model, done:true, message:{content:'{"ok":true}'}, prompt_eval_count:144, eval_count:19, load_duration:2300000}
const host = '127.0.0.1:41816'
const run = async (handle, {method='POST', url='/api/run', headers={}, data=input, raw, res=new EventEmitter()}={}) => {
  const req = Object.assign(Readable.from([Buffer.from(raw ?? JSON.stringify(data))]), {
    method, url, complete:true, headers:{host, origin:'http://'+host, 'content-type':'application/json', ...headers}
  })
  Object.assign(res, {
    writeHead(status, headers) { this.status=status; this.headers=headers },
    end(body) {
      this.data = this.headers['Content-Type'].includes('json') ? JSON.parse(body) : body
      this.writableEnded = true
      this.emit('close')
    }
  })
  await handle(req, res)
  return res
}

test('only installed local models with positive sizes are selectable', () => {
  const unsafe = [
    {name:'gemma:cloud',model:'gemma:cloud'}, {remote_host:'https://remote.example'},
    {remote_model:'alias'}, {model:'mismatch'}, {size:0}, {details:{format:'remote'}},
    {name:'custom-cloud:2b', model:'custom-cloud:2b'}
  ].map(extra => ({...info, ...extra}))
  assert.deepEqual(localModels({models:[info, ...unsafe]}), [{name:model, size:info.size}])
})

test('only the demo and model inventory are served on GET, with safe offline state', async () => {
  const handle = handler(async () => tags, 'OK')
  const get = {method:'GET',headers:{origin:undefined}}
  const home = await run(handle,{...get, url:'/'})
  assert.equal(home.data,'OK')
  assert.equal(home.headers['Cache-Control'],'no-store')
  assert.equal((await run(handle,{...get,url:'/server.cjs'})).status,404)
  const models = {...get,url:'/api/models'}
  assert.deepEqual((await run(handle,models)).data,{connected:true,models:[{name:model,size:info.size}]})
  const none = await run(handler(async () => ({models:[]})),models)
  assert.equal(none.data.connected,true)
  assert.ok(none.data.message)
  const offline = await run(handler(async () => { throw Error('private trace') }),models)
  assert.equal(offline.status,200)
  assert.equal(offline.data.connected,false)
  assert.ok(!offline.data.message.includes('private trace'))
})

test('rejects different origins, unknown routes, malformed and oversized requests before inventory lookup', async () => {
  let calls=0
  const handle = handler(async () => { calls++; return tags })
  for (const [options,status] of [
    [{headers:{host:'localhost:41816'}},403], [{headers:{origin:'http://127.0.0.1:41817'}},403],
    [{headers:{origin:undefined}},403], [{headers:{'content-type':'text/plain'}},415],
    [{url:'/api/pull'},404], [{url:'/api/run?x=1'},404], [{method:'OPTIONS'},404],
    [{raw:'{'},400], [{raw:'x'.repeat(65537)},413], [{headers:{'content-length':'65537'}},413],
    [{data:{...input,url:'http://example.test'}},400], [{data:{...input,system:'x'.repeat(4097)}},400],
    [{data:{...input,prompt:'x'.repeat(16385)}},400], [{data:{...input,schema:{type:'object',$ref:'x'}}},400],
    [{data:{...input,schema:{type:'object',description:'大'.repeat(8192)}}},400]
  ]) assert.equal((await run(handle,options)).status,status)
  assert.equal(calls,0)
})

test('checks inventory per run and forwards only fixed chat settings', async () => {
  const calls = []
  const handle = handler(async body => { calls.push(body); return body ? answer : tags })
  const valid = await run(handle,{headers:{'content-type':'application/json; charset=UTF-8'}})
  assert.equal(valid.status,200)
  assert.deepEqual(calls,[null,{
    model, messages:[{role:'system',content:input.system},{role:'user',content:input.prompt}],
    stream:false,think:false,format:input.schema,keep_alive:'2m',
    options:{temperature:0,seed:42,num_ctx:4096,num_predict:1200}
  }])
  assert.ok(valid.data.elapsedMs >= 0)
  assert.deepEqual(valid.data,{content:answer.message.content, model, elapsedMs:valid.data.elapsedMs,
    promptTokens:144, outputTokens:19,loadMs:2})
  assert.equal((await run(handle,{data:{...input,model:'missing'}})).status,400)
  assert.deepEqual(calls.slice(2),[null])
})

test('missing usage stays null and incomplete replies fail', async () => {
  const response = async changes => run(handler(async body => body ? {...answer,...changes} : tags))
  const {data} = await response({prompt_eval_count:undefined,eval_count:undefined,load_duration:undefined})
  assert.deepEqual([data.promptTokens,data.outputTokens,data.loadMs],[null,null,null])
  for (const changes of [{done:false},{done_reason:'length'},{message:{content:' '}},{remote_host:'cloud'}]) {
    assert.equal((await response(changes)).status,502)
  }
})

test('rejects concurrent execution, aborts on disconnect and releases the lock', async () => {
  const started = Promise.withResolvers()
  let aborted=false
  const handle = handler(async (body,signal) => {
    if (!body) return tags
    if (aborted) return answer
    started.resolve()
    return new Promise((_,reject) => signal.addEventListener('abort', () => { aborted=true; reject(signal.reason) }))
  })
  const res=new EventEmitter()
  const pending=run(handle,{res})
  await started.promise
  assert.equal((await run(handle)).status,429)
  res.destroyed=true
  res.emit('close')
  await pending
  assert.equal(aborted,true)
  assert.equal(res.status,undefined)
  assert.equal((await run(handle)).status,200)
})

test('aborts slow requests with a localized timeout', async () => {
  const hold=setTimeout(() => {},1000)
  const handle=handler(async (body,signal) => {
    if (!body) return tags
    signal.throwIfAborted()
    return new Promise((_,reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  },'',10)
  try {
    const {status,data} = await run(handle)
    assert.equal(status,504)
    assert.match(data.error,/120 秒/)
  } finally { clearTimeout(hold) }
})
