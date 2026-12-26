import {describe,it,expect,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {generateKeyPairSync,sign as cryptoSign,createHash} from 'node:crypto'
import {transformSync} from 'esbuild'
function identity(){
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1',publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}})
 return {publicKey:pair.publicKey.toString('base64'),sign:(challenge:string)=>cryptoSign('sha256',Buffer.from(challenge),{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')}
}
const digest=(value:string)=>createHash('sha256').update(value).digest('hex')
function setup(){
 const bound=identity(),other=identity()
 const profiles:any[]=[{id:'user-a',role:'user',status:'active',device_public_key:bound.publicKey},{id:'user-b',role:'user',status:'active',device_public_key:other.publicKey},{id:'admin',role:'admin',status:'active'}]
 const rows:Record<string,any[]>={profiles,device_auth_challenges:[],device_auth_sessions:[]}
 const query=(name:string)=>{
  let mode='select',values:any,filters:Array<(row:any)=>boolean>=[]
  const execute=()=>{
   const matches=rows[name]!.filter(row=>filters.every(f=>f(row)))
   if(mode==='insert'){rows[name]!.push({...values});return {data:null,error:null}}
   if(mode==='delete'){rows[name]=rows[name]!.filter(row=>!matches.includes(row));return {data:null,error:null}}
   if(mode==='update')matches.forEach(row=>Object.assign(row,values))
   return {data:matches,error:null}
  }
  const q:any={
   select:()=>q,insert:(v:any)=>{mode='insert';values=v;return q},delete:()=>{mode='delete';return q},update:(v:any)=>{mode='update';values=v;return q},
   eq:(k:string,v:any)=>{filters.push(row=>row[k]===v);return q},is:(k:string,v:any)=>{filters.push(row=>(row[k]??null)===v);return q},
   gt:(k:string,v:string)=>{filters.push(row=>row[k]>v);return q},lt:(k:string,v:string)=>{filters.push(row=>row[k]<v);return q},
   maybeSingle:async()=>{const r=execute();return {...r,data:r.data?.[0]??null}},single:async()=>{const r=execute();return {...r,data:r.data?.[0]??null}},
   then:(resolve:any,reject:any)=>Promise.resolve(execute()).then(resolve,reject)
  };return q
 }
 const client={from:query,channel:vi.fn(),auth:{getUser:async(token:string)=>({data:{user:profiles.some(p=>p.id===token)?{id:token}:null},error:null})},rpc:vi.fn(async(_name:string,args:any)=>{
  const profile=profiles.find(p=>p.id===args.p_user_id),row=rows.device_auth_challenges!.find(c=>c.user_id===args.p_user_id&&c.challenge_hash===args.p_challenge_hash&&c.protocol_version===2&&c.public_key_hash===args.p_public_key_hash&&!c.consumed_at&&Date.parse(c.expires_at)>Date.now())
  if(!profile||digest(profile.device_public_key)!==args.p_public_key_hash||!row)return {error:{message:'expired'}}
  Object.assign(row,{consumed_at:new Date().toISOString(),verified_at:new Date().toISOString(),session_token:args.p_session_token,session_expires_at:args.p_expires_at})
  rows.device_auth_sessions!.push({user_id:args.p_user_id,token_hash:args.p_token_hash,public_key_hash:args.p_public_key_hash,expires_at:args.p_expires_at})
  return {error:null}
 })}
 let handler!:(req:Request)=>Promise<Response>
 const source=readFileSync(new URL('../supabase/functions/device-auth/index.ts',import.meta.url),'utf8').replace(/^import .*$/gm,'')
 const code=transformSync(source,{loader:'ts',target:'es2022'}).code
 new Function('adminClient','corsHeaders','json','getBearer','Deno',code)(()=>client,{},(data:any,status=200)=>new Response(JSON.stringify(data),{status}), (req:Request)=>req.headers.get('authorization')?.replace(/^Bearer /,''),{serve:(fn:any)=>{handler=fn}})
 const call=async(body:any,user='user-a')=>{const response=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{authorization:`Bearer ${user}`,'content-type':'application/json'},body:JSON.stringify(body)}));return {status:response.status,data:await response.json()}}
 const submit=(item:any,key=bound,action='protocol-sign')=>call({action,challenge:item.challenge,challengeId:item.challengeId,publicKey:key.publicKey,signature:key.sign(action==='protocol-deny'?item.challenge.replace('NW-LOCAL-LOGIN-V2.','NW-LOCAL-DENY-V2.'):item.challenge)},'anonymous')
 return {call,submit,bound,other,profiles,rows,client}
}
describe('云端设备认证拒绝远程自动代签',()=>{
 it('旧版三种签名入口全部关闭，云端不广播且不保存挑战明文',async()=>{
  const s=setup()
  for(const action of ['connector-pending','connector-sign','verify'])expect((await s.call({action},'anonymous')).status).toBe(410)
  const {data}=await s.call({action:'challenge'})
  expect(data).toMatchObject({protocolVersion:2,transport:'local-protocol'})
  expect(s.rows.device_auth_challenges![0]!.challenge).toBeNull();expect(s.client.channel).not.toHaveBeenCalled()
 })
 it('绑定设备签名后当前用户才可领取会话，其他用户不可读取',async()=>{
  const s=setup(),{data:item}=await s.call({action:'challenge'})
  expect((await s.call({action:'status',challengeId:item.challengeId})).data.status).toBe('pending')
  expect((await s.submit(item)).status).toBe(200)
  const result=await s.call({action:'status',challengeId:item.challengeId})
  expect(result.data.status).toBe('verified');expect(result.data.sessionToken.length).toBe(43)
  expect((await s.call({action:'status',challengeId:item.challengeId},'user-b')).status).toBe(400)
  expect(s.rows.device_auth_sessions).toHaveLength(1)
 })
 it('其他电脑的真实有效签名也会因公钥不匹配而被拒绝',async()=>{
  const s=setup(),{data:item}=await s.call({action:'challenge'})
  const result=await s.submit(item,s.other)
  expect(result.status).toBe(403);expect(result.data.code).toBe('device_mismatch')
  expect((await s.call({action:'status',challengeId:item.challengeId})).data.status).toBe('failed')
  expect(s.rows.device_auth_sessions).toHaveLength(0)
 })
 it('无效签名不会消耗挑战或写入失败状态',async()=>{
  const s=setup(),{data:item}=await s.call({action:'challenge'})
  expect((await s.call({action:'protocol-sign',...item,publicKey:s.bound.publicKey,signature:s.other.sign(item.challenge)},'anonymous')).status).toBe(400)
  expect(s.rows.device_auth_challenges![0]!.consumed_at).toBeUndefined();expect(s.rows.device_auth_sessions).toHaveLength(0)
 })
 it('确认后的挑战只能使用一次',async()=>{
  const s=setup(),{data:item}=await s.call({action:'challenge'})
  expect((await s.submit(item)).status).toBe(200);expect((await s.submit(item)).status).toBe(400)
  expect(s.rows.device_auth_sessions).toHaveLength(1)
 })
 it('过期挑战与绑定发生变化的挑战均不放行',async()=>{
  const s=setup(),{data:item}=await s.call({action:'challenge'})
  s.rows.device_auth_challenges![0]!.expires_at=new Date(Date.now()-1000).toISOString()
  expect((await s.submit(item)).status).toBe(400)
  const next=(await s.call({action:'challenge'})).data
  s.profiles[0].device_public_key=s.other.publicKey
  expect((await s.submit(next)).status).toBe(403)
  expect(s.rows.device_auth_sessions).toHaveLength(0)
 })
 it('取消签名不发放会话，且不能换成批准操作使用',async()=>{
  const s=setup(),{data:item}=await s.call({action:'challenge'})
  const denial=s.bound.sign(item.challenge.replace('NW-LOCAL-LOGIN-V2.','NW-LOCAL-DENY-V2.'))
  expect((await s.call({action:'protocol-sign',...item,publicKey:s.bound.publicKey,signature:denial},'anonymous')).status).toBe(400)
  expect((await s.submit(item,s.bound,'protocol-deny')).status).toBe(403)
  expect((await s.call({action:'status',challengeId:item.challengeId})).data.status).toBe('failed')
  expect(s.rows.device_auth_sessions).toHaveLength(0)
 })
 it('管理员仍免设备认证，未绑定普通用户不放行',async()=>{
  const s=setup();expect((await s.call({action:'challenge'},'admin')).data.admin).toBe(true)
  s.profiles[0].device_public_key=null
  expect((await s.call({action:'challenge'})).status).toBe(400)
 })
})
