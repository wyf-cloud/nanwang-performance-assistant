import {afterEach,describe,expect,it,vi} from 'vitest'
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return {promise,resolve}}
function session(id:string,token='fixture-token'){return {user:{id,email:id+'@example.test'},access_token:token} as any}
function profile(id:string,status='active',role='user'){return {id,status,role,email:id+'@example.test',device_public_key:role==='admin'?null:'A'.repeat(120),device_cpu_serial:null,device_mac_addresses:null}}
async function flush(){for(let i=0;i<12;i++)await Promise.resolve()}
let dispose:(()=>void)|undefined
async function setup(){
 vi.resetModules()
 vi.useFakeTimers({toFake:['setInterval','clearInterval']})
 vi.stubGlobal('document',{visibilityState:'visible',createElement:()=>({})})
 let callback:(event:string,value:any)=>void=()=>{}
 const result=vi.fn().mockResolvedValue({data:profile('account-a'),error:null})
 const single=vi.fn(()=>result()),eq=vi.fn(()=>({single})),select=vi.fn(()=>({eq})),insert=vi.fn().mockResolvedValue({error:null})
 const client={auth:{getSession:vi.fn().mockResolvedValue({data:{session:null},error:null}),onAuthStateChange:vi.fn((fn:any)=>{callback=fn;return {data:{subscription:{unsubscribe:vi.fn()}}}}),signInWithPassword:vi.fn(),signOut:vi.fn().mockResolvedValue({error:null})},functions:{invoke:vi.fn()},from:vi.fn(()=>({select,insert})),rpc:vi.fn().mockResolvedValue({error:null})}
 vi.doMock('../src/supabase',()=>({supabaseConfigured:true,requireSupabase:()=>client}))
 const deviceBinding=await import('../src/device-binding')
 const authenticateDevice=vi.fn().mockImplementation(async()=>{deviceBinding.setDeviceSession('fixture-device-session',new Date(Date.now()+12*60*60*1000).toISOString())})
 vi.doMock('../src/device-auth',()=>({authenticateBoundDevice:authenticateDevice}))
 const mod=await import('../src/auth/auth')
 dispose=mod.disposeAuth
 return {auth:mod.useAuth(),client,result,authenticateDevice,emit:(value:any,event='SIGNED_IN')=>callback(event,value)}
}
afterEach(()=>{dispose?.();dispose=undefined;vi.useRealTimers();vi.unstubAllGlobals();vi.doUnmock('../src/supabase');vi.doUnmock('../src/device-auth')})
describe('authentication state ordering',()=>{
 it('shares initialization and registers one refresh timer',async()=>{
  const {auth,client}=await setup()
  const one=auth.initialize(),two=auth.initialize()
  expect(one).toBe(two)
  await one
  expect(client.auth.onAuthStateChange).toHaveBeenCalledTimes(1)
  expect(client.auth.getSession).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(1)
  expect(auth.loading.value).toBe(false)
 })
 it('keeps a newer sign-in when the initial getSession result arrives late',async()=>{
  const {auth,client,emit}=await setup(),initial=deferred<any>()
  client.auth.getSession.mockReturnValueOnce(initial.promise)
  const init=auth.initialize()
  emit(session('account-a'));await flush()
  initial.resolve({data:{session:null},error:null});await init
  expect(auth.user.value?.id).toBe('account-a')
  expect(auth.isActive.value).toBe(true)
 })
 it('drops a queued sign-in when a newer sign-out event arrives',async()=>{
  const {auth,emit}=await setup();await auth.initialize()
  emit(session('account-a'));emit(null,'SIGNED_OUT');await flush()
  expect(auth.user.value).toBeNull();expect(auth.profile.value).toBeNull()
 })
 it('discards an old profile response after an account switch',async()=>{
  const {auth,result,emit}=await setup();await auth.initialize()
  const old=deferred<any>();result.mockReturnValueOnce(old.promise).mockResolvedValueOnce({data:profile('account-b'),error:null})
  emit(session('account-a'));await flush()
  emit(session('account-b'));await flush()
  old.resolve({data:profile('account-a'),error:null});await flush()
  expect(auth.user.value?.id).toBe('account-b');expect(auth.profile.value?.id).toBe('account-b')
 })
 it('retains the profile while refreshing the same account token',async()=>{
  const {auth,result,emit}=await setup();await auth.initialize()
  emit(session('account-a'));await flush()
  expect(auth.isActive.value).toBe(true)
  const calls=result.mock.calls.length
  emit(session('account-a','next-token'),'TOKEN_REFRESHED');await flush()
  expect(auth.session.value?.access_token).toBe('next-token')
  expect(auth.isActive.value).toBe(true);expect(result).toHaveBeenCalledTimes(calls)
 })
 it('clears the work permission before awaiting a failed remote sign-out',async()=>{
  const {auth,client,emit}=await setup();await auth.initialize()
  emit(session('account-a'));await flush()
  const pending=deferred<any>();client.auth.signOut.mockReturnValueOnce(pending.promise)
  const logout=auth.signOut()
  expect(auth.isActive.value).toBe(false);expect(auth.user.value).toBeNull()
  pending.resolve({error:Error('offline')})
  await expect(logout).rejects.toThrow(/本机工作台已退出.*会话已清除。\n下一步：请检查网络/)
  expect(auth.user.value).toBeNull()
 })
 it('keeps a late token-refresh event from reactivating a locally signed-out workspace',async()=>{
  const {auth,emit}=await setup();await auth.initialize()
  emit(session('account-a'));await flush();await auth.signOut()
  emit(session('account-a','late-token'),'TOKEN_REFRESHED');await flush()
  expect(auth.user.value).toBeNull();expect(auth.isActive.value).toBe(false)
 })
 it('ignores a profile response that finishes after sign-out',async()=>{
  const {auth,result,emit}=await setup();await auth.initialize()
  const pending=deferred<any>();result.mockReturnValueOnce(pending.promise)
  emit(session('account-a'));await flush();await auth.signOut()
  pending.resolve({data:profile('account-a'),error:null});await flush()
  expect(auth.profile.value).toBeNull();expect(auth.user.value).toBeNull()
 })
 it('preserves current profile on a temporary periodic network failure',async()=>{
  const {auth,result,emit}=await setup();await auth.initialize()
  emit(session('account-a'));await flush()
  result.mockResolvedValueOnce({data:null,error:Error('network')})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(auth.isActive.value).toBe(true)
 })
 it('removes permission when the periodic profile check returns disabled',async()=>{
  const {auth,result,emit}=await setup();await auth.initialize()
  emit(session('account-a'));await flush()
  result.mockResolvedValueOnce({data:profile('account-a','disabled'),error:null})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(auth.isActive.value).toBe(false)
 })
 it('does not restore state or timers after disposal during initialization',async()=>{
  const {auth,client}=await setup(),initial=deferred<any>()
  client.auth.getSession.mockReturnValueOnce(initial.promise)
  const pending=auth.initialize();dispose?.()
  initial.resolve({data:{session:session('account-a')},error:null});await pending
  expect(auth.user.value).toBeNull();expect(vi.getTimerCount()).toBe(0)
 })
 it('rejects a sign-in result that completes after an explicit sign-out',async()=>{
  const {auth,client}=await setup();await auth.initialize()
  const pending=deferred<any>();client.auth.signInWithPassword.mockReturnValueOnce(pending.promise)
  const login=auth.signIn('account-a@example.test','fixture-password')
  await auth.signOut()
  pending.resolve({data:{session:session('account-a'),user:session('account-a').user},error:null})
  await expect(login).rejects.toThrow(/登录状态已变化/)
  expect(auth.user.value).toBeNull()
 })
})


