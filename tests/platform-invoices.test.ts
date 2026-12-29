import {recognitionTiming,requireRecognitionTiming,type RecognitionTiming} from '../src/recognition-timing'
import {expect,it} from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {flowFixture} from '../tools/flow-fixture'
import {local} from '../tools/local'
import {eventReport} from '../src/runner'
import {audit,bookBytes,replace} from '../src/library'
import {load,output,summary} from '../src/excel'
import {blank,guideInvoiceTypes,tabs,title,type Row} from '../src/model'
import {execute,prepareDraftJobs,type Job,type Port,type EventRow} from '../src/jobs'
import {applyProgress,createProgress,finishProgress} from '../src/draft-progress'

const invoiceType=guideInvoiceTypes[1]
it('南网模式忽略两张发票表的异常值，按合同目录建清单；手动模式仍检查总表',async()=>{
 const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-ocr-'))
 try{
  const {root,c}=await flowFixture(p),w=await load(await bookBytes(root))
  w.getWorksheet(tabs[1])!.getCell('C2').value=123
  w.getWorksheet(tabs[2])!.getCell('A2').value='错票号'
  const cell=w.getWorksheet(tabs[1])!.getCell('C2')
  cell.style={...cell.style,font:{color:{argb:'FFFF0000'}}}
  const original=await output(w)
  await replace(root,title,original)
  const o=await audit(root,c,undefined,{invoiceType})
  expect(Buffer.compare(await bookBytes(root),original)).toBe(0)
  expect(o.issues).toEqual([])
  expect(o.pass).toBe(true)
  expect(o.rows.slice(2)).toEqual([[],[],[]])
  expect(o.preparedJobs?.map(j=>j.invoices.length)).toEqual([2,1])
  expect(summary(o)).toContainEqual(['待识别发票',3])
  expect(o.preparedJobs![0].invoices[0]).toMatchObject({platform:true,number:'',fields:{发票类型:invoiceType},lines:[],files:{查验结果截图:['03_发票查验截图/HT0001/FP000001.pdf']}})
  const manual=await audit(root,c)
  expect(manual.pass).toBe(false)
  for(const sheet of tabs.slice(1))expect(manual.issues.some(i=>i.sheet===sheet)).toBe(true)
 }finally{await fs.rm(p,{recursive:true,force:true})}
},30000)

