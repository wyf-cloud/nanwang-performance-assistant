const {contextBridge, ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('connector',Object.freeze({
  getState:()=>ipcRenderer.invoke('connector:get-state'),
  refresh:()=>ipcRenderer.invoke('connector:refresh'),
  openWebsite:()=>ipcRenderer.invoke('connector:open-website'),
  openLogs:()=>ipcRenderer.invoke('connector:open-logs'),
  exportDeviceInfo:()=>ipcRenderer.invoke('connector:export-device-info'),
  onState:callback=>{const listener=(_event,state)=>callback(state);ipcRenderer.on('connector:state',listener);return()=>ipcRenderer.removeListener('connector:state',listener)}
}))
