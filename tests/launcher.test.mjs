import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {describe,it,expect} from 'vitest'

const source=await readFile(new URL('../启动南网业绩助手.bat',import.meta.url),'utf8')
const windows=process.platform==='win32'
async function runLauncher(probes,{install='present'}={}){
 const directory=await mkdtemp(path.join(os.tmpdir(),'nw-launcher-'))
 try{
  let script=source.replace(/\r\n/g,'\n'),index=0
  script=script.replace(/^powershell\.exe .*$/gm,()=>{const n=index++;return `echo PROBE_${n}\ncmd.exe /d /c exit ${probes[n]??99}`})
  script=script.replace(/^where (?:node\.exe|npm\.cmd).*$/gm,'ver >nul')
  script=script.replace(/^node\.exe -e .*$/gm,'ver >nul')
  script=script.replace(/^start "Nanwang Performance Assistant - Browser Bridge".*$/gm,'echo START_BRIDGE')
  script=script.replace(/^start "Nanwang Performance Assistant - Vite".*$/gm,'echo START_VITE')
  script=script.replace(/^start "".*$/gm,'echo OPEN_APP')
  script=script.replace(/^pause$/gm,'echo PAUSED')
  if(install==='present')script=script.replace(/^if exist .* goto :dependencies_ready$/m,'goto :dependencies_ready')
  else{
   script=script.replace(/^if exist .* goto :dependencies_ready$/m,'rem Missing dependencies fixture')
   script=script.replace(/^call npm\.cmd ci$/m,`cmd.exe /d /c exit ${install==='success'?0:1}`)
   script=script.replace(/^if not exist .* goto :dependency_install_failed$/m,'rem Installed dependencies fixture')
   script=script.replace(/^:dependency_install_failed$/m,':dependency_install_failed\necho FAILURE_CWD=%CD%')
  }
  const file=path.join(directory,'launcher.bat')
  await writeFile(file,script.replace(/\n/g,'\r\n'))
  const result=spawnSync('cmd.exe',['/d','/c',file],{encoding:'utf8',cwd:process.cwd(),timeout:15000,windowsHide:true})
  if(result.error)throw result.error
  return {code:result.status,text:result.stdout+result.stderr}
 }finally{await rm(directory,{recursive:true,force:true})}
}

describe('启动器控制流',()=>{
 it('每个标签唯一且所有 goto 目标存在',()=>{
  const labels=[...source.matchAll(/^:([\w_]+)\s*$/gm)].map(m=>m[1].toLowerCase())
  expect(new Set(labels).size).toBe(labels.length)
  for(const match of source.matchAll(/goto\s+:([\w_]+)/gi))expect(labels).toContain(match[1].toLowerCase())
 })
 it.skipIf(!windows)('旧服务仍使用中时保留浏览器并打开本地助手，不停在 pause',async()=>{
  const result=await runLauncher([3,99,0,99,3])
  expect(result.code).toBe(0)
  expect(result.text).toContain('先打开助手')
  expect(result.text).toContain('OPEN_APP')
  expect(result.text).not.toMatch(/START_BRIDGE|PAUSED/)
 })
 it.skipIf(!windows)('旧服务空闲并已核验退出后仅启动一次新服务',async()=>{
  const result=await runLauncher([3,0,0,99,0])
  expect(result.code).toBe(0)
  expect(result.text.match(/START_BRIDGE/g)).toHaveLength(1)
  expect(result.text).toContain('OPEN_APP')
 })
 it.skipIf(!windows)('旧服务身份未知时保留原进程并提示手动处理',async()=>{
  const result=await runLauncher([3,99,0,99,4])
  expect(result.text).toContain('未能自动更新')
  expect(result.text).not.toContain('START_BRIDGE')
  expect(result.text).toContain('OPEN_APP')
 })
 it.skipIf(!windows)('已有两个服务时直接打开助手',async()=>{
  const result=await runLauncher([0,99,0])
  expect(result.code).toBe(0)
  expect(result.text).toContain('OPEN_APP')
  expect(result.text).not.toContain('START_BRIDGE')
  expect(result.text).not.toContain('START_VITE')
 })
 it.skipIf(!windows)('没有服务时启动两项服务并等待就绪',async()=>{
  const result=await runLauncher([1,0,1,0])
  expect(result.code).toBe(0)
  expect(result.text).toContain('START_BRIDGE')
  expect(result.text).toContain('START_VITE')
  expect(result.text).toContain('OPEN_APP')
 })
 it.skipIf(!windows)('浏览器服务端口冲突时进入对应错误分支',async()=>{
  const result=await runLauncher([2])
  expect(result.code).toBe(1)
  expect(result.text).toContain('Port 5174 is responding')
  expect(result.text).not.toContain('Dependencies could not be installed')
  expect(result.text).not.toContain('START_BRIDGE')
 })
 it.skipIf(!windows)('服务启动期间出现端口冲突时进入对应错误分支',async()=>{
  const result=await runLauncher([1,2])
  expect(result.code).toBe(1)
  expect(result.text).toContain('Port 5174 is responding')
 })
 it.skipIf(!windows)('浏览器服务启动超时后停止',async()=>{
  const result=await runLauncher([1,1])
  expect(result.code).toBe(1)
  expect(result.text).toContain('did not become ready within 60 seconds')
  expect(result.text).not.toContain('OPEN_APP')
 })
 it.skipIf(!windows)('网页端口冲突时停止',async()=>{
  const result=await runLauncher([0,99,2])
  expect(result.code).toBe(1)
  expect(result.text).toContain('Port 5173 is responding')
 })
 it.skipIf(!windows)('缺少依赖且安装成功后继续启动',async()=>{
  const result=await runLauncher([0,99,0],{install:'success'})
  expect(result.code).toBe(0)
  expect(result.text).toContain('Installing them now')
  expect(result.text).toContain('OPEN_APP')
 })
 it.skipIf(!windows)('依赖安装失败后恢复工作目录并报告错误',async()=>{
  const result=await runLauncher([],{install:'failure'})
  expect(result.code).toBe(1)
  expect(result.text).toContain('Dependencies could not be installed')
  expect(result.text.toLowerCase()).toContain(('FAILURE_CWD='+process.cwd()).toLowerCase())
  expect(result.text).not.toContain('OPEN_APP')
 })
})


it('只通过不含浏览器页面数据的健康接口复用当前 Bridge',()=>{
 expect(source).toContain('set "BRIDGE_URL=http://%HOST%:%BRIDGE_PORT%/health"')
 expect(source).toContain('$j.ok -eq $true')
 expect(source).toContain('$j.helperReload -eq $true')
 expect(source).toContain('[string]::IsNullOrWhiteSpace([string]$j.helperVersion)')
 expect(source).toContain('StatusCode -eq 404')
})
