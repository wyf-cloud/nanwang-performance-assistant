const {app, BrowserWindow, ipcMain, shell, utilityProcess, dialog} = require('electron')
const {spawn} = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const net = require('node:net')
const WEBSITE = 'https://wyf-cloud.github.io/nanwang-performance-assistant/'
const root = path.resolve(__dirname, '../../..')
const identityModule = fs.existsSync(path.join(__dirname,'device-identity.cjs')) ? path.join(__dirname,'device-identity.cjs') : path.resolve(__dirname,'../../device-identity.cjs')
const {readDeviceIdentity,formatDeviceIdentityReport} = require(identityModule)
const appRoot = path.join(root, 'app')
const port = Number(process.env.NW_BRIDGE_PORT || 5174)
const logDir = process.env.NW_LOG_DIR || path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'NanwangPerformanceAssistant', 'logs')
let window, worker, pending
let state = {kind:'checking', title:'正在检查本机连接', message:'检查完成后，您可以直接打开官网登录。', version:'', port, opened:false}
app.setName('南网连接器')
app.setPath('userData', process.env.NW_CONNECTOR_UI_DATA_DIR || path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'NanwangPerformanceAssistant', 'connector-ui'))
function log(text) {
  try { fs.mkdirSync(logDir,{recursive:true}); fs.appendFileSync(path.join(logDir,'connector-window.log'), new Date().toISOString()+' '+text+'\n') } catch {}
}
function publish(next) { state={...state,...next}; if(window&&!window.isDestroyed()) window.webContents.send('connector:state',state); return state }
async function probe() {
  try {
    const response = await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(1600)})
    if(response.status===404) return {kind:'legacy'}
    if(!response.ok) return {kind:'error'}
    const value=await response.json()
    return value.ok && value.product==='nanwang-connector' ? {kind:'ready',opened:!!value.opened,serviceVersion:value.connectorVersion || '兼容服务'} : {kind:'legacy'}
  } catch(error) {
    if(error.name==='TimeoutError'||error.name==='AbortError') return {kind:'timeout'}
    return {kind:'offline'}
  }
}
async function portOccupied() {
  return new Promise(resolve=>{
    const socket=net.connect({host:'127.0.0.1',port})
    socket.setTimeout(800)
    socket.once('connect',()=>{socket.destroy();resolve(true)})
    socket.once('error',()=>{socket.destroy();resolve(false)})
    socket.once('timeout',()=>{socket.destroy();resolve(true)})
  })
}
async function refresh(start=false) {
  if(pending) return pending
  pending=(async()=>{
    publish({kind:'checking',title:'正在检查本机连接',message:'官网按钮始终可用，请稍候。'})
    let result=await probe()
    if(result.kind==='offline' && start && !process.env.NW_CONNECTOR_UI_TEST) {
      if(await portOccupied()) result={kind:'legacy'}
      else if(!worker) {
        const entry=path.join(appRoot,'tools','connector.mjs')
        if(!fs.existsSync(entry)) throw Error('MISSING_ENTRY')
        worker=utilityProcess.fork(entry,[],{cwd:appRoot,env:{...process.env,NW_LOG_DIR:logDir,NW_BRIDGE_PORT:String(port)},stdio:'pipe',serviceName:'南网本机浏览器服务'})
        worker.stdout.on('data',chunk=>log(String(chunk).trim()))
        worker.stderr.on('data',chunk=>log(String(chunk).trim()))
        worker.once('exit',code=>{worker=null;log('本机服务已退出，退出码 '+code);if(window&&!window.isDestroyed()) publish({kind:'offline',title:'本机服务已断开',message:'点击“重新检查连接”重试，或查看运行日志。'})})
        for(let i=0;i<20&&result.kind==='offline';i++){await new Promise(resolve=>setTimeout(resolve,250));result=await probe()}
      }
    }
    if(result.kind==='ready') return publish({...result,title:'本机连接正常',message:'已准备就绪。点击“打开官网”，登录后即可使用业绩助手。'})
    if(result.kind==='legacy') return publish({...result,title:'检测到旧版服务正在运行',message:'您可以点击打开官网。请先保存当前任务并关闭旧版服务窗口，再点击“重新检查连接”。'})
    if(result.kind==='timeout') return publish({...result,title:'本机服务响应超时',message:'请稍候重试。现有服务和专用浏览器会保留，您也可以先打开官网。'})
    if(result.kind==='error') return publish({...result,title:'本机服务尚未就绪',message:'请查看运行日志，并点击“重新检查连接”重试。'})
    return publish({...result,title:'本机服务尚未连接',message:'点击“重新检查连接”启动服务。官网按钮仍可使用。'})
  })().catch(()=>publish({kind:'error',title:'连接器启动失败',message:'请查看运行日志，或重新安装最新的完整安装包。'})).finally(()=>{pending=null})
  return pending
}
function showWindow() {
  if(window&&!window.isDestroyed()){if(window.isMinimized())window.restore();window.show();window.focus();return}
  window=new BrowserWindow({width:720,height:580,minWidth:620,minHeight:520,title:'南网连接器',show:false,autoHideMenuBar:true,backgroundColor:'#f4f7fb',webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true}})
  window.removeMenu()
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  window.webContents.on('will-navigate',event=>event.preventDefault())
  window.once('ready-to-show',()=>{window.show();window.focus()})
  window.on('closed',()=>{window=null})
  window.loadFile(path.join(__dirname,'index.html'))
}
const ownsLock=app.requestSingleInstanceLock()
if(!ownsLock) app.quit()
else {
  app.on('second-instance',()=>showWindow())
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(()=>{
    try {state.version=JSON.parse(fs.readFileSync(path.join(appRoot,'connector-manifest.json'),'utf8')).version}catch{state.version=app.getVersion()}
    const allowed=event=>window&&!window.isDestroyed()&&event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame
    ipcMain.handle('connector:get-state',event=>{if(!allowed(event))throw Error('页面尚未就绪');return state})
    ipcMain.handle('connector:refresh',event=>{if(!allowed(event))throw Error('页面尚未就绪');return refresh(true)})
    ipcMain.handle('connector:open-website',async event=>{if(!allowed(event))throw Error('页面尚未就绪');try{await shell.openExternal(WEBSITE);log('已从控制窗口打开平台官网');return {ok:true}}catch{return {ok:false,message:'官网打开失败，请检查默认浏览器设置后重试。'}}})
    ipcMain.handle('connector:open-logs',async event=>{if(!allowed(event))throw Error('页面尚未就绪');try{fs.mkdirSync(logDir,{recursive:true});const error=await shell.openPath(logDir);return error?{ok:false,message:'日志文件夹打开失败，请检查访问权限。'}:{ok:true}}catch{return {ok:false,message:'日志文件夹打开失败，请检查访问权限。'}}})
    ipcMain.handle('connector:export-device-info',async event=>{
      if(!allowed(event))throw Error('页面尚未就绪')
      let reportPath=''
      try{
        const identity=await readDeviceIdentity()
        const reportDir=path.join(app.getPath('documents'),'南网业绩助手设备绑定信息')
        fs.mkdirSync(reportDir,{recursive:true})
        const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
        reportPath=path.join(reportDir,`设备绑定信息-${stamp}.txt`)
        let suffix=1
        while(fs.existsSync(reportPath))reportPath=path.join(reportDir,`设备绑定信息-${stamp}-${suffix++}.txt`)
        fs.writeFileSync(reportPath,'\ufeff'+formatDeviceIdentityReport(identity),{encoding:'utf8',flag:'wx'})
        await new Promise((resolve,reject)=>{const child=spawn('notepad.exe',[reportPath],{detached:true,stdio:'ignore',windowsHide:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve()})})
        log('已生成并打开设备绑定信息')
        return {ok:true,message:'设备信息已在记事本中打开。',path:reportPath}
      }catch(error){const saved=reportPath&&fs.existsSync(reportPath);return {ok:false,message:saved?`报告已保存到 ${reportPath}，记事本启动失败，请手动打开该文件。`:(error?.message||'设备信息导出失败，请稍后重试。'),path:saved?reportPath:undefined}}
    })
    showWindow()
    refresh(true)
  }).catch(()=>{dialog.showErrorBox('南网连接器','窗口启动失败，请重新安装最新版连接器。');app.quit()})
}
