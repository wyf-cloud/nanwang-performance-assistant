import vm from 'node:vm'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {describe,it,expect,vi} from 'vitest'
import {buildPageHelper,createPlatformMessenger,createPageHelperLoader,createReloadablePlatformMessenger} from '../tools/platform-messenger.mjs'

function fixture(){
 const realm=vm.createContext({location:{hostname:'www.bidding.csg.cn'},window:{},Promise})
 const page={url:()=> 'https://www.bidding.csg.cn:9090/form',isClosed:()=>false,evaluate:vi.fn(async(value,arg)=>{
  if(typeof value==='string')return vm.runInContext(value,realm)
  realm.argument=arg
  return vm.runInContext(`(${value.toString()})(argument)`,realm)
 })}
 const setCurrentPage=vi.fn()
 const helperSource=`window.installs=(window.installs||0)+1;let busy=false;window.calls=0;window.__nwDraftHandle=async command=>{if(busy)throw Error('busy');busy=true;try{window.calls++;if(command.op==='hold')await window.pending;if(command.op==='save')throw Error('save result uncertain');return command.op}finally{busy=false}};`
 const bridge=createPlatformMessenger({helperSource,getContext:()=>({}),getCurrentPage:()=>page,setCurrentPage,pageById:id=>id==='page-1'?page:undefined})
 return {realm,page,bridge,setCurrentPage}
}

describe('平台页面控制程序初始化',()=>{
 it('打包真实表单控制程序',async()=>{
  expect(await buildPageHelper()).toContain('window.__nwDraftHandle')
 })
 it('给已打开但缺少控制程序的文档补加载，重复连接复用同一个控制程序',async()=>{
  const {realm,bridge,setCurrentPage,page}=fixture()
  expect(realm.window.__nwDraftHandle).toBeUndefined()
  expect(await bridge.message({pageId:'page-1',op:'info'})).toEqual({data:'info'})
  const run=realm.window.__nwDraftHandle
  await bridge.message({pageId:'page-1',op:'info'})
  expect(realm.window.installs).toBe(1)
  expect(realm.window.__nwDraftHandle).toBe(run)
  expect(setCurrentPage).toHaveBeenLastCalledWith(page)
 })
 it('页面控制程序丢失后可再次补加载',async()=>{
  const {realm,bridge}=fixture()
  await bridge.message({op:'info'})
  delete realm.window.__nwDraftHandle
  await bridge.message({op:'info'})
  expect(realm.window.installs).toBe(2)
 })
 it('并发请求保留控制程序的忙碌锁',async()=>{
  const {realm,bridge}=fixture()
  let release
  realm.window.pending=new Promise(resolve=>{release=resolve})
  const first=bridge.message({op:'hold'})
  await vi.waitFor(()=>expect(realm.window.calls).toBe(1))
  await expect(bridge.message({op:'info'})).rejects.toThrow('busy')
  expect(realm.window.installs).toBe(1)
  release()
  expect(await first).toEqual({data:'hold'})
 })
 it('业务命令报错后保持单次执行',async()=>{
  const {realm,bridge}=fixture()
  await expect(bridge.message({op:'save'})).rejects.toThrow('save result uncertain')
  expect(realm.window.calls).toBe(1)
  expect(realm.window.installs).toBe(1)
 })
 it('字段定位错误跨页面调用保留诊断，失败命令只执行一次',async()=>{
  const {realm,bridge,page}=fixture()
  await bridge.message({op:'info'})
  realm.window.__nwDraftHandle=async()=>{
   realm.window.calls++
   throw Object.assign(Error('开票日期 匹配到 2 项，需核对页面'),{fieldDiagnostic:{field:'开票日期',stage:'match',labelCount:2,candidateCount:2}})
  }
  const before=realm.window.calls
  await expect(bridge.message({op:'invoice'})).rejects.toMatchObject({message:'开票日期 匹配到 2 项，需核对页面',fieldDiagnostic:{field:'开票日期',stage:'match',labelCount:2,candidateCount:2}})
  expect(realm.window.calls-before).toBe(1)
  expect(page.evaluate).toHaveBeenCalledTimes(4)
 })
 it('已打开文档的旧控制程序被新版本替换后再分发命令',async()=>{
  const {realm,bridge}=fixture()
  realm.window.__nwDraftHandle=async()=>{throw Error('old helper must not run')}
  realm.window.__nwDraftVersion='previous-version'
  expect(await bridge.message({op:'info'})).toEqual({data:'info'})
  expect(realm.window.__nwDraftVersion).toBe(bridge.helperVersion)
  expect(realm.window.installs).toBe(1)
 })
 it('跳转到其他站点时在命令执行前停止',async()=>{
  const {realm,bridge,page}=fixture()
  const evaluate=page.evaluate
  page.evaluate=vi.fn(async(value,arg)=>{const result=await evaluate(value,arg);if(typeof value==='string')realm.location.hostname='example.com';return result})
  await expect(bridge.message({op:'save'})).rejects.toThrow('平台页面已切换')
  expect(realm.window.calls).toBe(0)
 })
 it('初始化脚本跳过其他站点',async()=>{
  const {realm,bridge}=fixture()
  realm.location.hostname='example.com'
  expect(vm.runInContext(bridge.initScript,realm)).toBe(false)
  expect(realm.window.installs).toBeUndefined()
 })
 it('页面已关闭或不存在时停止',async()=>{
  const {bridge,page}=fixture()
  await expect(bridge.message({pageId:'missing',op:'info'})).rejects.toThrow('所选平台页面已关闭')
  page.isClosed=()=>true
  await expect(bridge.message({op:'info'})).rejects.toThrow('所选平台页面已关闭')
 })
})


