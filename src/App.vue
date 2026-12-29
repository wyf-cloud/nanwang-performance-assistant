<script setup lang="ts">
import {defaultTiming,recognitionTiming,requireRecognitionTiming,timingSummary,type RecognitionTiming} from './recognition-timing'
import {computed,ref,shallowRef,toRaw,onMounted,onBeforeUnmount,watch,nextTick} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {FolderPlus,FolderOpen,Library,Download,ShieldCheck,ClipboardCheck,FileSpreadsheet,Layers3,ArrowRight,Play,Pause,ChevronRight,HardDrive,RefreshCw,ExternalLink,CheckCircle2,Hourglass,UploadCloud,Files,FolderTree,History,TriangleAlert,ClipboardList} from 'lucide-vue-next'
import {version as appVersion} from '../package.json'
import {defaults,now,tabs,stamp,title,mask,type Config,type Result} from './model'
import {LocalDB,createLocalRuntime,accountDatabaseName,db as legacyDb,importLegacyLocalData,type Binding} from './runner'
import {bindPreparedJobs,hasManualProof,type Job,type EventRow} from './jobs'
import {log,report,totals} from './excel'
import {type Root} from './library'
import ProjectWorkspace from './ProjectWorkspace.vue'
import ProjectDirectoryGuide from './ProjectDirectoryGuide.vue'
import {getBrowserStatus,openDedicatedBrowser,needsBridgeUpgrade,isKnownLegacy,updateBridge,browserConnectionInfo,parseBrowserError,BrowserRequestError,sendPlatformMessage,type BrowserStatus} from './browser-client'
import {draftEntryStatus} from './draft-entry'
import DraftProgressPanel from './DraftProgress.vue'
import {createProgress,applyProgress,finishProgress,requestProgressPause,restoreProgress,draftFailure,DraftPauseError,type DraftProgress,type ProgressUpdate} from './draft-progress'
import {requireDirectoryPermission,pickDirectory,validDirectoryName,isCancelled,isMissing,fromWorkerError} from './directories'
import {useAuth} from './auth/auth'
import {guidedMessage,type Area} from './error-guide'
import AdminPanel from './AdminPanel.vue'
const nav=[{name:'资料工作台',icon:Library},{name:'数据预检',icon:ClipboardCheck},{name:'草稿录入',icon:UploadCloud},{name:'任务记录',icon:History}]
const auth=useAuth(),adminOpen=ref(false),appStarted=ref(false),appStarting=ref(false)
const authUser=auth.user,authProfile=auth.profile,authLoading=auth.loading,authIsActive=auth.isActive,authIsAdmin=auth.isAdmin
const accountId=auth.user.value!.id
const {db,connect,run,eventReport,scopeKey,selectLibrary,createLibrary,recentLibrary,lastLibrary,checkSettings,batchKey}=createLocalRuntime(new LocalDB(accountDatabaseName(accountId)))
const activeWorkers=new Map<Worker,(reason:Error)=>void>()
let disposed=false
const legacyImportAvailable=ref(false)
const library=ref(''),page=ref(0),root=shallowRef<Root>(),config=ref<Config>(defaults())
const invoiceMode=ref<'manual'|'platform'|'contract-only'>('manual'),platformType=ref('')
const typesByPath=ref<Record<string,string>>({})
const retryFields=[
 {key:'intervalSeconds',label:'重试间隔时间',unit:'秒'},
 {key:'retryCount',label:'重试次数',unit:'次'}
] as const
const savedTiming=ref<RecognitionTiming>({...defaultTiming})
const timingText=(value:RecognitionTiming)=>({intervalSeconds:String(value.intervalSeconds),retryCount:String(value.retryCount)})
const retryDraft=ref(timingText(defaultTiming))
const retryErrors=computed(()=>{
 const errors:Partial<Record<keyof RecognitionTiming,string>>={}
 if(invoiceMode.value!=='platform')return errors
 for(const {key,label} of retryFields){
  const text=retryDraft.value[key]
  if(!text){errors[key]=label+'必填，请输入整数。';continue}
  try{recognitionTiming({...defaultTiming,[key]:Number(text)})}
  catch(e){errors[key]=(e as Error).message}
 }
 return errors
})
const retryError=computed(()=>Object.values(retryErrors.value)[0])
function saveInvoicePreferences(){
 void db.keep('invoice-mode:'+library.value,{mode:invoiceMode.value,type:platformType.value,timing:{...savedTiming.value}}).catch(()=>warnNotice('本次选择已生效，下次打开资料库请重新选择发票录入方式和重试设置。'))
}
function editRetry(key:keyof RecognitionTiming,event:Event){
 const input=event.target as HTMLInputElement
 // Do not silently convert pasted decimals or scientific notation to another number.
 if(!/^[0-9]*$/.test(input.value)){
  input.value=retryDraft.value[key]
  ElMessage.warning('只接受整数，已保留原值。请勿输入小数、负号或其他字符。')
  return
 }
 retryDraft.value[key]=input.value
 if(out.value){clear();warnNotice('识别重试设置已变化，请重新开始整表预检。')}
 if(retryError.value)return
 savedTiming.value=recognitionTiming({intervalSeconds:Number(retryDraft.value.intervalSeconds),retryCount:Number(retryDraft.value.retryCount)})
 saveInvoicePreferences()
}
const platformTypes=computed(()=>[...new Set(out.value?.preparedJobs?.flatMap(j=>j.invoices.map(v=>v.fields['发票类型']))||[platformType.value])].join('、'))
function setTicketType(path:string,event:Event){
 const type=(event.target as HTMLSelectElement).value
 if(type===platformType.value)delete typesByPath.value[path]
 else typesByPath.value[path]=type
 ready.value=false
 unbindPage()
 warnNotice('单张发票类型已调整，请点击“重新预检”更新录入清单。')
}
const platformCount=computed(()=>out.value?.preparedJobs?.reduce((n,j)=>n+j.invoices.length,0))
function changeInvoiceMode(){
 typesByPath.value={}
 const hadResult=!!out.value
 clear()
 if(hadResult)warnNotice('发票录入方式或类型已变化，请重新开始整表预检。')
 retryDraft.value=timingText(savedTiming.value)
 saveInvoicePreferences()
}
const out=shallowRef<Result>(),busy=ref(''),error=ref(''),tip=ref(''),restoreWarning=ref(''),record=ref(''),filter=ref(''),level=ref(''),sheet=ref(''),limit=ref(100),section=ref(''),binding=shallowRef<Binding>(),jobs=shallowRef<Job[]>([]),events=ref<EventRow[]>([]),mode=ref('录入所有合同'),running=ref(false),paused=ref(false),current=ref(''),selected=ref(''),ready=ref(false),reviewNotes=ref<Record<string,string>>({}),activeJob=ref(''),marked=ref(''),history=ref<any[]>([])
const progress=shallowRef<DraftProgress>(),progressStorageWarning=ref(''),progressRunFilter=ref('')
let ownsProgress=false
const plain=<T,>(x:T):T=>JSON.parse(JSON.stringify(x))
const stats=computed(()=>out.value?totals(out.value):[0,0,0])
const tipKind=ref<'success'|'warning'>('success')
const browserState=shallowRef<BrowserStatus>({opened:false,currentPageId:'',pages:[]}),browserConnected=ref(false),browserChecking=ref(false),browserFailure=shallowRef<BrowserRequestError>(),selectedPageId=ref('')
const connectorInfo=computed(()=>browserConnectionInfo(browserConnected.value?browserState.value:null,browserFailure.value,browserChecking.value))
const outdatedBridge=computed(()=>needsBridgeUpgrade(browserState.value))
const legacyBridge=computed(()=>isKnownLegacy(browserState.value))
const canInspect=computed(()=>browserConnected.value&&(!outdatedBridge.value||legacyBridge.value))
const platformPages=computed(()=>browserState.value.pages.filter(p=>{try{return ['www.bidding.csg.cn','bidding.csg.cn'].includes(new URL(p.url).hostname)}catch{return false}}))
const entryStatus=computed(()=>draftEntryStatus({contractOnly:invoiceMode.value==='contract-only',upgradeRequired:outdatedBridge.value,browserReady:!!selectedPageId.value&&platformPages.value.some(p=>p.id===selectedPageId.value),root:!!root.value,passed:!!out.value?.pass,ready:ready.value,connected:!!binding.value,jobs:jobs.value,mode:mode.value,selected:selected.value,busy:busy.value,running:running.value}))
const blocked=computed(()=>!entryStatus.value.allowed)
const issues=computed(()=>out.value?.issues.filter(x=>(!level.value||x.level===level.value)&&(!sheet.value||x.sheet===sheet.value)&&(!filter.value||JSON.stringify(x).includes(filter.value.trim())))||[])
function notice(s:string){tip.value=s;tipKind.value='success';error.value='';ElMessage.success(s)}
function warnNotice(s:string){tip.value=s;tipKind.value='warning';error.value='';ElMessage.warning(s)}
async function confirm(s:string){await ElMessageBox.confirm(s,'请核对',{confirmButtonText:'确认',cancelButtonText:'取消',closeOnClickModal:false})}
function clear(){tipKind.value='success';out.value=undefined;current.value='';selected.value='';mode.value='录入所有合同';limit.value=100;binding.value=undefined;jobs.value=[];reviewNotes.value={};level.value=filter.value=sheet.value='';tip.value='';error.value='';ready.value=false;progress.value=undefined;progressRunFilter.value='';progressStorageWarning.value='';ownsProgress=false}
const actionAreas:Record<string,Area>={
 '连接当前申报页':'connection','刷新页面列表':'connection','打开南网浏览器':'connection','更新浏览器服务':'connection','检查发票明细首格':'connection',
 '迁移模板':'migration','正在预检':'preflight','记录复核':'preflight','导出检查报告':'preflight','导出预检日志':'preflight','准备录入':'draft','导出中':'report'
}
async function act(label:string,fn:()=>Promise<void>){
 if(disposed||busy.value)return
 const previousRun=progress.value?.runId
 busy.value=label;restoreWarning.value='';error.value='';tip.value=''
 try{await fn()}catch(e){
  if(disposed||isCancelled(e))return
  if(e instanceof BrowserRequestError&&e.kind!=='operation'&&e.kind!=='cancelled')setBrowserUnavailable(e)
  const area=actionAreas[label]||'library',p=progress.value
  const detail=area==='draft'&&p&&p.runId!==previousRun&&['attention','paused'].includes(p.status)?p.detail:''
  error.value=detail||guidedMessage(e,area)
  ElMessage.error(error.value)
 }finally{busy.value=''}
}
async function refresh(){
 if(disposed)return
 history.value=await db.read('audits:'+library.value)||[]
 const query=db.events.orderBy('n').reverse().filter(e=>e.library===library.value&&(!progressRunFilter.value||e.runId===progressRunFilter.value))
 events.value=await (progressRunFilter.value?query:query.limit(500)).toArray()
 if(!running.value&&!ownsProgress){try{progress.value=restoreProgress(await db.read('draft-progress:'+library.value))}catch{progressStorageWarning.value='最近一次进度读取失败，仍可查看任务流水。'}}
}
async function persistProgress(){
 if(disposed)return
 if(!progress.value||!ownsProgress)return
 try{await db.keep('draft-progress:'+library.value,plain(progress.value));progressStorageWarning.value=''}
 catch{progressStorageWarning.value='本地进度暂存失败，当前实时进度继续显示。刷新后请以平台结果和任务流水为准。'}
}
async function updateProgress(update:ProgressUpdate){
 if(!progress.value)return
 ownsProgress=true
 progress.value=applyProgress(progress.value,update)
 await persistProgress()
}
function pauseEntry(){paused.value=true;if(progress.value)progress.value=requestProgressPause(progress.value);void persistProgress()}
async function clearSavedProgress(){await db.settings.delete('draft-progress:'+library.value);progress.value=undefined;ownsProgress=false;progressRunFilter.value='';progressStorageWarning.value=''}
function showProgressRecords(){progressRunFilter.value=progress.value?.runId||'';goto(3);void act('刷新任务记录',refresh)}
function showEntryConnection(){document.querySelector('.connection-heading')?.scrollIntoView({behavior:'smooth',block:'center'})}

