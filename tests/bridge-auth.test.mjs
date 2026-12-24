import {describe,expect,it,vi} from 'vitest'
import {createBridgeAuthorizer} from '../tools/bridge-auth.mjs'

const settings={supabaseUrl:'https://fixture.supabase.co',publishableKey:'fixture-publishable-key'}
const activeUser={id:'user-123',email:'person@example.test'}

function response(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})}

describe('local browser bridge authorization',()=>{
 it('accepts a valid token only when its Supabase profile is active',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,role:'admin',status:'active'}]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).resolves.toEqual(activeUser)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(fetchMock.mock.calls[0][0]).toBe('https://fixture.supabase.co/auth/v1/user')
  expect(fetchMock.mock.calls[1][0]).toContain('/rest/v1/profiles?')
  expect(fetchMock.mock.calls[0][1].headers).toMatchObject({apikey:settings.publishableKey,authorization:'Bearer fixture-token'})
 })
 it('rejects requests without an access token before contacting Supabase',async()=>{
  const fetchMock=vi.fn()
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize(undefined)).rejects.toMatchObject({status:401})
  expect(fetchMock).not.toHaveBeenCalled()
 })
 it('rejects a valid session whose profile is disabled',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,status:'disabled'}]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403})
 })
 it('rejects accounts without a profile',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403})
 })
 it('fails closed when Supabase configuration is missing',async()=>{
  const fetchMock=vi.fn()
  const authorize=createBridgeAuthorizer({fetchImpl:fetchMock})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:503})
  expect(fetchMock).not.toHaveBeenCalled()
 })
 it('allows a bound account only when CPU and at least one registered MAC match',async()=>{
  const registered={id:activeUser.id,status:'active',device_cpu_serial:'ABCD1234',device_mac_addresses:['AABBCCDDEEFF','001122334455']}
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([registered]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock,readDeviceIdentityImpl:async()=>({cpuSerial:'abcd1234',macAddresses:['aa-bb-cc-dd-ee-ff']})})
  await expect(authorize('Bearer fixture-token')).resolves.toEqual(activeUser)
  const query=new URL(fetchMock.mock.calls[1][0])
  expect(query.searchParams.get('select')).toContain('device_cpu_serial')
  expect(query.searchParams.get('select')).toContain('device_mac_addresses')
 })
 it('rejects an unbound ordinary account without reading device identity',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,role:'user',status:'active'}]))
  const readDeviceIdentityImpl=vi.fn()
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock,readDeviceIdentityImpl})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403,message:expect.stringContaining('尚未绑定电脑')})
  expect(readDeviceIdentityImpl).not.toHaveBeenCalled()
 })
 it('allows an unbound administrator',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,role:'admin',status:'active'}]))
  const readDeviceIdentityImpl=vi.fn()
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock,readDeviceIdentityImpl})
  await expect(authorize('Bearer fixture-token')).resolves.toEqual(activeUser)
  expect(readDeviceIdentityImpl).not.toHaveBeenCalled()
 })
 it('rejects a bound account when the CPU or all registered MAC addresses differ',async()=>{
  const registered={id:activeUser.id,status:'active',device_cpu_serial:'ABCD1234',device_mac_addresses:['AABBCCDDEEFF']}
  const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([registered]))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock,readDeviceIdentityImpl:async()=>({cpuSerial:'FFFF1234',macAddresses:['aa-bb-cc-dd-ee-ff']})})
  await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403,message:expect.stringContaining('设备绑定校验失败')})
 })
 it('rejects an invalid or expired session',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(response({message:'invalid'},401))
  const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
  await expect(authorize('Bearer expired-token')).rejects.toMatchObject({status:401})
  expect(fetchMock).toHaveBeenCalledTimes(1)
 })
})


describe('本机服务账号使用期限',()=>{
 const now=Date.parse('2026-12-23T12:00:00Z')
 const instant=offset=>new Date(now+offset).toISOString()
 it.each([
  ['长期有效',null,null,true],
  ['开始时间未到',instant(1),null,false],
  ['开始时间刚到',instant(0),null,true],
  ['即将到期',null,instant(1),true],
  ['恰好到期',null,instant(0),false],
  ['已经到期',null,instant(-1),false],
  ['无效开始时间','invalid',null,false],
  ['无效到期时间',null,'invalid',false]
 ])('%s',async(_name,access_starts_at,access_expires_at,allowed)=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(now)
  try{
   const fetchMock=vi.fn().mockResolvedValueOnce(response(activeUser)).mockResolvedValueOnce(response([{id:activeUser.id,role:'admin',status:'active',access_starts_at,access_expires_at}]))
   const authorize=createBridgeAuthorizer({...settings,fetchImpl:fetchMock})
   if(allowed)await expect(authorize('Bearer fixture-token')).resolves.toEqual(activeUser)
   else await expect(authorize('Bearer fixture-token')).rejects.toMatchObject({status:403})
   const query=new URL(fetchMock.mock.calls[1][0])
   expect(query.searchParams.get('select')).toContain('role')
  expect(query.searchParams.get('select')).toContain('access_starts_at')
   expect(query.searchParams.get('select')).toContain('access_expires_at')
  }finally{clock.mockRestore()}
 })
})
