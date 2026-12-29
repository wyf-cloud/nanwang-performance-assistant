import {afterEach,describe,expect,it,vi} from 'vitest'
import {AI_EXTRACTION_TIMEOUT_MS,AI_MODEL_TIMEOUT_MS,listAIModels,recognizeDocuments} from '../src/ai'
import {sampleConfig} from '../src/model'
import type {ProjectDocument} from '../src/project'
const document:ProjectDocument={project:'测试项目',projectPath:'测试项目',contractFolder:'',directory:1,path:'测试项目/发票.pdf',name:'发票.pdf',size:3,file:new File(['pdf'],'发票.pdf',{type:'application/pdf'})}
afterEach(()=>vi.restoreAllMocks())
function deferredFetch(){
 const signals:AbortSignal[]=[],urls:string[]=[]
 const fetcher=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  urls.push(String(input))
  if(String(input).endsWith('/v1/tools/ocr'))return new Response(JSON.stringify({pages:[{text:'模拟发票内容',finish_reason:'stop'}]}))
  const signal=init?.signal as AbortSignal;signals.push(signal)
  return new Promise<Response>((_resolve,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true})})
 })
 return {signals,urls,fetcher}
}
describe('AI 请求等待上限',()=>{
 it('模型列表请求超时后显示时长，且不自动重复调用',async()=>{
  const controller=new AbortController(),timeout=vi.spyOn(AbortSignal,'timeout').mockReturnValue(controller.signal)
  const {fetcher}=deferredFetch(),result=listAIModels('fixture-key',fetcher).catch(error=>error)
  controller.abort(new DOMException('timeout','TimeoutError'))
  expect((await result).message).toContain('读取模型列表等待超过 30 秒')
  expect(timeout).toHaveBeenCalledWith(AI_MODEL_TIMEOUT_MS)
  expect(fetcher).toHaveBeenCalledTimes(1)
 })
 it('字段提取超时转为明确的该文件错误，保留其他流程可继续处理',async()=>{
  const controller=new AbortController(),timeout=vi.spyOn(AbortSignal,'timeout').mockReturnValue(controller.signal)
  const {fetcher,urls}=deferredFetch(),result=recognizeDocuments([document],{apiKey:'fixture-key',model:'fixture-model'},sampleConfig(),['SCB'],()=>{},fetcher)
  await vi.waitFor(()=>expect(urls.some(url=>url.endsWith('/chat/completions'))).toBe(true))
  controller.abort(new DOMException('timeout','TimeoutError'))
  expect((await result)[0]).toMatchObject({status:'error',reason:'字段提取等待超过 180 秒。\n下一步：请检查网络后重试。'})
  expect(timeout).toHaveBeenCalledWith(AI_EXTRACTION_TIMEOUT_MS)
  expect(urls.filter(url=>url.endsWith('/chat/completions'))).toHaveLength(1)
 })
 it('用户主动停止优先保留取消原因，不误报网络超时',async()=>{
  const controller=new AbortController(),{fetcher,urls}=deferredFetch()
  const result=recognizeDocuments([document],{apiKey:'fixture-key',model:'fixture-model'},sampleConfig(),['SCB'],()=>{},fetcher,controller.signal).catch(error=>error)
  await vi.waitFor(()=>expect(urls.some(url=>url.endsWith('/chat/completions'))).toBe(true))
  const reason=new DOMException('用户停止识别','AbortError');controller.abort(reason)
  expect(await result).toBe(reason)
 })
})
