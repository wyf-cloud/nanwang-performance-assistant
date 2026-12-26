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
async function createDeviceSession(client:any,profile:any,challengeId:string){
 const sessionToken=base64url(crypto.getRandomValues(new Uint8Array(32)))
 const expiresAt=new Date(Date.now()+sessionTtlMs).toISOString()
 const {error}=await client.rpc('complete_local_device_login',{
  p_user_id:profile.id,p_challenge_hash:challengeId,p_public_key_hash:await sha256(profile.device_public_key),
  p_token_hash:await sha256(sessionToken),p_session_token:sessionToken,p_expires_at:expiresAt
 })
 if(error)throw error
 return {sessionToken,expiresAt}
}
async function cleanup(client:any){await client.from('device_auth_challenges').delete().lt('expires_at',new Date().toISOString())}

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const client=adminClient()
  const body=await request.json() as {action?:unknown,challenge?:unknown,challengeId?:unknown,signature?:unknown,publicKey?:unknown}
  const action=typeof body.action==='string'?body.action:''

  // Legacy cloud signing is disabled. A remote login must never trigger the
  // registered computer to sign automatically, even if that computer is online.
  if(action==='connector-pending'||action==='connector-sign'||action==='verify'){
   return json({error:'旧版远程自动签名已停用，请安装 1.14.1 或更高版本连接器。',code:'LOCAL_DEVICE_REQUIRED'},410)
  }
  if(action==='protocol-sign'||action==='protocol-deny'){
   const publicKey=normalizePublicKey(body.publicKey)
   const challenge=typeof body.challenge==='string'?body.challenge:''
   const challengeId=typeof body.challengeId==='string'?body.challengeId:''
   if(!/^NW-LOCAL-LOGIN-V2\.[A-Za-z0-9_-]{43}$/.test(challenge)||!challengeIdPattern.test(challengeId)||await sha256(challenge)!==challengeId)throw Error('设备认证挑战无效')
   // Verify possession of the submitting device's key before recording any failure.
   await verifySignature({device_public_key:publicKey},action==='protocol-deny'?challenge.replace('NW-LOCAL-LOGIN-V2.','NW-LOCAL-DENY-V2.'):challenge,typeof body.signature==='string'?body.signature:'')
   const {data:pending,error}=await client.from('device_auth_challenges').select('user_id,public_key_hash').eq('challenge_hash',challengeId).eq('protocol_version',2).is('consumed_at',null).gt('expires_at',new Date().toISOString()).maybeSingle()
   if(error||!pending)throw Error('设备认证已过期或已使用，请重新登录')
   const profile=await loadProfile(client,pending.user_id)
   const matches=profile.device_public_key===publicKey&&pending.public_key_hash===await sha256(publicKey)
   if(!matches||action==='protocol-deny'){
    const failureCode=matches?'user_cancelled':'device_mismatch'
    const {error:failureError}=await client.from('device_auth_challenges').update({consumed_at:new Date().toISOString(),failure_code:failureCode}).eq('challenge_hash',challengeId).is('consumed_at',null)
    if(failureError)throw failureError
    return json({error:matches?'已取消本机登录确认':'当前电脑未绑定此账号，请在绑定的电脑登录。',code:failureCode},403)
   }
   await createDeviceSession(client,profile,challengeId)
   return json({ok:true})
  }

  const user=await getUser(client,request)
  const profile=await loadProfile(client,user.id)
  if(profile.role==='admin')return json({admin:true})
  if(typeof profile.device_public_key!=='string'||!profile.device_public_key)throw Error('账号尚未绑定电脑密钥，请联系管理员绑定')

  if(action==='challenge'){
   await cleanup(client)
   const bytes=crypto.getRandomValues(new Uint8Array(32)),challenge='NW-LOCAL-LOGIN-V2.'+base64url(bytes),challengeId=await sha256(challenge)
   const expiresAt=new Date(Date.now()+challengeTtlMs).toISOString()
   const {error}=await client.from('device_auth_challenges').insert({user_id:user.id,challenge_hash:challengeId,challenge:null,expires_at:expiresAt,protocol_version:2,public_key_hash:await sha256(profile.device_public_key)})
   if(error)throw error
   return json({challenge,challengeId,expiresInMs:challengeTtlMs,transport:'local-protocol',protocolVersion:2})
  }
  if(action==='status'){
   const challengeId=typeof body.challengeId==='string'?body.challengeId:''
   if(!challengeIdPattern.test(challengeId))throw Error('设备认证挑战编号无效')
   const {data,error}=await client.from('device_auth_challenges').select('challenge_hash,expires_at,consumed_at,verified_at,session_token,session_expires_at,failure_code,public_key_hash,protocol_version').eq('user_id',user.id).eq('challenge_hash',challengeId).maybeSingle()
   if(error)throw error
   if(!data)throw Error('设备认证挑战不存在，请重新登录')
   if(data.protocol_version!==2||data.public_key_hash!==await sha256(profile.device_public_key))throw Error('设备绑定已变化，请重新登录')
   if(data.failure_code)return json({status:'failed',error:data.failure_code==='device_mismatch'?'当前电脑未绑定此账号，请在绑定的电脑登录。':'已取消本机登录确认'})
   if(data.verified_at&&typeof data.session_token==='string'&&typeof data.session_expires_at==='string')return json({status:'verified',sessionToken:data.session_token,expiresAt:data.session_expires_at})
   if(Date.parse(data.expires_at)<=Date.now())return json({status:'failed',error:'连接器未在有效时间内完成设备签名，请确认连接器正在运行后重试。'})
   if(data.consumed_at&&!data.verified_at)return json({status:'failed',error:'设备认证已经结束，请重新登录'})
   return json({status:'pending'})
  }
  throw Error('设备认证请求格式无效')
 }catch(error){return json({error:error instanceof Error?error.message:'设备验证失败'},400)}
})