async function useRoot(h:Root,selection?:Awaited<ReturnType<typeof selectLibrary>>){
 const {id,settings}=selection||await selectLibrary(h)
 clear()
 progress.value=undefined;progressStorageWarning.value='';progressRunFilter.value='';ownsProgress=false
 root.value=h;library.value=id;record.value=h.name
 config.value=settings
 typesByPath.value={}
 const saved=await db.read('invoice-mode:'+id)
 try{savedTiming.value=recognitionTiming(saved?.timing)}catch{savedTiming.value={...defaultTiming}}
 retryDraft.value=timingText(savedTiming.value)
 const rules=settings.dictionaries
 invoiceMode.value=saved?.mode==='contract-only'||saved?.mode==='platform'?saved.mode:'manual'
 platformType.value=rules.invoiceTypes.includes(saved?.type)?saved.type:rules.invoiceTypes.find(t=>rules.invoiceCodePresence[t]==='不适用')||rules.invoiceTypes[0]||''
 page.value=0
 await refresh()
}
function unbindPage(){binding.value=undefined;jobs.value=[];selected.value=''}
let pollId=0
let browserPoll:number|undefined
let browserRequestController:AbortController|undefined
function setBrowserUnavailable(e:unknown){
 ++pollId;browserRequestController?.abort();browserRequestController=undefined
 browserFailure.value=parseBrowserError(e);browserConnected.value=false;browserChecking.value=false
 browserState.value={opened:false,currentPageId:'',pages:[]};selectedPageId.value=''
 if(browserPoll!==undefined){window.clearInterval(browserPoll);browserPoll=undefined}
 if(running.value)paused.value=true
 unbindPage()
}
function startBrowserPolling(){
 if(disposed||browserPoll!==undefined)return
 browserPoll=window.setInterval(()=>{if(!busy.value&&!browserRequestController)void refreshBrowser().catch(()=>{})},3000)
}
async function refreshBrowser(){
 if(disposed)return
 const id=++pollId,previous=browserState.value
 browserRequestController?.abort()
 const controller=new AbortController();browserRequestController=controller
 browserChecking.value=!browserConnected.value
 try{
  const next=await getBrowserStatus({signal:controller.signal})
  if(disposed||id!==pollId)return
  browserState.value=next;browserFailure.value=undefined;browserConnected.value=true
  startBrowserPolling()
  const pages=platformPages.value,ids=pages.map(p=>p.id)
  if(!running.value&&binding.value&&(previous.helperVersion!==next.helperVersion||previous.diagnosticVersion!==next.diagnosticVersion||previous.connectorVersion!==next.connectorVersion||previous.profileDir!==next.profileDir||!ids.includes(binding.value.pageId)))unbindPage()
  if(!ids.includes(selectedPageId.value)){
   const lists=pages.filter(p=>new URL(p.url).pathname.endsWith('/SupplierResourceSelfEvaluationEdit.html'))
   selectedPageId.value=lists.length===1?lists[0].id:ids.includes(next.currentPageId)?next.currentPageId:pages.find(p=>p.current)?.id||ids[0]||''
  }
 }catch(e){
  if(disposed||id!==pollId)return
  setBrowserUnavailable(e);throw e
 }finally{if(id===pollId){browserChecking.value=false;browserRequestController=undefined}}
}

