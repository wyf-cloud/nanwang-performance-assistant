import assert from 'node:assert/strict'
import path from 'node:path'
import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {_electron} from 'playwright'
const at=process.argv.indexOf('--payload')
const pkg=JSON.parse(await readFile('package.json','utf8'))
const buildResult=path.join('outputs','installer','v'+pkg.version,'build-result.json')
const payload=at>=0?path.resolve(process.argv[at+1]):JSON.parse(await readFile(buildResult,'utf8')).payload
const executablePath=path.join(payload,'desktop','NanwangConnector.exe')
const manifest=JSON.parse(await readFile(path.join(payload,'app','connector-manifest.json'),'utf8'))
const out=path.resolve('outputs','connector-qa','v'+pkg.version,'desktop-qa-'+Date.now())
await mkdir(out,{recursive:true})
const checks=[]
const pass=message=>{checks.push(message);console.log('通过 '+message)}
async function freePort(){const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port}
for(const mode of ['ready','legacy','offline','start']){
 let server,app
 const userData=path.join(out,mode+'-profile')
 const port=await freePort()
 try{
  if(mode==='ready'||mode==='legacy'){
   server=createServer((_req,res)=>{res.setHeader('content-type','application/json');if(mode==='legacy'){res.writeHead(404);res.end('{}')}else res.end(JSON.stringify({ok:true,product:'nanwang-connector',connectorVersion:manifest.version,managed:true,opened:false}))})
   await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
  }
  const env={...process.env,NW_BRIDGE_PORT:String(port),NW_CONNECTOR_UI_DATA_DIR:userData,NW_LOG_DIR:path.join(out,mode+'-logs')}
  delete env.ELECTRON_RUN_AS_NODE
  if(mode!=='start')env.NW_CONNECTOR_UI_TEST='1';else delete env.NW_CONNECTOR_UI_TEST
  app=await _electron.launch({executablePath,args:[],env,timeout:25000})
  const page=await app.firstWindow()
  await page.waitForFunction(()=>window.connector&&document.getElementById('status-title').textContent!=='正在检查本机连接',null,{timeout:20000})
  const expected=mode==='legacy'?'检测到旧版服务正在运行':mode==='offline'?'本机服务尚未连接':'本机连接正常'
  assert.equal(await page.locator('#status-title').textContent(),expected)
  pass(mode+' 连接状态正确')
  // Renderer state may arrive before Electron emits ready-to-show.
  const visibleDeadline=Date.now()+5000
  let dimensions
  do {
   dimensions=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];return {visible:w.isVisible(),minimized:w.isMinimized(),title:w.getTitle()}})
   if(dimensions.visible)break
   await new Promise(resolve=>setTimeout(resolve,100))
  } while(Date.now()<visibleDeadline)
  assert.equal(dimensions.visible,true);assert.equal(dimensions.minimized,false);assert.equal(dimensions.title,'南网连接器')
  pass(mode+' 窗口直接可见且未最小化')
  assert.equal(await page.getByRole('button',{name:'打开官网',exact:true}).isEnabled(),true)
  await app.evaluate(({shell})=>{globalThis.websiteCalls=[];shell.openExternal=async url=>{globalThis.websiteCalls.push(url)}})
  await page.getByRole('button',{name:'打开官网',exact:true}).click()
  await page.getByText('已请求默认浏览器打开官网。').waitFor()
  assert.deepEqual(await app.evaluate(()=>globalThis.websiteCalls),['https://wyf-cloud.github.io/nanwang-performance-assistant/'])
  pass(mode+' 点击官网按钮打开固定平台地址')
  if(mode==='ready'){
   const documents=path.join(out,'device-report-documents')
   await mkdir(documents,{recursive:true})
   await app.evaluate(({app},folder)=>app.setPath('documents',folder),documents)
   const exportButton=page.getByRole('button',{name:'导出设备绑定码到记事本',exact:true})
   assert.equal(await exportButton.isEnabled(),true)
   await exportButton.click()
   await page.getByText('设备信息已在记事本中打开，请将报告文件发送给管理员。',{exact:true}).waitFor({timeout:20000})
   const reportDir=path.join(documents,'南网业绩助手设备绑定信息')
   const files=(await readdir(reportDir)).filter(file=>file.endsWith('.txt'))
   assert.equal(files.length,1)
   const text=await readFile(path.join(reportDir,files[0]),'utf8')
   assert.equal(text.charCodeAt(0),0xFEFF)
   assert.match(text,/CPU序列号（(?:ProcessorId|SerialNumber)）：[A-Z0-9._-]+/)
   assert.match(text,/[A-F0-9]{2}(?:-[A-F0-9]{2}){5}/)
   pass('点击导出按钮后已实际读取设备、保存带UTF-8 BOM的报告并启动记事本')
   await page.screenshot({path:path.join(out,'window-ready.png')})
   await app.evaluate(({shell})=>{shell.openExternal=async()=>{throw Error('test failure')}})
   await page.getByRole('button',{name:'打开官网',exact:true}).click()
   await page.getByText('官网打开失败，请检查默认浏览器设置后重试。').waitFor()
   pass('官网打开失败显示中文提示')
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].minimize())
   const second=spawn(executablePath,[],{env,windowsHide:true,stdio:'ignore'})
   await page.waitForFunction(()=>true)
   let restored=false
   for(let i=0;i<35;i++){const value=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized());if(!value){restored=true;break}await new Promise(resolve=>setTimeout(resolve,100))}
   assert.equal(restored,true)
   pass('重复打开会恢复已最小化的同一窗口')
   await new Promise(resolve=>{if(second.exitCode!==null)return resolve();second.once('close',resolve);setTimeout(resolve,2500)})
  }
  if(mode==='legacy')await page.screenshot({path:path.join(out,'window-legacy.png')})
  if(mode==='start'){
   const health=await(await fetch('http://127.0.0.1:'+port+'/health')).json()
   assert.equal(health.connectorVersion,manifest.version);assert.equal(health.managed,true)
   pass('桌面窗口实际启动内置服务成功')
  }
 }finally{
  if(app)await app.close()
  if(server)await new Promise(resolve=>server.close(resolve))
 }
 if(mode==='start'){
  let closed=false
  for(let i=0;i<30;i++){try{await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(500)})}catch{closed=true;break}await new Promise(resolve=>setTimeout(resolve,100))}
  assert.equal(closed,true)
  pass('关闭测试窗口后仅释放自身启动的隔离服务')
 }
}
await writeFile(path.join(out,'result.json'),JSON.stringify({passed:checks.length,checks,payload},null,2)+'\n')
console.log(JSON.stringify({passed:checks.length,reportDir:out}))
