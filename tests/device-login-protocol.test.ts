import {describe,it,expect,vi} from 'vitest'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {startCloudDeviceChannel} from '../tools/connector/cloud-device-channel.mjs'
const require=createRequire(import.meta.url)
const {parseDeviceLoginUrl,createLocalDeviceLoginHandler}=require('../tools/connector/desktop/device-login.cjs')
const challenge='NW-LOCAL-LOGIN-V2.'+'A'.repeat(43)
const challengeId=createHash('sha256').update(challenge).digest('hex')
const url=`nanwang-connector://device-login?v=2&challenge=${challenge}&challengeId=${challengeId}`
function setup(approved=true){
 const confirm=vi.fn().mockResolvedValue(approved),sign=vi.fn().mockResolvedValue('signature'),notify=vi.fn(),log=vi.fn()
 const fetchImpl=vi.fn().mockResolvedValue(new Response(JSON.stringify(approved?{ok:true}:{error:'cancelled',code:'user_cancelled'}),{status:approved?200:403}))
 const handle=createLocalDeviceLoginHandler({supabaseUrl:'https://fixture.supabase.co',publishableKey:'fixture-key',loadPublicKey:async()=>'public-key',sign,confirm,notify,log,fetchImpl})
 return {handle,confirm,sign,fetchImpl,notify,log}
}
describe('本机协议登录',()=>{
 it('校验固定协议、路径、挑战摘要与版本',()=>{
  expect(parseDeviceLoginUrl(url)).toEqual({challenge,challengeId,confirmationCode:challengeId.slice(0,6).toUpperCase()})
  for(const invalid of [url.replace('v=2','v=1'),url+'&endpoint=https://example.invalid',url+'&v=2',url.replace('device-login','other'),url.replace(challengeId,'0'.repeat(64)),url+'#fragment',url.replace('nanwang-connector:','https:')])expect(()=>parseDeviceLoginUrl(invalid)).toThrow()
 })
 it('收到无效协议时不签名也不发起网络请求',async()=>{
  const s=setup();await s.handle(url+'&endpoint=invalid')
  expect(s.confirm).not.toHaveBeenCalled();expect(s.sign).not.toHaveBeenCalled();expect(s.fetchImpl).not.toHaveBeenCalled()
 })
 it('等待当前电脑确认之后才签名并发往固定云端',async()=>{
  const s=setup();let approve!:(yes:boolean)=>void
  s.confirm.mockImplementation(()=>new Promise(resolve=>{approve=resolve}))
  const operation=s.handle(url);await Promise.resolve();expect(s.sign).not.toHaveBeenCalled()
  approve(true);expect(await operation).toEqual({ok:true})
  expect(s.sign).toHaveBeenCalledWith(challenge)
  const [endpoint,options]=s.fetchImpl.mock.calls[0]!
  expect(endpoint).toBe('https://fixture.supabase.co/functions/v1/device-auth')
  expect(JSON.parse(options.body)).toEqual({action:'protocol-sign',challenge,challengeId,publicKey:'public-key',signature:'signature'})
 })
 it('取消操作使用独立签名内容并且不会请求登录授权',async()=>{
  const s=setup(false);expect((await s.handle(url)).reason).toBe('cancelled')
  expect(s.sign).toHaveBeenCalledWith(challenge.replace('NW-LOCAL-LOGIN-V2.','NW-LOCAL-DENY-V2.'))
  expect(JSON.parse(s.fetchImpl.mock.calls[0]![1].body).action).toBe('protocol-deny')
 })
 it('忽略同时和已完成的重复激活，且不把链接和签名写入日志',async()=>{
  const s=setup();const first=s.handle(url),second=s.handle(url)
  expect((await second).reason).toBe('duplicate');await first
  expect((await s.handle(url)).reason).toBe('duplicate');expect(s.sign).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(s.log.mock.calls)).not.toContain(challenge)
 })
 it('旧云端通道不再连接、获取待签名挑战或签名',()=>{
  const requestDeviceKey=vi.fn(),channel=startCloudDeviceChannel({requestDeviceKey} as any)
  expect(channel.getStatus()).toMatchObject({remoteSigningEnabled:false,channel:'local-protocol'})
  expect(requestDeviceKey).not.toHaveBeenCalled();channel.stop()
 })
})
