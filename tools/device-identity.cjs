const {execFile} = require('node:child_process')

const powershellScript = String.raw`$ErrorActionPreference = 'Stop'
$processor = Get-CimInstance Win32_Processor | Sort-Object DeviceID | Select-Object -First 1
$serial = ([string]$processor.SerialNumber).Trim()
$source = 'SerialNumber'
if (-not $serial -or $serial -match '^(To Be Filled.*|Default.*|Unknown|None|Not Specified|N/A|0+|F+)$') {
  $serial = [string]$processor.ProcessorId
  $source = 'ProcessorId'
}
$macs = @()
try { $macs = @(Get-NetAdapter -Physical -ErrorAction Stop | Where-Object { $_.MacAddress } | ForEach-Object { $_.MacAddress }) } catch {}
if ($macs.Count -eq 0) {
  $macs = @(Get-CimInstance Win32_NetworkAdapter -ErrorAction SilentlyContinue | Where-Object { $_.PhysicalAdapter -and $_.MACAddress } | ForEach-Object { $_.MACAddress })
}
[ordered]@{cpuSerial = $serial; cpuIdSource = $source; macAddresses = @($macs)} | ConvertTo-Json -Compress`

function execPowerShell(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout) => {
      if (error) reject(error)
      else resolve({stdout: String(stdout || '')})
    })
  })
}

function normalizeCpuSerial(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, '').toUpperCase() : ''
}

function normalizeMacAddress(value) {
  if (typeof value !== 'string') return ''
  const normalized = value.trim().replace(/[:-]/g, '').toUpperCase()
  return /^[0-9A-F]{12}$/.test(normalized) && normalized !== '000000000000' && normalized !== 'FFFFFFFFFFFF' ? normalized : ''
}

function normalizeMacAddresses(values) {
  const source = Array.isArray(values) ? values : typeof values === 'string' ? values.split(/[\s,;，；]+/) : []
  return [...new Set(source.map(normalizeMacAddress).filter(Boolean))].sort()
}

function deviceBindingMatches(binding, identity) {
  const cpuSerial = normalizeCpuSerial(binding?.cpuSerial)
  const macAddresses = normalizeMacAddresses(binding?.macAddresses)
  if (!cpuSerial && macAddresses.length === 0) return true
  if (!cpuSerial || macAddresses.length === 0) return false
  if (cpuSerial !== normalizeCpuSerial(identity?.cpuSerial)) return false
  const current = new Set(normalizeMacAddresses(identity?.macAddresses))
  return macAddresses.some(address => current.has(address))
}

async function readDeviceIdentity(options = {}) {
  const platform = options.platform || process.platform
  if (platform !== 'win32') throw new Error('设备信息读取仅支持 Windows 10/11。')
  const execute = options.execFileImpl || execPowerShell
  const {stdout} = await execute('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',powershellScript], {windowsHide:true,timeout:12000,maxBuffer:256*1024,encoding:'utf8'})
  let result
  try { result = JSON.parse(String(stdout || '').trim()) } catch { throw new Error('Windows 未返回有效的设备信息。') }
  const cpuSerial = normalizeCpuSerial(String(result?.cpuSerial || ''))
  const macAddresses = normalizeMacAddresses(result?.macAddresses)
  if (!/^[0-9A-Z._-]{1,128}$/.test(cpuSerial)) throw new Error('未读取到 CPU 序列号或 ProcessorId，请检查 Windows 设备信息服务。')
  if (!macAddresses.length) throw new Error('未读取到物理网卡 MAC 地址，请检查网卡状态。')
  return {cpuSerial, cpuIdSource:result.cpuIdSource==='SerialNumber'?'SerialNumber':'ProcessorId', macAddresses}
}

function formatDeviceIdentityReport(identity, generatedAt = new Date()) {
  const cpuSerial = normalizeCpuSerial(identity?.cpuSerial)
  const macAddresses = normalizeMacAddresses(identity?.macAddresses)
  if (!cpuSerial || !macAddresses.length) throw new Error('设备信息不完整，未生成报告。')
  const time = generatedAt instanceof Date ? generatedAt.toLocaleString('zh-CN',{hour12:false}) : String(generatedAt)
  return [
    '南网业绩助手设备绑定信息',
    `生成时间：${time}`,
    '',
    `CPU序列号（${identity.cpuIdSource==='SerialNumber'?'SerialNumber':'ProcessorId'}）：${cpuSerial}`,
    '网卡MAC地址（物理网卡）：',
    ...macAddresses.map((address,index) => `${index + 1}. ${address.match(/.{2}/g).join('-')}`),
    '',
    '请将本文件发送给平台管理员，用于设置账号与电脑绑定。',
    ''
  ].join('\r\n')
}

module.exports = {deviceBindingMatches,formatDeviceIdentityReport,normalizeCpuSerial,normalizeMacAddress,normalizeMacAddresses,readDeviceIdentity}
