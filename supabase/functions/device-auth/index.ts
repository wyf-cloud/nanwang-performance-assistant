import {adminClient} from '../_shared/auth.ts'
import {corsHeaders,json,getBearer} from '../_shared/http.ts'

const challengeTtlMs=90_000
const sessionTtlMs=12*60*60*1000
const encoder=new TextEncoder()
const publicKeyPattern=/^[A-Za-z0-9+/]{80,512}={0,2}$/
const challengeIdPattern=/^[0-9a-f]{64}$/
const hex=(bytes:Uint8Array)=>Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('')
const base64url=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const fromBase64=(value:string)=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),char=>char.charCodeAt(0))
async function sha256(value:string){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))))}
function active(profile:{status?:string,access_starts_at?:string|null,access_expires_at?:string|null}){
 const now=Date.now(),start=profile.access_starts_at?Date.parse(profile.access_starts_at):null,end=profile.access_expires_at?Date.parse(profile.access_expires_at):null
 return profile.status==='active'&&(start===null||start<=now)&&(end===null||end>now)
}
function normalizePublicKey(value:unknown){
 const key=typeof value==='string'?value.replace(/\s+/g,''):''
 if(!publicKeyPattern.test(key))throw Error('设备公钥格式无效')
 return key
}
async function getUser(client:any,request:Request){
 const token=getBearer(request)
 if(!token)throw Error('Missing authorization token')
 const {data:{user},error}=await client.auth.getUser(token)
 if(error||!user)throw Error('Invalid session')
 return user
}
async function loadProfile(client:any,userId:string){
 const {data:profile,error}=await client.from('profiles').select('id,role,status,access_starts_at,access_expires_at,device_public_key').eq('id',userId).single()
 if(error||!profile||!active(profile))throw Error('账号未启用或当前不在有效使用时间内')
 return profile
}
async function loadProfileByPublicKey(client:any,publicKey:string){
 const {data:profile,error}=await client.from('profiles').select('id,role,status,access_starts_at,access_expires_at,device_public_key').eq('device_public_key',publicKey).maybeSingle()
 if(error||!profile||profile.role==='admin'||!active(profile))throw Error('设备公钥没有对应的有效普通账号')
 return profile
}
async function verifySignature(profile:any,challenge:string,signatureText:string){
 if(typeof challenge!=='string'||challenge.length<40||challenge.length>100)throw Error('设备认证挑战格式无效')
 if(typeof signatureText!=='string'||signatureText.length>512)throw Error('设备签名格式无效')
 let signature:Uint8Array
 try{signature=fromBase64(signatureText)}catch{throw Error('设备签名格式无效')}
 if(signature.length!==64)throw Error('设备签名格式无效')
 if(typeof profile.device_public_key!=='string'||!profile.device_public_key)throw Error('账号尚未绑定电脑密钥，请联系管理员绑定')
 let publicKey:CryptoKey
 try{publicKey=await crypto.subtle.importKey('spki',fromBase64(profile.device_public_key),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])}catch{throw Error('账号登记的设备公钥无效，请管理员重新绑定连接器导出的完整设备绑定码')}
 const verified=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature,encoder.encode(challenge))
 if(!verified)throw Error('本机设备密钥与账号绑定不一致')
}
async function createDeviceSession(client:any,profile:any,challenge:string,signature:string,challengeId:string){
 const now=new Date().toISOString()
 const {data:claimed,error:claimError}=await client.from('device_auth_challenges').update({consumed_at:now,verified_at:now}).eq('user_id',profile.id).eq('challenge_hash',challengeId).is('consumed_at',null).gt('expires_at',now).select('challenge_hash').maybeSingle()
 if(claimError)throw claimError
 if(!claimed)throw Error('设备认证已过期或已使用，请重新登录')
 const sessionBytes=crypto.getRandomValues(new Uint8Array(32)),sessionToken=base64url(sessionBytes),expiresAt=new Date(Date.now()+sessionTtlMs).toISOString()
 const {error:sessionError}=await client.from('device_auth_sessions').insert({user_id:profile.id,token_hash:await sha256(sessionToken),public_key_hash:await sha256(profile.device_public_key),expires_at:expiresAt})
 if(sessionError)throw sessionError
 const {error:resultError}=await client.from('device_auth_challenges').update({session_token:sessionToken,session_expires_at:expiresAt}).eq('user_id',profile.id).eq('challenge_hash',challengeId)
 if(resultError)throw resultError
 return {sessionToken,expiresAt}
}
async function broadcastChallenge(client:any,profile:any,challengeId:string,challenge:string){
 const channelName=`device-login:${await sha256(profile.device_public_key)}`
 const channel=client.channel(channelName,{config:{broadcast:{ack:true,self:false}}})
 let sent=false
 await new Promise<void>(resolve=>{
  const timer=setTimeout(()=>resolve(),3500)
  channel.subscribe(async(status:string)=>{
   if(status==='SUBSCRIBED'){
    try{const result=await channel.send({type:'broadcast',event:'device-login-challenge',payload:{challengeId,challenge,expiresInMs:challengeTtlMs}});sent=result==='ok'||result==='sent'}catch{}
    clearTimeout(timer);resolve();return
   }
   if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){clearTimeout(timer);resolve()}
  })
 })
 try{await client.removeChannel(channel)}catch{}
 return sent
}
async function cleanup(client:any){await client.from('device_auth_challenges').delete().lt('expires_at',new Date().toISOString())}

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const client=adminClient()
  const body=await request.json() as {action?:unknown,challenge?:unknown,challengeId?:unknown,signature?:unknown,publicKey?:unknown}
  const action=typeof body.action==='string'?body.action:''

  // Connector actions use proof-of-possession of the registered public key.
  // The public key is only an identifier. The signature is checked below before
  // any challenge is marked complete or a device session is created.
  if(action==='connector-pending'){
   const publicKey=normalizePublicKey(body.publicKey)
   const profile=await loadProfileByPublicKey(client,publicKey)
   await cleanup(client)
   const {data,error}=await client.from('device_auth_challenges').select('challenge_hash,challenge,expires_at').eq('user_id',profile.id).is('consumed_at',null).not('challenge','is',null).gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(5)
   if(error)throw error
   return json({challenges:(data||[]).filter((row:any)=>typeof row.challenge==='string').map((row:any)=>({challengeId:row.challenge_hash,challenge:row.challenge,expiresAt:row.expires_at}))})
  }
  if(action==='connector-sign'){
   const publicKey=normalizePublicKey(body.publicKey)
   const challenge=typeof body.challenge==='string'?body.challenge:''
   const challengeId=typeof body.challengeId==='string'?body.challengeId:''
   if(!challengeIdPattern.test(challengeId))throw Error('设备认证挑战编号无效')
   const profile=await loadProfileByPublicKey(client,publicKey)
   if(await sha256(challenge)!==challengeId)throw Error('设备认证挑战与服务器记录不一致')
   await verifySignature(profile,challenge,typeof body.signature==='string'?body.signature:'')
   await createDeviceSession(client,profile,challenge,typeof body.signature==='string'?body.signature:'',challengeId)
   return json({ok:true})
  }

  const user=await getUser(client,request)
  const profile=await loadProfile(client,user.id)
  if(profile.role==='admin')return json({admin:true})
  if(typeof profile.device_public_key!=='string'||!profile.device_public_key)throw Error('账号尚未绑定电脑密钥，请联系管理员绑定')

  if(action==='challenge'){
   await cleanup(client)
   const bytes=crypto.getRandomValues(new Uint8Array(32)),challenge=base64url(bytes),challengeId=await sha256(challenge)
   const expiresAt=new Date(Date.now()+challengeTtlMs).toISOString()
   const {error}=await client.from('device_auth_challenges').insert({user_id:user.id,challenge_hash:challengeId,challenge,expires_at:expiresAt})
   if(error)throw error
   const broadcasted=await broadcastChallenge(client,profile,challengeId,challenge)
   return json({challenge,challengeId,expiresInMs:challengeTtlMs,broadcasted})
  }
  if(action==='status'){
   const challengeId=typeof body.challengeId==='string'?body.challengeId:''
   if(!challengeIdPattern.test(challengeId))throw Error('设备认证挑战编号无效')
   const {data,error}=await client.from('device_auth_challenges').select('challenge_hash,expires_at,consumed_at,verified_at,session_token,session_expires_at').eq('user_id',user.id).eq('challenge_hash',challengeId).maybeSingle()
   if(error)throw error
   if(!data)throw Error('设备认证挑战不存在，请重新登录')
   if(data.verified_at&&typeof data.session_token==='string'&&typeof data.session_expires_at==='string')return json({status:'verified',sessionToken:data.session_token,expiresAt:data.session_expires_at})
   if(Date.parse(data.expires_at)<=Date.now())return json({status:'failed',error:'连接器未在有效时间内完成设备签名，请确认连接器正在运行后重试。'})
   if(data.consumed_at&&!data.verified_at)return json({status:'failed',error:'设备认证已经结束，请重新登录'})
   return json({status:'pending'})
  }
  if(action==='verify'){
   const challenge=typeof body.challenge==='string'?body.challenge:''
   const challengeId=await sha256(challenge)
   await verifySignature(profile,challenge,typeof body.signature==='string'?body.signature:'')
   const result=await createDeviceSession(client,profile,challenge,typeof body.signature==='string'?body.signature:'',challengeId)
   return json(result)
  }
  throw Error('设备认证请求格式无效')
 }catch(error){return json({error:error instanceof Error?error.message:'设备验证失败'},400)}
})