function upgradeBrowser(){void act('更新浏览器服务',async()=>{
 const state=await getBrowserStatus()
 if(!isKnownLegacy(state)){await refreshBrowser();return}
 if(state.opened){
  try{await ElMessageBox.confirm(`更新会关闭南网专用浏览器的全部 ${state.pages.length} 个标签页，未保存的内容会丢失。请先核对并保存需要保留的内容。更新后需重新打开专用浏览器，可能需要重新登录。助手预检结果会保留。`,'确认更新浏览器服务',{confirmButtonText:'已核对，关闭并更新',cancelButtonText:'暂不更新',closeOnClickModal:false})}catch{return}
 }
 await navigator.locks.request('nanwang-draft',{ifAvailable:true},async lock=>{
  if(!lock)throw Error('另一个窗口正在录入，请等待录入结束后再更新')
  await updateBridge(state)
 })
 unbindPage();await refreshBrowser()
 notice('浏览器服务已更新。请打开南网浏览器，进入合同业绩列表并重新连接。')
})}
async function launchPlatformBrowser(){
 const id=++pollId
 browserRequestController?.abort();browserRequestController=undefined;browserChecking.value=true
 try{
  const next=await openDedicatedBrowser()
  if(disposed||id!==pollId)return
  browserState.value=next;browserFailure.value=undefined;browserConnected.value=true
  selectedPageId.value=platformPages.value.find(p=>p.current)?.id||platformPages.value[0]?.id||''
  startBrowserPolling()
  notice('南网专用浏览器已打开。请手动登录并进入合同业绩列表。')
 }catch(e){if(!disposed&&id===pollId)setBrowserUnavailable(e);throw e}
 finally{if(id===pollId)browserChecking.value=false}
}

async function startLocalApp(){
 if(appStarted.value||appStarting.value||!authIsActive.value)return
 appStarting.value=true
 try{
  appStarted.value=true
  if(authIsAdmin.value)legacyImportAvailable.value=(await db.settings.count())===0&&(await db.events.count())===0&&((await legacyDb.settings.count())>0||(await legacyDb.events.count())>0)
  if(disposed)return
  void refreshBrowser().catch(()=>{})
  await act('正在检查上次资料库',async()=>{
   const recent=await recentLibrary()
   record.value=recent.name
   if(recent.root)await useRoot(recent.root)
   if(recent.warning)restoreWarning.value=recent.warning
  })
 }catch(e:any){if(!disposed)error.value=guidedMessage(e,'library')}
 finally{appStarting.value=false}
}
function importOldLocalData(){void act('正在导入登录前本机记录',async()=>{
 if(!authIsAdmin.value)throw Error('需要管理员权限')
 const result=await importLegacyLocalData(db)
 legacyImportAvailable.value=false
 const recent=await recentLibrary()
 if(disposed)return
 record.value=recent.name
 if(recent.root)await useRoot(recent.root)
 notice(`已导入 ${result.settings} 项本机设置和 ${result.events} 条记录，原始数据已保留。`)
})}
function stopLocalApp(){
 ++pollId;browserRequestController?.abort();browserRequestController=undefined
 browserConnected.value=false;browserChecking.value=false;browserFailure.value=undefined
 if(browserPoll!==undefined){window.clearInterval(browserPoll);browserPoll=undefined}
 appStarted.value=false;browserState.value={opened:false,currentPageId:'',pages:[]};selectedPageId.value='';unbindPage()
}
onMounted(()=>{void startLocalApp()})
onBeforeUnmount(()=>{
 disposed=true
 paused.value=true
 stopLocalApp()
 for(const [worker,reject] of activeWorkers){worker.terminate();reject(new DraftPauseError())}
 activeWorkers.clear()
 root.value=undefined;config.value=defaults();library.value='';events.value=[];history.value=[];record.value='';adminOpen.value=false
 clear()
 db.close()
})
function worker(kind:string,result?:any,h=root.value,c=plain(config.value)){
 return new Promise<any>((resolve,reject)=>{
  if(disposed){reject(new DraftPauseError());return}
  const w=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'})
  activeWorkers.set(w,reject)
  const terminate=()=>{activeWorkers.delete(w);w.terminate()}
  w.onmessage=({data})=>{
   if(data.text){busy.value=data.text;return}
   terminate()
   if(disposed){reject(new DraftPauseError());return}
   if(data.error)reject(fromWorkerError(data.error));else resolve(data.msg)
  }
  w.onerror=e=>{terminate();reject(Error(e.message||'数据处理线程异常'))}
  w.onmessageerror=()=>{terminate();reject(Error('数据处理结果读取失败，请重试'))}
  try{w.postMessage({kind,c,root:h,result:result===undefined?undefined:plain(result)})}catch(e){terminate();reject(e)}
 })
}
async function chooseFolder(kind:'new'|'open'|'last'){
 try{
  if(kind==='last')return await lastLibrary()
  const h=await pickDirectory(kind)
  await requireDirectoryPermission(h)
  return h
 }catch(e){
  if(!isMissing(e))throw e
  if(kind==='last')record.value=''
  // A fresh click gives the native picker a new user activation. Never retry a cancellation or a write.
  await ElMessageBox.confirm(kind==='new'?'原位置已失效。请重新选择一个用于存放新资料库的文件夹。':'原位置已失效。请重新选择包含正式总表的资料库文件夹。','找不到目录',{confirmButtonText:'重新选择',cancelButtonText:'取消',closeOnClickModal:false})
  const h=await pickDirectory(kind==='last'?'open':kind,true)
  await requireDirectoryPermission(h)
  return h
 }
}
function showLibraryLocation(){void act('正在打开资料库位置',async()=>{if(!root.value)throw Error('请先打开资料库');if(typeof window.showDirectoryPicker!=='function')throw Error('当前浏览器不支持目录选择器');try{await window.showDirectoryPicker({id:'nw-location-view',mode:'read',startIn:root.value})}catch(e){if(!isCancelled(e))throw e}})}
function pick(kind:'new'|'open'|'last'){void act('打开本地目录',async()=>{
 const h=await chooseFolder(kind)
 if(kind==='new'){
  const {value}=await ElMessageBox.prompt(`将在${h.name?'“'+h.name+'”':'所选位置'}下创建独立目录，保留已有资料。`,'新建业绩资料库',{inputValue:'南网2027年度业绩资料库',inputValidator:v=>validDirectoryName(v||'')||'请使用有效目录名，避免首尾空格、末尾句点及保留名称',confirmButtonText:'创建',cancelButtonText:'取消'})
  busy.value='正在生成总表、项目样例和输出目录'
  const created=await createLibrary(h,value,(folder,c)=>worker('init',undefined,folder,c))
  await useRoot(created.root,created)
  notice('资料库已创建，填写总表并整理附件后即可预检')
 }else{await useRoot(h);notice('已打开 '+h.name+'，保存并关闭总表后即可预检')}
 })}