describe('运行中的表单控制程序更新',()=>{
 it('源码未变化复用构建，导入文件变化也重新构建',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'nw-helper-test-'))
  try{
   const entry=path.join(directory,'entry.ts'),dependency=path.join(directory,'field.ts')
   await writeFile(entry,"import {value} from './field';window.testValue=value")
   await writeFile(dependency,"export const value='before'")
   const load=createPageHelperLoader(entry),first=await load()
   expect(first).toContain('before');expect(await load()).toBe(first)
   await writeFile(dependency,"export const value='after-update'")
   expect(await load()).toContain('after-update')
  }finally{
   if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir()))throw Error('Unexpected test directory')
   await rm(directory,{recursive:true,force:true})
  }
 })
 it('当前标签不关闭，下一条命令替换旧版本且不再执行旧校验',async()=>{
  const {realm,page}=fixture();let source="window.__nwDraftHandle=async()=>{throw Error('old category guard')}"
  const bridge=await createReloadablePlatformMessenger({loadHelper:async()=>source,getContext:()=>({}),getCurrentPage:()=>page,setCurrentPage(){},pageById:()=>page})
  await expect(bridge.message({op:'lookup'})).rejects.toThrow('old category guard')
  const old=bridge.helperVersion
  source="window.__nwDraftHandle=async command=>({op:command.op,updated:true})"
  expect(await bridge.message({op:'lookup'})).toEqual({data:{op:'lookup',updated:true}})
  expect(bridge.helperVersion).not.toBe(old)
  expect(realm.window.__nwDraftVersion).toBe(bridge.helperVersion)
 })
 it('保存未结束时维持同一控制程序与忙碌锁，结束后更新但不重发保存',async()=>{
  const {realm,page}=fixture();let release,source="let busy=false;window.saves=0;window.__nwDraftHandle=async command=>{if(busy)throw Error('busy');busy=true;try{if(command.op==='save'){window.saves++;await window.pending}return command.op}finally{busy=false}}"
  realm.window.pending=new Promise(resolve=>{release=resolve})
  const bridge=await createReloadablePlatformMessenger({loadHelper:async()=>source,getContext:()=>({}),getCurrentPage:()=>page,setCurrentPage(){},pageById:()=>page})
  const original=bridge.helperVersion,save=bridge.message({op:'save'})
  await vi.waitFor(()=>expect(realm.window.saves).toBe(1))
  source="window.__nwDraftHandle=async()=> 'updated'"
  await bridge.refresh();expect(bridge.helperVersion).toBe(original)
  await expect(bridge.message({op:'lookup'})).rejects.toThrow('busy')
  release();expect(await save).toEqual({data:'save'})
  expect(await bridge.message({op:'info'})).toEqual({data:'updated'})
  expect(realm.window.saves).toBe(1)
 })
 it('构建失败时不执行业务命令，修正后继续且不重复保存',async()=>{
  const {realm,page}=fixture();let broken=false
  const bridge=await createReloadablePlatformMessenger({loadHelper:async()=>{if(broken)throw Error('build failed');return 'window.__nwDraftHandle=async command=>{window.calls=(window.calls||0)+1;return command.op}'},getContext:()=>({}),getCurrentPage:()=>page,setCurrentPage(){},pageById:()=>page})
  broken=true
  await expect(bridge.message({op:'save'})).rejects.toThrow('build failed')
  expect(realm.window.calls).toBeUndefined()
  broken=false
  expect(await bridge.message({op:'save'})).toEqual({data:'save'})
  expect(realm.window.calls).toBe(1)
 })
})

// Business errors cross page.evaluate as data, keeping browser stack traces out of the UI.
it('普通业务异常保留结构状态并保持单次执行',async()=>{
 const {realm,bridge}=fixture()
 await bridge.message({op:'info'})
 realm.window.__nwDraftHandle=async()=>{realm.window.calls++;throw Object.assign(Error('等待发票窗口关闭'),{uiDiagnostic:{stage:'invoice',dialogCount:1,invoiceFrames:1,detailFrames:0,loadingCount:0}})}
 const before=realm.window.calls
 await expect(bridge.message({op:'invoice'})).rejects.toMatchObject({message:'等待发票窗口关闭',uiDiagnostic:{stage:'invoice',dialogCount:1,invoiceFrames:1,detailFrames:0,loadingCount:0}})
 expect(realm.window.calls-before).toBe(1)
})


describe('连接器预打包表单程序',()=>{
 it('读取预打包程序时不需要存在 TypeScript 源码，更新文件后可读取新内容',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'nw-prebuilt-helper-'))
  try{
   const helperFile=path.join(directory,'page-helper.js')
   await writeFile(helperFile,'window.__nwDraftHandle=async()=>"first"')
   const load=createPageHelperLoader(path.join(directory,'source-not-installed.ts'),{helperFile})
   expect(await load()).toContain('first')
   await writeFile(helperFile,'window.__nwDraftHandle=async()=>"next"')
   expect(await load()).toContain('next')
   await writeFile(helperFile,'   ')
   await expect(load()).rejects.toThrow('表单程序文件为空')
   await writeFile(helperFile,'window.__nwDraftHandle=async()=>"repaired"')
   expect(await load()).toContain('repaired')
  }finally{
   if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir()))throw Error('Unexpected test directory')
   await rm(directory,{recursive:true,force:true})
  }
 })
 it('预打包文件丢失时停止，不回退到其他版本',async()=>{
  const load=createPageHelperLoader(undefined,{helperFile:path.join(os.tmpdir(),'missing-nw-helper-'+process.pid+'.js')})
  await expect(load()).rejects.toMatchObject({code:'ENOENT'})
 })
})
