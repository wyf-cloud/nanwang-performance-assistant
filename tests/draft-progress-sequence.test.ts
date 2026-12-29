import {describe,it,expect} from 'vitest'
import {execute,type Port,type Job} from '../src/jobs'
import {createProgress,applyProgress,finishProgress,progressTotals,DraftPauseError,type ProgressUpdate} from '../src/draft-progress'
const job=(id:string,invoiceCount=2):Job=>({ht:'HT'+id,yj:'YJ'+id,name:'合同'+id,category:'test',fields:{},files:{},invoices:Array.from({length:invoiceCount},(_,i)=>({id:'FP'+id+i,number:'0000'+id+i,code:'',fields:{},lines:[{名称:'测试'}],files:{}}))})
function fixture(options:{existing?:boolean,failAt?:string,pauseAt?:string}={}){
 const jobs=[job('01'),job('02',1)],updates:ProgressUpdate[]=[],calls:string[]=[],events:string[]=[]
 let p=createProgress(jobs,'scope','录入所有合同','run'),pause=false
 const port:Port={
  async progress(u){updates.push(u);p=applyProgress(p,u);if(u.phase===options.pauseAt)pause=true},
  guard(){if(pause)throw new DraftPauseError()},async record(_j,_item,state){events.push(state)},async files(){return {}},
  async navigate(op){calls.push(op);if(options.failAt===op)throw Error('平台保存结果异常')},
  async call(op){calls.push(op);if(options.failAt===op)throw Error('平台保存结果异常');return ['lookup','findInvoice'].includes(op)?!!options.existing:true}
 }
 return {jobs,port,updates,calls,events,progress:()=>p}
}
describe('真实执行器驱动进度顺序',()=>{
 it('多合同多发票新增完整执行，完成只在返回列表后产生',async()=>{
  const f=fixture();await execute(f.port,f.jobs)
  expect(progressTotals(f.progress())).toMatchObject({contracts:2,invoices:3,completedContracts:2,completedInvoices:3,percent:99})
  const phases=f.updates.map(u=>u.phase)
  expect(phases).toEqual(['lookup-contract','open-contract','fill-contract','save-contract','save-contract','lookup-invoice','fill-invoice','save-invoice','save-invoice','lookup-invoice','fill-invoice','save-invoice','save-invoice','save-draft','return-list','contract-complete','lookup-contract','open-contract','fill-contract','save-contract','save-contract','lookup-invoice','fill-invoice','save-invoice','save-invoice','save-draft','return-list','contract-complete'])
  const done=finishProgress(applyProgress(f.progress(),{report:'ready'}));expect(progressTotals(done).percent).toBe(100)
  expect(f.calls.filter(c=>c==='back')).toHaveLength(2);expect(f.events.filter(c=>c==='已完成')).toHaveLength(2)
 })
 it('已有合同和发票只核对，业务调用不增加写操作',async()=>{
  const f=fixture({existing:true});await execute(f.port,f.jobs,true)
  expect(progressTotals(f.progress())).toMatchObject({completedContracts:2,completedInvoices:3})
  expect(f.calls).not.toEqual(expect.arrayContaining(['contract','invoice','confirmInvoice','save']))
  expect(f.updates.map(u=>u.phase)).toContain('verify-contract');expect(f.updates.map(u=>u.phase)).toContain('verify-invoice')
 })
 it('仅核对缺少发票停止，当前票和合同均不计入完成',async()=>{
  const f=fixture({existing:true}),call=f.port.call
  f.port.call=async(op,data)=>op==='findInvoice'?false:call(op,data)
  await expect(execute(f.port,f.jobs,true)).rejects.toThrow('仅核对模式')
  expect(f.progress().status).toBe('attention');expect(f.progress().currentInvoiceId).toBe('FP010')
  expect(progressTotals(f.progress())).toMatchObject({completedContracts:0,completedInvoices:0})
 })
 it.each(['contract','confirmInvoice','back'])('平台 %s 失败保留当前步骤且不提前完成',async failAt=>{
  const f=fixture({failAt});await expect(execute(f.port,f.jobs)).rejects.toThrow('平台保存结果异常')
  expect(f.progress().status).toBe('attention');expect(progressTotals(f.progress()).completedContracts).toBe(0)
  if(failAt==='confirmInvoice')expect(progressTotals(f.progress()).completedInvoices).toBe(0)
  expect(f.updates.at(-1)?.outcome).toBe('attention');expect(f.events.at(-1)).toBe('暂停待核实')
 })
 it('暂停与平台错误区分，之前的完成节点保留',async()=>{
  const f=fixture({pauseAt:'lookup-invoice'});await expect(execute(f.port,f.jobs)).rejects.toThrow(DraftPauseError)
  expect(f.progress().status).toBe('paused');expect(f.progress().jobs[0].contractVerified).toBe(true)
  expect(progressTotals(f.progress()).completedInvoices).toBe(0);expect(f.calls).not.toContain('invoice')
 })
 it('单份试录只统计选中合同，已处理平台记录依旧先回读核对',async()=>{
  const f=fixture({existing:true}),single=[f.jobs[1]]
  let p=createProgress(single,'scope','录入选中的合同','run')
  f.port.progress=u=>{p=applyProgress(p,u)}
  await execute(f.port,single,false,f.jobs)
  expect(progressTotals(p)).toMatchObject({contracts:1,invoices:1,completedContracts:1,completedInvoices:1})
  expect(f.calls).toContain('readContract');expect(f.calls).toContain('verifyInvoice')
 })
})

it.each(['uploaded','present','readonly'])('已有票证明材料：%s',async status=>{
 const f=fixture({existing:true}),call=f.port.call,proof='销售方名称不一致证明材料'
 f.jobs[0].invoices[0].files[proof]=['说明.pdf']
 f.port.files=async group=>{expect(group).toEqual({[proof]:['说明.pdf']});return {}}
 f.port.call=async(op,d)=>{const result=await call(op,d);return op==='completeInvoiceProof'?status:result}
 await execute(f.port,f.jobs,status==='readonly')
 expect(f.calls.includes('completeInvoiceProof')).toBe(status!=='readonly')
 expect(f.events.includes('已补传销售方证明')).toBe(status==='uploaded')
 expect(f.calls.filter(x=>x==='save')).toHaveLength(status==='uploaded'?1:0)
 expect(f.calls).not.toContain('invoice')
 if(status==='uploaded')expect(f.calls.slice(f.calls.indexOf('completeInvoiceProof'),f.calls.indexOf('completeInvoiceProof')+2)).toEqual(['completeInvoiceProof','verifyInvoice'])
})