const actions=[['template','生成空白总表','另存一份五表模板',FileSpreadsheet],['example','生成填写样例','样例与正式资料隔离',Files],['cleanup-legacy','清理旧空目录','清理根目录空置的 01—04',FolderTree],['upgrade','迁移模板','转换旧表，另存副本',RefreshCw]] as const
function tool(kind:string){void act(kind==='upgrade'?'迁移模板':'正在生成文件',async()=>{if(!root.value)throw Error('请先打开资料库');if(['folders','template','example','upgrade'].includes(kind))await checkSettings(library.value,plain(config.value));if(kind==='folders')clear();const msg=await worker(kind,kind==='mark'?out.value:undefined);if(kind==='cleanup-legacy'){notice(`已清理 ${msg.removed.length} 个旧空目录，保留 ${msg.retained.length} 个有内容的目录`);if(msg.errors.length)error.value='部分目录清理失败，请检查占用或权限。'+msg.errors.join('、')}else notice(msg||'已生成，请在资料库中查看')})}
async function remember(o:Result){const h={id:o.id,time:o.time,file:root.value!.name,counts:totals(o),pass:o.pass};history.value=[h,...history.value].slice(0,100);await db.keep('audits:'+library.value,plain(history.value))}
function audit(){if(retryError.value){warnNotice(retryError.value);return}void act('正在预检',async()=>{if(!root.value)throw Error('请先打开资料库');await requireDirectoryPermission(root.value);clear();page.value=1;await checkSettings(library.value,plain(config.value));const o=await worker('audit',invoiceMode.value==='contract-only'?{contractOnly:true}:invoiceMode.value==='platform'?{platform:{invoiceType:platformType.value,typesByPath:typesByPath.value,timing:savedTiming.value}}:undefined) as Result;out.value=o;await remember(o);ready.value=o.pass;if(o.pass)notice('整表预检通过，已生成检查报告和 '+o.preparedJobs!.length+' 份合同的录入清单。');else warnNotice('整表预检未通过，请按检查明细修正后重新预检。');void auth.writeOperationLog('precheck',{passed:o.pass,errorCount:totals(o)[0],reviewCount:totals(o)[1],warningCount:totals(o)[2]},library.value)})}
function exportData(name:string,data:string|Uint8Array){const u=URL.createObjectURL(new Blob([data as BlobPart]));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),5000)}
function resolveReview(i:any){void act('记录复核',async()=>{const o=out.value!;const {value}=await ElMessageBox.prompt('仅限已核实的业务差异，请填写凭证依据和复核结论。','人工复核：'+i.sheet+' '+i.cell,{inputPattern:/^.{6,200}$/,inputErrorMessage:'请填写 6 到 200 个字',confirmButtonText:'记录复核',cancelButtonText:'取消'});const copy=plain(o);const item=copy.issues[o.issues.indexOf(i)];item.level='WARNING';item.fix='经办人复核：'+value;copy.id='CHECK-'+stamp();copy.time=now();copy.pass=copy.issues.every(x=>x.level==='WARNING');const {saveAudit,recheck}=await import('./library');if(copy.pass)await recheck(root.value!,plain(config.value),copy);await saveAudit(root.value!,copy);out.value=copy;await remember(copy);ready.value=copy.pass;notice('复核依据已写入新报告')})}
const detailPage=computed(()=>platformPages.value.find(p=>p.id===selectedPageId.value&&new URL(p.url).pathname.endsWith('/ResourceSupportingMaterialsPrfEdit.html')))
function checkDetailEditor(){void act('检查发票明细首格',async()=>{
 const page=detailPage.value
 if(!page||running.value)throw Error('请先选择南网业绩编辑页')
 const id=new URL(page.url).searchParams.get('reviewSupplierId')
 if(!id)throw Error('所选编辑页缺少申请标识')
 await refreshBrowser()
 if(detailPage.value?.id!==page.id||detailPage.value.url!==page.url)throw Error('编辑页已变化，请重新选择')
 try{
  const {data}=await sendPlatformMessage(page.id,'checkDetailEditor',{},{id})
  if(!Number.isSafeInteger(data?.attempts)||!Number.isSafeInteger(data?.waitMs))throw Error('未收到首格检查结果，请更新连接器')
  const action=data.attempts?'尝试激活 '+data.attempts+' 次':'原本已可编辑'
  notice('发票明细首格可编辑，'+action+'，耗时 '+data.waitMs+' 毫秒。未填写或保存。')
 }catch(e){
  if(e instanceof BrowserRequestError&&e.status===500){
   if(e.message.includes('当前页面与业务阶段不匹配'))throw Error('请先更新至支持明细检查的连接器（1.14.3 或更高版本）')
   if(e.message.includes('[日志 '))throw Error(e.message)
  }
  throw e
 }
})}
function link(){void act('连接当前申报页',async()=>{
 binding.value=undefined;jobs.value=[];selected.value=''
 const snapshot=out.value
 if(!snapshot?.pass||!snapshot.preparedJobs||!ready.value)throw Error('请先完成整表预检，生成录入清单')
 const requested=selectedPageId.value
 await refreshBrowser()
 if(!requested||requested!==selectedPageId.value||!canInspect.value)throw Error('所选申报页面已变化，请核对后重新连接')
 const b=await connect(requested)
 if(snapshot!==out.value||!ready.value||selectedPageId.value!==requested)throw Error('资料库或申报页面已切换，请重新连接')
 if(snapshot.platform)requireRecognitionTiming(b.s)
 const prepared=bindPreparedJobs(snapshot.preparedJobs,b.s.category)
 binding.value=b;jobs.value=prepared;selected.value=prepared[0]?.yj||''
 await refresh()
 if(outdatedBridge.value){warnNotice(`已只读连接${b.s.category||'申报页'}，待录入 ${prepared.length} 份合同。更新浏览器服务后才能录入。`);return}
 notice(`已连接申报页，待录入 ${prepared.length} 份合同。请确认当前页面对应本批次品类。`)
})}

