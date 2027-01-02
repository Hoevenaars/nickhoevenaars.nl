import test from 'node:test'
import assert from 'node:assert/strict'
import {csRecipient,relayCruiseStarter,CS_GATEWAY} from './cs-mail-bridge.js'
import {createHmac} from 'node:crypto'
const id='0e823edf-61f3-4ac8-b109-a3c1c52a215e',to=['info@cruisestarter.nl']
const now=Date.now(),timestamp=String(Math.floor(now/1000)),secret='s'.repeat(64)
const env={VERCEL_ENV:'production',CS_MAIL_BRIDGE_MODE:'pilot',CS_MAIL_BRIDGE_SECRET:secret}
const parsed={email_id:id,to}
const email={id,to,from:'customer@example.test',text:'test',authentication:{spf:'pass',dkim:'pass',dmarc:'pass'},attachments:[]}
test('only exact single recipient accepted',()=>{
 assert.equal(csRecipient(to),to[0])
 for(const x of [[],[...to,'contact@nickhoevenaars.nl'],['info@cruisestarter.nl.other.test'],['other@cruisestarter.nl']])assert.equal(csRecipient(x),null)
})
test('disabled/stale/invalid requests never retrieve email',async()=>{
 for(const v of [{env:{}},{timestamp:'1234567890'},{parsed:{...parsed,to:['other@example.test']}}]){
  const r=await relayCruiseStarter({parsed,timestamp,env,now,getEmail:()=>{throw Error('unexpected')},...v})
  assert.ok(r.status>=400)
 }
})
test('bridge verifies provider id and recipients then signs fixed destination',async()=>{
 let called=0
 const r=await relayCruiseStarter({parsed,timestamp,env,now,getEmail:async()=>email,fetchImpl:async(url,opts)=>{
  called++;assert.equal(url,CS_GATEWAY);assert.equal(opts.redirect,'error')
  assert.equal(opts.headers['x-cs-signature'],createHmac('sha256',secret).update(opts.headers['x-cs-timestamp']+'.'+opts.body).digest('hex'))
  assert.deepEqual(JSON.parse(opts.body).authentication,email.authentication)
  return {ok:true}
 }})
 assert.equal(called,1);assert.equal(r.status,200)
 const mismatch=await relayCruiseStarter({parsed,timestamp,env,now,getEmail:async()=>({...email,to:['contact@nickhoevenaars.nl']}),fetchImpl:()=>{throw Error('unexpected')}})
 assert.equal(mismatch.status,422)
})
