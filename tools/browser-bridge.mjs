import {traceOperation} from './runtime-log.mjs'
import {connectorMetadata} from './connector-metadata.mjs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'
import {createReloadablePlatformMessenger} from './platform-messenger.mjs'
import {chromium} from 'playwright'
import {createBridgeAuthorizer,readLocalSupabaseConfig} from './bridge-auth.mjs'
import {requestDeviceKey} from './connector/device-key-client.mjs'
import {startCloudDeviceChannel} from './connector/cloud-device-channel.mjs'
import deviceIdentity from './device-identity.cjs'
const {readDeviceIdentity}=deviceIdentity

const host='127.0.0.1'
const port=Number(process.env.NW_BRIDGE_PORT||5174)
const loginUrl='https://www.bidding.csg.cn:9090/gmp/login.html'
const configuredOrigins=(process.env.NW_ALLOWED_ORIGINS||'').split(',').map(value=>value.trim()).filter(Boolean)
const allowedOrigins=new Set([
 'http://127.0.0.1:5173','http://localhost:5173',
 'http://127.0.0.1:4173','http://localhost:4173',
 'http://127.0.0.1:5174','http://localhost:5174',
 'https://wyf-cloud.github.io',
 ...configuredOrigins
])
const profileRoot=process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local')
const profileDir=path.join(profileRoot,'NanwangPerformanceAssistant','chrome-profile')
const desktopDir=process.env.NW_DESKTOP_DIR||path.join(os.homedir(),'Desktop')
const cloudConfig=readLocalSupabaseConfig()
const bridgeAuth=createBridgeAuthorizer({...cloudConfig,readDevicePublicKeyImpl:()=>requestDeviceKey('public-key')})
const cloudDeviceChannel=startCloudDeviceChannel({...cloudConfig,requestDeviceKey,log:message=>console.log(message)})
let context
let currentPage
let sequence=0
let pageIds=new WeakMap()

const platform=await createReloadablePlatformMessenger({
 getContext:()=>context,
 getCurrentPage:()=>currentPage,
 setCurrentPage:page=>{currentPage=page},
 pageById
})

function idFor(page){let id=pageIds.get(page);if(!id){id='page-'+(++sequence);pageIds.set(page,id)}return id}
function livePages(){return context?context.pages().filter(p=>!p.isClosed()):[]}
async function status(){
 await platform.refresh()
 const pages=livePages()
 if(currentPage?.isClosed())currentPage=pages.at(-1)
 const list=await Promise.all(pages.map(async page=>{const opener=await page.opener().catch(()=>null);return {id:idFor(page),url:page.url(),title:await page.title().catch(()=>''),current:page===currentPage,openerId:opener?idFor(opener):undefined}}))
 return {...connectorMetadata(),diagnosticVersion:2,helperReload:true,helperVersion:platform.helperVersion,opened:!!context&&pages.length>0,currentPageId:currentPage&&!currentPage.isClosed()?idFor(currentPage):'',pages:list,profileDir}
}
async function openBrowser(){
 if(context&&livePages().length){currentPage=livePages().at(-1)||currentPage;await currentPage?.bringToFront().catch(()=>{});return status()}
 await mkdir(profileDir,{recursive:true})
 const launchOptions={headless:false,viewport:null,args:['--start-maximized','--no-first-run','--no-default-browser-check','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']}
 try{context=await chromium.launchPersistentContext(profileDir,{...launchOptions,channel:'chrome'})}
 catch(chromeError){
  try{context=await chromium.launchPersistentContext(profileDir,{...launchOptions,channel:'msedge'})}
  catch(edgeError){throw Error(`启动专用 Chrome/Edge 浏览器失败。Chrome：${chromeError.message}；Edge：${edgeError.message}`)}
 }
 pageIds=new WeakMap()
 context.on('page',page=>{currentPage=page;idFor(page)})
 context.on('close',()=>{context=undefined;currentPage=undefined;pageIds=new WeakMap()})
 await context.addInitScript({content:platform.initScript})
 const pages=livePages()
 currentPage=pages[0]||await context.newPage()
 idFor(currentPage)
 if(currentPage.url()==='about:blank')await currentPage.goto(loginUrl,{waitUntil:'domcontentloaded',timeout:45000})
 await currentPage.bringToFront()
 return status()
}
async function closeBrowser(){if(context)await context.close().catch(()=>{});context=undefined;currentPage=undefined;pageIds=new WeakMap();return status()}
function pageById(id){return livePages().find(page=>idFor(page)===id)}
async function message(body){
 await platform.refresh()
 const page=body.pageId?pageById(body.pageId):currentPage
 return traceOperation(body,page?.url(),platform.helperVersion,()=>platform.message(body))
}

