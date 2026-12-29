const {app, BrowserWindow, ipcMain, shell, utilityProcess, dialog, safeStorage} = require('electron')
const {generateKeyPairSync,createSign} = require('node:crypto')
const {spawn} = require('node:child_process')
const path = require('node:path')
const {pathToFileURL}=require('node:url')
const {createLocalDeviceLoginHandler}=require('./device-login.cjs')
const fs = require('node:fs')
const net = require('node:net')
const WEBSITE = 'https://wyf-cloud.github.io/nanwang-performance-assistant/'
const root = path.resolve(__dirname, '../../..')
const identityModule = fs.existsSync(path.join(__dirname,'device-identity.cjs')) ? path.join(__dirname,'device-identity.cjs') : path.resolve(__dirname,'../../device-identity.cjs')
const {readDeviceIdentity,formatDeviceIdentityReport} = require(identityModule)
const appRoot = path.join(root, 'app')
const port = Number(process.env.NW_BRIDGE_PORT || 5174)
const logDir = process.env.NW_LOG_DIR || path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'NanwangPerformanceAssistant', 'logs')
let window, worker, pending, localDeviceLogin
const deviceKeyFile=path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'NanwangPerformanceAssistant','device-key.json')
let deviceKeyCache
let state = {kind:'checking', title:'正在检查本机连接', message:'检查完成后，您可以直接打开官网登录。', version:'', port, opened:false}
app.setName('南网连接器')
app.setPath('userData', process.env.NW_CONNECTOR_UI_DATA_DIR || path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'NanwangPerformanceAssistant', 'connector-ui'))
function log(text) {
  try { fs.mkdirSync(logDir,{recursive:true}); fs.appendFileSync(path.join(logDir,'connector-window.log'), new Date().toISOString()+' '+text+'\n') } catch {}
}
function publish(next) { state={...state,...next}; if(window&&!window.isDestroyed()) window.webContents.send('connector:state',state); return state }
async function loadDeviceKeyPair(){
  if(deviceKeyCache)return deviceKeyCache
  if(!await safeStorage.isAsyncEncryptionAvailable())throw Error('Windows设备密钥加密服务不可用，无法创建本机绑定密钥。')
  try{
    const saved=JSON.parse(await fs.promises.readFile(deviceKeyFile,'utf8'))
    const decrypted=await safeStorage.decryptStringAsync(Buffer.from(saved.encryptedPrivateKey,'base64'))
    const privateKey=decrypted.result
    if(saved.version!==1||typeof saved.publicKey!=='string'||!privateKey)throw Error('绑定密钥文件格式无效。')
    deviceKeyCache={publicKey:saved.publicKey,privateKey}
    if(decrypted.shouldReEncrypt){const encrypted=await safeStorage.encryptStringAsync(privateKey);saved.encryptedPrivateKey=encrypted.toString('base64');await fs.promises.writeFile(deviceKeyFile,JSON.stringify(saved),{encoding:'utf8',mode:0o600})}
    return deviceKeyCache
  }catch(error){if(error?.code!=='ENOENT')throw error}
  const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1',publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}})
  const encrypted=await safeStorage.encryptStringAsync(pair.privateKey)
  await fs.promises.mkdir(path.dirname(deviceKeyFile),{recursive:true})
  const temporary=deviceKeyFile+'.'+process.pid+'.tmp'
  await fs.promises.writeFile(temporary,JSON.stringify({version:1,publicKey:pair.publicKey.toString('base64'),encryptedPrivateKey:encrypted.toString('base64')}),{encoding:'utf8',mode:0o600})
  await fs.promises.rename(temporary,deviceKeyFile)
  deviceKeyCache={publicKey:pair.publicKey.toString('base64'),privateKey:pair.privateKey}
  return deviceKeyCache
}
async function signDeviceChallenge(challenge){
  if(typeof challenge!=='string'||challenge.length<40||challenge.length>100)throw Error('设备认证挑战格式无效。')
  const key=await loadDeviceKeyPair(),signer=createSign('sha256')
  signer.update(Buffer.from(challenge,'utf8'));signer.end()
  return signer.sign({key:key.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')
}
function answerDeviceKeyRequest(event){
  const request=event?.data??event
  if(!request||request.type!=='device-key-request'||typeof request.requestId!=='string')return
  Promise.resolve().then(async()=>{
    const key=await loadDeviceKeyPair()
    if(request.action==='public-key')return key.publicKey
    if(request.action==='sign')return signDeviceChallenge(request.challenge)
    throw Error('设备密钥操作类型无效。')
  }).then(result=>worker?.postMessage({type:'device-key-response',requestId:request.requestId,ok:true,result}),error=>worker?.postMessage({type:'device-key-response',requestId:request.requestId,ok:false,error:error?.message||String(error)}))
}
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
        worker=utilityProcess.fork(entry,[],{cwd:appRoot,env:{...process.env,NW_LOG_DIR:logDir,NW_DESKTOP_DIR:app.getPath('desktop'),NW_BRIDGE_PORT:String(port)},stdio:'pipe',serviceName:'南网本机浏览器服务'})
        worker.on('message',answerDeviceKeyRequest)
        worker.stdout.on('data',chunk=>log(String(chunk).trim()))
        worker.stderr.on('data',chunk=>log(String(chunk).trim()))
        worker.once('exit',code=>{worker=null;log('本机服务已退出，退出码 '+code);if(window&&!window.isDestroyed()) publish({kind:'offline',title:'本机服务已断开',message:'点击“重新检查连接”重试，或查看运行日志。'})})
        // Startup is driven by the service health state. Keep retrying while
        // the child is alive and health is transiently offline or timed out.
        // The deadline is only a safety boundary, never a success condition.
        const startupDeadline=Date.now()+15_000
        let retryDelay=100
        while(worker&&Date.now()<startupDeadline&&(result.kind==='offline'||result.kind==='timeout')){
          await new Promise(resolve=>setTimeout(resolve,retryDelay))
          result=await probe()
          retryDelay=Math.min(750,Math.round(retryDelay*1.5))
        }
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
const pendingDeviceLinks=[]
function dispatchDeviceLogin(argv){
 const links=argv.filter(value=>typeof value==='string'&&value.startsWith('nanwang-connector:'))
 if(!localDeviceLogin){pendingDeviceLinks.push(...links.slice(0,1));return}
 const next=[...pendingDeviceLinks.splice(0,1),...links].slice(0,1)
 if(next[0])void localDeviceLogin(next[0]).catch(()=>log('本机登录处理失败，请重新安装连接器或检查网络。'))
}
const ownsLock=app.requestSingleInstanceLock()
if(!ownsLock) app.quit()
else {
  app.on('before-quit',()=>{
    if(worker){
      try{worker.kill()}catch{}
      worker=null
    }
  })
  app.on('second-instance',(_event,argv)=>{showWindow();dispatchDeviceLogin(argv)})
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(async()=>{
    try {state.version=JSON.parse(fs.readFileSync(path.join(appRoot,'connector-manifest.json'),'utf8')).version}catch{state.version=app.getVersion()}
    if(!app.setAsDefaultProtocolClient('nanwang-connector',process.execPath,[]))log('设备验证协议注册未完成，请重新安装连接器。')
    {
      const {readLocalSupabaseConfig}=await import(pathToFileURL(path.join(appRoot,'tools','bridge-auth.mjs')).href)
      const config=readLocalSupabaseConfig(appRoot)
      const handle=createLocalDeviceLoginHandler({...config,
        loadPublicKey:async()=>(await loadDeviceKeyPair()).publicKey,
        sign:signDeviceChallenge,
        confirm:async code=>{
          showWindow()
          const result=await dialog.showMessageBox(window,{type:'question',title:'确认当前电脑登录',
            message:'是否确认您刚刚在本机官网发起的登录？',
            detail:`官网确认码应为 ${code}。\n仅在您当前发起登录且两个确认码一致时点击确认。请勿代他人确认或转发验证链接。`,
            buttons:['取消登录','确认本机登录'],defaultId:0,cancelId:0,noLink:true})
          return result.response===1
        },
        notify:async(ok,message)=>{
          if(!ok){
            if(/timeout|fetch failed|network|超时/i.test(message))message='连接器没有收到验证结果。请检查网络，再从官网登录。'
            else if(/过期|失效|expired/i.test(message))message='这次登录请求已失效。请返回官网重新登录，核对新确认码。'
            else if(/设备绑定|设备密钥|绑定密钥|公钥/.test(message))message='本机的设备信息未通过验证。请使用账号已绑定的电脑，或请管理员核对绑定码。'
            else message='电脑登录验证未完成。请从官网重新登录，核对两处确认码。仍失败时请联系管理员检查账号和连接器版本。'
          }
          publish({title:ok?'本机验证通过':'本机验证失败',message})
          if(!ok)await dialog.showMessageBox(window,{type:'warning',title:'电脑绑定验证',message,buttons:['确定']})
        },
        log
      })
      localDeviceLogin=handle
    }
    dispatchDeviceLogin(process.argv)
    const allowed=event=>window&&!window.isDestroyed()&&event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame
    ipcMain.handle('connector:get-state',event=>{if(!allowed(event))throw Error('页面尚未就绪');return state})
    ipcMain.handle('connector:refresh',event=>{if(!allowed(event))throw Error('页面尚未就绪');return refresh(true)})
    ipcMain.handle('connector:open-website',async event=>{if(!allowed(event))throw Error('页面尚未就绪');try{await shell.openExternal(WEBSITE);log('已从控制窗口打开平台官网');return {ok:true}}catch{return {ok:false,message:'官网打开失败，请检查默认浏览器设置后重试。'}}})
    ipcMain.handle('connector:open-logs',async event=>{if(!allowed(event))throw Error('页面尚未就绪');try{fs.mkdirSync(logDir,{recursive:true});const error=await shell.openPath(logDir);return error?{ok:false,message:'日志文件夹打开失败，请检查访问权限。'}:{ok:true}}catch{return {ok:false,message:'日志文件夹打开失败，请检查访问权限。'}}})
    ipcMain.handle('connector:export-device-info',async event=>{
      if(!allowed(event))throw Error('页面尚未就绪')
      let reportPath=''
      try{
        const key=await loadDeviceKeyPair()
        const report=['南网业绩助手设备绑定码',`生成时间：${new Date().toLocaleString('zh-CN',{hour12:false})}`,'',`设备公钥：${key.publicKey}`,'','请将此绑定码交给平台管理员，在账号的“设备密钥绑定”中登记。',''].join('\r\n')
        const reportDir=path.join(app.getPath('documents'),'南网业绩助手设备绑定信息')
        fs.mkdirSync(reportDir,{recursive:true})
        const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
        reportPath=path.join(reportDir,`设备绑定码-${stamp}.txt`)
        let suffix=1
        while(fs.existsSync(reportPath))reportPath=path.join(reportDir,`设备绑定码-${stamp}-${suffix++}.txt`)
        fs.writeFileSync(reportPath,'\ufeff'+report,{encoding:'utf8',flag:'wx'})
        await new Promise((resolve,reject)=>{const child=spawn('notepad.exe',[reportPath],{detached:true,stdio:'ignore',windowsHide:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve()})})
        log('已生成并打开电脑设备绑定码')
        return {ok:true,message:'设备绑定码已在记事本中打开，请将公钥交给管理员登记。',path:reportPath}
      }catch(error){const saved=reportPath&&fs.existsSync(reportPath);return {ok:false,message:saved?`绑定码已保存到 ${reportPath}，记事本启动失败，请手动打开该文件。`:(/密钥/.test(error?.message||'')?'本机绑定信息不可用。请使用原 Windows 账号打开连接器，并联系管理员核对设备绑定。':'设备绑定码未能写入。请检查“文档”文件夹写入权限和磁盘剩余空间，再重新导出。'),path:saved?reportPath:undefined}}
    })
    showWindow()
    refresh(true)
  }).catch(()=>{dialog.showErrorBox('南网连接器','窗口启动失败，请重新安装最新版连接器。');app.quit()})
}
