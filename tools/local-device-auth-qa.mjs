// Live integration verification using only disposable QA accounts and keys.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {generateKeyPairSync,sign,randomBytes,randomUUID} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {readLocalSupabaseConfig} from './bridge-auth.mjs'
const require=createRequire(import.meta.url)
const {createLocalDeviceLoginHandler}=require('./connector/desktop/device-login.cjs')
if(!process.argv.includes('--live'))throw Error('Pass --live to use disposable accounts on the configured cloud project.')
const project='rfgijeksrzgwlspyffiv',url=`https://${project}.supabase.co`,config=readLocalSupabaseConfig()
assert.equal(config.supabaseUrl,url,'Cloud project mismatch')
const cli=process.env.SUPABASE_CLI||'supabase'
const keys=JSON.parse(execFileSync(cli,['projects','api-keys',`--remote=${project}`,'--reveal','--output','json'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}))
let serviceKey=keys.find(key=>key.name==='service_role')?.api_key
assert.ok(serviceKey,'Service credentials missing')
const startedAt=new Date().toISOString(),run=randomUUID(),accounts=[],checks=[]
let cleanupPassed=true,failure
async function request(path,{method='GET',body,token,service=false,grant}={}){
 const response=await fetch(url+path,{method,headers:{apikey:service?serviceKey:config.publishableKey,...(service?{authorization:`Bearer ${serviceKey}`}:(token?{authorization:`Bearer ${token}`}:{ })),...(body===undefined?{}:{'content-type':'application/json'}),...(grant?{'x-nw-device-session':grant}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(25_000)})
 let data;try{data=await response.json()}catch{}
 return {status:response.status,ok:response.ok,data}
}
function check(name,condition,detail={}){checks.push({name,passed:!!condition,...detail});assert.ok(condition,name);console.log('PASS '+name)}
function keyPair(){
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1',publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}})
 return {publicKey:pair.publicKey.toString('base64'),sign:text=>sign('sha256',Buffer.from(text),{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')}
}
async function makeAccount(label,role='user'){
 const email=`nw-local-qa-${run}-${label}@example.invalid`,password=randomBytes(24).toString('base64url')+'aA1!'
 const created=await request('/auth/v1/admin/users',{service:true,method:'POST',body:{email,password,email_confirm:true,user_metadata:{display_name:'Temporary device login QA',qa_run:run}}})
 assert.ok(created.ok&&created.data?.id,`Create disposable ${label} account`)
 const id=created.data.id;accounts.push(id)
 const activated=await request(`/rest/v1/profiles?id=eq.${id}`,{service:true,method:'PATCH',body:{status:'active',role}})
 assert.ok(activated.ok,'Activate temporary account')
 const login=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}})
 assert.ok(login.ok&&login.data?.access_token,'Temporary account password login')
 return {id,token:login.data.access_token}
}
const edge=(account,body)=>request('/functions/v1/device-auth',{method:'POST',token:account?.token,body})
async function bind(admin,user,key){
 const result=await request('/functions/v1/admin-user-action',{method:'POST',token:admin.token,body:{userId:user.id,action:'set-device-public-key',publicKey:key.publicKey}})
 assert.ok(result.ok,'Admin rebind disposable account')
}
async function challenge(user){const result=await edge(user,{action:'challenge'});assert.ok(result.ok&&result.data?.protocolVersion===2,'Issue local protocol v2 challenge');return result.data}
const status=(user,item)=>edge(user,{action:'status',challengeId:item.challengeId})
function activation(item){return `nanwang-connector://device-login?v=2&challenge=${encodeURIComponent(item.challenge)}&challengeId=${item.challengeId}`}
function handler(key,approved=true){return createLocalDeviceLoginHandler({...config,loadPublicKey:async()=>key.publicKey,sign:key.sign,confirm:async()=>approved,notify:async()=>{}})}
const access=(user,grant)=>request('/rest/v1/rpc/device_access_allowed',{method:'POST',token:user.token,grant,body:{p_user_id:user.id}})
try{
 const admin=await makeAccount('admin','admin'),user=await makeAccount('user'),other=await makeAccount('other')
 const a=keyPair(),b=keyPair()
 await bind(admin,user,a);await bind(admin,other,b)
 check('admin_exempt',(await edge(admin,{action:'challenge'})).data?.admin===true)
 check('password_alone_has_no_data_permission',(await access(user)).data===false)
 for(const action of ['connector-pending','connector-sign','verify'])check('legacy_disabled_'+action,(await edge(null,{action,publicKey:a.publicKey})).status===410)
 const first=await challenge(user)
 const stored=await request(`/rest/v1/device_auth_challenges?challenge_hash=eq.${first.challengeId}&select=challenge,protocol_version`,{service:true})
 check('cloud_keeps_hash_not_plaintext',stored.data?.[0]?.challenge===null&&stored.data[0].protocol_version===2)
 check('no_automatic_approval',(await status(user,first)).data?.status==='pending')
 check('local_handler_accepts_bound_key',(await handler(a)(activation(first))).ok===true)
 const granted=await status(user,first),oldGrant=granted.data?.sessionToken
 check('bound_device_gets_grant',granted.data?.status==='verified'&&typeof oldGrant==='string')
 check('bound_grant_passes_database_rls',(await access(user,oldGrant)).data===true)
 check('other_account_cannot_read_challenge',!(await status(other,first)).ok)
 const replay=await edge(null,{action:'protocol-sign',...first,publicKey:a.publicKey,signature:a.sign(first.challenge)})
 check('challenge_replay_rejected',!replay.ok)
 const wrong=await challenge(user)
 check('different_device_handler_rejected',(await handler(b)(activation(wrong))).ok===false)
 const wrongState=await status(user,wrong)
 check('different_device_gets_no_grant',wrongState.data?.status==='failed'&&!wrongState.data?.sessionToken)
 const cancelled=await challenge(user)
 await handler(a,false)(activation(cancelled))
 check('user_cancelled_no_grant',(await status(user,cancelled)).data?.status==='failed')
 const expired=await challenge(user)
 await request(`/rest/v1/device_auth_challenges?challenge_hash=eq.${expired.challengeId}`,{service:true,method:'PATCH',body:{expires_at:new Date(Date.now()-1000).toISOString()}})
 check('expired_challenge_rejected',(await handler(a)(activation(expired))).ok===false)
 const stale=await challenge(user)
 await bind(admin,user,b)
 check('rebind_revokes_existing_device_grant',(await access(user,oldGrant)).data===false)
 check('rebind_removes_pending_challenges',!(await status(user,stale)).ok)
 const old=await challenge(user)
 check('old_device_rejected_after_rebind',(await handler(a)(activation(old))).ok===false)
 check('old_device_has_no_new_grant',(await status(user,old)).data?.status==='failed')
 const next=await challenge(user)
 check('new_device_accepted_after_rebind',(await handler(b)(activation(next))).ok===true)
 const newGrant=(await status(user,next)).data?.sessionToken
 check('new_device_grant_passes_rls',(await access(user,newGrant)).data===true)
 check('grant_is_account_scoped',(await access(other,newGrant)).data===false)
 const noDevice=await request('/functions/v1/write-operation-log',{method:'POST',token:user.token,body:{action:'qa-local-device'}})
 check('protected_function_rejects_password_only',!noDevice.ok)
 const withDevice=await request('/functions/v1/write-operation-log',{method:'POST',token:user.token,grant:newGrant,body:{action:'qa-local-device'}})
 check('protected_function_accepts_device_grant',withDevice.ok)
 const directRpc=await request('/rest/v1/rpc/complete_local_device_login',{method:'POST',token:user.token,body:{p_user_id:user.id,p_challenge_hash:next.challengeId,p_public_key_hash:'0'.repeat(64),p_token_hash:'0'.repeat(64),p_session_token:'fixture',p_expires_at:new Date(Date.now()+60_000).toISOString()}})
 check('ordinary_user_cannot_issue_own_grants',!directRpc.ok)
} catch(error){failure=error instanceof Error?error.message:String(error);console.error('FAIL '+failure)}finally{
 for(const id of accounts.reverse()){
  try{const result=await request(`/auth/v1/admin/users/${id}`,{method:'DELETE',service:true});if(!result.ok)cleanupPassed=false}catch{cleanupPassed=false}
 }
 for(const id of accounts){try{const verify=await request(`/auth/v1/admin/users/${id}`,{service:true});if(verify.status!==404)cleanupPassed=false}catch{cleanupPassed=false}}
 serviceKey=''
 await mkdir('outputs',{recursive:true})
 await writeFile('outputs/local-device-auth-live-qa.json',JSON.stringify({startedAt,finishedAt:new Date().toISOString(),project,checks,cleanupPassed,...(failure?{failure}:{})},null,2)+'\n')
 console.log('CLEANUP '+(cleanupPassed?'PASS':'FAILED'))
}
if(failure||!cleanupPassed)process.exitCode=1
