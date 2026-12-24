export interface DeviceIdentity {cpuSerial:string,macAddresses:string[]}
export interface DeviceBinding {device_cpu_serial?:string|null,device_mac_addresses?:string[]|null}

export function normalizeCpuSerial(value:unknown){return typeof value==='string'?value.trim().replace(/\s+/g,'').toUpperCase():''}
export function normalizeMacAddress(value:unknown){
 if(typeof value!=='string')return ''
 const mac=value.trim().replace(/[:-]/g,'').toUpperCase()
 return /^[0-9A-F]{12}$/.test(mac)&&mac!=='000000000000'&&mac!=='FFFFFFFFFFFF'?mac:''
}
export function normalizeMacAddresses(value:unknown){return Array.isArray(value)?[...new Set(value.map(normalizeMacAddress).filter(Boolean))].sort():[]}
export function hasDeviceBinding(binding:DeviceBinding|null|undefined){return !!binding?.device_cpu_serial||!!binding?.device_mac_addresses?.length}
export function deviceBindingMatches(binding:DeviceBinding,identity:DeviceIdentity){
 if(!hasDeviceBinding(binding))return true
 const cpu=normalizeCpuSerial(binding.device_cpu_serial),registered=normalizeMacAddresses(binding.device_mac_addresses)
 return !!cpu&&cpu===normalizeCpuSerial(identity.cpuSerial)&&registered.length>0&&normalizeMacAddresses(identity.macAddresses).some(mac=>registered.includes(mac))
}

// Kept in memory only. Session storage and exported reports are never trusted as live device readings.
let currentDevice:DeviceIdentity|null=null
export function setCurrentDevice(identity:DeviceIdentity|null){currentDevice=identity?{cpuSerial:normalizeCpuSerial(identity.cpuSerial),macAddresses:normalizeMacAddresses(identity.macAddresses)}:null}
export function deviceRequestHeaders(){
 const headers=new Headers()
 if(currentDevice){
  headers.set('x-nw-device-cpu',currentDevice.cpuSerial)
  headers.set('x-nw-device-macs',currentDevice.macAddresses.join(','))
 }
 return headers
}
