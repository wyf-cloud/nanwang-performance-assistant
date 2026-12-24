export interface DeviceProfile {device_cpu_serial?:string|null,device_mac_addresses?:string[]|null}

// Hardware identifiers are an additional access condition, not an authentication secret.
export function requestDeviceMatches(profile:DeviceProfile,headers:Headers){
 const registered=profile.device_mac_addresses||[]
 if(!profile.device_cpu_serial||!registered.length)return false
 const cpu=(headers.get('x-nw-device-cpu')||'').trim().replace(/\s+/g,'').toUpperCase()
 const macs=(headers.get('x-nw-device-macs')||'').split(',').map(value=>value.trim().replace(/[:-]/g,'').toUpperCase())
 if(!cpu||cpu.length>128||macs.length>32||macs.some(value=>!/^[0-9A-F]{12}$/.test(value)||value==='000000000000'||value==='FFFFFFFFFFFF'))return false
 return cpu===profile.device_cpu_serial&&registered.some(mac=>macs.includes(mac))
}
export function assertRequestDevice(profile:DeviceProfile,request:Request){
 if(!requestDeviceMatches(profile,request.headers))throw Error('设备绑定校验失败，请在登记的电脑上启动最新版南网连接器后登录。')
}
