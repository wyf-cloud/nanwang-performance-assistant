import {afterEach,describe,expect,it,vi} from 'vitest'
import {legacyHelper,hasCurrentBridgeCapabilities,needsBridgeUpgrade,updateBridge,getBrowserStatus,signDeviceChallenge,saveLoginDiagnosticToConnector,openDedicatedBrowser,sendPlatformMessage,parseBrowserError,browserConnectionInfo,BrowserRequestError} from '../src/browser-client'

const {getSession}=vi.hoisted(()=>({getSession:vi.fn()}))
getSession.mockResolvedValue({data:{session:{access_token:'fixture-access-token'}},error:null})
vi.mock('../src/supabase',()=>({requireSupabase:()=>({auth:{getSession}})}))

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();getSession.mockResolvedValue({data:{session:{access_token:'fixture-access-token'}},error:null})})

describe('本机浏览器通信',()=>{
 it('慢加载明细和附件等待不会在两分钟时中断或重复发出 invoice',async()=>{
  vi.useFakeTimers()
  const transport=vi.fn().mockResolvedValueOnce(Response.json({opened:true,currentPageId:'p',pages:[]}))
   .mockImplementationOnce((_url,init)=>new Promise((resolve,reject)=>{
    init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
    setTimeout(()=>resolve(Response.json({data:true})),370_000)
   }))
  vi.stubGlobal('fetch',transport)
  const pending=expect(sendPlatformMessage('p','invoice',{files:{发票附件:['test']}})).resolves.toEqual({data:true})
  await vi.advanceTimersByTimeAsync(370_000)
  await pending
  expect(transport).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
 })
 it('识别间隔大于两分钟时，等待连接器返回而不提前中断',async()=>{
  vi.useFakeTimers()
  const transport=vi.fn().mockResolvedValueOnce(Response.json({opened:true,currentPageId:'p',pages:[]}))
   .mockImplementationOnce((_url,init)=>new Promise((resolve,reject)=>{
    init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
    setTimeout(()=>resolve(Response.json({data:{status:'timeout'}})),181000)
   }))
  vi.stubGlobal('fetch',transport)
  const pending=expect(sendPlatformMessage('p','recognizeInvoice',{timing:{intervalSeconds:180,retryCount:1}})).resolves.toEqual({data:{status:'timeout'}})
  await vi.advanceTimersByTimeAsync(181000)
  await pending
  expect(transport).toHaveBeenCalledTimes(2)
 })
 it('读取浏览器状态并打开专用浏览器',async()=>{
  const fetchMock=vi.fn()
   .mockResolvedValueOnce(new Response(JSON.stringify({opened:false,currentPageId:'',pages:[]})))
   .mockResolvedValueOnce(new Response(JSON.stringify({opened:true,currentPageId:'page-1',pages:[{id:'page-1',url:'https://www.bidding.csg.cn/',title:'南网',current:true}]})))
  vi.stubGlobal('fetch',fetchMock)
  expect((await getBrowserStatus()).opened).toBe(false)
  expect((await openDedicatedBrowser()).currentPageId).toBe('page-1')
  expect(fetchMock.mock.calls[1][1]).toMatchObject({method:'POST'})
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')).toBe('Bearer fixture-access-token')
  expect(fetchMock.mock.calls[0][1]).toMatchObject({targetAddressSpace:'loopback'})
 })
 it('将附件转换为带文件名和媒体类型的 Base64 消息',async()=>{
  const fetchMock=vi.fn()
   .mockResolvedValueOnce(new Response(JSON.stringify({opened:true,currentPageId:'',pages:[],profileDir:'test-profile',diagnosticVersion:2,helperReload:true,helperVersion:'current'})))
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
  const fetchMock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({opened:true,currentPageId:'',pages:[],profileDir:'test-profile',diagnosticVersion:1})))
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
 it('本机连接失败时提示运行状态及本地网络权限，不认定服务未启动',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('offline')))
  await expect(getBrowserStatus()).rejects.toMatchObject({kind:'network',message:expect.stringContaining('本地网络')})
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


describe('连接器错误分类',()=>{
 it.each([
  [401,{error:'JWT expired'},'session','重新登录'],
  [403,{error:'此账号当前未启用，无法操作南网浏览器。'},'account-disabled','联系管理员'],
  [403,{error:'账号使用期限已到期'},'account-expired','延长有效期'],
  [403,{error:'此账号使用期限已到，请联系管理员续期。'},'account-expired','延长有效期'],
  [403,{error:'此账号尚未到开始使用时间。'},'account-not-started','开始使用时间'],
  [403,{code:'access_not_started'},'account-not-started','开始使用时间'],
  [403,{error:'origin forbidden'},'forbidden','平台网址'],
  [404,{error:'not found'},'incompatible','版本'],
  [426,{code:'upgrade_required'},'incompatible','版本'],
  [503,{error:'暂时无法验证平台登录状态，请检查网络后重试。'},'service','网络'],
  [500,{error:'Internal Server Error'},'service','本机连接器处理失败'],
  [500,{error:'名称 单元格未进入编辑状态，平台未返回可编辑控件 [日志 test]'},'operation','日志 test'],
  [422,{error:'名称 单元格未进入编辑状态，已等待20秒'},'operation','已等待20秒'],
  [400,{error:'请先进入合同业绩列表'},'operation','合同业绩列表'],
  [400,{error:'Internal exception at secret-path'},'operation','连接器操作失败']
 ] as const)('状态码 %s 分类为 %s', (status,payload,kind,message)=>{
  expect(parseBrowserError(payload,status)).toMatchObject({kind,message:expect.stringContaining(message),status})
 })
 it('已有分类错误保留原对象',()=>{
  const failure=new BrowserRequestError('timeout','本机连接器响应超时。')
  expect(parseBrowserError(failure)).toBe(failure)
 })
 it('中文业务错误保留说明，英文异常不会直接显示',()=>{
  expect(parseBrowserError(Error('保存草稿失败，请检查表单')).message).toContain('检查表单')
  expect(parseBrowserError(Error('Unexpected failure')).message).toBe('连接器操作失败，请刷新页面列表后重试。')
 })
})

describe('连接器元数据兼容',()=>{
 const current={opened:false,currentPageId:'',pages:[],profileDir:'fixture',diagnosticVersion:2,helperReload:true,helperVersion:'fixture-helper'}
 it('完全没有元数据的原有服务仍可连接',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(current)))
  expect(await getBrowserStatus()).toEqual(current)
  expect(needsBridgeUpgrade(current)).toBe(false)
  expect(browserConnectionInfo(current).version).toContain('连接器版本 未提供')
 })
 it('手动运行的新版接口允许空连接器版本',async()=>{
  const status={...current,product:'nanwang-connector',connectorVersion:null,managed:false}
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(status)))
  expect(await getBrowserStatus()).toEqual(status)
  expect(hasCurrentBridgeCapabilities(status)).toBe(true)
  expect(needsBridgeUpgrade(status)).toBe(false)
  expect(browserConnectionInfo(status)).toMatchObject({label:'连接器已连接',version:expect.stringContaining('手动运行')})
 })
 it('托管版本按实际返回显示，版本号不替代录入能力检查',()=>{
  const status={...current,product:'nanwang-connector',connectorVersion:'1.2.3',managed:true,helperReload:false}
  expect(browserConnectionInfo(status)).toMatchObject({label:'连接器需要更新',version:'连接器版本 1.2.3 · 接口版本 2 · 托管运行'})
  expect(needsBridgeUpgrade(status)).toBe(true)
 })
 it('其他本机服务身份不能当作连接器使用',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({...current,product:'another-service'})))
  await expect(getBrowserStatus()).rejects.toMatchObject({kind:'incompatible'})
 })
 it('断线时提示排查运行状态和浏览器权限',()=>{
  const failure=parseBrowserError(new TypeError('Failed to fetch'))
  expect(browserConnectionInfo(null,failure)).toMatchObject({label:'连接器未连接',version:'',hint:expect.stringContaining('本地网络')})
  expect(browserConnectionInfo(null,failure).hint).not.toContain('.bat')
 })
 it('检查中和未检查状态分别显示',()=>{
  expect(browserConnectionInfo(null).label).toBe('连接器尚未检查')
  expect(browserConnectionInfo(null,undefined,true).label).toBe('正在检查连接器')
 })
})

