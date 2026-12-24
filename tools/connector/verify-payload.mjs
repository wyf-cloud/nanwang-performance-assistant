import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {access,readFile,mkdtemp,rm,realpath} from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import deviceIdentity from '../device-identity.cjs'

const scriptDir=path.dirname(fileURLToPath(import.meta.url))
const argIndex=process.argv.indexOf('--payload')
if(argIndex<0||!process.argv[argIndex+1]){
 console.error('用法：node tools/connector/verify-payload.mjs --payload <目录>')
 process.exit(2)
}
const payload=path.resolve(process.argv[argIndex+1])
const app=path.join(payload,'app')
const runtime=path.join(payload,'runtime','node.exe')
const helper=path.join(app,'page-helper.js')
const manifest=path.join(app,'connector-manifest.json')
const connectorEntry=path.join(app,'tools','connector.mjs')
const configFile=path.join(app,'.env.local')
const playwrightPackage=path.join(app,'node_modules','playwright','package.json')
const playwrightCorePackage=path.join(app,'node_modules','playwright-core','package.json')
const requiredFiles=[
 runtime,helper,manifest,connectorEntry,configFile,playwrightPackage,playwrightCorePackage,
 path.join(payload,'desktop','NanwangConnector.exe'),
 ...['main.cjs','preload.cjs','index.html','window.css','renderer.js','device-identity.cjs','package.json'].map(name=>path.join(payload,'desktop','resources','app',name)),
 ...['connector.mjs','browser-bridge.mjs','platform-messenger.mjs','bridge-auth.mjs','runtime-log.mjs','connector-metadata.mjs','device-identity.cjs'].map(name=>path.join(app,'tools',name))
]
const failures=[]
let passed=0
const pass=message=>{passed++;console.log(`通过：${message}`)}
const fail=message=>{failures.push(message);console.error(`失败：${message}`)}
for(const file of requiredFiles){
 try{await access(file);pass(`存在 ${path.relative(payload,file)}`)}catch{fail(`缺少 ${path.relative(payload,file)}`)}
}
if(failures.length){console.error(`验证未通过，共 ${failures.length} 项失败。`);process.exit(1)}

const helperSource=await readFile(helper,'utf8')
if(helperSource.trim())pass('预构建 page-helper 非空')
else fail('预构建 page-helper 为空')
let manifestData
try{manifestData=JSON.parse(await readFile(manifest,'utf8'));if(typeof manifestData.version!=='string'||!manifestData.version)throw Error('missing version');pass('connector-manifest.json 是有效 JSON 且包含版本')}catch{fail('connector-manifest.json 缺少有效版本或 JSON 无效')}
if(manifestData?.helperSha256){const digest=createHash('sha256').update(helperSource).digest('hex');if(digest===manifestData.helperSha256)pass('page-helper SHA-256 与 manifest 一致');else fail('page-helper SHA-256 与 manifest 不一致')}else fail('manifest 缺少 helperSha256')
for(const [file,expected,label] of [[playwrightPackage,manifestData?.dependencies?.playwright,'playwright'],[playwrightCorePackage,manifestData?.dependencies?.['playwright-core'],'playwright-core']]){
 try{
  const actual=JSON.parse(await readFile(file,'utf8')).version
  if(actual!==expected)fail(`${label} 版本与 manifest 不一致`)
  else pass(`${label} ${actual} 与 manifest 一致`)
 }catch{fail(`${label} package.json 无效`)}
}

const envText=await readFile(configFile,'utf8')
const config={}
for(const line of envText.split(/\r?\n/)){
 const match=line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
 if(!match)continue
 let value=match[2]
 if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1)
 config[match[1]]=value
}
const sensitiveName=/(?:service[_-]?role|secret|private[_-]?key|admin[_-]?password|user[_-]?password|password|access[_-]?token|refresh[_-]?token)/i
for(const name of Object.keys(config))if(sensitiveName.test(name))fail(`配置包含敏感字段名 ${name}`)
const supabaseUrl=config.VITE_SUPABASE_URL
const publicKey=config.VITE_SUPABASE_PUBLISHABLE_KEY||config.VITE_SUPABASE_ANON_KEY
if(!supabaseUrl)fail('缺少 VITE_SUPABASE_URL')
else{
 try{
  const parsed=new URL(supabaseUrl)
  if(parsed.protocol!=='https:'||!parsed.hostname.endsWith('.supabase.co'))fail('VITE_SUPABASE_URL 不是 HTTPS Supabase 项目 URL')
  else pass('Supabase URL 为 HTTPS 项目地址')
 }catch{fail('VITE_SUPABASE_URL 格式无效')}
}
if(!publicKey)fail('缺少 publishable/anon 公钥')
else if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(publicKey))pass('Supabase key 类型为 sb_publishable 公钥')
else if(publicKey.split('.').length===3){
 try{
  const payloadPart=publicKey.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')
  const claims=JSON.parse(Buffer.from(payloadPart,'base64').toString('utf8'))
  if(claims.role==='anon')pass('Supabase key 类型为 JWT anon 公钥')
  else fail('Supabase JWT key 的 role 不是 anon')
 }catch{fail('Supabase JWT 公钥格式或 claims 无效')}
}else fail('Supabase key 不是可识别的 publishable/anon 公钥格式')
if(publicKey&&/(service_role|sb_secret_|secret)/i.test(publicKey))fail('Supabase key 看起来属于 service-role/secret 类型')
if(/(?:SUPABASE_SERVICE_ROLE_KEY|sb_secret_|service_role|ADMIN_PASSWORD|USER_PASSWORD)\s*[:=]/i.test(envText))fail('配置文本命中 service-role/secret/用户密码标记')
else pass('未发现 service-role、secret key 或用户密码字段')

