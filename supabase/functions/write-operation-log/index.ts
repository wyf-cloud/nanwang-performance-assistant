import {adminClient} from '../_shared/auth.ts'
import {corsHeaders,json} from '../_shared/http.ts'

Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response('ok',{headers:corsHeaders})
 try{
  const authorization=request.headers.get('Authorization')||''
  const token=authorization.startsWith('Bearer ')?authorization.slice(7):''
  if(!token)throw Error('Missing authorization token')
  const client=adminClient()
  const {data:authData,error:authError}=await client.auth.getUser(token)
  if(authError||!authData.user)throw Error('Invalid session')
  const body=await request.json() as {action?:string;libraryName?:string;taskId?:string;result?:string;metadata?:Record<string,unknown>}
  const {error}=await client.from('operation_logs').insert({user_id:authData.user.id,action:body.action||'unknown',library_name:body.libraryName||null,task_id:body.taskId||null,result:body.result||null,metadata:body.metadata||{}})
  if(error)throw error
  return json({ok:true})
 }catch(error){return json({error:error instanceof Error?error.message:String(error)},400)}
})
