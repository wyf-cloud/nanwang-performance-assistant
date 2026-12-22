import {afterEach,describe,expect,it,vi} from 'vitest'
import {legacyHelper,hasCurrentBridgeCapabilities,needsBridgeUpgrade,updateBridge,getBrowserStatus,openDedicatedBrowser,sendPlatformMessage} from '../src/browser-client'

vi.mock('../src/supabase',()=>({
 requireSupabase:()=>({auth:{getSession:async()=>({data:{session:{access_token:'fixture-access-token'}},error:null})}})
}))

afterEach(()=>vi.unstubAllGlobals())

describe('本机浏览器通信',()=>{
 it('读取浏览器状态并打开专用浏览器',async()=>{
  const fetchMock=vi.fn()
   .mockResolvedValueOnce(new Response(JSON.stringify({opened:false,currentPageId:'',pages:[]})))
   .mockResolvedValueOnce(new Response(JSON.stringify({opened:true,currentPageId:'page-1',pages:[{id:'page-1',url:'https://www.bidding.csg.cn/',title:'南网',current:true}]})))
  vi.stubGlobal('fetch',fetchMock)
  expect((await getBrowserStatus()).opened).toBe(false)
  expect((await openDedicatedBrowser()).currentPageId).toBe('page-1')
  expect(fetchMock.mock.calls[1][1]).toMatchObject({method:'POST'})
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')).toBe('Bearer fixture-access-token')
 })
 it('将附件转换为带文件名和媒体类型的 Base64 消息',async()=>{
  const fetchMock=vi.fn()
   .mockResolvedValueOnce(new Response(JSON.stringify({opened:true,profileDir:'test-profile',diagnosticVersion:2,helperReload:true,helperVersion:'current'})))
   .mockResolvedValueOnce(new Response(JSON.stringify({data:true})))
  vi.stubGlobal('fetch',fetchMock)
  const file=new File([Uint8Array.from([0,1,2,253,254,255])],'proof.bin',{type:'application/octet-stream',lastModified:123})
  await sendPlatformMessage('page-1','contract',{files:{合同附件:[file]}},{id:'app-1',code:'CAT-1'})
  expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:5174/api/browser/status')
  expect(new Headers(fetchMock.mock.calls[1][1].headers).get('authorization')).toBe('Bearer fixture-access-token')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  const body=JSON.parse(fetchMock.mock.calls[1][1].body as string)
  expect(fetchMock.mock.calls[1][0]).toBe('http://127.0.0.1:5174/api/platform/message')
  expect(body).toMatchObject({pageId:'page-1',op:'contract',id:'app-1',code:'CAT-1'})
  expect(body.data.files['合同附件'][0]).toMatchObject({__nwFile:true,name:'proof.bin',type:'application/octet-stream',lastModified:123,base64:'AAEC/f7/'})
 })
 it('诊断版本相同但缺少热加载能力时仍判定为旧服务',()=>{
  const stale={opened:true,profileDir:'test-profile',diagnosticVersion:2,helperVersion:legacyHelper,helperReload:false,currentPageId:'p1',pages:[{id:'p1',url:'https://www.bidding.csg.cn/list',title:'列表',current:true}]}
  expect(hasCurrentBridgeCapabilities(stale)).toBe(false)
  expect(needsBridgeUpgrade(stale)).toBe(true)
 })
 it('请求附件超过单批传输上限时，在发送前停止',async()=>{
  const fetchMock=vi.fn()
  vi.stubGlobal('fetch',fetchMock)
  const file=new File([],'large.bin')
  Object.defineProperty(file,'size',{value:64*1024*1024+1})
  await expect(sendPlatformMessage('page-1','contract',{files:{合同附件:[file]}})).rejects.toThrow('64 MB')
  expect(fetchMock).not.toHaveBeenCalled()
 })
 it.each(['lookup','readContract','open','openInvoice','invoice','contract','verifyInvoice','save','confirmInvoice','findInvoice','back'])('%s 在旧浏览器服务上只检查状态，不发送业务命令',async op=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({opened:true,profileDir:'test-profile',diagnosticVersion:1})))
  vi.stubGlobal('fetch',fetchMock)
  await expect(sendPlatformMessage('page-1',op)).rejects.toThrow('浏览器服务仍是旧版')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:5174/api/browser/status')
 })
 it('只读查询直接发送单次消息',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({data:{page:'edit'}})))
  vi.stubGlobal('fetch',fetchMock)
  expect(await sendPlatformMessage('page-1','info')).toEqual({data:{page:'edit'}})
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:5174/api/platform/message')
 })
 it('本机浏览器服务不可用时给出启动提示',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('offline')))
  await expect(getBrowserStatus()).rejects.toThrow('启动南网业绩助手.bat')
 })
})

const old={opened:true,diagnosticVersion:1,helperVersion:legacyHelper,helperReload:false,profileDir:'fixture',currentPageId:'p1',pages:[{id:'p1',url:'https://www.bidding.csg.cn/list',title:'列表',current:true}]}
const capability=()=>new Response(null,{status:204,headers:{'X-NW-Upgrade':'1'}})
it('更新前检查本机更新支持；缺失时不关闭浏览器',async()=>{
 const mock=vi.fn().mockResolvedValueOnce(new Response('not supported'));vi.stubGlobal('fetch',mock)
 await expect(updateBridge(old)).rejects.toThrow('未启用在线更新');expect(mock).toHaveBeenCalledTimes(1)
})
it('确认后标签变化则中止更新，不关闭任何页面',async()=>{
 const mock=vi.fn().mockResolvedValueOnce(capability()).mockResolvedValueOnce(Response.json({...old,pages:[]}));vi.stubGlobal('fetch',mock)
 await expect(updateBridge(old)).rejects.toThrow('页面已变化');expect(mock).toHaveBeenCalledTimes(2)
})
it('确认后按顺序关闭旧浏览器、升级并验证新服务',async()=>{
 const idle={...old,opened:false,pages:[],currentPageId:''}
 const mock=vi.fn().mockResolvedValueOnce(capability()).mockResolvedValueOnce(Response.json(old)).mockResolvedValueOnce(Response.json(idle)).mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json({...idle,diagnosticVersion:2,helperReload:true,helperVersion:'current'}));vi.stubGlobal('fetch',mock)
 await updateBridge(old);expect(mock.mock.calls.map(([url,opts])=>[url.split('/').pop(),opts?.method||'GET'])).toEqual([['upgrade-idle-bridge','GET'],['status','GET'],['close','POST'],['upgrade-idle-bridge','POST'],['status','GET']])
})
