import type {Info} from './jobs'

export type PageReadinessExpectation={page:Info['page'],id:string}
export type PageReadinessResult={page:Info,tabId:number|string,token:string}
export type PageReadinessOptions={timeoutMs?:number,intervalMs?:number,stableSamples?:number,now?:()=>number,sleep?:(ms:number)=>Promise<void>}
export const PAGE_TRANSITION_TIMEOUT_MS=45_000
export const PAGE_TRANSITION_POLL_MS=500
export const PAGE_TRANSITION_STABLE_SAMPLES=3
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
type PageSample={page?:Info,tabId?:number|string}

/** Inspect every related tab so a readable source tab cannot hide the destination. */
export async function readNavigationPage(
 pages:{id:string,openerId?:string}[],old:string,bound:string,expected:PageReadinessExpectation,
 read:(id:string)=>Promise<Info|undefined>
):Promise<PageSample|undefined>{
 const samples:PageSample[]=[]
 for(const candidate of pages.filter(p=>p.id===old||p.id===bound||p.openerId===old)){
  const page=await read(candidate.id).catch(()=>undefined)
  if(page)samples.push({page,tabId:candidate.id})
 }
 const targets=samples.filter(s=>s.page!.page===expected.page)
 const matching=targets.filter(s=>s.page!.id===expected.id)
 return matching.find(s=>s.page!.editable&&s.page!.ready===true)||matching[0]||targets[0]||samples[0]
}
function readinessDetail(page:Info|undefined){
 const d=page?.readiness
 if(!d)return ''
 const reasons=[!d.documentReady?'文档仍在加载':'',!d.titleReady?'页面标题尚未出现':'',d.actionCount!==1?'可用保存或新增按钮数量 '+d.actionCount:'',
  d.missingFields.length?'缺少字段 '+d.missingFields.join('、'):'',d.ambiguousFields.length?'字段重复 '+d.ambiguousFields.join('、'):'',
  d.loadingMarkers.length?'活动加载标记 '+d.loadingMarkers.join('、'):'',d.loadingText?'页面显示加载提示':'']
 return reasons.some(Boolean)?'。'+reasons.filter(Boolean).join('，'):''
}

/** Poll the live tab until the expected page and its form remain ready across consecutive samples. */
export async function waitForStablePage(
 read:()=>Promise<{page?:Info,tabId?:number|string}|undefined>,
 expected:PageReadinessExpectation,
 options:PageReadinessOptions={}
):Promise<PageReadinessResult>{
 const timeout=options.timeoutMs??PAGE_TRANSITION_TIMEOUT_MS,interval=options.intervalMs??PAGE_TRANSITION_POLL_MS,required=options.stableSamples??PAGE_TRANSITION_STABLE_SAMPLES
 const now=options.now??Date.now,delay=options.sleep??sleep,start=now();let matched=false,stable=0,lastToken='';let lastPage:Info|undefined;let first=true
 while(now()-start<timeout){
  // Inspect immediately. The poll interval is only used between unsuccessful
  // readiness samples, so a page that is already ready can proceed at once.
  if(!first)await delay(interval);first=false
  const sample=await read(),page=sample?.page
  if(!page||sample?.tabId==null){stable=0;lastToken='';continue}
  // A blank id is a short-lived navigation state. A non-empty different id is a real switch.
  if(page.id&&page.id!==expected.id)throw Error('页面申请已改变，请重新连接当前申报页')
  if(page.page!==expected.page){stable=0;lastToken='';continue}
  matched=true;lastPage=page
  if(!page.editable||page.ready!==true){stable=0;lastToken='';continue}
   const token=JSON.stringify([sample.tabId,page.page,page.id,page.ready,page.readiness])
  stable=token===lastToken?stable+1:1;lastToken=token
  if(stable>=required)return {page,tabId:sample.tabId,token}
 }
 if(matched)throw Error(`页面已切换但加载未完成，已等待${Math.ceil(timeout/1000)}秒${readinessDetail(lastPage)}。请检查页面加载状态后重试`)
 throw Error(`页面切换超时，已等待${Math.ceil(timeout/1000)}秒。请回到相同合同列表核实`)
}
