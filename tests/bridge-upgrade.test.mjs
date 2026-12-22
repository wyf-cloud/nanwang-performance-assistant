import {readFile,writeFile,unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {describe,expect,it} from 'vitest'
const source=await readFile(new URL('../tools/upgrade-idle-bridge.ps1',import.meta.url),'utf8')
const probe=source.slice(0,source.indexOf('function Get-ListenerId'))
async function run(health,{legacy=false,status="@{profileDir=$expectedProfile;opened=$false;pages=@();diagnosticVersion=2;currentPageId=''}"}={}){
 const file=join(tmpdir(),'nw-probe-'+randomUUID()+'.ps1')
 const script=`$env:LOCALAPPDATA = 'C:\fixture'
${probe}
function Invoke-RestMethod { param($Uri,$TimeoutSec,$MaximumRedirection)
if ($Uri -like '*/health') { ${legacy?"throw 'legacy endpoint missing'":`return ${health}`} }
return ${status}
}
Confirm-IdleBridge
Write-Output 'PROBE_PASSED'
`
 try{
  await writeFile(file,script)
  const result=spawnSync('powershell.exe',['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',file],{encoding:'utf8',windowsHide:true,timeout:10000})
  if(result.error)throw result.error
  return {code:result.status,text:result.stdout+result.stderr}
 }finally{await unlink(file)}
}
describe.skipIf(process.platform!=='win32')('idle bridge upgrade probe',()=>{
 it('accepts an idle authenticated bridge with an Int32 page count',async()=>{
  const result=await run('@{ok=$true;opened=$false;diagnosticVersion=2;pageCount=[int]0}')
  expect(result.code).toBe(0);expect(result.text).toContain('PROBE_PASSED')
 })
 it('accepts the Int64 count returned by newer PowerShell JSON readers',async()=>{
  expect((await run('@{ok=$true;opened=$false;diagnosticVersion=2;pageCount=[long]0}')).code).toBe(0)
 })
 it('preserves a bridge with an open browser',async()=>{
  expect((await run('@{ok=$true;opened=$true;diagnosticVersion=2;pageCount=[int]3}')).code).toBe(3)
 })
 it('rejects malformed and negative page counts',async()=>{
  for(const count of ["'0'",'-1'])expect((await run(`@{ok=$true;opened=$false;diagnosticVersion=2;pageCount=${count}}`)).code).toBe(4)
 })
 it('rejects a health response with an invalid open flag',async()=>{
  expect((await run("@{ok=$true;opened='false';diagnosticVersion=2;pageCount=0}")).code).toBe(4)
 })
 it('keeps compatibility with an idle legacy bridge',async()=>{
  expect((await run('',{legacy:true})).code).toBe(0)
 })
 it('preserves open legacy browser pages',async()=>{
  expect((await run('',{legacy:true,status:"@{profileDir=$expectedProfile;opened=$true;pages=@('page');diagnosticVersion=2;currentPageId='page'}"})).code).toBe(3)
 })
})
