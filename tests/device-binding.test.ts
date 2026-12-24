import {afterEach,describe,expect,it} from 'vitest'
import {deviceBindingMatches,deviceRequestHeaders,setCurrentDevice} from '../src/device-binding'
import {requestDeviceMatches} from '../supabase/functions/_shared/device'
const binding={device_cpu_serial:'ABCD1234',device_mac_addresses:['AABBCCDDEEFF','001122334455']}
afterEach(()=>setCurrentDevice(null))
describe('网页与云端设备条件',()=>{
 it('CPU 和至少一个物理 MAC 必须同时匹配',()=>{
  expect(deviceBindingMatches(binding,{cpuSerial:' abcd1234 ',macAddresses:['aa-bb-cc-dd-ee-ff']})).toBe(true)
  expect(deviceBindingMatches({device_cpu_serial:null,device_mac_addresses:null},{cpuSerial:'ABCD1234',macAddresses:['AABBCCDDEEFF']})).toBe(false)
  expect(deviceBindingMatches(binding,{cpuSerial:'FFFF1234',macAddresses:['AABBCCDDEEFF']})).toBe(false)
  expect(deviceBindingMatches(binding,{cpuSerial:'ABCD1234',macAddresses:['001122334466']})).toBe(false)
  expect(deviceBindingMatches({device_cpu_serial:'ABCD1234'},{cpuSerial:'ABCD1234',macAddresses:[]})).toBe(false)
 })
 it('设备头只在当前页面内存中保留，清理登录后消失',()=>{
  expect([...deviceRequestHeaders()]).toEqual([])
  setCurrentDevice({cpuSerial:'abcd1234',macAddresses:['aa-bb-cc-dd-ee-ff']})
  expect(deviceRequestHeaders().get('x-nw-device-cpu')).toBe('ABCD1234')
  expect(deviceRequestHeaders().get('x-nw-device-macs')).toBe('AABBCCDDEEFF')
  setCurrentDevice(null);expect([...deviceRequestHeaders()]).toEqual([])
 })
 it('云端管理员接口拒绝缺失、错误和超长设备头',()=>{
  expect(requestDeviceMatches(binding,new Headers())).toBe(false)
  expect(requestDeviceMatches({device_cpu_serial:null,device_mac_addresses:null},new Headers())).toBe(false)
  const headers=new Headers({'x-nw-device-cpu':'ABCD1234','x-nw-device-macs':'001122334455'})
  expect(requestDeviceMatches(binding,headers)).toBe(true)
  headers.set('x-nw-device-cpu','F'.repeat(129));expect(requestDeviceMatches(binding,headers)).toBe(false)
  headers.set('x-nw-device-cpu','ABCD1234');headers.set('x-nw-device-macs','invalid')
  expect(requestDeviceMatches(binding,headers)).toBe(false)
 })
})
