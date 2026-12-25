import {createClient} from 'https://esm.sh/@supabase/supabase-js@2'
import {getBearer} from './http.ts'

export function adminClient(){
 return createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{autoRefreshToken:false,persistSession:false}})
}

export async function requireAdmin(request:Request){
 const token=getBearer(request)
 if(!token)throw Error('Missing authorization token')
 const client=adminClient()
 const {data,error}=await client.auth.getUser(token)
 if(error||!data.user)throw Error('Invalid session')
 const {data:profile,error:profileError}=await client.from('profiles').select('id,role,status,access_starts_at,access_expires_at,device_cpu_serial,device_mac_addresses').eq('id',data.user.id).single()
 const now=Date.now()
 if(profileError||profile?.role!=='admin'||profile.status!=='active'||(profile.access_starts_at&&new Date(profile.access_starts_at).getTime()>now)||(profile.access_expires_at&&new Date(profile.access_expires_at).getTime()<=now))throw Error('当前账号没有管理员权限或管理员账号已过有效期')
 return {client,user:data.user}
}


const encoder=new TextEncoder()
async function sha256(value:string){
 const digest=await crypto.subtle.digest('SHA-256',encoder.encode(value))
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')
}

export async function requireCurrentAccount(request:Request){
 const token=getBearer(request)
 if(!token)throw Error('Missing authorization token')
 const client=adminClient()
 const {data,error}=await client.auth.getUser(token)
 if(error||!data.user)throw Error('Invalid session')
 const {data:profile,error:profileError}=await client.from('profiles').select('id,role,status,access_starts_at,access_expires_at,device_public_key').eq('id',data.user.id).single()
 const now=Date.now()
 if(profileError||!profile||profile.status!=='active'||(profile.access_starts_at&&Date.parse(profile.access_starts_at)>now)||(profile.access_expires_at&&Date.parse(profile.access_expires_at)<=now))throw Error('账号当前未启用或不在有效使用时间内')
 if(profile.role!=='admin'){
  const sessionToken=request.headers.get('x-nw-device-session')||''
  if(!profile.device_public_key||!sessionToken)throw Error('设备会话无效，请重新登录并完成本机设备验证')
  const [tokenHash,keyHash]=await Promise.all([sha256(sessionToken),sha256(profile.device_public_key)])
  const {data:session,error:sessionError}=await client.from('device_auth_sessions').select('token_hash').eq('user_id',data.user.id).eq('token_hash',tokenHash).eq('public_key_hash',keyHash).gt('expires_at',new Date(now).toISOString()).maybeSingle()
  if(sessionError||!session)throw Error('设备会话无效或已过期，请重新登录并完成本机设备验证')
 }
 return {client,user:data.user,profile}
}
