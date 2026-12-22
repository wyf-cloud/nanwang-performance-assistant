import {describe,it,expect} from 'vitest'
import {PAGE_TRANSITION_POLL_MS,PAGE_TRANSITION_STABLE_SAMPLES,PAGE_TRANSITION_TIMEOUT_MS,waitForStablePage,readNavigationPage} from '../src/page-transition'
import type {Info} from '../src/jobs'
const ready=(patch:Partial<Info>={}):Info=>({page:'edit',id:'application',code:'category-code',category:'category',editable:true,ready:true,...patch})
function clock(){let time=0;return {now:()=>time,sleep:async(ms:number)=>{time+=ms}}}

describe('稳定的页面切换与加载等待',()=>{
 it('生产导航使用45秒、500毫秒轮询和3次稳定采样',()=>{
  expect(PAGE_TRANSITION_TIMEOUT_MS).toBe(45_000)
  expect(PAGE_TRANSITION_POLL_MS).toBe(500)
  expect(PAGE_TRANSITION_STABLE_SAMPLES).toBe(3)
 })
 it('忽略跳转和加载中的中间状态，等核心表单准备好并连续稳定后继续',async()=>{
  const c=clock(),samples=[undefined,{page:ready({ready:false}),tabId:2},{page:ready(),tabId:2},{page:ready(),tabId:2},{page:ready(),tabId:2}]
  const result=await waitForStablePage(async()=>samples.shift(),{page:'edit',id:'application'},{...c,timeoutMs:2000,intervalMs:100,stableSamples:3})
  expect(result.tabId).toBe(2);expect(c.now()).toBe(500)
 })
 it('页面短暂 ready 后再次进入加载时重新计数',async()=>{
  const c=clock(),samples=[ready(),ready({ready:false}),ready(),ready(),ready()]
  const result=await waitForStablePage(async()=>({page:samples.shift(),tabId:7}),{page:'edit',id:'application'},{...c,timeoutMs:1500,intervalMs:100,stableSamples:2})
  expect(result.tabId).toBe(7);expect(c.now()).toBe(400)
 })
 it('目标页已到达但核心表单仍未就绪时区分加载超时',async()=>{
  const c=clock();await expect(waitForStablePage(async()=>({page:ready({ready:false}),tabId:7}),{page:'edit',id:'application'},{...c,timeoutMs:1000,intervalMs:250})).rejects.toThrow(/页面已切换但加载未完成，已等待1秒/)
 })
 it('始终没有到达目标页时报告切换超时',async()=>{
  const c=clock();await expect(waitForStablePage(async()=>({page:ready({page:'list'}),tabId:7}),{page:'edit',id:'application'},{...c,timeoutMs:900,intervalMs:300})).rejects.toThrow(/页面切换超时，已等待1秒/)
 })
 it('导航中申请标识短暂为空时继续等待，恢复后再确认稳定',async()=>{
  const c=clock(),samples=[ready({id:''}),ready({id:'application'}),ready({id:'application'})]
  const result=await waitForStablePage(async()=>({page:samples.shift(),tabId:7}),{page:'edit',id:'application'},{...c,timeoutMs:500,intervalMs:100,stableSamples:2})
  expect(result.page.id).toBe('application');expect(c.now()).toBe(300)
 })
 it('申请身份变化停止，但申报品类变化继续等待稳定',async()=>{
  const c=clock()
  await expect(waitForStablePage(async()=>({page:ready({id:'other'}),tabId:7}),{page:'edit',id:'application'},{...c,timeoutMs:300,intervalMs:100})).rejects.toThrow(/申请已改变/)
  const samples=[ready({page:'list',category:'old'}),ready({page:'list',category:'new'}),ready({page:'list',category:'another'})]
  const result=await waitForStablePage(async()=>({page:samples.shift(),tabId:7}),{page:'list',id:'application'},{...c,timeoutMs:500,intervalMs:100,stableSamples:3})
  expect(result.page.category).toBe('another')
 })
 it('品类编码连续变化或为空时不阻断列表稳定采样',async()=>{
  const c=clock(),samples=['OLD','','NEW'].map(code=>({page:ready({page:'list',code}),tabId:7}))
  const result=await waitForStablePage(async()=>samples.shift(),{page:'list',id:'application'},{...c,timeoutMs:400,intervalMs:100,stableSamples:3})
  expect(result.page.code).toBe('NEW');expect(c.now()).toBe(300)
 })
 it('首次超时后重试重新建立采样状态并在页面就绪后继续',async()=>{
  const first=clock()
  await expect(waitForStablePage(async()=>({page:ready({ready:false}),tabId:7}),{page:'edit',id:'application'},{...first,timeoutMs:500,intervalMs:250})).rejects.toThrow(/加载未完成/)
  const second=clock(),samples=[ready(),ready(),ready()]
  const result=await waitForStablePage(async()=>({page:samples.shift(),tabId:7}),{page:'edit',id:'application'},{...second,timeoutMs:1000,intervalMs:100,stableSamples:3})
  expect(result.tabId).toBe(7);expect(second.now()).toBe(300)
 })
 it('即使当前仍是过渡页，申请身份改变也立即停止',async()=>{
  const c=clock();await expect(waitForStablePage(async()=>({page:ready({page:'list',id:'other'}),tabId:7}),{page:'edit',id:'application'},{...c,timeoutMs:500,intervalMs:100})).rejects.toThrow(/申请已改变/)
 })
 it('切换到新标签页后重置稳定计数',async()=>{
  const c=clock(),samples=[{page:ready(),tabId:2},{page:ready(),tabId:3},{page:ready(),tabId:3}]
  const result=await waitForStablePage(async()=>samples.shift(),{page:'edit',id:'application'},{...c,timeoutMs:1500,intervalMs:100,stableSamples:2})
  expect(result.tabId).toBe(3);expect(c.now()).toBe(300)
 })
})


