import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {it,expect,vi} from 'vitest'

it('隔离测试端口上的健康检查报告版本，保留来源和登录校验，不启动浏览器',async()=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'nw-connector-health-'))
 let child
 try{
  const helper=path.join(directory,'page-helper.js')
  await writeFile(helper,'window.__nwDraftHandle=async()=>({fixture:true})')
  const probe=net.createServer()
  await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve)})
  const port=probe.address().port
  await new Promise((resolve,reject)=>probe.close(error=>error?reject(error):resolve()))
  child=spawn(process.execPath,['tools/browser-bridge.mjs'],{
   cwd:process.cwd(),windowsHide:true,stdio:['ignore','pipe','pipe'],
   env:{...process.env,NW_BRIDGE_PORT:String(port),NW_HELPER_FILE:helper,NW_CONNECTOR_VERSION:'1.0.0-test',NW_CONNECTOR_MANAGED:'1',VITE_SUPABASE_URL:'https://fixture.invalid',VITE_SUPABASE_PUBLISHABLE_KEY:'fixture-public-key'}
  })
  let diagnostic=''
  child.stdout.on('data',data=>{diagnostic+=data.toString()})
  child.stderr.on('data',data=>{diagnostic+=data.toString()})
  const base='http://127.0.0.1:'+port
  let health
  await vi.waitFor(async()=>{
   if(child.exitCode!==null)throw Error('Test bridge exited: '+diagnostic)
   health=await fetch(base+'/health',{signal:AbortSignal.timeout(1000)})
   expect(health.status).toBe(200)
  },{timeout:10000,interval:100})
  const body=await health.json()
  expect(body).toMatchObject({ok:true,product:'nanwang-connector',connectorVersion:'1.0.0-test',managed:true,diagnosticVersion:2,helperReload:true,opened:false,pageCount:0})
  expect(body.helperVersion).toMatch(/^[a-f0-9]{64}$/)
  expect(body).not.toHaveProperty('profileDir')
  expect(body).not.toHaveProperty('access_token')
  const trustedOrigin='https://wyf-cloud.github.io'
  const trusted=await fetch(base+'/health',{headers:{origin:trustedOrigin}})
  expect(trusted.headers.get('access-control-allow-origin')).toBe(trustedOrigin)
  const denied=await fetch(base+'/health',{headers:{origin:'https://other.example'}})
  expect(denied.status).toBe(403)
  expect(denied.headers.get('access-control-allow-origin')).toBeNull()
  const session=await fetch(base+'/api/browser/status',{headers:{origin:trustedOrigin}})
  expect(session.status).toBe(401)
  expect((await session.json()).error).toContain('登录')
  const preflight=await fetch(base+'/api/browser/open',{method:'OPTIONS',headers:{origin:trustedOrigin,'access-control-request-method':'POST','access-control-request-private-network':'true'}})
  expect(preflight.status).toBe(204)
  expect(preflight.headers.get('access-control-allow-private-network')).toBe('true')
 }finally{
  if(child&&child.exitCode===null&&child.signalCode===null){
   const exited=once(child,'exit')
   child.kill()
   await exited
  }
  if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir()))throw Error('Unexpected test directory')
  await rm(directory,{recursive:true,force:true})
 }
},20000)
