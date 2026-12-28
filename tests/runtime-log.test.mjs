import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {describe,it,expect} from 'vitest'
import {traceOperation} from '../tools/runtime-log.mjs'
describe('脱敏运行状态诊断',()=>{
 it('仅记录单元格等待计数和枚举原因，保留操作错误分类',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'nw-runtime-cell-'))
  try{
   for(const cell of [{attempts:6,waitMs:20022,reason:'editor',reopens:3,text:'PRIVATE'},{attempts:-1,waitMs:'PRIVATE',reason:'PRIVATE'}]){
    const run=async()=>{throw Object.assign(Error('PRIVATE'),{uiDiagnostic:{stage:'invoice',cell}})}
    await expect(traceOperation({op:'invoice'},'','test',run,directory)).rejects.toMatchObject({status:422})
   }
   const log=await readFile(path.join(directory,(await readdir(directory))[0]),'utf8')
   expect(log).not.toContain('PRIVATE')
   expect(log.trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.ui).map(row=>row.ui.cell)).toEqual([
    {attempts:6,waitMs:20022,reason:'editor',reopens:3},{attempts:0,waitMs:0,reason:'other'}
   ])
  }finally{
   if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir()))throw Error('Unexpected test directory')
   await rm(directory,{recursive:true,force:true})
  }
 })
 it('记录阶段和窗口计数，不记录发票、联系人和任意错误原文',async()=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'nw-runtime-ui-'))
  try{
   const error=Object.assign(Error('PRIVATE-INVOICE-CONTENT'),{uiDiagnostic:{stage:'confirmInvoice',dialogCount:2,invoiceFrames:1,detailFrames:0,loadingCount:1,invoiceNumber:'PRIVATE-NUMBER',contact:'PRIVATE-CONTACT'}})
   await expect(traceOperation({op:'confirmInvoice'},'https://www.bidding.csg.cn:9090/gmp/ResourceSupportingMaterialsPrfEdit.html?PRIVATE-QUERY','test-helper',async()=>{throw error},directory)).rejects.toThrow(/\[日志 /)
   const rows=(await import('node:fs/promises')).readdir(directory)
   const log=await readFile(path.join(directory,(await rows)[0]),'utf8')
   expect(log).not.toContain('PRIVATE')
   const last=JSON.parse(log.trim().split('\n').at(-1))
   expect(last).toMatchObject({op:'confirmInvoice',status:'error',ui:{stage:'confirmInvoice',dialogCount:2,invoiceFrames:1,detailFrames:0,loadingCount:1}})
  }finally{
   if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir()))throw Error('Unexpected test directory')
   await rm(directory,{recursive:true,force:true})
  }
 })
})
