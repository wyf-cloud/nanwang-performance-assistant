import path from 'node:path'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {stat,readFile} from 'node:fs/promises'

const platformHosts=new Set(['www.bidding.csg.cn','bidding.csg.cn'])
const defaultEntry=fileURLToPath(new URL('../src/form.ts',import.meta.url))

export async function buildPageHelper(entryPoint=defaultEntry){
 const {build}=await import('esbuild')
 const bundle=await build({entryPoints:[path.resolve(entryPoint)],bundle:true,format:'iife',write:false,target:'chrome120'})
 return bundle.outputFiles[0].text
}

// Rebuild only when an input changes, including imported form adapters.
export function createPageHelperLoader(entryPoint=defaultEntry,{helperFile=process.env.NW_HELPER_FILE}={}){
 if(helperFile){
  const file=path.resolve(helperFile)
  return async()=>{
   const source=await readFile(file,'utf8')
   if(!source.trim())throw Error('连接器的表单程序文件为空，请重新安装连接器。')
   return source
  }
 }
 let cached,inputs=[]
 const fingerprint=async file=>{const s=await stat(file);return [s.mtimeMs,s.ctimeMs,s.size].join(':')}
 return async()=>{
  if(cached){
   const current=await Promise.all(inputs.map(async ([file])=>[file,await fingerprint(file)]))
   if(JSON.stringify(current)===JSON.stringify(inputs))return cached
  }
  const {build}=await import('esbuild')
  const result=await build({entryPoints:[path.resolve(entryPoint)],bundle:true,format:'iife',write:false,target:'chrome120',metafile:true})
  inputs=await Promise.all(Object.keys(result.metafile.inputs).map(async file=>[path.resolve(file),await fingerprint(path.resolve(file))]))
  cached=result.outputFiles[0].text
  return cached
 }
}

// Keep the existing browser and never replace an adapter during a command.
export async function createReloadablePlatformMessenger(options){
 const {loadHelper=createPageHelperLoader(),...binding}=options
 let source=await loadHelper(),messenger=createPlatformMessenger({...binding,helperSource:source}),active=0,pending
 function refresh(){
  if(pending)return pending
  if(active)return Promise.resolve(messenger)
  pending=Promise.resolve().then(loadHelper).then(next=>{
   if(next!==source){messenger=createPlatformMessenger({...binding,helperSource:next});source=next}
   return messenger
  }).finally(()=>{pending=undefined})
  return pending
 }
 return {
  get helperVersion(){return messenger.helperVersion},
  get initScript(){return messenger.initScript},
  refresh,
  async message(body){
   const target=await refresh();active++
   try{return await target.message(body)}finally{active--}
  }
 }
}

export function createPlatformMessenger({helperSource,getContext,getCurrentPage,setCurrentPage,pageById}){
 // Persistent profiles and platform-created windows can already have a document
 // before the init script is registered. Repair that document before dispatch.
 // The guard runs in the page so concurrent calls preserve the same busy lock.
 const helperVersion=createHash('sha256').update(helperSource).digest('hex')
 const initScript=`(() => {
  if(!['www.bidding.csg.cn','bidding.csg.cn'].includes(location.hostname)) return false;
  if(typeof window.__nwDraftHandle !== 'function' || window.__nwDraftVersion !== '${helperVersion}') { ${helperSource}\n window.__nwDraftVersion='${helperVersion}'; }
  return typeof window.__nwDraftHandle === 'function' && window.__nwDraftVersion === '${helperVersion}';
 })()`
 async function message(body){
  if(!getContext())throw Error('请先打开南网专用浏览器并登录平台')
  const page=body.pageId?pageById(body.pageId):getCurrentPage()
  if(!page||page.isClosed())throw Error('所选平台页面已关闭，请刷新页面列表后重新连接申报页')
  if(!platformHosts.has(new URL(page.url()).hostname))throw Error('请在专用浏览器中打开南网业绩申报页面')
  const command={scope:'nw-draft',op:body.op,data:body.data||{},id:body.id,code:body.code}
  const ready=await page.evaluate(initScript)
  if(!ready)throw Error('平台页面正在跳转，请等待页面加载完成后重新连接申报页')
  // Dispatch exactly once. A failed save/upload may already have taken effect.
  const result=await page.evaluate(async command=>{
   if(!['www.bidding.csg.cn','bidding.csg.cn'].includes(location.hostname))throw Error('平台页面已切换，请重新连接申报页')
   const run=window.__nwDraftHandle
   if(typeof run!=='function')throw Error('平台页面已更新，请等待加载完成后重新连接申报页')
   try{return {data:await run(command)}}catch(error){
    // Serialize the business error so the UI receives a concise message, while
    // keeping structural diagnostics separate from invoice and contact contents.
    return {failure:{message:error?.message||String(error),detail:error?.fieldDiagnostic,ui:error?.uiDiagnostic}}
   }
  },command)
  if(result.failure)throw Object.assign(Error(result.failure.message),{fieldDiagnostic:result.failure.detail,uiDiagnostic:result.failure.ui})
  setCurrentPage(page)
  return result
 }
 return {initScript,message,helperVersion}
}