const syntaxFiles=['connector.mjs','browser-bridge.mjs','platform-messenger.mjs','bridge-auth.mjs','runtime-log.mjs','connector-metadata.mjs','device-identity.cjs'].map(name=>path.join(app,'tools',name))
for(const file of syntaxFiles){
 const result=await new Promise(resolve=>{
  const child=spawn(runtime,['--check',file],{cwd:app,windowsHide:true,stdio:['ignore','pipe','pipe']})
  let stderr='';child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>stderr+=chunk)
  child.on('error',error=>resolve({ok:false,text:error.message}))
  child.on('close',code=>resolve({ok:code===0,text:stderr}))
 })
 if(result.ok)pass(`node --check ${path.relative(payload,file)}`)
 else fail(`node --check ${path.relative(payload,file)} 失败${result.text?'（详情已省略）':''}`)
}

let mockServer,bridgeProcess,port,tempLogDir,spawnFailed=false,childClosed=false
try{
 const localIdentity=await deviceIdentity.readDeviceIdentity()
 mockServer=createServer((req,res)=>{
  res.setHeader('content-type','application/json')
  if(req.url==='/auth/v1/user'){
   const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'')
   if(token==='invalid-token'){res.writeHead(401);res.end(JSON.stringify({message:'invalid token'}));return}
   res.end(JSON.stringify({id:`payload-verification-${token}`}));return
  }
  if(req.url?.startsWith('/rest/v1/profiles?')){
   const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'')
   const now=Date.now()
   const profiles={
    'active-token':{status:'active'},
    'bound-token':{status:'active',device_cpu_serial:localIdentity.cpuSerial,device_mac_addresses:localIdentity.macAddresses},
    'wrong-cpu-token':{status:'active',device_cpu_serial:localIdentity.cpuSerial+'X',device_mac_addresses:localIdentity.macAddresses},
    'wrong-mac-token':{status:'active',device_cpu_serial:localIdentity.cpuSerial,device_mac_addresses:['FFFFFFFFFFFE']},
    'disabled-token':{status:'disabled'},
    'future-token':{status:'active',access_starts_at:new Date(now+60_000).toISOString()},
    'expired-token':{status:'active',access_expires_at:new Date(now-60_000).toISOString()}
   }
   res.end(JSON.stringify([{id:`payload-verification-${token}`,...(profiles[token]||{status:'active'})}]));return
  }
  res.writeHead(404);res.end('{}')
 })
 await new Promise((resolve,reject)=>{mockServer.once('error',reject);mockServer.listen(0,'127.0.0.1',resolve)})
 const mockAddress=mockServer.address()
 const mockUrl=`http://127.0.0.1:${mockAddress.port}`
 const probe=createServer()
 await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve)})
 port=probe.address().port
 await new Promise(resolve=>probe.close(resolve))
 tempLogDir=await mkdtemp(path.join(os.tmpdir(),'nanwang-payload-verify-'))
 const childEnv={...process.env,NW_BRIDGE_PORT:String(port),NW_ALLOWED_ORIGINS:'https://wyf-cloud.github.io',NW_HELPER_FILE:helper,NW_LOG_DIR:tempLogDir,VITE_SUPABASE_URL:mockUrl,VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_payload_verification_only'}
 bridgeProcess=spawn(runtime,[connectorEntry],{cwd:app,env:childEnv,windowsHide:true,stdio:['ignore','pipe','pipe']})
 bridgeProcess.once('error',()=>{spawnFailed=true})
 bridgeProcess.once('close',()=>{childClosed=true})
 bridgeProcess.stdout.resume();bridgeProcess.stderr.resume()
 const base=`http://127.0.0.1:${port}`
 async function waitReady(){
  const deadline=Date.now()+15000
  while(Date.now()<deadline){
   if(spawnFailed||bridgeProcess.exitCode!==null)throw Error('bridge 子进程启动失败或提前退出')
   try{const response=await fetch(`${base}/health`,{signal:AbortSignal.timeout(500)});if(response.status===200)return}catch{}
   await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw Error('bridge 在 15 秒内未就绪')
 }
 await waitReady()
 const blocked=await fetch(`${base}/api/browser/status`,{headers:{origin:'https://unapproved.invalid'}})
 assert.equal(blocked.status,403)
 pass('拒绝非允许来源')
 const preflight=await fetch(`${base}/api/browser/status`,{method:'OPTIONS',headers:{origin:'https://wyf-cloud.github.io','access-control-request-method':'POST','access-control-request-headers':'authorization,content-type','access-control-request-private-network':'true'}})
 assert.equal(preflight.status,204)
 assert.equal(preflight.headers.get('access-control-allow-origin'),'https://wyf-cloud.github.io')
 assert.match(preflight.headers.get('access-control-allow-methods')||'',/POST/)
 assert.match(preflight.headers.get('access-control-allow-headers')||'',/authorization/i)
 assert.match(preflight.headers.get('access-control-allow-headers')||'',/content-type/i)
 assert.equal(preflight.headers.get('access-control-allow-private-network'),'true')
 pass('允许 Origin 的 CORS 预检与 Private Network 响应头正确')
 const missing=await fetch(`${base}/api/browser/status`,{headers:{origin:'https://wyf-cloud.github.io'}})
 assert.equal(missing.status,401)
 pass('受保护状态 API 缺少 token 时返回 401')
 const deviceMissing=await fetch(`${base}/api/device/identity`,{headers:{origin:'https://wyf-cloud.github.io'}})
 assert.equal(deviceMissing.status,401)
 const deviceBlocked=await fetch(`${base}/api/device/identity`,{headers:{origin:'https://unapproved.invalid',authorization:'Bearer active-token'}})
 assert.equal(deviceBlocked.status,403)
 pass('设备接口拒绝未登录请求及未允许的网页来源')
 const invalid=await fetch(`${base}/api/browser/status`,{headers:{origin:'https://wyf-cloud.github.io',authorization:'Bearer invalid-token'}})
 assert.equal(invalid.status,401)
 pass('Supabase 模拟返回无效 token 时桥接返回 401')
 const device=await fetch(`${base}/api/device/identity`,{headers:{origin:'https://wyf-cloud.github.io',authorization:'Bearer active-token'}})
 assert.equal(device.status,200)
 const identity=await device.json()
 assert.equal(typeof identity.cpuSerial,'string')
 assert.ok(Array.isArray(identity.macAddresses)&&identity.macAddresses.length>0)
 pass('已登录用户可读取本机 CPU ProcessorId 与物理网卡 MAC 地址')
 const bound=await fetch(`${base}/api/device/identity`,{headers:{origin:'https://wyf-cloud.github.io',authorization:'Bearer bound-token'}})
 assert.equal(bound.status,200)
 assert.deepEqual(await bound.json(),localIdentity)
 pass('打包服务允许绑定当前 CPU 与物理网卡的账号登录')
 const active=await fetch(`${base}/api/browser/status`,{headers:{origin:'https://wyf-cloud.github.io',authorization:'Bearer active-token'}})
 assert.equal(active.status,200)
 const status=await active.json()
 assert.equal(status.product,'nanwang-connector')
 assert.equal(status.connectorVersion,manifestData.version)
 assert.equal(status.managed,true)
 pass('active 账号状态通过且 status 返回 connector metadata')
 for(const [token,label] of [['disabled-token','disabled'],['future-token','future start'],['expired-token','expired'],['wrong-cpu-token','wrong CPU'],['wrong-mac-token','wrong MAC']]){
  const response=await fetch(`${base}/api/browser/status`,{headers:{origin:'https://wyf-cloud.github.io',authorization:`Bearer ${token}`}})
  assert.equal(response.status,403,`${label} account should be denied`)
  pass(`${label} 账号状态被拒绝`)
 }
}catch(error){fail(error?.message||'隔离启动或 API 验证失败')}
finally{
 if(bridgeProcess&&!spawnFailed&&!childClosed&&bridgeProcess.exitCode===null&&bridgeProcess.signalCode===null){try{bridgeProcess.kill('SIGTERM')}catch{}}
 if(bridgeProcess&&!childClosed&&!spawnFailed){await Promise.race([new Promise(resolve=>bridgeProcess.once('close',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);if(!childClosed){try{bridgeProcess.kill('SIGKILL')}catch{};await Promise.race([new Promise(resolve=>bridgeProcess.once('close',resolve)),new Promise(resolve=>setTimeout(resolve,1000))])}}
 if(mockServer)await new Promise(resolve=>mockServer.close(()=>resolve()))
 if(tempLogDir){
  try{
   const tempRoot=await realpath(os.tmpdir())
   const resolvedLog=await realpath(tempLogDir)
   if(path.dirname(resolvedLog)!==tempRoot||!path.basename(resolvedLog).startsWith('nanwang-payload-verify-'))throw Error('临时日志路径不在 os.tmpdir() 直系目录或前缀不匹配')
   await rm(resolvedLog,{recursive:true,force:true})
   pass('已安全清理隔离临时日志目录')
  }catch(error){fail(error?.message||'临时日志目录校验或清理失败')}
 }
}
if(failures.length){console.error(`验证未通过，通过 ${passed} 项，失败 ${failures.length} 项。`);process.exit(1)}
console.log(`验证完成，通过 ${passed} 项，失败 0 项。测试桥接使用隔离端口和本地模拟 Supabase，未启动浏览器。`)
