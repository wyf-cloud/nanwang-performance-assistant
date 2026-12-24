import {afterEach,describe,expect,it,vi} from 'vitest'
import identity from '../tools/device-identity.cjs'
const {deviceBindingMatches,formatDeviceIdentityReport,normalizeCpuSerial,normalizeMacAddress,normalizeMacAddresses,readDeviceIdentity}=identity

describe('设备身份读取与绑定校验',()=>{
 it('将 CPU 标识和 MAC 地址规范化后比较',()=>{
  expect(normalizeCpuSerial('  ab cd  ')).toBe('ABCD')
  expect(normalizeMacAddress('aa-bb-cc-dd-ee-ff')).toBe('AABBCCDDEEFF')
  expect(normalizeMacAddress('invalid')).toBe('')
  expect(normalizeMacAddresses(['aa-bb-cc-dd-ee-ff','AA:BB:CC:DD:EE:FF'])).toEqual(['AABBCCDDEEFF'])
 })
 it('要求 CPU 相同且至少一块登记网卡匹配',()=>{
  const binding={cpuSerial:'ABCD1234',cpuIdSource:'ProcessorId',macAddresses:['001122334455','AABBCCDDEEFF']}
  expect(deviceBindingMatches(binding,{cpuSerial:'abcd1234',macAddresses:['aa-bb-cc-dd-ee-ff']})).toBe(true)
  expect(deviceBindingMatches(binding,{cpuSerial:'ffff1234',macAddresses:['aa-bb-cc-dd-ee-ff']})).toBe(false)
  expect(deviceBindingMatches(binding,{cpuSerial:'abcd1234',macAddresses:['001122334466']})).toBe(false)
  expect(deviceBindingMatches({cpuSerial:null,macAddresses:null},{cpuSerial:'x',macAddresses:[]})).toBe(false)
 })
 it('在 Windows 上解析 PowerShell 的设备信息 JSON',async()=>{
  const execute=vi.fn().mockResolvedValue({stdout:JSON.stringify({cpuSerial:' abcd1234 ',macAddresses:['aa-bb-cc-dd-ee-ff','001122334455']})})
  await expect(readDeviceIdentity({platform:'win32',execFileImpl:execute})).resolves.toEqual({cpuSerial:'ABCD1234',cpuIdSource:'ProcessorId',macAddresses:['001122334455','AABBCCDDEEFF']})
  expect(execute).toHaveBeenCalledWith('powershell.exe',expect.arrayContaining(['-NoProfile']),expect.objectContaining({windowsHide:true}))
  await expect(readDeviceIdentity({platform:'linux',execFileImpl:execute})).rejects.toThrow('仅支持 Windows')
 })
 it('优先保留Windows返回的CPU序列号及其来源',async()=>{
  const execute=vi.fn().mockResolvedValue({stdout:JSON.stringify({cpuSerial:'SN-123456',cpuIdSource:'SerialNumber',macAddresses:['AABBCCDDEEFF']})})
  const result=await readDeviceIdentity({platform:'win32',execFileImpl:execute})
  expect(result.cpuIdSource).toBe('SerialNumber')
  expect(formatDeviceIdentityReport(result)).toContain('CPU序列号（SerialNumber）：SN-123456')
 })
 it('生成包含 CPU 序列号和全部物理网卡 MAC 的可读报告',()=>{
  const report=formatDeviceIdentityReport({cpuSerial:'abcd1234',macAddresses:['aabbccddeeff','001122334455']},new Date('2026-12-24T12:00:00Z'))
  expect(report).toContain('CPU序列号（ProcessorId）：ABCD1234')
  expect(report).toContain('AA-BB-CC-DD-EE-FF')
  expect(report).toContain('00-11-22-33-44-55')
 })
})
