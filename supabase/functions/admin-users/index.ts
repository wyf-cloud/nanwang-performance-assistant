import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client}=await requireAdmin(request)
  const profiles=[]
  for(let page=1;;page++){
   const {data,error}=await client.auth.admin.listUsers({page,perPage:1000})
   if(error)throw error
   profiles.push(...(data.users||[]))
   if(!data.users||data.users.length<1000)break
  }
  const {data:rows,error:profilesError}=await client.from('profiles').select('*').order('created_at',{ascending:false})
  if(profilesError)throw profilesError
  const confirmed=new Map(profiles.map(user=>[user.id,user.email_confirmed_at||null]))
  return json({users:(rows||[]).map(profile=>({...profile,email_confirmed_at:confirmed.get(profile.id)||null}))})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},401)}
})