function start(){if(blocked.value||!binding.value||!jobs.value.length)return;void act('准备录入',async()=>{const o=out.value!,b=binding.value!,key=scopeKey(b,config.value),verifyOnly=mode.value==='仅核对',batch=batchKey(o),todo:Job[]=[];for(const j of jobs.value){const done=await db.read('done:'+key+j.yj);if(mode.value==='录入选中的合同'?j.yj===selected.value:verifyOnly||mode.value==='录入所有合同'||done!==batch)todo.push(j)}if(!todo.length)throw Error('没有剩余任务，可选仅核对')
 await confirm(`${[config.value.supplier,config.value.batch].filter(Boolean).join(' · ')} · 共 ${todo.length} 份合同。${o.contractOnly?(verifyOnly?'只核对合同信息及合同附件。':'只填写合同信息、上传合同附件并保存，不录入发票。'):o.platform?'南网识别填充（'+platformTypes.value+'）。'+(verifyOnly?'仅核对本机已记录票号的发票。':timingSummary(o.platform.timing??defaultTiming)+'。确认时缺少规格型号则直接跳过，记入报告并继续下一张。'):''}请确认当前申报页对应本批次品类、申请主体与所选合同信息一致，并核对已有数据。${verifyOnly?'仅回读现有记录，缺失时停止，不会新增或保存。':(hasManualProof(todo)?'将上传 L 列证明，已存在的发票仅在核对一致且证明栏为空时补传。':'')+'将真实上传附件并保存草稿，遇到不一致立即停止，不做正式提交。'}`)
 paused.value=false;running.value=true;ownsProgress=false;progressStorageWarning.value='';progressRunFilter.value='';busy.value='重新核对文件指纹'
 progress.value=createProgress(todo,key,mode.value,crypto.randomUUID())
 const runStartedAt=new Date(progress.value.startedAt).toISOString()
 await nextTick();document.querySelector('.draft-progress-panel')?.scrollIntoView({behavior:'smooth',block:'start'})
 try{
  await run(root.value!,plain(config.value),o,b,todo,()=>disposed||paused.value||!auth.isActive.value||auth.user.value?.id!==accountId,e=>{events.value.unshift(e);current.value=e.contract+' / '+e.item+' · '+e.state;busy.value=current.value},library.value,verifyOnly,updateProgress,progress.value.runId)
  progress.value=finishProgress(progress.value);await persistProgress()
   const cloudSummary={libraryName:library.value,taskType:verifyOnly?'verification':'draft-entry',status:progress.value.status==='completed'?'completed' as const:'attention' as const,totalCount:todo.length,successCount:progress.value.jobs.filter(job=>job.status==='completed').length,failedCount:progress.value.jobs.filter(job=>job.status!=='completed').length,startedAt:runStartedAt,finishedAt:new Date().toISOString(),errorSummary:progress.value.status==='completed'?undefined:'任务结束前仍有项目需要核对。'}
   void auth.writeTaskSummary(cloudSummary)
   if(progress.value.status==='attention')warnNotice(progress.value.detail)
   else notice(verifyOnly?'本次核对完成，录入报告已导出':'本次队列处理完成，录入报告已导出');void auth.writeOperationLog('draft_run',{verifyOnly,runId:progress.value?.runId,jobCount:todo.length},library.value,progress.value?.runId)
 }catch(e:any){
  ready.value=false
  if(progress.value&&['running','pausing'].includes(progress.value.status)){progress.value=applyProgress(progress.value,{outcome:e instanceof DraftPauseError?'paused':'attention',detail:progress.value.reportError||draftFailure(e,progress.value.phase)});await persistProgress()}
   const summaryProgress=progress.value
   if(!disposed&&auth.user.value?.id===accountId)void auth.writeTaskSummary({libraryName:library.value,taskType:verifyOnly?'verification':'draft-entry',status:e instanceof DraftPauseError?'paused':'attention',totalCount:todo.length,successCount:summaryProgress?.jobs.filter(job=>job.status==='completed').length||0,failedCount:summaryProgress?.jobs.filter(job=>job.status!=='completed').length||todo.length,startedAt:runStartedAt,finishedAt:new Date().toISOString(),errorSummary:e instanceof DraftPauseError?'任务已暂停，稍后可继续。':'任务中断，部分项目需要人工核对。'})
   throw e
 }finally{running.value=false;await refresh()}

 })}
