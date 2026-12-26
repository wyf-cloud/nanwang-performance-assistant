const {createHash}=require('node:crypto')
const scheme='nanwang-connector:'
function parseDeviceLoginUrl(value){
 if(typeof value!=='string'||value.length>600)throw Error('本机登录链接格式无效。')
 const url=new URL(value)
 if(url.protocol!==scheme||url.hostname!=='device-login'||!['','/'].includes(url.pathname)||url.username||url.password||url.port||url.hash)throw Error('本机登录链接格式无效。')
 const fields=[...url.searchParams.keys()]
 if(fields.length!==3||new Set(fields).size!==3||!['v','challenge','challengeId'].every(key=>url.searchParams.has(key))||url.searchParams.get('v')!=='2')throw Error('设备认证链接版本无效。')
 const challenge=url.searchParams.get('challenge'),challengeId=url.searchParams.get('challengeId')
 if(!/^NW-LOCAL-LOGIN-V2\.[A-Za-z0-9_-]{43}$/.test(challenge||'')||!/^[0-9a-f]{64}$/.test(challengeId||'')||createHash('sha256').update(challenge).digest('hex')!==challengeId)throw Error('本机登录挑战无效。')
 return {challenge,challengeId,confirmationCode:challengeId.slice(0,6).toUpperCase()}
}
function createLocalDeviceLoginHandler({supabaseUrl,publishableKey,loadPublicKey,sign,confirm,notify,log=()=>{},fetchImpl=globalThis.fetch}){
 const endpoint=new URL('/functions/v1/device-auth',supabaseUrl).href
 let busy=false
 const completed=new Set()
 return async function handleDeviceLogin(value){
  let item
  try{item=parseDeviceLoginUrl(value)}catch{log('已忽略无效本机登录链接');return {ok:false,reason:'invalid'}}
  if(busy||completed.has(item.challengeId))return {ok:false,reason:'duplicate'}
  busy=true
  try{
   const approved=await confirm(item.confirmationCode)
   const publicKey=await loadPublicKey()
   const message=approved?item.challenge:item.challenge.replace('NW-LOCAL-LOGIN-V2.','NW-LOCAL-DENY-V2.')
   const signature=await sign(message)
   const response=await fetchImpl(endpoint,{
    method:'POST',headers:{'content-type':'application/json',apikey:publishableKey,authorization:`Bearer ${publishableKey}`},
    body:JSON.stringify({action:approved?'protocol-sign':'protocol-deny',publicKey,challengeId:item.challengeId,challenge:item.challenge,signature}),
    cache:'no-store',signal:AbortSignal.timeout(15_000)
   })
   let payload
   try{payload=await response.json()}catch{throw Error('设备认证服务返回格式异常，请稍后重试。')}
   completed.add(item.challengeId)
   if(completed.size>200)completed.delete(completed.values().next().value)
   if(!response.ok||payload?.ok!==true){
    if(!approved&&payload?.code==='user_cancelled'){log('用户取消本机登录');return {ok:false,reason:'cancelled'}}
    throw Error(payload?.error||`设备认证请求失败（${response.status}）`)
   }
   log('本机发起的设备认证成功')
   await notify(true,'本机验证通过，请返回官网继续使用。')
   return {ok:true}
  }catch(error){
   // Never log the activation URL, challenge, signature, or device session.
   log('本机设备验证失败')
   await notify(false,error?.message||'本机设备验证失败，请稍后重试。')
   return {ok:false,reason:'failed'}
  }finally{busy=false}
 }
}
module.exports={parseDeviceLoginUrl,createLocalDeviceLoginHandler}
