import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

type Action='approve'|'disable'|'reject'|'restore'|'set-role'|'delete'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client,user:operator}=await requireAdmin(request)
  const body=await request.json() as {userId?:string,action?:Action,role?:'user'|'reviewer'|'admin',reason?:string}
  if(!body.userId||!body.action)throw Error('userId and action are required')
  if(body.userId===operator.id&&['disable','reject','delete'].includes(body.action))throw Error('管理员不能停用自己的账号')
  if(body.action==='delete'){
   const {error}=await client.auth.admin.deleteUser(body.userId)
   if(error)throw error
   await client.from('approval_logs').insert({user_id:body.userId,operator_id:operator.id,action:'delete',reason:body.reason||null})
   return json({user:null})
  }
  const patch:Record<string,unknown>={updated_at:new Date().toISOString()}
  if(body.action==='approve'){
   patch.status='active';patch.approved_by=operator.id;patch.approved_at=new Date().toISOString()
  }else if(body.action==='disable')patch.status='disabled'
  else if(body.action==='reject')patch.status='rejected'
  else if(body.action==='restore')patch.status='active'
  else if(body.action==='set-role'){
   if(!body.role)throw Error('role is required')
   patch.role=body.role
  }
  const {data,error}=await client.from('profiles').update(patch).eq('id',body.userId).select('*').single()
  if(error)throw error
  await client.from('approval_logs').insert({user_id:body.userId,operator_id:operator.id,action:body.action,reason:body.reason||null})
  return json({user:data})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
