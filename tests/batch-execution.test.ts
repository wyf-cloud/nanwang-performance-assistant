import {expect,it} from 'vitest'
import {execute,type Job,type Port} from '../src/jobs'

function job(index:number):Job{
 const name=`测试合同${index}`,number=String(index).padStart(20,'0')
 return {ht:`HT000${index}`,yj:`YJ000${index}`,category:'测试品类',name,fields:{'合同名称':name},files:{'销售合同附件':[`${name}.pdf`]},invoices:[{id:`FP00000${index}`,number,code:'',fields:{'发票号码':number},lines:[{'规格型号':`M${index}`}],files:{'发票附件':[`FP${index}.pdf`]}}]}
}

it('三份合同按列表新增、逐份保存、回到列表后再录下一份，最后逐份回读',async()=>{
 const jobs=[job(1),job(2),job(3)],trace:string[]=[],savedContracts=new Set<string>(),savedInvoices=new Set<string>()
 let current='',pendingInvoice=''
 const port:Port={
  guard(){},
  async record(j,_item,state){trace.push(`${j.name}:${state}`)},
  async files(group){return group as any},
  async navigate(op,data){
   if(op==='open'){
    current=data.name
    trace.push(`${current}:新增列表按钮:${data.existing?'打开已有':'点击新增'}`)
   }else if(op==='save'){savedContracts.add(current);trace.push(`${current}:点击保存`)}else trace.push(`${current}:返回合同列表`)
  },
  async call(op,data={}){
   if(op==='lookup')return savedContracts.has(data.name)
   if(op==='contract'){expect(data.fields['合同名称']).toBe(current);trace.push(`${current}:填写合同编辑页`);return true}
   if(op==='readContract'){expect(savedContracts.has(current)).toBe(true);trace.push(`${current}:核对已保存合同`);return true}
   if(op==='findInvoice'){trace.push(`${current}:查发票列表`);return savedInvoices.has(data.number)}
   if(op==='invoice'){pendingInvoice=data.fields['发票号码'];trace.push(`${current}:填写发票编辑区`);return true}
   if(op==='confirmInvoice'){savedInvoices.add(pendingInvoice);trace.push(`${current}:确定发票`);return true}
   if(op==='verifyInvoice'){expect(savedInvoices.has(data.invoice.fields['发票号码'])).toBe(true);trace.push(`${current}:回读已有发票`);return true}
   return true
  }
 }
 await execute(port,jobs)
 expect([...savedContracts]).toEqual(jobs.map(j=>j.name))
 expect(savedInvoices.size).toBe(3)
 expect(trace.filter(x=>x.endsWith(':回读已有发票'))).toHaveLength(0)
 expect(trace.filter(x=>x.endsWith(':填写发票编辑区'))).toHaveLength(3)
 expect(trace.filter(x=>x.endsWith(':查发票列表'))).toHaveLength(3)
 for(const j of jobs){
  const add=trace.indexOf(`${j.name}:新增列表按钮:点击新增`)
  const fill=trace.indexOf(`${j.name}:填写合同编辑页`)
  const save=trace.indexOf(`${j.name}:点击保存`)
  const next=trace.indexOf(`${j.name}:返回合同列表`,save)
  expect(add).toBeGreaterThanOrEqual(0)
  expect(fill).toBeGreaterThan(add)
  expect(save).toBeGreaterThan(fill)
  expect(next).toBeGreaterThan(save)
  const index=jobs.indexOf(j)
  if(index<jobs.length-1){const nextAdd=trace.indexOf(`${jobs[index+1].name}:新增列表按钮:点击新增`);expect(nextAdd).toBeGreaterThan(next)}
 }
 expect(trace.filter(x=>x.endsWith(':新增列表按钮:点击新增'))).toHaveLength(3)
 expect(trace.filter(x=>x.endsWith(':核对已保存合同'))).toHaveLength(0)
 for(const j of jobs){
  const save=trace.indexOf(`${j.name}:点击保存`)
  const invoice=trace.indexOf(`${j.name}:填写发票编辑区`)
  expect(invoice).toBeGreaterThan(save)
  expect(trace.slice(save+1,invoice)).not.toContain(`${j.name}:核对已保存合同`)
 }
})


it('单份合同的一张新发票只填写并确定一次，保存后只查列表记录',async()=>{
 const one=job(9),trace:string[]=[],saved=new Set<string>(),invoice=one.invoices[0];let pending=''
 const port:Port={
  guard(){},async record(){},async files(group){return group as any},async navigate(op){trace.push('navigate:'+op)},
  async call(op,data={}){
   trace.push(op)
   if(op==='lookup')return true
   if(op==='readContract')return true
   if(op==='findInvoice')return saved.has(data.number)
   if(op==='invoice'){pending=data.fields['发票号码'];return true}
   if(op==='confirmInvoice'){expect(data).toEqual({number:invoice.number,code:invoice.code});saved.add(pending);return true}
   if(op==='verifyInvoice')throw Error('新录发票不应重新打开核对窗口')
   return true
  }
 }
 await execute(port,[one])
 expect(trace.filter(x=>x==='invoice')).toHaveLength(1)
 expect(trace.filter(x=>x==='confirmInvoice')).toHaveLength(1)
 expect(trace.filter(x=>x==='verifyInvoice')).toHaveLength(0)
 expect(trace.filter(x=>x==='findInvoice')).toHaveLength(1)
 expect(trace.filter(x=>x==='navigate:open')).toHaveLength(1)
 expect(saved.has(invoice.number)).toBe(true)
})
