import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import type {Plugin} from 'vite'

const execute=promisify(execFile)
const healthUrl='http://127.0.0.1:5174/health'
async function upgrade(root:string){
 // Only the fixed local migration script may retire an owned, idle outdated bridge.
 await execute('powershell.exe',['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',join(root,'tools','upgrade-idle-bridge.ps1')],{cwd:root,windowsHide:true,timeout:20000})
 const child=spawn(process.execPath,[join(root,'tools','browser-bridge.mjs')],{cwd:root,windowsHide:true,stdio:'ignore',detached:true,env:{...process.env,NW_BRIDGE_PORT:'5174'}})
 let failed=false
 child.once('error',()=>{failed=true});child.unref()
 for(let i=0;i<30&&!failed&&child.exitCode===null;i++){
  await delay(300)
  try{
   const res=await fetch(healthUrl,{redirect:'error',signal:AbortSignal.timeout(1200)})
   if(res.ok){
    const status=await res.json()
    if(status.ok===true&&status.diagnosticVersion===2&&status.helperReload===true&&typeof status.helperVersion==='string'&&status.helperVersion.length>0)return
   }
  }catch{/* Waiting for the new listener. */}
 }
 throw Error('Browser service not ready')
}
export function localBridgeUpgrade():Plugin{
 let updating=false
 return {name:'nw-local-bridge-upgrade',apply:'serve',configureServer(server){
  server.middlewares.use((req,res,next)=>{
   if(req.url!=='/api/local/upgrade-idle-bridge')return next()
   const finish=(code:number)=>{res.statusCode=code;res.end()}
   const host=req.headers.host
   if(process.platform!=='win32'||!['127.0.0.1:5173','localhost:5173'].includes(host||'')||!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress||''))return finish(403)
   res.setHeader('Cache-Control','no-store')
   if(req.method==='GET'){res.setHeader('X-NW-Upgrade','1');return finish(204)}
   if(req.method!=='POST'||req.headers.origin!==`http://${host}`||req.headers['x-nw-upgrade']!=='1')return finish(403)
   if(updating)return finish(409)
   updating=true
   void upgrade(server.config.root).then(()=>finish(204),()=>finish(503)).finally(()=>{updating=false})
  })
 }}
}