function sample(projects=['甲','乙']){
 const o=blank();o.platform={invoiceType}
 for(const [i,project] of projects.entries()){
  const prefix='01_项目数据/'+project+'/',contractFile=prefix+'01_合同附件/合同.pdf'
  const row:Row={s:0,r:i+2,d:{ht:'HT000'+i,name:'采购合同'+i,contractFile,total:'1'},types:{}}
  o.rows[0].push(row);o.rows[1].push({...row,s:1,d:{...row.d,yj:'YJ000'+i}})
  const invoice=prefix+'02_发票附件/发票_01/'
  for(const path of [contractFile,invoice+'01_发票附件/原件.pdf',invoice+'02_发票查验截图/截图.png'])o.attachments.push({path,hash:'x',size:100})
 }
 return o
}
it('项目内按发票子目录配对，跨项目同名文件不混用，缺截图及归属冲突预检拦截',()=>{
 const o=sample()
 o.platform!.typesByPath={'01_项目数据/乙/02_发票附件/发票_01/01_发票附件/原件.pdf':guideInvoiceTypes[0]}
 prepareDraftJobs(o)
 expect(o.preparedJobs?.map(j=>j.invoices[0].fields['发票类型'])).toEqual([invoiceType,guideInvoiceTypes[0]])
 expect(o.issues).toEqual([])
 expect(o.preparedJobs![1].invoices[0].files['查验结果截图']).toEqual(['01_项目数据/乙/02_发票附件/发票_01/02_发票查验截图/截图.png'])
 o.attachments.pop();prepareDraftJobs(o)
 expect(o.preparedJobs).toBeUndefined()
 expect(o.issues[0].context.path).toContain('乙/02_发票附件/发票_01/02_发票查验截图')
 const ambiguous=sample(['甲','甲']);prepareDraftJobs(ambiguous)
 expect(ambiguous.issues[0].why).toContain('多份合同')
})
function simulation(timing:RecognitionTiming|undefined={intervalSeconds:10,retryCount:9}){
 const o=sample(['甲']);o.platform!.timing=timing;prepareDraftJobs(o)
 const j:Job=o.preparedJobs![0]
 j.invoices=[1,2,3].map(i=>({...j.invoices[0],id:'FP'+i,files:{发票附件:[i+'.pdf'],查验结果截图:[i+'.png']}}))
 let p=createProgress([j],'scope','录入所有合同','test'),n=0
 const trace:string[]=[],logs:string[]=[],events:EventRow[]=[]
 const port:Port={
  guard(){},async progress(update){p=applyProgress(p,update)},
  async record(job,item,state,detail=''){
   logs.push([item,state,detail].join(':'))
   events.push({item,state,detail,contract:job.ht,time:'2026-01-02',key:'fixture'})
  },
  async files(){return {}},async navigate(op){trace.push(op)},
  async call(op){
   trace.push(op)
   if(op==='lookup'||op==='readContract'||op==='cancelRecognition')return true
   if(op==='beginRecognition')return String(++n)
   if(op==='recognizeInvoice')return n===1?{status:'timeout'}:{status:'ready',number:String(n).padStart(20,'0'),code:''}
   if(op==='confirmRecognized')return n===2?'missing-model':'saved'
   throw Error(op)
  }
 }
 return {port,j,trace,logs,events,finish:()=>finishProgress(applyProgress(p,{report:'ready'}))}
}
it('新建识别清单默认等待 40 秒，首次加 3 次重试；旧连接器必须提示升级',()=>{
 const o=sample(['甲']);prepareDraftJobs(o)
 expect(o.preparedJobs![0].invoices[0].timing).toEqual({intervalSeconds:40,retryCount:3})
 expect(()=>requireRecognitionTiming({platformRecognition:true})).toThrow('1.15.4')
 expect(()=>requireRecognitionTiming({platformRecognition:true,customRecognitionTiming:true})).not.toThrow()
})
it.each([[40,3],[2,0],[7,12]])('自定义间隔 %i 秒、重试 %i 次传到连接器，计数不含首次',async(intervalSeconds,retryCount)=>{
 const timing={intervalSeconds,retryCount}
 const {port,j,trace,logs}=simulation(timing),call=port.call
 j.invoices=j.invoices.slice(0,1)
 port.call=async(op,data)=>{
  if(op==='beginRecognition'||op==='recognizeInvoice')expect(data.timing).toEqual(timing)
  return call(op,data)
 }
 await execute(port,[j])
 expect(trace.filter(op=>op==='recognizeInvoice')).toHaveLength(1+retryCount)
 expect(trace.filter(op=>op==='cancelRecognition')).toHaveLength(1)
 expect(logs.filter(line=>line.includes('识别填充未通过')&&line.includes(intervalSeconds+' 秒内'))).toHaveLength(retryCount+1)
})
it('拒绝空值、非整数、负数和无效时间，0 次重试有效',()=>{
 for(const bad of [null,'',-1,1.5,'1e1',NaN,Infinity,Number.MAX_SAFE_INTEGER]){
  expect(()=>recognitionTiming({intervalSeconds:bad as number,retryCount:3})).toThrow('重试间隔')
  expect(()=>recognitionTiming({intervalSeconds:40,retryCount:bad as number})).toThrow('重试次数')
 }
 expect(()=>recognitionTiming({intervalSeconds:0,retryCount:3})).toThrow('重试间隔')
 expect(recognitionTiming({intervalSeconds:1,retryCount:0}).retryCount).toBe(0)
})
it('超时共点击十次，缺规格仅点一次，每次都记录，只上传一次，安全退出再继续，部分成功不标完成',async()=>{
 const {port,j,trace,logs,finish}=simulation()
 await execute(port,[j])
 expect(trace.filter(op=>op==='beginRecognition')).toHaveLength(3)
 expect(trace.filter(op=>op==='recognizeInvoice')).toHaveLength(12)
 expect(trace.filter(op=>op==='confirmRecognized')).toHaveLength(2)
 const calls=trace.slice(trace.indexOf('beginRecognition'),trace.indexOf('save'))
 expect(calls).toEqual([
  'beginRecognition',...Array(10).fill('recognizeInvoice'),'cancelRecognition',
  'beginRecognition','recognizeInvoice','confirmRecognized','cancelRecognition',
  'beginRecognition','recognizeInvoice','confirmRecognized'
 ])
 expect(trace.filter(op=>['beginRecognition','cancelRecognition','save','back'].includes(op))).toEqual(['beginRecognition','cancelRecognition','beginRecognition','cancelRecognition','beginRecognition','save','back'])
 expect(logs.filter(l=>l.includes('识别填充未通过'))).toHaveLength(11)
 expect(logs.some(l=>l.includes('1.pdf')&&l.includes('重试 9/9')&&l.includes('10 秒'))).toBe(true)
 expect(logs.some(l=>l.includes('2.png')&&l.includes('规格型号')&&l.includes('不再重试'))).toBe(true)
 expect(logs.some(l=>l.includes('2.png')&&l.includes('重试 1/9'))).toBe(false)
 expect(logs.filter(l=>l.includes('识别失败已跳过'))).toHaveLength(2)
 expect(logs.at(-1)).toContain('合同待补录')
 expect(finish().status).toBe('attention')
 expect(finish().jobs[0].invoices.map(v=>v.status)).toEqual(['attention','attention','completed'])
})
it('第十次识别成功仍确认；重试后缺规格也立即取消，下一张从首次识别开始',async()=>{
 const {port,j,trace,logs,finish}=simulation()
 const call=port.call
 const attempts=[0,0,0]
 let current=-1
 port.call=async(op,data)=>{
  if(op==='beginRecognition')current++
  if(op!=='recognizeInvoice')return call(op,data)
  attempts[current]++
  if(attempts[current]<[10,2,1][current])return {status:'timeout'}
  return {status:'ready',number:String(current+1).padStart(20,'0'),code:''}
 }
 await execute(port,[j])
 expect(attempts).toEqual([10,2,1])
 expect(trace.filter(op=>op==='cancelRecognition')).toHaveLength(1)
 expect(logs.some(l=>l.includes('发票已添加')&&l.includes('重试 9/9'))).toBe(true)
 expect(logs.some(l=>l.includes('2.pdf')&&l.includes('重试 1/9')&&l.includes('规格型号'))).toBe(true)
 expect(finish().jobs[0].invoices.map(v=>v.status)).toEqual(['completed','attention','completed'])
})
it('平台录入日志保存全部失败尝试，待核实页列出跳过的票和需补录的合同',async()=>{
 const {port,j,events}=simulation(),dir=await fs.mkdtemp(path.join(os.tmpdir(),'nw-recognition-log-'))
 try{
  await execute(port,[j])
  await eventReport(local(dir),events)
  const read=async(folder:string)=>{
   const base=path.join(dir,folder)
   return fs.readFile(path.join(base,(await fs.readdir(base))[0]))
  }
  const log=(await read('03_运行日志/平台录入日志')).toString()
  expect(log.match(/识别填充未通过/g)).toHaveLength(11)
  expect(log).toContain('规格型号不能为空')
  expect(log.match(/首次识别 · 10 秒内未识别/g)).toHaveLength(1)
  expect(log.match(/重试 [1-9]\/9 · 10 秒内未识别/g)).toHaveLength(9)
  const report=await load(await read('02_录入结果/录入报告'))
  const s=report.getWorksheet('待核实')!
  expect([2,3,4].map(n=>s.getCell('D'+n).text)).toEqual(['识别失败已跳过','识别失败已跳过','合同待补录'])
 }finally{await fs.rm(dir,{recursive:true,force:true})}
})
it('仅核对没有本地识别票号时不上传；有票号只读回已有记录',async()=>{
 const {port,j,trace}=simulation()
 await expect(execute(port,[j],true)).rejects.toThrow('仅核对')
 port.knownTicket=async()=>({number:'12345678',code:'0000000000'})
 port.call=async op=>{trace.push(op);return true}
 await execute(port,[j],true)
 expect(trace.filter(op=>op==='verifyRecognized')).toHaveLength(3)
 expect(trace).not.toContain('beginRecognition')
 expect(trace).not.toContain('save')
})
it('关闭窗口失败时停止，不继续下一张',async()=>{
 const {port,j,trace}=simulation(),call=port.call
 port.call=async op=>op==='cancelRecognition'?false:call(op)
 await expect(execute(port,[j])).rejects.toThrow('未确认新增发票窗口已关闭')
 expect(trace.filter(op=>op==='beginRecognition')).toHaveLength(1)
})