describe('localized platform errors',()=>{
 it('extracts the Edge Function JSON message and presents it in Chinese',async()=>{
  const {auth,client}=await setup()
  client.functions.invoke.mockResolvedValueOnce({data:null,error:Object.assign(new Error('Edge Function returned a non-2xx status code'),{context:new Response(JSON.stringify({error:'这个邮箱已经注册，请直接登录或重置密码。'}),{status:400,headers:{'content-type':'application/json'}})})})
  await expect(auth.adminCreateUser({email:'exists@example.test',password:'password123',displayName:'Fixture'})).rejects.toThrow('这个邮箱已经注册，请直接登录或重置密码。')
 })
 it('maps common Supabase and network failures to Chinese',async()=>{
  const {authErrorMessage}=await import('../src/auth/auth')
  expect(authErrorMessage(new Error('Edge Function returned a non-2xx status code'))).toContain('服务器处理失败')
  expect(authErrorMessage(new Error('User already registered'))).toContain('邮箱已经注册')
  expect(authErrorMessage(new Error('Failed to fetch'))).toContain('网络连接失败')
  expect(authErrorMessage(new Error('permission denied'))).toContain('没有管理员权限')
  expect(authErrorMessage(new Error('opaque SDK failure'))).toMatch(/^账号操作未完成。\n下一步：请核对登录邮箱和网络连接/)
 })
})

