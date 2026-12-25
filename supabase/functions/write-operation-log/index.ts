import {corsHeaders,json} from '../_shared/http.ts'
import {requireCurrentAccount} from '../_shared/auth.ts'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const {client,user}=await requireCurrentAccount(request)
  const body=await request.json() as {action?:unknown,libraryName?:unknown,taskId?:unknown,result?:unknown,metadata?:unknown}
  const {error}=await client.from('operation_logs').insert({user_id:user.id,action:typeof body.action==='string'?body.action:'unknown',library_name:typeof body.libraryName==='string'?body.libraryName:null,task_id:typeof body.taskId==='string'?body.taskId:null,result:typeof body.result==='string'?body.result:null,metadata:body.metadata&&typeof body.metadata==='object'?body.metadata:{}})
  if(error)throw error
  return json({ok:true})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
