import {createClient} from 'https://esm.sh/@supabase/supabase-js@2'
import {getBearer} from './http.ts'
import {assertRequestDevice} from './device.ts'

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
 assertRequestDevice(profile,request)
 return {client,user:data.user}
}