const steps=computed(()=>[invoiceMode.value==='contract-only'?'整理合同和合同附件':'整理合同与发票','整表预检','保存草稿'])
function goto(i:number){if(!running.value&&!busy.value){page.value=i;tip.value='';error.value='';window.scrollTo(0,0)}}
</script>
<template>
<div class="shell">
<aside><div class="brand"><span class="mark"><Layers3 :size="25"/></span><span>南网业绩助手<small>供应商申报工作台</small></span></div>
<nav><button v-for="(n,i) in nav" :class="{active:page===i}" @click="goto(i)"><component :is="n.icon"/><span>{{n.name}}</span><b v-if="i===1&&stats[0]">{{stats[0]}}</b></button></nav>
<div class="asfoot"><div><HardDrive/> 本机存储 <span>v{{appVersion}}</span></div>资料仅在本机处理，按需上传至申报平台。</div></aside>
<main><header><div class="crumb"><span>业绩申报</span><ChevronRight/>{{nav[page].name}}</div><div class="status"><i :class="{ok:root}"/>{{root?.name||'未打开资料库'}}</div><div class="user-menu"><span>{{authProfile?.display_name||authProfile?.email}}</span><button v-if="authIsAdmin" class="text" @click="adminOpen=true"><ShieldCheck/>管理后台</button><button class="text" @click="auth.signOut().catch(()=>{})">退出</button></div></header>
<div class="wrap"><div class="pagehead"><div><h1>{{nav[page].name}}</h1><p>{{['准备业绩总表与附件，核对无误后再录入平台。',invoiceMode==='contract-only'?'仅核对合同信息和合同附件，跳过发票工作表和所有发票附件。':invoiceMode==='platform'?'南网识别填充：核对合同及发票附件，不检查两张发票工作表。':'检查本批次总表中的单元格数据类型、重复记录、字典选项值及合同、发票、明细和附件关联，异常会暂停整批录入。','只保存草稿，盖章和正式提交由您完成。','查看本机最近的检查记录和草稿处理进度。'][page]}}</p></div><button v-if="page===1||page===0&&root" class="primary" @click="audit" :disabled="!root||!!busy||!!retryError" :title="retryError"><ShieldCheck/>{{out?'重新预检':'开始整表预检'}}</button></div>
<div v-if="outdatedBridge" class="banner warn" role="status"><TriangleAlert/><span><template v-if="legacyBridge"><strong>浏览器服务待更新。</strong>可以先连接查看申报页，更新后才能录入草稿。<button type="button" :disabled="!!busy||running" @click="upgradeBrowser">更新浏览器服务</button></template><template v-else>浏览器服务版本不匹配。请保存未完成内容，检查本机连接器版本并联系管理员更新，再刷新页面列表。</template></span></div>
<div v-if="error" class="banner err" role="alert"><TriangleAlert/><div><strong>{{error.split('\n下一步：')[0]}}</strong><div v-if="error.includes('\n下一步：')" class="next-action">下一步：{{error.split('\n下一步：').slice(1).join('；')}}</div></div></div>
<div v-else-if="busy||tip" class="banner" :class="{warn:tipKind==='warning'}"><component :is="busy?Hourglass:CheckCircle2"/>{{busy||tip}}</div>
<div v-else-if="restoreWarning&&page===0" class="banner restore-warning" role="status"><TriangleAlert/>{{restoreWarning}}</div>
<template v-if="page===0">
<section v-if="authIsAdmin&&legacyImportAvailable" class="block"><h2>检测到登录前的本机记录</h2><p>当前账号使用独立存储。你可以把这台电脑原有的目录记录、配置和任务历史导入当前管理员账号，原始记录会保留。</p><button :disabled="!!busy" @click="importOldLocalData">导入登录前本机记录</button></section>
<section class="welcome"><div><div class="mini"><FolderOpen/>{{root?'已连接本地目录':'本地资料库'}}</div><h2>{{root?root.name:'从一份标准总表开始'}}</h2><p>{{root?'保存并关闭总表，按表中填写的文件名整理附件后执行预检。':'一次创建 Excel 总表、项目文件夹样例及报告、日志、备份目录。'}}</p><div v-if="root" class="library-location"><span>当前资料库路径（已授权目录名称）</span><code>{{root.name}}</code><button class="text" @click="showLibraryLocation" :disabled="!!busy"><FolderOpen/>在系统中查看完整位置</button><small>浏览器只向网页提供已授权的目录名称</small></div><div class="row"><button class="primary" @click="pick('new')" :disabled="!!busy"><FolderPlus/>新建资料库</button><button @click="pick('open')" :disabled="!!busy"><FolderOpen/>打开已有资料库</button></div><button class="text" v-if="record&&!root" :disabled="!!busy" @click="pick('last')">重新打开 {{record}} <ArrowRight/></button></div>
<svg class="art" viewBox="0 0 300 190" fill="none" aria-hidden="true"><g stroke="#b8d8d8" stroke-width="1"><path v-for="i in 8" :d="`M0 ${i*25}l290 -140 M${i*45} 190l-245 -123`"/></g><g stroke="#207275" stroke-width="2" stroke-linejoin="round"><path fill="#83c6ba" d="M23 68l66-32 35 11 63-29 70 38-4 70-130 60-96-48z"/><path fill="#fff" d="M57 55l95-44 66 32-96 45z"/><path fill="#f9fffe" d="M57 55v70l65 33V88z"/><path fill="#dcefeb" d="M122 88v70l96-43V43z"/><path d="M134 94l68-32m-68 43 68-32m-68 43 48-22M70 72l36 18m-36-6 29 15"/><path fill="#1a7978" d="M52 97l72 33 143-68-4 65-142 62-72-36z"/><path stroke="#e3f8ee" d="M142 146l55-25m-55 35 32-14"/><circle cx="235" cy="115" r="27" fill="#fff"/><path stroke-width="5" stroke-linecap="round" d="M223 115l9 8 15-18"/></g></svg></section>
<section class="block invoice-input">
 <div class="row">
  <label for="invoice-input-mode">发票录入方式</label>
  <select id="invoice-input-mode" v-model="invoiceMode" :disabled="!root||!!busy||running" @change="changeInvoiceMode">
   <option value="manual">手动在总表输入发票信息</option>
   <option value="platform">利用南网平台发票信息识别功能录入发票信息</option>
   <option value="contract-only">只录入合同信息，不录入发票信息</option>
  </select>
  <template v-if="invoiceMode==='platform'">
   <label for="platform-type">默认发票类型</label>
   <select id="platform-type" v-model="platformType" :disabled="!root||!!busy||running" @change="changeInvoiceMode">
    <option v-for="type in config.dictionaries.invoiceTypes" :key="type" :value="type">{{type}}</option>
   </select>
  </template>
 </div>
 <div v-if="invoiceMode==='platform'" class="retry-options">
  <div class="retry-input" v-for="field in retryFields" :key="field.key">
   <label :for="'retry-'+field.key">{{field.label}}</label>
   <div class="retry-value">
    <input :id="'retry-'+field.key" type="text" inputmode="numeric" pattern="[0-9]+" required autocomplete="off"
     :value="retryDraft[field.key]" :disabled="!root||!!busy||running" :aria-invalid="!!retryErrors[field.key]"
     aria-describedby="retry-hint" @input="editRetry(field.key,$event)">
    <span>{{field.unit}}</span>
   </div>
  </div>
  <small id="retry-hint" aria-live="polite" :class="{red:!!retryError}">{{retryError||timingSummary(savedTiming)+'。填好即确认。'}}</small>
 </div>
 <p v-if="!root">打开资料库后可选择发票录入方式。</p>
 <p v-else-if="invoiceMode==='manual'">按总表录入发票和物资明细。需要上传销售方名称不一致证明材料时，请在“发票信息”L 列填写路径，不需要则留空。</p>
 <p v-else-if="invoiceMode==='contract-only'">只需填写“合同信息”并准备合同附件。整表预检不检查“发票信息”“发票物资明细”、发票原件或查验截图。合同保存成功后直接返回列表，继续录入下一份。</p>
 <p v-else>只需填写合同信息。每张发票单独建一个文件夹，放入发票原件和一份查验结果截图。整表预检跳过两张发票工作表，仍核对合同和附件。若有不同票种，预检后可逐张调整类型。识别结果请在正式提交前复核。</p>
 <p v-if="root&&invoiceMode==='manual'">录入时会为已核对且证明栏为空的发票补传 L 列材料，不覆盖已有附件。仅核对时不补传。含证明材料的录入需要 <a href="https://github.com/wyf-cloud/nanwang-performance-assistant/releases/tag/connector-v1.15.5" target="_blank" rel="noopener noreferrer">Windows 连接器 1.15.5 或更高版本</a>。</p>
 <p v-if="root&&invoiceMode==='platform'">此方式需要连接器 1.15.4 或更高版本。<a href="https://github.com/wyf-cloud/nanwang-performance-assistant/releases/tag/connector-v1.15.5" target="_blank" rel="noopener noreferrer">下载 Windows 连接器 1.15.5</a></p>
