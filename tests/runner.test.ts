import 'fake-indexeddb/auto'
import {expect,it,vi} from 'vitest'
import {defaults,dirs,guideInvoiceTypes,units} from '../src/model'
import {buildJobs,execute,type Job,type Port} from '../src/jobs'

const {db,selectLibrary}=await import('../src/runner')

class FixtureDirectory{constructor(public name:string,public identity:string){} kind='directory';async *entries(){} async isSameEntry(other:any){return other.identity===this.identity}}
function root(name:string,identity:string){return new FixtureDirectory(name,identity) as any}

it('switching data libraries keeps independent configuration and reconnects by directory identity',async()=>{
 vi.stubGlobal('navigator',{locks:{request:async(_name:string,fn:(lock:{})=>Promise<unknown>)=>fn({})}})
 try{
  const a=await selectLibrary(root('批次甲','directory-a'))
  await db.keep('config:'+a.id,{...defaults(),batch:'批次甲'})
  const b=await selectLibrary(root('批次乙','directory-b'))
  const reopened=await selectLibrary(root('批次甲改名','directory-a'))
  expect(a.id).not.toBe(b.id)
  expect(reopened.id).toBe(a.id)
  expect(reopened.settings.batch).toBe('批次甲')
 }finally{
  vi.unstubAllGlobals()
 }
})


function fixtureJob():Job{
 const invoice={id:'FP000001',number:'00000000000000000001',code:'',fields:{'发票号码':'00000000000000000001'},lines:[],files:{}}
 return {ht:'HT0001',yj:'YJ0001',category:'测试品类',name:'试验合同',fields:{},files:{},invoices:[invoice]}
}

function fakePort(options:{contract?:boolean|boolean[],invoice?:boolean|boolean[]}={},calls:string[]=[]):Port{
 const counts:Record<string,number>={}
 return {
  guard(){calls.push('guard')},
  async record(){},
  async files(){return {}},
  async navigate(op){calls.push('navigate:'+op)},
  async call(op){calls.push(op);if(op==='lookup'||op==='findInvoice'){const key=op==='lookup'?'contract':'invoice',configured=options[key]??true,index=counts[op]||0;counts[op]=index+1;return Array.isArray(configured)?(configured[index]??configured.at(-1)):configured}return true}
 }
}

it('本机有合同历史、平台复查仍无记录时继续新增且不询问用户',async()=>{
 const job=fixtureJob(),calls:string[]=[],port=fakePort({contract:[false,false]},calls)
 port.previouslySeen=async(_job,_invoice)=>true
 await execute(port,[job])
 expect(calls.filter(x=>x==='lookup')).toHaveLength(2)
 expect(calls).toContain('contract')
 expect(calls).toContain('findInvoice')
})

it('平台自动复查发现合同或发票后复用已有记录，不重复新增',async()=>{
 const job=fixtureJob(),calls:string[]=[],port=fakePort({contract:[false,true],invoice:[false,true]},calls)
 port.previouslySeen=async()=>true
 await execute(port,[job])
 expect(calls.filter(x=>x==='lookup')).toHaveLength(2)
 expect(calls.filter(x=>x==='findInvoice')).toHaveLength(2)
 expect(calls).not.toContain('contract')
 expect(calls).not.toContain('invoice')
 expect(calls).toContain('readContract')
 expect(calls).toContain('verifyInvoice')
})

it('本机无历史标记时不增加平台复查',async()=>{
 const job=fixtureJob(),calls:string[]=[],port=fakePort({contract:false},calls)
 port.previouslySeen=async()=>false
 await execute(port,[job])
 expect(calls.filter(x=>x==='lookup')).toHaveLength(1)
})

it('verify-only mode only reads existing drafts and stops before any missing record can be created',async()=>{
 const job=fixtureJob(),calls:string[]=[]
 await execute(fakePort({},calls),[job],true)
 expect(calls).toContain('readContract')
 expect(calls).toContain('verifyInvoice')
 expect(calls).not.toEqual(expect.arrayContaining(['contract','invoice','confirmInvoice','save']))
 const missingContract:string[]=[]
 await expect(execute(fakePort({contract:false},missingContract),[job],true)).rejects.toThrow(/仅核对模式已停止/)
 expect(missingContract).not.toContain('navigate:open')
 const missingInvoice:string[]=[]
 await expect(execute(fakePort({invoice:false},missingInvoice),[job],true)).rejects.toThrow(/仅核对模式已停止/)
 expect(missingInvoice).not.toContain('invoice')
 expect(missingInvoice).not.toContain('confirmInvoice')
})

it('stops a category queue when one invoice contains detail allocated across categories',()=>{
 const [categoryA,categoryB]=Object.keys(units).slice(63,65)
 const row=(d:Record<string,string>)=>({d})
 const data:any={pass:true,issues:[],attachments:[
  {path:dirs[0]+'/HT0001/contract.pdf'},
  {path:dirs[1]+'/HT0001/FP000001.pdf'},
  {path:dirs[2]+'/HT0001/FP000001.png'}
 ],rows:[
  [row({ht:'HT0001',name:'跨品类合同',total:'10000',type:'销售',ownerType:'公司',owner:'业主',signed:'2025-01-01',person:'联系人',phone:'010-12345678',note:''})],
  [row({yj:'YJ0001',ht:'HT0001',cat:categoryA,model:'M1',qty:'1',unit:'面'}),row({yj:'YJ0002',ht:'HT0001',cat:categoryB,model:'M2',qty:'1',unit:'面'})],
  [row({fp:'FP000001',ht:'HT0001',invoiceType:guideInvoiceTypes[1],code:'',number:'00000000000000000001',date:'2025-01-02',year:'2025',net:'100',gross:'113',check:'',proof:'否'})],
  [row({mx:'MX000001',fp:'FP000001',goods:'设备A',spec:'M1',unit:'面',qty:'1',price:'100',net:'100',rate:'13%',tax:'13',gross:'113'}),row({mx:'MX000002',fp:'FP000001',goods:'设备B',spec:'M2',unit:'面',qty:'1',price:'100',net:'100',rate:'13%',tax:'13',gross:'113'})],
  [row({yj:'YJ0001',mx:'MX000001'}),row({yj:'YJ0002',mx:'MX000002'})]
 ]}
 expect(()=>buildJobs(data,categoryA)).toThrow(/多个品类明细/)
})
