import {adminClient} from '../_shared/auth.ts'
import {corsHeaders,json,getBearer} from '../_shared/http.ts'

const challengeTtlMs=90_000
const sessionTtlMs=12*60*60*1000
const encoder=new TextEncoder()
const hex=(bytes:Uint8Array)=>Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('')
const base64url=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const fromBase64=(value:string)=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),char=>char.charCodeAt(0))
async function sha256(value:string){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))))}
function active(profile:{status?:string,access_starts_at?:string|null,access_expires_at?:string|null}){
 const now=Date.now(),start=profile.access_starts_at?Date.parse(profile.access_starts_at):null,end=profile.access_expires_at?Date.parse(profile.access_expires_at):null
 return profile.status==='active'&&(start===null||start<=now)&&(end===null||end>now)
}
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const token=getBearer(request)
  if(!token)throw Error('Missing authorization token')
  const client=adminClient(),{data:{user},error:userError}=await client.auth.getUser(token)
  if(userError||!user)throw Error('Invalid session')
  const body=await request.json() as {action?:unknown,challenge?:unknown,signature?:unknown}
  const {data:profile,error:profileError}=await client.from('profiles').select('id,role,status,access_starts_at,access_expires_at,device_public_key').eq('id',user.id).single()
  if(profileError||!profile||!active(profile))throw Error('账号未启用或当前不在有效使用时间内')
  if(profile.role==='admin')return json({admin:true})
  if(typeof profile.device_public_key!=='string'||!profile.device_public_key)throw Error('账号尚未绑定电脑密钥，请联系管理员绑定')
  let publicKey:CryptoKey
  try{publicKey=await crypto.subtle.importKey('spki',fromBase64(profile.device_public_key),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])}catch{throw Error('账号登记的设备公钥无效，请管理员重新绑定连接器导出的完整设备绑定码')}
  if(body.action==='challenge'){
   await client.from('device_auth_challenges').delete().lt('expires_at',new Date().toISOString())
   const bytes=crypto.getRandomValues(new Uint8Array(32)),challenge=base64url(bytes)
   const {error}=await client.from('device_auth_challenges').insert({user_id:user.id,challenge_hash:await sha256(challenge),expires_at:new Date(Date.now()+challengeTtlMs).toISOString()})
   if(error)throw error
   return json({challenge,expiresInMs:challengeTtlMs})
  }
  if(body.action!=='verify'||typeof body.challenge!=='string'||typeof body.signature!=='string')throw Error('设备认证请求格式无效')
  if(body.challenge.length<40||body.challenge.length>100||body.signature.length>512)throw Error('设备认证数据格式无效')
  let signature:Uint8Array
  try{signature=fromBase64(body.signature)}catch{throw Error('设备签名格式无效')}
  if(signature.length!==64)throw Error('设备签名格式无效')
  const verified=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature,encoder.encode(body.challenge))
  if(!verified)throw Error('本机设备密钥与账号绑定不一致')
  const now=new Date().toISOString()
  const {data:consumed,error:consumeError}=await client.from('device_auth_challenges').update({consumed_at:now})
    .eq('user_id',user.id).eq('challenge_hash',await sha256(body.challenge)).is('consumed_at',null).gt('expires_at',now).select('challenge_hash').maybeSingle()
  if(consumeError)throw consumeError
  if(!consumed)throw Error('设备认证已过期或已使用，请重新登录')
  const sessionBytes=crypto.getRandomValues(new Uint8Array(32)),sessionToken=base64url(sessionBytes),expiresAt=new Date(Date.now()+sessionTtlMs).toISOString()
  const {error:sessionError}=await client.from('device_auth_sessions').insert({user_id:user.id,token_hash:await sha256(sessionToken),public_key_hash:await sha256(profile.device_public_key),expires_at:expiresAt})
  if(sessionError)throw sessionError
  return json({sessionToken,expiresAt})
 }catch(error){return json({error:error instanceof Error?error.message:'设备验证失败'},400)}
})
