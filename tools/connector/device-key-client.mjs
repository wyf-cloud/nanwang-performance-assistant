import {promises as fs} from 'node:fs'
import path from 'node:path'
const pending=new Map()
let sequence=0
const port=process.parentPort
port?.on('message',event=>{
 const value=event?.data??event,message=pending.get(value?.requestId)
 if(!message)return
 pending.delete(value.requestId)
 clearTimeout(message.timer)
 if(value.ok)message.resolve(value.result)
 else message.reject(new Error(value.error||'设备密钥操作失败'))
})
export function requestDeviceKey(action,challenge){
 if(!port)return Promise.reject(new Error('连接器设备密钥通道未启动'))
 const requestId='device-key-'+(++sequence)+'-'+Date.now()
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(requestId);reject(new Error('设备密钥服务响应超时，请重新打开连接器。'))},12000)
  pending.set(requestId,{resolve,reject,timer})
  port.postMessage({type:'device-key-request',requestId,action,challenge})
 })
}
export async function formatDeviceKeyReport(publicKey){
 if(typeof publicKey!=='string'||!/^[A-Za-z0-9+/]{80,512}={0,2}$/.test(publicKey))throw new Error('设备公钥格式无效。')
 return ['南网业绩助手设备绑定码',`生成时间：${new Date().toLocaleString('zh-CN',{hour12:false})}`,'',`设备公钥：${publicKey}`,'','请将此绑定码交给平台管理员，在账号的“设备密钥绑定”中登记。',''].join('\r\n')
}
export async function writeReport(reportDir,report){
 await fs.mkdir(reportDir,{recursive:true})
 const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
 let reportPath=path.join(reportDir,`设备绑定码-${stamp}.txt`),suffix=1
 while(true){try{await fs.writeFile(reportPath,'\ufeff'+report,{encoding:'utf8',flag:'wx'});return reportPath}catch(error){if(error?.code!=='EEXIST')throw error;reportPath=path.join(reportDir,`设备绑定码-${stamp}-${suffix++}.txt`)}}
}
