import {describe,it,expect} from 'vitest'
import {createProgress,applyProgress,progressTotals,finishProgress,requestProgressPause,restoreProgress,progressMessage,progressSteps,formatElapsed,type DraftProgress} from '../src/draft-progress'
import type {Job} from '../src/jobs'
const invoice=(id:string)=>({id,number:'12345678901234567890',code:'',fields:{},lines:[],files:{}})
const job=(id='YJ01',ht='HT01'):Job=>({yj:id,ht,name:'设备销售合同',category:'测试',fields:{},files:{},invoices:[invoice('FP01'),invoice('FP02')]})
const create=()=>createProgress([job(),job('YJ02','HT02')],'application-scope','录入所有合同','run-01',1000)
describe('草稿录入进度',()=>{
 it('固定本次选中队列，进度初值为零，快照只保留票号尾号',()=>{
  const p=create(),one=createProgress([job()],'s','录入选中的合同','r')
  expect(progressTotals(p)).toEqual({contracts:2,completedContracts:0,invoices:4,completedInvoices:0,percent:0})
  expect(progressTotals(one).contracts).toBe(1)
  expect(JSON.stringify(p)).not.toContain('12345678901234567890')
  expect(p.jobs[0].invoices[0].numberTail).toBe('567890')
 })
 it('按完成节点计数，重复事件和阶段等待不重复增加',()=>{
  let p=create()
  const update={phase:'verify-contract' as const,jobId:'YJ01',contractVerified:true}
  p=applyProgress(p,update,2000);const n=progressTotals(p)
  p=applyProgress(p,update,3000);expect(progressTotals(p)).toEqual(n)
  p=applyProgress(p,{phase:'fill-invoice',jobId:'YJ01',invoiceId:'FP01'},4000)
  expect(progressTotals(p).completedInvoices).toBe(0)
  expect(progressMessage(p)).toContain('第 1 / 2 张发票')
  const saved={phase:'save-invoice' as const,jobId:'YJ01',invoiceId:'FP01',invoiceVerified:true}
  p=applyProgress(applyProgress(p,saved),saved)
  expect(progressTotals(p).completedInvoices).toBe(1)
  expect(progressTotals(p).completedContracts).toBe(0)
 })
 it('相同合同编号的不同业绩使用 yj 标识独立计数，切换合同清空发票位置',()=>{
  let p=createProgress([job(),job('YJ02','HT01')],'s','录入所有合同','r')
  p=applyProgress(p,{phase:'verify-contract',jobId:'YJ01',contractVerified:true})
  p=applyProgress(p,{phase:'verify-invoice',jobId:'YJ01',invoiceId:'FP01',invoiceVerified:true})
  p=applyProgress(p,{phase:'lookup-contract',jobId:'YJ02'})
  expect(p.currentInvoiceId).toBe('');expect(p.jobs[1].contractVerified).toBe(false)
  expect(p.jobs[1].invoices[0].status).toBe('queued')
 })
 it('暂停请求保留当前步骤，在检查点停止前继续呈现实际执行事件',()=>{
  let p=applyProgress(create(),{phase:'fill-invoice',jobId:'YJ01',invoiceId:'FP01'},2000)
  p=requestProgressPause(p,2100)
  expect(p.status).toBe('pausing');expect(p.phase).toBe('fill-invoice')
  p=applyProgress(p,{phase:'save-invoice',jobId:'YJ01',invoiceId:'FP01'},2200)
  expect(p.status).toBe('pausing')
  p=applyProgress(p,{jobId:'YJ01',invoiceId:'FP01',outcome:'paused',detail:'人工暂停'},2300)
  expect(p.status).toBe('paused');expect(p.phase).toBe('save-invoice');expect(p.endedAt).toBe(2300)
  expect(p.jobs[0].invoices[0].status).toBe('paused');expect(progressTotals(p).percent).toBe(0)
 })
 it('报告导出和平台异常分别保存，导出消息不覆盖错误现场',()=>{
  let p=applyProgress(create(),{phase:'save-invoice',jobId:'YJ01',invoiceId:'FP02'})
  p=applyProgress(p,{outcome:'attention',detail:'平台保存结果待核实'})
  p=applyProgress(p,{report:'writing'})
  p=applyProgress(p,{report:'failed',detail:'磁盘写入失败'})
  expect(p.phase).toBe('save-invoice');expect(p.detail).toBe('平台保存结果待核实')
  expect(p.reportError).toBe('磁盘写入失败');expect(p.status).toBe('attention')
 })
 it('队列全部完成但报告未导出时停在99%，导出成功后才完成',()=>{
  let p=create()
  for(const j of p.jobs){
   p=applyProgress(p,{phase:'open-contract',jobId:j.id})
   p=applyProgress(p,{phase:'verify-contract',jobId:j.id,contractVerified:true})
   for(const v of j.invoices)p=applyProgress(p,{phase:'verify-invoice',jobId:j.id,invoiceId:v.id,invoiceVerified:true})
   p=applyProgress(p,{phase:'contract-complete',jobId:j.id})
  }
  expect(progressTotals(p)).toMatchObject({completedContracts:2,completedInvoices:4,percent:99})
  expect(finishProgress(p).status).toBe('attention')
  p=finishProgress(applyProgress(p,{report:'ready'}),5000)
  expect(p.status).toBe('completed');expect(progressTotals(p).percent).toBe(100)
  expect(progressSteps(p).every(x=>x.state==='done')).toBe(true)
 })
 it('刷新恢复执行中任务为中断，保留完成计数、阶段与现场位置',()=>{
  let p=applyProgress(create(),{phase:'verify-contract',jobId:'YJ01',contractVerified:true},2000)
  p=applyProgress(p,{phase:'verify-invoice',jobId:'YJ01',invoiceId:'FP01',invoiceVerified:true},3000)
  p=applyProgress(p,{phase:'fill-invoice',jobId:'YJ01',invoiceId:'FP02'},4000)
  const restored=restoreProgress(p)!
  expect(restored.status).toBe('interrupted');expect(restored.phase).toBe('fill-invoice')
  expect(restored.currentInvoiceId).toBe('FP02');expect(restored.endedAt).toBe(4000)
  expect(progressTotals(restored)).toEqual(progressTotals(p));expect(p.status).toBe('running')
  expect(restored.jobs[0].invoices[1].status).toBe('paused')
 })
 it('完成和已暂停状态可原样恢复，损坏或旧版快照被忽略',()=>{
  const paused=applyProgress(create(),{outcome:'paused',detail:'暂停'})
  expect(restoreProgress(paused)?.status).toBe('paused')
  const completed={...create(),status:'completed' as const,report:'ready' as const}
  expect(restoreProgress(completed)?.status).toBe('completed')
  for(const value of [null,{},[],{...create(),version:2},{...create(),jobs:[{}]},{...create(),status:'bogus'},{...create(),phase:'bogus'},{...create(),endedAt:'broken'}])expect(restoreProgress(value)).toBeUndefined()
 })
 it('仅核对展示核对步骤，耗时有秒和分钟格式',()=>{
  const p={...create(),mode:'仅核对'} as DraftProgress
  expect(progressSteps(p).map(x=>x.label)).toContain('逐张核对发票')
  expect(formatElapsed(65000)).toBe('1 分 5 秒');expect(formatElapsed(-2)).toBe('0 秒')
 })
})
