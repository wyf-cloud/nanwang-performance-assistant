import {createClient} from '@supabase/supabase-js'

const challengeIdPattern=/^[0-9a-f]{64}$/
const publicKeyPattern=/^[A-Za-z0-9+/]{80,512}={0,2}$/

async function sha256(value){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')
}

export function startCloudDeviceChannel({supabaseUrl,publishableKey,requestDeviceKey,log=()=>{}}){
 let stopped=false
 let connecting=false
 let connected=false
 let channel
 let client
 let reconnectTimer
 let publicKey=''
 let connectCount=0
 const inflight=new Set()
 const handled=new Set()
 const baseUrl=String(supabaseUrl||'').replace(/\/+$/,'')
 const endpoint=`${baseUrl}/functions/v1/device-auth`
 function write(message,details){try{log(`[云端设备通道] ${message}${details?` ${details}`:''}`)}catch{}}
 function remember(set,value,limit=200){set.add(value);if(set.size>limit)set.delete(set.values().next().value)}
 async function callCloud(body){
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',apikey:publishableKey,authorization:`Bearer ${publishableKey}`},body:JSON.stringify(body),cache:'no-store'})
  let payload={}
  try{payload=await response.json()}catch{}
  if(!response.ok||payload?.error)throw Error(payload?.error||`云端设备认证请求失败（${response.status}）`)
  return payload
 }
 async function signChallenge(item){
  if(!item||typeof item.challengeId!=='string'||!challengeIdPattern.test(item.challengeId)||typeof item.challenge!=='string'||item.challenge.length<40)return
  const id=item.challengeId
  if(handled.has(id)||inflight.has(id))return
  inflight.add(id)
  try{
   const signature=await requestDeviceKey('sign',item.challenge)
   await callCloud({action:'connector-sign',publicKey,challengeId:id,challenge:item.challenge,signature})
   remember(handled,id)
   write('已完成云端设备签名')
  }catch(error){
   const message=error?.message||String(error)
   if(/已过期|已使用|不存在|与服务器记录不一致/.test(message))remember(handled,id)
   write('设备签名失败',message.slice(0,180))
  }finally{inflight.delete(id)}
 }
 async function drainPending(){
  try{
   const result=await callCloud({action:'connector-pending',publicKey})
   for(const item of Array.isArray(result?.challenges)?result.challenges:[])void signChallenge(item)
  }catch(error){write('读取待处理挑战失败',(error?.message||String(error)).slice(0,180))}
 }
 function scheduleReconnect(){
  if(stopped||reconnectTimer)return
  reconnectTimer=setTimeout(()=>{reconnectTimer=undefined;void connect()},5000)
 }
 async function closeChannel(){
  connected=false
  if(client&&channel){try{await client.removeChannel(channel)}catch{} }
  channel=undefined
 }
 async function connect(){
  if(stopped||connecting||connected)return
  connecting=true
  connectCount++
  try{
   publicKey=String(await requestDeviceKey('public-key')||'').replace(/\s+/g,'')
   if(!publicKeyPattern.test(publicKey))throw Error('本机设备公钥格式无效')
   const channelName=`device-login:${await sha256(publicKey)}`
   client=createClient(baseUrl,publishableKey,{auth:{autoRefreshToken:false,persistSession:false},realtime:{params:{eventsPerSecond:10}}})
   channel=client.channel(channelName,{config:{broadcast:{ack:true,self:false}}})
     .on('broadcast',{event:'device-login-challenge'},message=>{void signChallenge(message?.payload)})
   await new Promise((resolve,reject)=>{
    let settled=false
    const timer=setTimeout(()=>{if(!settled){settled=true;reject(Error('云端设备通道连接超时'))}},12000)
    channel.subscribe(status=>{
     if(status==='SUBSCRIBED'){if(!settled){settled=true;clearTimeout(timer);resolve(status)}}
     else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){if(!settled){settled=true;clearTimeout(timer);reject(Error(`云端设备通道状态 ${status}`))}}
    })
   })
   connected=true
   write('云端设备通道已连接')
   await drainPending()
  }catch(error){
   await closeChannel()
   write('云端设备通道连接失败',(error?.message||String(error)).slice(0,180))
   scheduleReconnect()
  }finally{connecting=false}
 }
 void connect()
 return {
  getStatus(){return {connected,connecting,connectCount,channel:connected?'realtime':'offline'}},
  stop(){stopped=true;if(reconnectTimer)clearTimeout(reconnectTimer);void closeChannel()}
 }
}