describe('account access windows',()=>{
 it('permits only active accounts inside configured start and expiry times',async()=>{
  const {profileAccessAllowed}=await import('../src/auth/auth')
  const start=Date.parse('2026-12-23T10:00:00.000Z'),end=Date.parse('2026-12-24T10:00:00.000Z')
  const account={status:'active',access_starts_at:new Date(start).toISOString(),access_expires_at:new Date(end).toISOString()} as const
  expect(profileAccessAllowed(account,start-1)).toBe(false)
  expect(profileAccessAllowed(account,start)).toBe(true)
  expect(profileAccessAllowed(account,end-1)).toBe(true)
  expect(profileAccessAllowed(account,end)).toBe(false)
  expect(profileAccessAllowed({...account,status:'disabled'},start)).toBe(false)
 })
 it('treats empty start and expiry as unlimited duration for active accounts',async()=>{
  const {profileAccessAllowed}=await import('../src/auth/auth')
  expect(profileAccessAllowed({status:'active',access_starts_at:null,access_expires_at:null},0)).toBe(true)
 })
})


describe('电脑密钥绑定登录入口',()=>{
 it('密码登录等待服务端设备密钥核验完成后才开放工作台',async()=>{
  const {auth,client,authenticateDevice}=await setup()
  const check=deferred<any>();authenticateDevice.mockReturnValueOnce(check.promise)
  client.auth.signInWithPassword.mockResolvedValue({data:{session:session('account-a'),user:session('account-a').user},error:null})
  const pending=auth.signIn('account-a@example.test','password123');await flush()
  expect(auth.isActive.value).toBe(false)
  expect(authenticateDevice).toHaveBeenCalledWith('fixture-token',expect.any(Function),expect.any(AbortSignal))
  check.resolve({sessionToken:'fixture-device-session',expiresAt:new Date(Date.now()+12*60*60*1000).toISOString()});await pending
  expect(auth.isActive.value).toBe(true)
 })
 it('私钥与账号绑定公钥不匹配时清理本机会话',async()=>{
  const {auth,client,authenticateDevice}=await setup()
  authenticateDevice.mockRejectedValue(Error('本机设备密钥与账号绑定不一致。'))
  client.auth.signInWithPassword.mockResolvedValue({data:{session:session('account-a'),user:session('account-a').user},error:null})
  await expect(auth.signIn('account-a@example.test','password123')).rejects.toThrow('本机设备密钥与账号绑定不一致')
  expect(auth.user.value).toBeNull();expect(auth.isActive.value).toBe(false)
  expect(client.auth.signOut).toHaveBeenCalledWith({scope:'local'})
 })
 it('登录失败时保留完整阶段日志并过滤账号凭证和设备标识',async()=>{
  const {auth,client,authenticateDevice}=await setup()
  const secretEmail='fixture-person@example.test',secretPassword='fixture-password-123',secretToken='fixture-secret-token'
  authenticateDevice.mockImplementationOnce(async(_token:string,diagnostic:(phase:string,result:'started'|'failed',details?:Record<string,unknown>)=>void)=>{const failure=Object.assign(new Error(`认证失败 ${secretEmail} ${secretToken} AA:BB:CC:DD:EE:FF 123456789`),{status:403,code:'device_denied'});diagnostic('连接器签名请求','started');diagnostic('连接器签名请求','failed',(await import('../src/login-diagnostics')).loginDiagnosticError(failure));throw failure})
  client.auth.signInWithPassword.mockResolvedValue({data:{session:session('account-a',secretToken),user:session('account-a').user},error:null})
  await expect(auth.signIn(secretEmail,secretPassword)).rejects.toThrow('认证失败')
  const {getLoginDiagnostic}=await import('../src/login-diagnostics')
  const diagnostic=getLoginDiagnostic()!
  const serialized=JSON.stringify(diagnostic)
  expect(diagnostic.events.map(event=>event.phase)).toEqual(expect.arrayContaining(['密码登录','账号资料查询','账号状态检查','连接器签名请求','设备密钥认证']))
  expect(serialized).toContain('403')
  expect(serialized).not.toContain(secretEmail)
  expect(serialized).not.toContain(secretPassword)
  expect(serialized).not.toContain(secretToken)
  expect(serialized).not.toContain('AA:BB:CC:DD:EE:FF')
  expect(serialized).not.toContain('123456789')
 })
 it('连接器不可用时拒绝普通用户并保留清晰错误',async()=>{
  const {auth,client,authenticateDevice}=await setup()
  client.auth.getSession.mockResolvedValue({data:{session:session('account-a')},error:null})
  authenticateDevice.mockRejectedValue(Error('未能连接本机连接器'))
  await auth.initialize()
  expect(auth.user.value).toBeNull();expect(auth.isActive.value).toBe(false)
  expect(auth.error.value).toContain('未能连接本机连接器')
 })
 it('未绑定设备密钥的普通账号不能进入工作台',async()=>{
  const {auth,client,result,authenticateDevice}=await setup()
  result.mockResolvedValue({data:{...profile('account-a'),device_public_key:null},error:null})
  client.auth.signInWithPassword.mockResolvedValue({data:{session:session('account-a'),user:session('account-a').user},error:null})
  await expect(auth.signIn('account-a@example.test','password123')).rejects.toThrow('尚未绑定电脑密钥')
  expect(auth.user.value).toBeNull();expect(auth.isActive.value).toBe(false)
  expect(authenticateDevice).not.toHaveBeenCalled()
 })
 it('同一账号已打开工作台后再次密码登录仍需重新验证设备',async()=>{
  const {auth,client,authenticateDevice,emit}=await setup();await auth.initialize()
  emit(session('account-a'));await flush();expect(auth.isActive.value).toBe(true)
  const before=authenticateDevice.mock.calls.length
  client.auth.signInWithPassword.mockResolvedValue({data:{session:session('account-a'),user:session('account-a').user},error:null})
  await auth.signIn('account-a@example.test','password123')
  expect(authenticateDevice).toHaveBeenCalledTimes(before+1)
 })
 it('管理员不需要电脑设备密钥',async()=>{
  const {auth,client,result,authenticateDevice}=await setup()
  result.mockResolvedValue({data:profile('account-a','active','admin'),error:null})
  client.auth.signInWithPassword.mockResolvedValue({data:{session:session('account-a'),user:session('account-a').user},error:null})
  await auth.signIn('account-a@example.test','password123')
  expect(auth.isActive.value).toBe(true);expect(auth.isAdmin.value).toBe(true)
  expect(authenticateDevice).not.toHaveBeenCalled()
 })
 it('旧电脑的迟到签名不会退出随后登录的新管理员',async()=>{
  const {auth,client,result,authenticateDevice,emit}=await setup();await auth.initialize()
  const check=deferred<any>();authenticateDevice.mockReturnValueOnce(check.promise)
  result.mockResolvedValueOnce({data:profile('account-a'),error:null})
  emit(session('account-a'));await flush()
  result.mockResolvedValueOnce({data:profile('account-b','active','admin'),error:null})
  emit(session('account-b'));await flush()
  check.resolve({sessionToken:'stale-device-session',expiresAt:new Date(Date.now()+12*60*60*1000).toISOString()});await flush()
  expect(auth.user.value?.id).toBe('account-b');expect(auth.isActive.value).toBe(true)
 })
})
