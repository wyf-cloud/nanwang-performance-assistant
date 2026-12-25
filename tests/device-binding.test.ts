import {afterEach,describe,expect,it} from 'vitest'
import {clearDeviceSession,devicePublicKeyMatches,deviceRequestHeaders,setDeviceSession} from '../src/device-binding'
const key='A'.repeat(120)
afterEach(()=>clearDeviceSession())
describe('设备密钥与会话头',()=>{
 it('只接受与账号登记公钥完全一致的密钥',()=>{
  expect(devicePublicKeyMatches({device_public_key:key},key)).toBe(true)
  expect(devicePublicKeyMatches({device_public_key:key},'B'.repeat(120))).toBe(false)
  expect(devicePublicKeyMatches({},key)).toBe(false)
 })
 it('设备会话仅保存在内存中并随退出清除',()=>{
  expect([...deviceRequestHeaders()]).toEqual([])
  setDeviceSession('opaque-device-grant',new Date(Date.now()+60_000).toISOString())
  expect(deviceRequestHeaders().get('x-nw-device-session')).toBe('opaque-device-grant')
  clearDeviceSession();expect([...deviceRequestHeaders()]).toEqual([])
 })
 it('过期设备会话不再附加到数据库请求',()=>{
  setDeviceSession('expired-grant',new Date(Date.now()-1).toISOString())
  expect(deviceRequestHeaders().get('x-nw-device-session')).toBeNull()
 })
})