describe('连接器请求异常与中止',()=>{
 it.each([401,403,404,500])('非 JSON 的 %s 响应仍保留状态码含义',async status=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('<html>error</html>',{status})))
  const kinds:Record<number,string>={401:'session',403:'forbidden',404:'incompatible',500:'service'}
  await expect(getBrowserStatus()).rejects.toMatchObject({kind:kinds[status],status})
 })
 it.each([null,{},[],{opened:true,currentPageId:'p',pages:[{id:'p'}]}])('异常状态结构不会进入页面状态',async payload=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(payload)))
  await expect(getBrowserStatus()).rejects.toMatchObject({kind:'invalid-response'})
 })
 it('未登录时不向本机发送请求',async()=>{
  getSession.mockResolvedValueOnce({data:{session:null},error:null})
  const mock=vi.fn();vi.stubGlobal('fetch',mock)
  await expect(getBrowserStatus()).rejects.toMatchObject({kind:'session'})
  expect(mock).not.toHaveBeenCalled()
 })
 it('登录凭证查询错误显示中文',async()=>{
  getSession.mockResolvedValueOnce({data:{session:null},error:{message:'Invalid JWT'}})
  const mock=vi.fn();vi.stubGlobal('fetch',mock)
  await expect(getBrowserStatus()).rejects.toMatchObject({kind:'session',message:expect.stringContaining('重新登录')})
  expect(mock).not.toHaveBeenCalled()
 })
 it('请求超时会中止底层 fetch',async()=>{
  vi.useFakeTimers()
  let signal:AbortSignal|undefined
  vi.stubGlobal('fetch',vi.fn((_url,init)=>new Promise((_resolve,reject)=>{
   signal=init.signal
   signal!.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  })))
  const pending=expect(getBrowserStatus()).rejects.toMatchObject({kind:'timeout'})
  await vi.advanceTimersByTimeAsync(25000)
  await pending
  expect(signal?.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
 })
 it('取消请求会转发给底层 fetch 并清理定时器',async()=>{
  vi.useFakeTimers()
  let signal:AbortSignal|undefined
  vi.stubGlobal('fetch',vi.fn((_url,init)=>new Promise((_resolve,reject)=>{
   signal=init.signal
   signal!.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  })))
  const controller=new AbortController()
  const pending=expect(getBrowserStatus({signal:controller.signal})).rejects.toMatchObject({kind:'cancelled'})
  await vi.advanceTimersByTimeAsync(0)
  controller.abort();await pending
  expect(signal?.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
 })
 it('读取响应正文也受到超时保护',async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('fetch',vi.fn(async(_url,init)=>({ok:true,status:200,json:()=>new Promise((_resolve,reject)=>{
   init.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  })})))
  const pending=expect(getBrowserStatus()).rejects.toMatchObject({kind:'timeout'})
  await vi.advanceTimersByTimeAsync(25000);await pending
  expect(vi.getTimerCount()).toBe(0)
 })
 it('成功请求会清理定时器',async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({opened:false,currentPageId:'',pages:[]})))
  await getBrowserStatus()
  expect(vi.getTimerCount()).toBe(0)
 })
})


