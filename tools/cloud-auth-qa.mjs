// Explicit live verification for this Supabase project. Creates temporary QA accounts and removes only those accounts.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {createBridgeAuthorizer,readLocalSupabaseConfig} from './bridge-auth.mjs'
if(!process.argv.includes('--live'))throw Error('Pass --live to run the temporary-account cloud verification.')
const ref='rfgijeksrzgwlspyffiv',url=`https://${ref}.supabase.co`
const config=readLocalSupabaseConfig()
if(config.supabaseUrl!==url)throw Error('The local Supabase URL does not match the fixed QA project.')
const command=`npx --yes supabase@3.7.0 projects api-keys --remote=${ref} --reveal --output json`
const keys=JSON.parse(execFileSync('cmd.exe',['/d','/s','/c',command],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}))
let serviceKey=keys.find(key=>key.name==='service_role')?.api_key
if(!serviceKey)throw Error('Project service-role credentials were not available for the QA setup.')
const publishableKey=config.publishableKey,run=randomUUID(),accounts=[],checks=[],startedAt=new Date().toISOString()
const password=()=>randomBytes(24).toString('base64url')+'aA1!'
const email=label=>`nw-qa-${run}-${label}@example.invalid`
async function request(path,{token,service=false,method='GET',body,prefer}={}){
 const response=await fetch(url+path,{method,headers:{apikey:service?serviceKey:publishableKey,...(service?{authorization:`Bearer ${serviceKey}`}:(token?{authorization:`Bearer ${token}`}:{ })),...(body!==undefined?{'content-type':'application/json'}:{}),...(prefer?{prefer}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(25_000)})
 const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=null}
 return {status:response.status,ok:response.ok,data}
}
function check(name,condition,detail={}){checks.push({name,passed:!!condition,...detail});assert.ok(condition,name);console.log('PASS '+name)}
async function makeAdmin(label){
 const secret=password(),result=await request('/auth/v1/admin/users',{service:true,method:'POST',body:{email:email(label),password:secret,email_confirm:true,user_metadata:{display_name:'Temporary QA administrator',qa_run:run}}})
 assert.equal(result.status,200,'QA admin creation failed')
 const id=result.data.id;accounts.push(id)
 const activate=await request(`/rest/v1/profiles?id=eq.${id}`,{service:true,method:'PATCH',body:{role:'admin',status:'active'}})
 assert.ok(activate.ok,'QA admin activation failed')
 const signed=await login(email(label),secret);assert.ok(signed.ok,'QA admin login failed')
 return {id,token:signed.data.access_token}
}
function login(address,secret){return request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:address,password:secret}})}
function edge(name,token,body={}){return request('/functions/v1/'+name,{token,method:'POST',body})}
async function makeUser(admin,label){
 const secret=password(),address=email(label),result=await edge('admin-create-user',admin.token,{email:address,password:secret,displayName:'Temporary QA user',role:'user',active:true})
 if(!result.ok)throw Error('admin-create-user verification returned HTTP '+result.status+' '+String(result.data?.error||'').slice(0,180))
 const id=result.data.user?.id;assert.ok(id,'Created profile missing id');accounts.push(id)
 const signed=await login(address,secret);assert.ok(signed.ok,'QA user login failed')
 return {id,email:address,password:secret,token:signed.data.access_token}
}
let failure,cleanupPassed=false
try{
 const signup=await request('/auth/v1/signup',{method:'POST',body:{email:email('public-signup'),password:password()}})
 check('public_signup_disabled',!signup.ok&&!signup.data?.id,{status:signup.status})
 for(const name of ['admin-users','admin-create-user','admin-user-action','write-operation-log']){
  const response=await edge(name,null)
  check('anonymous_denied_'+name,!response.ok,{status:response.status})
 }
 const admin=await makeAdmin('admin-a'),secondAdmin=await makeAdmin('admin-b')
 check('admin_password_login',!!admin.token)
 const a=await makeUser(admin,'user-a'),b=await makeUser(admin,'user-b')
 check('admin_creates_active_users',a.id!==b.id)
 const list=await edge('admin-users',admin.token)
 check('admin_lists_created_accounts',list.ok&&list.data.users.some(row=>row.id===a.id)&&list.data.users.some(row=>row.id===b.id))
 for(const [name,body] of [['admin-users',{}],['admin-create-user',{email:email('forbidden'),password:password(),displayName:'forbidden'}],['admin-user-action',{userId:b.id,action:'disable'}]]){
  const response=await edge(name,a.token,body)
  check('ordinary_user_denied_'+name,!response.ok,{status:response.status})
 }
 const otherProfile=await request(`/rest/v1/profiles?id=eq.${b.id}&select=id`,{token:a.token})
 check('rls_hides_other_user_profile',otherProfile.ok&&otherProfile.data.length===0)
 const escalate=await request(`/rest/v1/profiles?id=eq.${a.id}`,{token:a.token,method:'PATCH',body:{role:'admin'}})
 check('ordinary_user_cannot_promote_self',!escalate.ok,{status:escalate.status})
 const ownLog=await request('/rest/v1/operation_logs',{token:a.token,method:'POST',body:{action:'qa-'+run,metadata:{qa:true}}})
 check('active_user_writes_own_log',ownLog.ok)
 const otherLog=await request('/rest/v1/operation_logs',{token:a.token,method:'POST',body:{user_id:b.id,action:'qa-forged-'+run}})
 check('rls_rejects_forged_operation_owner',!otherLog.ok,{status:otherLog.status})
 const ownSummary=await request('/rest/v1/task_summaries',{token:a.token,method:'POST',body:{user_id:a.id,library_name:'qa-library',task_type:'verification',status:'completed',total_count:1,success_count:1}})
 check('active_user_writes_own_task_summary',ownSummary.ok)
 const otherSummary=await request('/rest/v1/task_summaries',{token:a.token,method:'POST',body:{user_id:b.id,library_name:'qa-library',task_type:'verification',status:'completed'}})
 check('rls_rejects_forged_task_owner',!otherSummary.ok,{status:otherSummary.status})
 const logs=await request(`/rest/v1/operation_logs?user_id=eq.${a.id}&select=id`,{token:b.token})
 check('rls_hides_other_user_logs',logs.ok&&logs.data.length===0)
 const rpc=await request('/rest/v1/rpc/admin_update_account',{token:a.token,method:'POST',body:{p_operator_id:admin.id,p_user_id:a.id,p_action:'set-role',p_role:'admin'}})
 check('ordinary_user_cannot_invoke_admin_rpc',!rpc.ok,{status:rpc.status})
 const roleChange=await edge('admin-user-action',admin.token,{userId:b.id,action:'set-role',role:'reviewer'})
 check('administrator_changes_role',roleChange.ok&&roleChange.data.user.role==='reviewer')
 const audit=await request(`/rest/v1/approval_logs?user_id=eq.${b.id}&action=eq.set-role&select=id`,{service:true})
 check('role_change_audit_recorded',audit.ok&&audit.data.length===1)
 const deniedChange=await edge('admin-user-action',admin.token,{userId:admin.id,action:'disable'})
 check('administrator_cannot_disable_self',!deniedChange.ok)
 const newPassword=password(),reset=await edge('admin-user-action',admin.token,{userId:a.id,action:'reset-password',password:newPassword})
 check('administrator_resets_user_password',reset.ok&&!reset.data.warning)
 const oldPasswordLogin=await login(a.email,a.password),newPasswordLogin=await login(a.email,newPassword)
 check('old_password_rejected_after_reset',!oldPasswordLogin.ok)
 check('new_password_accepted_after_reset',newPasswordLogin.ok)
 a.token=newPasswordLogin.data.access_token
 const authorize=createBridgeAuthorizer(config)
 check('bridge_accepts_active_cloud_account',(await authorize('Bearer '+a.token)).id===a.id)
 const disable=await edge('admin-user-action',admin.token,{userId:a.id,action:'disable'})
 check('administrator_disables_user',disable.ok&&disable.data.user.status==='disabled')
 let denied=false;try{await authorize('Bearer '+a.token)}catch{denied=true}
 check('bridge_rejects_disabled_account_with_existing_token',denied)
 const disabledWrite=await request('/rest/v1/task_summaries',{token:a.token,method:'POST',body:{library_name:'qa-library',task_type:'verification',status:'completed'}})
 check('rls_rejects_disabled_user_writes',!disabledWrite.ok)
 const restore=await edge('admin-user-action',admin.token,{userId:a.id,action:'restore'})
 check('administrator_restores_user',restore.ok&&restore.data.user.status==='active')
 const races=await Promise.all([
  edge('admin-user-action',admin.token,{userId:secondAdmin.id,action:'disable'}),
  edge('admin-user-action',secondAdmin.token,{userId:admin.id,action:'disable'})
 ])
 const active=await request(`/rest/v1/profiles?id=in.(${admin.id},${secondAdmin.id})&status=eq.active&role=eq.admin&select=id`,{service:true})
 check('concurrent_mutual_disable_keeps_one_active_admin',races.filter(row=>row.ok).length===1&&active.data.length===1)
 const finalDisable=await request(`/rest/v1/profiles?id=eq.${active.data[0].id}`,{service:true,method:'PATCH',body:{status:'disabled'}})
 check('database_trigger_protects_last_active_admin',!finalDisable.ok)
} catch(error){failure=error;console.error('Cloud QA stopped at '+(checks.at(-1)?.name||'setup')+': '+error.message)}
finally{
 const cleanupErrors=[]
 if(accounts.length){
  const ids=accounts.join(',')
  const removeAudits=await request(`/rest/v1/approval_logs?or=(user_id.in.(${ids}),operator_id.in.(${ids}))`,{service:true,method:'DELETE'})
  if(!removeAudits.ok)cleanupErrors.push('approval_logs')
  for(const id of accounts.toReversed()){
   const result=await request('/auth/v1/admin/users/'+id,{service:true,method:'DELETE'})
   if(!result.ok)cleanupErrors.push('temporary_user_'+id)
  }
  const remaining=await request(`/rest/v1/profiles?id=in.(${ids})&select=id`,{service:true})
  if(!remaining.ok||remaining.data.length!==0)cleanupErrors.push('remaining_profiles')
 }
 cleanupPassed=cleanupErrors.length===0
 checks.push({name:'temporary_accounts_cleaned',passed:cleanupPassed})
 const report={project_ref:ref,started_at:startedAt,finished_at:new Date().toISOString(),checks,cleanup_passed:cleanupPassed,passed:!failure&&cleanupPassed,scope:'Temporary QA accounts and their records only. No existing business accounts were modified.'}
 await mkdir('outputs',{recursive:true})
 await writeFile('outputs/cloud-auth-verification.json',JSON.stringify(report,null,2))
 serviceKey=undefined
 console.log('Report outputs/cloud-auth-verification.json')
 if(!cleanupPassed)console.error('Temporary account cleanup requires review: '+cleanupErrors.join(', '))
}
if(failure||!cleanupPassed)process.exitCode=1