</section>
<ProjectDirectoryGuide :root-name="root?.name" :platform="invoiceMode==='platform'" :contract-only="invoiceMode==='contract-only'"/>
<h3>资料准备 <span>{{config.batch}}</span></h3><section class="tools"><button v-for="[k,n,s,icon] of actions" @click="tool(k)" :disabled="!root||!!busy" :title="root?s:'先创建或打开资料库'"><span class="tile"><component :is="icon"/></span><span>{{n}}<small>{{s}}</small></span><ChevronRight/></button></section>
<h3>申报流程</h3><section class="flow"><button v-for="(s,i) in steps" @click="goto([0,1,2][i])"><strong>{{i+1}}</strong>{{s}}<ArrowRight v-if="i!==steps.length-1"/></button></section>
</template>
<div v-if="root" v-show="page===0" :key="library"><ProjectWorkspace :root="root" :config="config" :library="library" :busy="busy" :run-worker="worker" :database="db" :account-id="accountId" @changed="clear"/></div>
<template v-if="page===1"><section v-if="!out" class="empty"><ClipboardList/><h2>{{root?'等待整表预检':'先打开业绩资料库'}}</h2><p><template v-if="invoiceMode==='contract-only'">只录入合同信息。请核对合同信息和销售合同附件路径，无需准备发票和查验截图。</template><template v-else-if="invoiceMode==='platform'">南网识别填充 · {{platformType}}。{{retryError?'请返回资料工作台：'+retryError:timingSummary(savedTiming)+'。'}}只检查合同与附件配对，不检查“发票信息”和“发票物资明细”工作表。</template><template v-else>检查工作簿中的单元格数据类型、重复记录、字典选项值及合同、发票、明细和附件关联。下拉规则本身不参与预检。</template><br>报告与日志分别保存在 02_录入结果 和 03_运行日志。</p><button @click="goto(0)">前往资料工作台<ArrowRight/></button></section>
<template v-else><section class="result"><h2 :class="out.pass?'good':'red'">{{out.pass?(ready||!out.platform?'本地预检通过':'请重新预检'):'整表已暂停'}}</h2><p>{{out.time}} · {{out.rows[0].length}} 份合同 · <template v-if="out.contractOnly">只录入合同信息 · {{out.attachments.length}} 个合同附件 · 已跳过发票工作表和发票附件</template><template v-else-if="out.platform">南网识别填充 · {{platformTypes}} · {{timingSummary(out.platform.timing??defaultTiming)}} · {{platformCount===undefined?'清单未生成':platformCount+' 张待识别发票'}} · 已跳过两张发票工作表</template><template v-else>{{out.rows[2].length}} 张发票 · {{out.rows[3].length}} 条明细 · 数据类型、重复记录、字典选项值及合同、发票、明细和附件关联</template></p><div class="row"><button v-for="(k,i) of ['ERROR','REVIEW','WARNING']" :class="{selected:level===k}" @click="level=level===k?'':k">{{['错误','待核实','警告'][i]}} {{stats[i]}}</button><button class="text" @click="act('导出预检日志',async()=>exportData(out!.id+'.log',log(out!)))"><Download/>日志</button><button class="text" @click="act('导出检查报告',async()=>exportData(out!.id+'.xlsx',await report(out!)))">检查报告</button><button class="text" @click="tool('mark')" :disabled="!!busy||!out.issues.length">生成标注副本</button></div></section>
<details v-if="out.platform&&out.preparedJobs" class="block ticket-list">
 <summary>查看待识别发票，逐张调整类型（{{platformCount}} 张）</summary>
 <p>默认使用工作台选择的类型。若本批包含多种发票，调整下方对应文件的类型后点击“重新预检”。单张设置仅在当前资料库本次打开期间保留。</p>
 <div v-for="job in out.preparedJobs" :key="job.yj">
  <strong>{{job.name}}</strong>
  <label v-for="v in job.invoices" :key="v.id">
   <span>{{v.id}} · {{v.files['发票附件'].join('；')}}</span>
   <select :disabled="!!busy||running" :value="typesByPath[v.files['发票附件'][0]]||platformType" @change="setTicketType(v.files['发票附件'][0],$event)">
    <option v-for="type in config.dictionaries.invoiceTypes" :key="type" :value="type">{{type}}</option>
   </select>
  </label>
 </div>
