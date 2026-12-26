import {afterEach,describe,it,expect,vi} from 'vitest'
import {createHash} from 'node:crypto'
const challenge='NW-LOCAL-LOGIN-V2.'+'B'.repeat(43)
const challengeId=createHash('sha256').update(challenge).digest('hex')
let current:any
async function setup(){
 vi.resetModules()
 const invoke=vi.fn().mockResolvedValueOnce({data:{challenge,challengeId,protocolVersion:2,transport:'local-protocol'},error:null})
 vi.doMock('../src/supabase',()=>({requireSupabase:()=>({functions:{invoke}})}))
 const mod=await import('../src/device-auth'),binding=await import('../src/device-binding');current=mod
 return {invoke,...mod,binding}
}
afterEach(()=>{current?.deviceLoginRequest.value?.cancel();vi.doUnmock('../src/supabase');vi.useRealTimers()})
describe('浏览器必须完成本机连接器验证',()=>{
 it('发布本机协议链接并在服务器验证后保存会话',async()=>{
  const s=await setup();s.invoke.mockResolvedValueOnce({data:{status:'verified',sessionToken:'s'.repeat(43),expiresAt:new Date(Date.now()+60_000).toISOString()},error:null})
  await s.authenticateBoundDevice('account-token')
  expect(s.binding.deviceRequestHeaders().get('x-nw-device-session')).toBe('s'.repeat(43))
  expect(s.deviceLoginRequest.value).toBeNull()
  for(const call of s.invoke.mock.calls)expect(call[1].headers.Authorization).toBe('Bearer account-token')
 })
 it('未绑定电脑返回失败时不保存设备会话',async()=>{
  const s=await setup();s.invoke.mockResolvedValueOnce({data:{status:'failed',error:'当前电脑未绑定此账号'},error:null})
  await expect(s.authenticateBoundDevice('account-token')).rejects.toThrow('未绑定')
  expect(s.binding.deviceRequestHeaders().get('x-nw-device-session')).toBeNull();expect(s.deviceLoginRequest.value).toBeNull()
 })
 it('旧云端响应和损坏挑战均失败关闭',async()=>{
  const s=await setup();s.invoke.mockReset().mockResolvedValue({data:{challenge,challengeId,broadcasted:true},error:null})
  await expect(s.authenticateBoundDevice('account-token')).rejects.toThrow('版本不匹配')
  s.invoke.mockResolvedValue({data:{challenge,challengeId:'0'.repeat(64),protocolVersion:2,transport:'local-protocol'},error:null})
  await expect(s.authenticateBoundDevice('account-token')).rejects.toThrow('不一致')
  expect(s.binding.deviceRequestHeaders().get('x-nw-device-session')).toBeNull()
 })
 it('取消或退出后，即使迟到的验证成功也不接受会话',async()=>{
  const s=await setup(),controller=new AbortController()
  s.invoke.mockImplementationOnce(()=>{controller.abort();return Promise.resolve({data:{status:'verified',sessionToken:'s'.repeat(43),expiresAt:new Date(Date.now()+60_000).toISOString()},error:null})})
  await expect(s.authenticateBoundDevice('account-token',undefined,controller.signal)).rejects.toThrow('取消')
  expect(s.binding.deviceRequestHeaders().get('x-nw-device-session')).toBeNull()
 })
 it('无效有效期和空会话不获得授权',async()=>{
  const s=await setup();s.invoke.mockResolvedValueOnce({data:{status:'verified',sessionToken:'s'.repeat(43),expiresAt:'invalid'},error:null})
  await expect(s.authenticateBoundDevice('account-token')).rejects.toThrow('会话无效')
  expect(s.binding.deviceRequestHeaders().get('x-nw-device-session')).toBeNull()
 })
})
