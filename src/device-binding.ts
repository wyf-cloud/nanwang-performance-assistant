export interface DeviceIdentity {cpuSerial:string,macAddresses:string[]}
export interface DeviceBinding {device_cpu_serial?:string|null,device_mac_addresses?:string[]|null,device_public_key?:string|null}

export function normalizeCpuSerial(value:unknown){return typeof value==='string'?value.trim().replace(/\s+/g,'').toUpperCase():''}
export function normalizeMacAddress(value:unknown){
 if(typeof value!=='string')return ''
 const mac=value.trim().replace(/[:-]/g,'').toUpperCase()
 return /^[0-9A-F]{12}$/.test(mac)&&mac!=='000000000000'&&mac!=='FFFFFFFFFFFF'?mac:''
}
export function normalizeMacAddresses(value:unknown){return Array.isArray(value)?[...new Set(value.map(normalizeMacAddress).filter(Boolean))].sort():[]}
export function hasDeviceBinding(binding:DeviceBinding|null|undefined){return !!binding?.device_public_key||!!binding?.device_cpu_serial||!!binding?.device_mac_addresses?.length}
export function devicePublicKeyMatches(binding:DeviceBinding,publicKey:string){return typeof binding.device_public_key==='string'&&binding.device_public_key===publicKey}
export function deviceBindingMatches(binding:DeviceBinding,identity:DeviceIdentity){
 const cpu=normalizeCpuSerial(binding.device_cpu_serial),registered=normalizeMacAddresses(binding.device_mac_addresses)
 return !!cpu&&cpu===normalizeCpuSerial(identity.cpuSerial)&&registered.length>0&&normalizeMacAddresses(identity.macAddresses).some(mac=>registered.includes(mac))
}

// Device grant tokens stay in memory and are attached only to authenticated PostgREST requests.
let currentDeviceSessionToken:string|null=null
let currentDeviceSessionExpiresAt=0
export function setDeviceSession(token:string|null,expiresAt?:string|null){
 currentDeviceSessionToken=token||null
 currentDeviceSessionExpiresAt=expiresAt?Date.parse(expiresAt):0
}
export function clearDeviceSession(){currentDeviceSessionToken=null;currentDeviceSessionExpiresAt=0}
export function getDeviceSessionExpiresAt(){return currentDeviceSessionExpiresAt}
export function deviceRequestHeaders(){
 const headers=new Headers()
 if(currentDeviceSessionToken&&currentDeviceSessionExpiresAt>Date.now())headers.set('x-nw-device-session',currentDeviceSessionToken)
 return headers
}
