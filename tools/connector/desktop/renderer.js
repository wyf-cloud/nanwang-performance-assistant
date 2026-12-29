const byId=id=>document.getElementById(id)
const refreshButton=byId('refresh')
function render(state){
  byId('status-title').textContent=state.title
  byId('status-message').textContent=state.message
  byId('status-dot').className='dot '+state.kind
  byId('version').textContent=state.version?'v'+state.version:''
  byId('port').textContent=state.port?':'+state.port:':5174'
  refreshButton.disabled=state.kind==='checking'
  refreshButton.textContent=state.kind==='checking'?'正在检查…':'重新检查连接'
}
async function action(run,message,failure){
  byId('feedback').textContent=''
  try{const result=await run();byId('feedback').textContent=result?.ok===false?(result.message||failure):message}catch{byId('feedback').textContent=failure}
}
byId('open-website').addEventListener('click',()=>action(()=>window.connector.openWebsite(),'已请求默认浏览器打开官网。','官网未打开。请检查 Windows 默认浏览器设置，再点击“打开官网”。'))
byId('open-logs').addEventListener('click',()=>action(()=>window.connector.openLogs(),'','日志目录未打开。请检查当前 Windows 账号的文件夹访问权限，再重新打开连接器。'))
byId('export-device').addEventListener('click',async()=>{
 const button=byId('export-device');button.disabled=true;button.textContent='正在读取设备信息…'
 try{await action(()=>window.connector.exportDeviceInfo(),'设备信息已在记事本中打开，请将报告文件发送给管理员。','绑定码导出中断。请先在“文档”中查看“南网业绩助手设备绑定信息”目录，未生成文件时再导出。')}
 finally{button.disabled=false;button.textContent='导出设备绑定码到记事本'}
})
refreshButton.addEventListener('click',()=>action(async()=>{render(await window.connector.refresh())},'','未能读取连接状态。请重新打开连接器，点击“重新检查连接”。'))
window.connector.onState(render)
window.connector.getState().then(render).catch(()=>{byId('feedback').textContent='连接状态读取失败，请重新打开连接器窗口。'})