</details>
<h3>检查明细 <span>{{issues.length}} 项</span></h3><div class="row filter"><input v-model="filter" placeholder="搜索合同、票号、路径或单元格"><select v-model="sheet"><option value="">全部工作表</option><option v-for="s in [...new Set(out.issues.map(i=>i.sheet))]">{{s}}</option></select></div>
<section class="items"><article v-for="x of issues.slice(0,limit)"><div class="row"><span :class="['flag',x.level]">{{x.code}}</span><b>{{x.sheet}} {{x.cell}}　{{x.field}}</b><span>{{[x.context.yj,x.context.ht,x.context.fp,x.context.mx].filter(Boolean).join(' / ')}}</span></div><strong>{{x.why}}</strong>
<p v-if="x.context.name || x.context.number" class="issue-detail"><span v-if="x.context.name">合同：{{x.context.name}}</span> <span v-if="x.context.number">发票号码：{{x.context.number}}</span></p>
<p v-if="x.context.path" class="issue-detail">路径：{{x.context.path}}</p><p v-if="x.raw">原值：{{x.raw}}　{{x.actual}} → {{x.expected}}</p><p v-if="x.fix"><b>下一步：</b>{{x.fix}}</p><button class="text" v-if="['E3005','E3006','E3007','E4003','E4004','E7006'].includes(x.code)&&x.level==='REVIEW'" @click="resolveReview(x)" :disabled="!!busy">记录人工复核依据</button></article><p v-if="!issues.length" class="muted">当前筛选暂无问题</p><button v-if="issues.length>limit" @click="limit+=100">显示更多</button></section><button v-if="out.pass" @click="goto(2)" class="primary next">前往草稿录入<ArrowRight/></button></template></template>
<template v-if="page===2">
<section class="block draft-connection"><div class="connection-heading"><h2>连接南网申报页</h2><span class="connection-badge" :class="{connected:binding}">{{binding?(outdatedBridge?'已连接（只读）':'页面已连接'):'等待连接南网页面'}}</span></div>
<p>在普通助手网页中完成资料库、预检和录入准备。点击下方按钮启动独立的南网浏览器，手动登录并进入“合同业绩信息”列表，清除筛选后再连接。每批只录入一个品类，请先选好申报页。整表预检生成录入清单，连接申报页时只确认当前申请和目标页面。</p>
<div class="entry-progress" aria-label="录入准备进度"><span :class="{complete:out?.pass&&ready}"><CheckCircle2/>{{out?.pass&&ready?'本地预检已通过':'本地预检待完成'}}</span><ChevronRight/><span :class="{complete:binding}"><ExternalLink/>{{binding?'申报页已连接':'申报页待连接'}}</span><ChevronRight/><span :class="{complete:out?.pass&&ready}"><ClipboardList/>{{out?.pass&&ready?`待录入 ${out.preparedJobs?.length} 份合同`:'待生成录入清单'}}</span></div>
<div class="browser-control"><div class="browser-control-copy" role="status" aria-live="polite"><strong>{{connectorInfo.label}}</strong><span v-if="connectorInfo.version">{{connectorInfo.version}}</span><span v-if="browserConnected">{{browserState.opened?'南网专用浏览器已运行':'南网专用浏览器尚未打开'}}</span><small>{{connectorInfo.hint}}</small></div><div class="row"><button @click="act('正在打开南网浏览器',launchPlatformBrowser)" :disabled="!!busy||browserChecking||outdatedBridge||browserState.opened"><ExternalLink/>打开南网浏览器</button><button @click="act('刷新南网页面列表',refreshBrowser)" :disabled="!!busy||browserChecking"><RefreshCw/>刷新页面列表</button></div></div>
<div v-if="platformPages.length" class="row browser-page-select"><label for="platform-page">当前申报页面</label><select id="platform-page" v-model="selectedPageId" @change="unbindPage" :disabled="!!busy||running"><option v-for="p in platformPages" :key="p.id" :value="p.id">{{p.title||p.url}}</option></select></div>
<div v-else class="connection-explanation"><template v-if="browserConnected"><strong>尚未发现南网页面</strong><p>打开南网浏览器并完成登录，再在浏览器中进入合同业绩列表。连接正常时页面列表每 3 秒自动刷新，也可手动刷新。</p></template><template v-else><strong>请先连接本机连接器</strong><p>连接中断后会停止自动刷新。检查本机连接器运行状态及浏览器的本地网络访问权限，然后点击“刷新页面列表”重试。尚未安装时请联系管理员获取安装方式。</p></template></div>
<div class="row"><button @click="link" :disabled="!!busy||!canInspect||!selectedPageId||!out?.pass||!ready" :title="!selectedPageId?'先打开专用浏览器并进入南网申报页':!out?.pass||!ready?'先完成数据预检':'连接所选南网页面并确认当前申请'"><ExternalLink/>{{binding?'重新连接申报页':'连接申报页'}}</button><button @click="goto(1)" :disabled="!!busy||running">{{out?.pass?'查看检查报告':'前往数据预检'}}</button></div>
<div v-if="invoiceMode!=='contract-only'&&detailPage&&canInspect&&!running&&!outdatedBridge" class="row"><button @click="checkDetailEditor" :disabled="!!busy||browserChecking">检查明细首格</button><small>只尝试激活已打开的发票物资明细首格，不填写、不保存。</small></div>
<template v-if="binding"><h3>{{binding.s.category||'申报页'}}已连接{{outdatedBridge?'（只读）':''}}</h3><p>申请标识尾号 {{binding.s.id.slice(-6)}} · 待录入 {{jobs.length}} 份合同</p></template>
</section>
<section class="block draft-save"><h2>保存草稿</h2>
<p v-if="out?.contractOnly"><strong>只录入合同信息，不录入发票信息</strong> · 新合同只填写合同页面并上传合同附件，确认保存后返回供应商业绩评审编辑页。已有合同只核对合同信息和附件，不改动已有发票。</p>
<p v-else-if="out?.platform"><strong>南网识别填充 · {{platformTypes}}</strong> · {{timingSummary(out.platform.timing??defaultTiming)}}，填好即确认。确认时提示规格型号为空，直接跳过，不再重试。跳过的发票会列入录入报告。仅核对时按本机已识别的票号检查附件。</p><p>可选择录入选中的合同进行单份试录，或录入本批次所有合同。批量时每份依次新增、填写、保存并返回列表。执行中请保持助手网页和南网专用浏览器开启，不要手动操作申报表单。中断后请回到原申报列表，重新预检、连接，已有记录先回读再处理。「仅核对」只检查平台已有草稿，缺少记录时停止。</p>
<div v-if="entryStatus.reasons.length&&!running" class="entry-blockers" role="status" aria-live="polite"><strong>{{running?'正在执行任务':'开始前还需完成'}}</strong><ul><li v-for="reason in entryStatus.reasons" :key="reason">{{reason}}</li></ul></div>
<div v-else-if="!running" class="entry-ready" role="status"><CheckCircle2/>录入条件已满足，可以{{mode==='仅核对'?'核对现有草稿':'开始保存草稿'}}。</div>
<div class="row"><select v-model="mode" :disabled="running||!!busy" aria-label="录入模式"><option value="录入选中的合同">录入选中的合同</option><option value="录入所有合同">录入所有合同</option><option value="仅核对">仅核对</option></select><select v-if="mode==='录入选中的合同'" v-model="selected" :disabled="running||!!busy||!jobs.length" aria-label="选择试录合同"><option value="" disabled>{{binding?'当前批次没有可录入合同':'连接申报页后显示待录入合同'}}</option><option v-for="j in jobs" :key="j.yj" :value="j.yj">{{j.ht}} · {{j.fields['产品型号']}} · {{j.fields['合同签订日期']}} · {{j.fields['合同金额（万元）']}} 万元 · {{j.name}}</option></select></div>
<div class="row next"><button class="primary" :disabled="blocked" :title="entryStatus.reasons.join('；')" @click="start"><Play/>{{mode==='仅核对'?'开始核对':'开始录入'}}</button><button v-if="running" @click="pauseEntry" :disabled="paused"><Pause/>{{paused?'暂停中':'暂停'}}</button></div><DraftProgressPanel v-if="progress" :progress="progress" :live="running" :storage-warning="progressStorageWarning" @records="showProgressRecords" @reconnect="showEntryConnection"/><p v-else>{{current||'未开始'}}</p></section></template>
<template v-if="page===3"><div class="row"><button @click="act('刷新任务记录',refresh)"><RefreshCw/>刷新</button><button :disabled="!root||!events.length" @click="act('导出中',async()=>{await eventReport(root!,plain(events).reverse());notice('已导出最近操作流水')})">导出流水</button><button @click="act('清理中',async()=>{await confirm('清除本资料库的本机预检历史和草稿流水？保留资料库文件、续录与防重标记。');await db.events.filter(e=>e.library===library).delete();await db.settings.delete('audits:'+library);await clearSavedProgress();clear();await refresh()})" :disabled="!!busy">清空记录</button></div><h3>预检历史 <span>最近 100 次</span></h3><section class="items"><article v-for="h in history"><b :class="h.pass?'good':'red'">{{h.pass?'已通过':'未通过'}}</b>　{{h.file}}<p>{{h.time}} · 错误 {{h.counts[0]}} · 待核实 {{h.counts[1]}} · 警告 {{h.counts[2]}}</p><small>{{h.id}}</small></article><p v-if="!history.length" class="muted">还没有预检记录</p></section><h3>草稿流水</h3><div v-if="progressRunFilter" class="row"><p>正在显示所选录入任务的完整流水</p><button @click="progressRunFilter='';act('刷新任务记录',refresh)">查看最近全部流水</button></div><section class="items"><article v-for="e in events"><b>{{e.contract}} · {{e.item}}　{{e.state}}</b><p class="event-detail">{{e.time}} {{e.detail}}</p></article><p class="muted" v-if="!events.length">还没有保存草稿</p></section></template>
</div></main></div>
<AdminPanel v-if="adminOpen&&authIsAdmin" @close="adminOpen=false"/>
</template>


<style scoped>
.ticket-list summary{cursor:pointer;font-weight:600}
.ticket-list label{display:flex;align-items:center;flex-wrap:wrap;gap:12px;margin:8px 0 16px}
.ticket-list label span{flex:1 1 300px;overflow-wrap:anywhere}
.invoice-input label{font-weight:600}
.invoice-input select{max-width:100%;min-width:0}
.invoice-input p{margin:10px 0 0}
.retry-options{display:flex;align-items:center;gap:12px 24px;flex-wrap:wrap;margin:16px 0 12px}
.retry-input{display:flex;gap:10px;align-items:center}
.retry-value{position:relative}
.retry-value input{width:110px;padding-right:34px;font-variant-numeric:tabular-nums}
.retry-value input[aria-invalid=true]{border-color:#c94732}
.retry-value span{position:absolute;right:12px;top:50%;transform:translateY(-50%);color:#53727f;pointer-events:none}
.retry-options small{flex:1 1 230px;line-height:1.6;color:var(--muted)}
.retry-options small.red{color:#b32f21}
</style>
