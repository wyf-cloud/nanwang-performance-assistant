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
 const {data:profile,error:profileError}=await client.from('profiles').select('id,role,status').eq('id',data.user.id).single()
 if(profileError||profile?.role!=='admin'||profile.status!=='active')throw Error('Admin permission required')
 return {client,user:data.user}
}