describe('登录诊断日志接口',()=>{
 it('把每次登录诊断交给本机连接器写入桌面',async()=>{
  const transport=vi.fn().mockResolvedValue(Response.json({ok:true,filename:'南网业绩助手登录诊断-test.json'}))
  vi.stubGlobal('fetch',transport)
  const diagnostic={format:'nanwang-login-diagnostic-v1',startedAt:'2026-12-25T00:00:00.000Z',events:[],finishedAt:'2026-12-25T00:00:01.000Z'}
  await expect(saveLoginDiagnosticToConnector(diagnostic)).resolves.toMatchObject({ok:true})
  expect(transport.mock.calls[0][0]).toBe('http://127.0.0.1:5174/api/login-diagnostic')
  expect(transport.mock.calls[0][1]).toMatchObject({method:'POST',targetAddressSpace:'loopback'})
  expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual(diagnostic)
 })
})

describe('设备密钥签名接口',()=>{
 it('向本机连接器提交一次性挑战并带上指定平台会话',async()=>{
  const before=getSession.mock.calls.length
  const signature='A'.repeat(86),transport=vi.fn().mockResolvedValue(Response.json({signature}))
  vi.stubGlobal('fetch',transport)
  await expect(signDeviceChallenge('C'.repeat(43),'known-session-token')).resolves.toBe(signature)
  expect(getSession.mock.calls.length).toBe(before)
  expect(transport.mock.calls[0][0]).toBe('http://127.0.0.1:5174/api/device/sign')
  expect(transport.mock.calls[0][1].headers.get('authorization')).toBe('Bearer known-session-token')
  expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({challenge:'C'.repeat(43)})
 })
 it('拒绝连接器返回格式错误的签名',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({signature:'bad'})))
  await expect(signDeviceChallenge('C'.repeat(43),'fixture-token')).rejects.toMatchObject({kind:'invalid-response'})
 })
 it('保留本机连接器拒绝密钥的具体错误',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({error:'本机设备密钥与账号绑定不一致。'},{status:403})))
  await expect(signDeviceChallenge('C'.repeat(43),'fixture-token')).rejects.toMatchObject({kind:'forbidden',message:expect.stringContaining('本机设备密钥')})
 })
})
