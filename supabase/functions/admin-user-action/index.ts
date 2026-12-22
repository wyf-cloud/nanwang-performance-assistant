import {requireAdmin} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

type Action='approve'|'disable'|'reject'|'restore'|'set-role'|'delete'
const actions=new Set<Action>(['approve','disable','reject','restore','set-role','delete'])
const roles=new Set(['user','reviewer','admin'])

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client,user:operator}=await requireAdmin(request)
  const body=await request.json() as {userId?:unknown,action?:unknown,role?:unknown,reason?:unknown}
  const userId=typeof body.userId==='string'?body.userId:''
  const action=typeof body.action==='string'?body.action as Action:''
  const reason=typeof body.reason==='string'?body.reason.trim():null
  if(!userId||!actions.has(action))throw Error('无效的用户或操作')
  if(userId===operator.id&&['disable','reject','delete'].includes(action))throw Error('管理员不能停用自己的账号')
  if(userId===operator.id&&action==='set-role'&&body.role!=='admin')throw Error('管理员不能降低自己的权限')
  const {data:target,error:targetError}=await client.from('profiles').select('id,role,status').eq('id',userId).single()
  if(targetError||!target)throw targetError||Error('账号不存在')
  if(target.role==='admin'&&target.status==='active'&&['disable','reject','delete'].includes(action)){
   const {count,error:countError}=await client.from('profiles').select('id',{count:'exact',head:true}).eq('role','admin').eq('status','active')
   if(countError)throw countError
   if((count||0)<=1)throw Error('系统至少需要保留一名启用中的管理员')
  }
  if(action==='set-role'&&!roles.has(String(body.role)))throw Error('无效的角色')
  const patch:Record<string,unknown>={updated_at:new Date().toISOString()}
  if(action==='delete')patch.status='deleted'
  else if(action==='approve'){patch.status='active';patch.approved_by=operator.id;patch.approved_at=new Date().toISOString()}
  else if(action==='disable')patch.status='disabled'
  else if(action==='reject')patch.status='rejected'
  else if(action==='restore'){patch.status='active';patch.approved_by=operator.id;patch.approved_at=new Date().toISOString()}
  else if(action==='set-role')patch.role=body.role
  const {data,error}=await client.from('profiles').update(patch).eq('id',userId).select('*').single()
  if(error)throw error
  const {error:logError}=await client.from('approval_logs').insert({user_id:userId,operator_id:operator.id,action,reason})
  if(logError)throw logError
  // Profile status is checked on every API and bridge request, so disabled users lose platform access immediately.
  return json({user:data})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
