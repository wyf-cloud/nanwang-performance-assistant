import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client}=await requireAdmin(request)
  const [{data:profiles,error:profilesError},{data:authUsers,error:authError}]=await Promise.all([
   client.from('profiles').select('*').order('created_at',{ascending:false}),
   client.auth.admin.listUsers({page:1,perPage:1000})
  ])
  if(profilesError)throw profilesError
  if(authError)throw authError
  const confirmed=new Map((authUsers.users||[]).map(user=>[user.id,user.email_confirmed_at||null]))
  return json({users:(profiles||[]).map(profile=>({...profile,email_confirmed_at:confirmed.get(profile.id)||null}))})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},401)}
})
