// Device login is dispatched exclusively by a local OS protocol activation.
// No realtime subscription or cloud polling may request a signature.
export function startCloudDeviceChannel(){
 return {getStatus(){return {connected:false,connecting:false,connectCount:0,channel:'local-protocol',protocolVersion:2,remoteSigningEnabled:false}},stop(){}}
}
