import {createHmac} from 'node:crypto'
export const CS_GATEWAY='https://cruisestarter.nl/api/mail-router'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export function csRecipient(to){
 if(!Array.isArray(to)||to.length!==1||typeof to[0]!=='string')return null
 const a=to[0].trim().toLowerCase()
 return /^(?:info|reply\.[a-f0-9]{48})@cruisestarter\.nl$/.test(a)?a:null
}
export async function relayCruiseStarter({parsed,timestamp,env=process.env,getEmail,fetchImpl=fetch,now=Date.now()}){
 if(!csRecipient(parsed?.to)||!uuid.test(parsed.email_id||''))return {status:400,code:'invalid_recipient'}
 if(env.VERCEL_ENV!=='production'||env.CS_MAIL_BRIDGE_MODE!=='pilot'||typeof env.CS_MAIL_BRIDGE_SECRET!=='string'||env.CS_MAIL_BRIDGE_SECRET.length<32)return {status:503,code:'bridge_disabled'}
 if(!/^\d{10}$/.test(timestamp)||Math.abs(now-Number(timestamp)*1000)>300000)return {status:401,code:'stale_event'}
 try{
  const email=await getEmail(parsed.email_id)
  if(email?.id!==parsed.email_id||csRecipient(email.to)!==csRecipient(parsed.to))return {status:422,code:'recipient_mismatch'}
  // Only the provider API's top-level authentication result is trusted; no client-supplied flag.
  const {id,to,from,subject,text,headers,message_id,authentication,attachments}=email
  const raw=JSON.stringify({id,to,from,subject,text,headers,message_id,authentication,attachments:Array.isArray(attachments)?attachments.map(()=>({present:true})):null})
  if(Buffer.byteLength(raw)>1000000)return {status:422,code:'message_requires_review'}
  const ts=Date.now(),sig=createHmac('sha256',env.CS_MAIL_BRIDGE_SECRET).update(ts+'.'+raw).digest('hex')
  const r=await fetchImpl(CS_GATEWAY,{method:'POST',headers:{'Content-Type':'application/json','x-cs-timestamp':String(ts),'x-cs-signature':sig},body:raw,redirect:'error',signal:AbortSignal.timeout(18000)})
  return {status:r.ok?200:503,code:r.ok?'relayed':'relay_requires_review'}
 }catch{return {status:503,code:'relay_unavailable'}}
}
