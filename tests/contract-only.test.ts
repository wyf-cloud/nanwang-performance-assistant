import {expect,it} from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {flowFixture} from '../tools/flow-fixture'
import {audit,bookBytes,recheck,replace,write,type Root} from '../src/library'
import {load,output,summary} from '../src/excel'
import {dirs,tabs,title} from '../src/model'
import {batchKey} from '../src/runner'
import {assertDraftQueue,bindPreparedJobs,execute,type Port} from '../src/jobs'
import {applyProgress,createProgress,finishProgress,progressSteps,progressTotals} from '../src/draft-progress'

// Fail on opening a non-contract attachment folder, not just on reading its contents.
function contractsOnly(root:Root,unexpected:string[]):Root{
 const open=root.getDirectoryHandle.bind(root)
 root.getDirectoryHandle=async(name,options)=>{
  if(dirs.slice(1).includes(name)){
   unexpected.push(name)
   throw Error('不应打开目录：'+name)
  }
  return contractsOnly(await open(name,options),unexpected)
 }
 return root
}

it('仅合同：忽略错误的两张发票表，旧版附件及项目目录均不读取发票，仍检查合同原件',async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'nw-only-contracts-'))
 try{
  const {root,c}=await flowFixture(folder),w=await load(await bookBytes(root))
  const first='01_项目数据/项目甲/01_合同附件/合同.pdf'
  const second='01_项目数据/项目乙/01_合同附件/合同.pdf'
  // 项目甲没有发票目录，项目乙的发票没有查验截图。
  await write(root,first,'A');await write(root,second,'B')
  await write(root,'01_项目数据/项目乙/02_发票附件/发票_01/01_发票附件/发票.pdf','invoice')
  w.getWorksheet(tabs[0])!.getCell('L2').value=first
  w.getWorksheet(tabs[0])!.getCell('L3').value=second
  w.getWorksheet(tabs[1])!.getCell('C2').value=123
  w.getWorksheet(tabs[2])!.getCell('A2').value='无效关联'
  const original=await output(w)
  await replace(root,title,original)
  const unexpected:string[]=[],guarded=contractsOnly(root,unexpected)
  const o=await audit(guarded,c,undefined,'contract-only')
  expect(o.issues).toEqual([])
  expect(o.pass).toBe(true)
  expect(o.rows.slice(2)).toEqual([[],[],[]])
  expect(o.preparedJobs?.map(j=>j.invoices)).toEqual([[],[]])
  expect(o.preparedJobs?.map(j=>Object.values(j.files).flat())).toEqual([[first],[second]])
  expect(o.attachments.every(a=>a.path.includes(dirs[0]))).toBe(true)
  expect(summary(o).some(([name])=>name===tabs[1]||name===tabs[2])).toBe(false)
  expect(Buffer.compare(await bookBytes(root),original)).toBe(0)
  expect(batchKey(o)).not.toBe(batchKey({...o,contractOnly:undefined}))
  await fs.writeFile(path.join(folder,dirs[1],'HT0001','FP000001.pdf'),'changed')
  await recheck(guarded,c,o)
  expect(unexpected).toEqual([])
  await fs.unlink(path.join(folder,first))
  await expect(recheck(guarded,c,o)).rejects.toThrow(first)
  const failed=await audit(guarded,c,undefined,'contract-only')
  expect(failed.pass).toBe(false)
  expect(failed.issues.some(i=>i.sheet===tabs[0]&&i.context.path===first)).toBe(true)
  expect(failed.issues.every(i=>i.sheet===tabs[0])).toBe(true)
  expect(unexpected).toEqual([])
 }finally{await fs.rm(folder,{recursive:true,force:true})}
},30000)

it('仅合同：新合同只保存一次就返回下一个；已有合同只核对，绝不进入发票页',async()=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'nw-only-queue-'))
 try{
  const {root,c}=await flowFixture(folder)
  const o=await audit(root,c,undefined,'contract-only')
  const jobs=bindPreparedJobs(o.preparedJobs!,'测试品类')
  const batch=assertDraftQueue(o,'测试品类',jobs)
  expect(batch).toHaveLength(2)
  const calls:string[]=[],uploads:string[]=[]
  let existing=false
  let progress=createProgress(jobs,'key','录入所有合同','run')
  const port:Port={
   guard(){},async record(){},progress(update){progress=applyProgress(progress,update)},
   async call(op){calls.push(op);if(op==='lookup')return existing;return true},
   async navigate(op,_data,next){calls.push(op+':'+next)},
   async files(group){uploads.push(...Object.values(group).flat());return {}}
  }
  await execute(port,jobs,false,batch)
  const unit=['lookup','open:edit','contract','save:edit','back:list']
  expect(calls).toEqual([...unit,...unit])
  expect(uploads).toEqual(['01_合同附件/HT0001/合同.pdf','01_合同附件/HT0002/合同.pdf'])
  progress=finishProgress(applyProgress(progress,{report:'ready'}))
  expect(progressTotals(progress)).toMatchObject({percent:100,invoices:0,completedContracts:2})
  expect(progressSteps(progress).every(step=>step.state==='done'&&!step.label.includes('发票'))).toBe(true)
  existing=true;calls.length=0;uploads.length=0
  await execute(port,jobs,true,batch)
  const check=['lookup','open:edit','readContract','back:list']
  expect(calls).toEqual([...check,...check])
  expect(uploads).toEqual([])
 }finally{await fs.rm(folder,{recursive:true,force:true})}
},30000)