describe('导航同时检查来源页与目标页',()=>{
 const tabs=[{id:'old'},{id:'new',openerId:'old'},{id:'unrelated'}]
 it('来源页仍可读取时仍查找已就绪的新编辑页',async()=>{
  const seen:string[]=[]
  const sample=await readNavigationPage(tabs,'old','old',{page:'edit',id:'application'},async id=>{
   seen.push(id);return ready({page:id==='old'?'list':'edit'})
  })
  expect(sample?.tabId).toBe('new');expect(seen).toEqual(['old','new'])
 })
 it('编码不同或缺失时仍按申请标识选择已就绪列表',async()=>{
  const sample=await readNavigationPage(tabs,'old','old',{page:'list',id:'application'},async id=>ready({page:'list',code:id==='old'?'OLD':'',ready:id==='new'}))
  expect(sample?.tabId).toBe('new')
 })
 it('旧编辑页未就绪时优先选择已就绪的新编辑页',async()=>{
  const sample=await readNavigationPage(tabs,'old','old',{page:'edit',id:'application'},async id=>ready({ready:id==='new'}))
  expect(sample?.tabId).toBe('new')
 })
 it('单个候选正在跳转时继续读取其他候选，忽略无关标签',async()=>{
  const seen:string[]=[]
  const sample=await readNavigationPage(tabs,'old','old',{page:'edit',id:'application'},async id=>{
   seen.push(id);if(id==='old')throw Error('navigation');return ready()
  })
  expect(sample?.tabId).toBe('new');expect(seen).toEqual(['old','new'])
 })
 it('来源页保留为加载中的回退结果，目标页申请改变时仍交给身份校验拦截',async()=>{
  const sample=await readNavigationPage(tabs,'old','old',{page:'edit',id:'application'},async id=>ready({page:id==='old'?'list':'edit',id:id==='old'?'application':'other'}))
  expect(sample?.page?.id).toBe('other')
 })
 it('缺失采样后重新累计连续稳定次数',async()=>{
  const c=clock(),samples=[{page:ready(),tabId:2},undefined,{page:ready(),tabId:2},{page:ready(),tabId:2}]
  await waitForStablePage(async()=>samples.shift(),{page:'edit',id:'application'},{...c,timeoutMs:1000,intervalMs:100,stableSamples:2})
  expect(c.now()).toBe(400)
 })
 it('超时信息包含缺失字段与活动遮罩，排查时区分具体条件',async()=>{
  const c=clock()
  await expect(waitForStablePage(async()=>({page:ready({ready:false,readiness:{documentReady:true,titleReady:true,actionCount:1,missingFields:['产品型号'],ambiguousFields:[],loadingMarkers:['.el-loading-mask'],loadingText:false}}),tabId:2}),{page:'edit',id:'application'},{...c,timeoutMs:500,intervalMs:100})).rejects.toThrow(/产品型号.*el-loading-mask/)
 })
})