function sendJson(res,code,value,origin){
 const data=JSON.stringify(value)
 res.writeHead(code,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(data),'cache-control':'no-store',...(origin?{'access-control-allow-origin':origin,'vary':'Origin'}:{})})
 res.end(data)
}
async function readBody(req){
 const chunks=[];let size=0
 for await(const chunk of req){size+=chunk.length;if(size>96*1024*1024)throw Error('请求附件总量超过 96 MB，请分批处理');chunks.push(chunk)}
 return chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{}
}
async function saveLoginDiagnostic(body){
 if(!body||body.format!=='nanwang-login-diagnostic-v1'||!Array.isArray(body.events))throw Error('登录诊断日志格式无效')
 const data=JSON.stringify(body,null,2)+'\n'
 if(Buffer.byteLength(data,'utf8')>256*1024)throw Error('登录诊断日志超过 256 KB')
 await mkdir(desktopDir,{recursive:true})
 const stamp=new Date().toISOString().replace(/[.:]/g,'-')
 const base=`南网业绩助手登录诊断-${stamp}`
 for(let suffix=0;suffix<100;suffix++){
  const filename=`${base}${suffix?'_'+suffix:''}.json`
  try{await writeFile(path.join(desktopDir,filename),data,{encoding:'utf8',flag:'wx'});return filename}catch(error){if(error?.code!=='EEXIST')throw error}
 }
 throw Error('登录诊断日志文件名冲突')
}
const server=http.createServer(async(req,res)=>{
 const origin=req.headers.origin
 const localOrigin=origin&&allowedOrigins.has(origin)?origin:''
 if(origin&&!localOrigin){sendJson(res,403,{error:'本机控制服务仅接受助手网页发起的请求'});return}
 if(req.method==='OPTIONS'){
  if(!localOrigin){res.writeHead(403);res.end();return}
  const headers={'access-control-allow-origin':localOrigin,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type, authorization','access-control-max-age':'600','vary':'Origin'}
  if(req.headers['access-control-request-private-network']==='true')headers['access-control-allow-private-network']='true'
  res.writeHead(204,headers);res.end();return
 }
 const url=new URL(req.url||'/',`http://${host}:${port}`)
 if(req.method==='GET'&&url.pathname==='/health'){
  try{
   await platform.refresh()
   const pages=livePages()
   sendJson(res,200,{ok:true,...connectorMetadata(),diagnosticVersion:2,helperReload:true,helperVersion:platform.helperVersion,opened:!!context&&pages.length>0,pageCount:pages.length,cloudDeviceChannel:cloudDeviceChannel.getStatus()},localOrigin)
  }
  catch(error){sendJson(res,503,{ok:false,error:'本机浏览器服务尚未就绪'},localOrigin)}
  return
 }
 const route=url.pathname
 const isDeviceIdentity=req.method==='GET'&&route==='/api/device/identity'
 const isDeviceSign=req.method==='POST'&&route==='/api/device/sign'
 const isStatus=req.method==='GET'&&route==='/api/browser/status'
 const isPages=req.method==='GET'&&route==='/api/browser/pages'
 const isOpen=req.method==='POST'&&route==='/api/browser/open'
 const isClose=req.method==='POST'&&route==='/api/browser/close'
 const isMessage=req.method==='POST'&&route==='/api/platform/message'
 const isLoginDiagnostic=req.method==='POST'&&route==='/api/login-diagnostic'
 if(!isDeviceIdentity&&!isDeviceSign&&!isStatus&&!isPages&&!isOpen&&!isClose&&!isMessage&&!isLoginDiagnostic){sendJson(res,404,{error:'未知的本机助手接口'},localOrigin);return}
 if(req.method==='POST'&&!localOrigin){sendJson(res,403,{error:'请从本机助手网页执行操作'},localOrigin);return}
 try{
  if(isLoginDiagnostic){const filename=await saveLoginDiagnostic(await readBody(req));sendJson(res,200,{ok:true,filename},localOrigin);return}
  await bridgeAuth(req.headers.authorization)
  if(isDeviceIdentity){sendJson(res,200,await readDeviceIdentity(),localOrigin);return}
  if(isDeviceSign){const body=await readBody(req);const signature=await requestDeviceKey('sign',body.challenge);sendJson(res,200,{signature},localOrigin);return}
  if(isStatus){sendJson(res,200,await status(),localOrigin);return}
  if(isPages){sendJson(res,200,{pages:(await status()).pages},localOrigin);return}
  if(isOpen){sendJson(res,200,await openBrowser(),localOrigin);return}
  if(isClose){sendJson(res,200,await closeBrowser(),localOrigin);return}
  if(isMessage){sendJson(res,200,await message(await readBody(req)),localOrigin);return}
 }catch(error){sendJson(res,Number(error?.status)||500,{error:error?.message||String(error)},localOrigin)}
})
server.listen(port,host,()=>console.log(`南网本机浏览器服务已启动 http://${host}:${port}`))
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{cloudDeviceChannel.stop();await closeBrowser();server.close(()=>process.exit(0))})

