import {afterAll,afterEach,beforeAll,beforeEach,expect,it} from 'vitest'
import {chromium,type Browser,type Page} from 'playwright'
import {build} from 'esbuild'
import {contractKey,contractLocator} from '../src/contract-identity'
import {execute,type Job,type Port} from '../src/jobs'

const name='同名设备采购合同'
function job(n:number,model:string,date:string,total:string):Job{
 return {name,yj:`YJ${n}`,ht:`HT${n}`,category:'测试',files:{},invoices:[],fields:{合同名称:name,产品型号:model,合同签订日期:date,'合同金额（万元）':total}}
}
const first=job(1,'A-1600/10','2023-09-20','15.2'),second=job(2,'A-800/10','2022-02-14','5.194'),third=job(3,'A-800/10','2022-02-11','5.194')
const batch=[first,second,third],locator=(j:Job)=>contractLocator(j,batch)
const listUrl='https://www.bidding.csg.cn:9090/gmp/SupplierResourceSelfEvaluationEdit.html?reviewSupplierId=fixture'
const editUrl=listUrl.replace('SupplierResourceSelfEvaluationEdit','ResourceSupportingMaterialsPrfEdit')
let browser:Browser,page:Page,helper:string
beforeAll(async()=>{
 helper=(await build({entryPoints:['src/form.ts'],bundle:true,format:'iife',write:false,target:'chrome120'})).outputFiles[0].text
 browser=await chromium.launch({channel:'chrome',headless:true})
},30000)
afterAll(async()=>{await browser?.close()})
beforeEach(async()=>{
 page=await browser.newPage()
 await page.route('**/*',r=>[listUrl,editUrl].includes(r.request().url())?r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><body></body>'}):r.abort())
 await page.addInitScript({content:helper})
})
afterEach(async()=>{await page.close()})
function call(op:string,data:unknown){return page.evaluate(m=>(window as any).__nwDraftHandle(m),{op,data,id:'fixture',code:''})}
async function list(jobs:Job[]){
 await page.goto(listUrl)
 await page.evaluate(jobs=>{
  document.body.innerHTML='<h1>合同业绩信息</h1><button id="add">新增</button><table><thead><tr><th>合同名称</th><th>*产品型号</th><th>合同金额(万元)</th><th>合同签订日期</th><th>操作</th></tr></thead><tbody></tbody></table>'
  for(const j of jobs){
   const row=document.querySelector('tbody')!.insertRow()
   for(const v of [j.name,j.fields.产品型号,j.fields['合同金额（万元）']+'00',j.fields.合同签订日期.replaceAll('-','/')])row.insertCell().innerText=v
   row.insertCell().innerHTML=`<button id="${j.ht}">编辑</button>`
  }
  document.addEventListener('click',e=>document.body.dataset.clicks=(document.body.dataset.clicks||'')+(e.target as HTMLElement).id)
 },jobs)
}
const clicks=()=>page.evaluate(()=>document.body.dataset.clicks||'')
async function edit(model:string){
 await page.goto(editUrl)
 await page.evaluate(fields=>{
  document.body.innerHTML='<h1>业绩库业绩统计表</h1><button>保存</button>'+Object.entries(fields).map(([n,v])=>`<div class="field"><label>${n}</label><input id="${n}" value="${v}"></div>`).join('')
  for(const event of ['click','input','change'])document.addEventListener(event,()=>document.body.dataset.clicks=event)
 },{...first.fields,产品型号:model})
}
it('单份试录也排除整表中另一份同名草稿，只打开新增入口',async()=>{
 await list([third]);const target=locator(first)
 expect(await call('lookup',target)).toBe(false)
 await call('open',{...target,existing:false});expect(await clicks()).toBe('add')
})
it('同型号同金额按签订日区分，列表重排后仍打开选中的同一份',async()=>{
 await list([third,first,second]);const target=locator(second)
 expect(await call('lookup',target)).toBe(true)
 await page.evaluate(()=>{const body=document.querySelector('tbody')!;body.prepend(body.rows[2])})
 await call('open',{...target,existing:true});expect(await clicks()).toBe(second.ht)
})
it('列表异步出现目标，重置稳定计数；查重后目标消失则停止打开',async()=>{
 await list([third,first]);await page.evaluate(()=>{const b=document.querySelector('tbody')!,r=b.rows[1];r.remove();setTimeout(()=>b.append(r),250)})
 expect(await call('lookup',locator(first))).toBe(true)
 await page.locator('tbody tr').last().evaluate(e=>e.remove())
 await expect(call('open',{...locator(first),existing:true})).rejects.toThrow('列表发生变化')
 expect(await clicks()).toBe('')
})
it('未知同名记录、重复行、截断、缺列及旧版请求均不点击新增或编辑',async()=>{
 await list([third]);const data={...locator(first),existing:false}
 await expect(call('open',{...data,otherKeys:[]})).rejects.toThrow('未能与总表对应')
 await expect(call('open',{name,existing:true})).rejects.toThrow('合同查重缺少')
 await page.evaluate(()=>{const b=document.querySelector('tbody')!;b.append(b.rows[0].cloneNode(true))})
 await expect(call('open',data)).rejects.toThrow('重复')
 await page.evaluate(()=>{const b=document.querySelector('tbody')!;b.deleteRow(1);b.rows[0].cells[1].innerText='A-8…'})
 await expect(call('open',data)).rejects.toThrow('截断')
 await page.evaluate(()=>{document.querySelector('tbody tr')!.children[1].textContent='A-800/10';document.querySelector('thead tr')!.children[3].textContent='其他日期'})
 await expect(call('open',data)).rejects.toThrow('缺失')
 expect(await clicks()).toBe('')
})
it('延迟回填并整体替换输入框后才通过，回读不触发编辑事件',async()=>{
 await edit('')
 await page.evaluate(model=>setTimeout(()=>{const e=document.getElementById('产品型号')!;const next=document.createElement('input');next.value=model;next.id=e.id;e.replaceWith(next)},700),first.fields.产品型号)
 expect(await call('readContract',{fields:first.fields,names:{}})).toBe(true)
 expect(await clicks()).toBe('')
})
it('短暂正确后被旧数据覆盖，超时报告实际不一致且不改值',async()=>{
 await edit(first.fields.产品型号)
 await page.evaluate(()=>setTimeout(()=>{(document.getElementById('产品型号') as HTMLInputElement).value='other'},100))
 await expect(call('readContract',{fields:first.fields,names:{}})).rejects.toThrow(/产品型号：平台值与总表不一致/)
 expect(await page.locator('#产品型号').inputValue()).toBe('other');expect(await clicks()).toBe('')
},15000)
it('本地完全重合时暂停；金额不使用浮点近似，型号不模糊匹配',()=>{
 expect(()=>contractLocator(first,[first,{...first,yj:'other'}])).toThrow('总表同名合同')
 expect(contractKey({...first.fields,'合同金额（万元）':'15.200000000000001'})).not.toBe(locator(first).key)
 expect(contractKey({...first.fields,产品型号:'a-1600/10'})).not.toBe(locator(first).key)
})
it('选中子集使用全批同名特征查重并打开一次，不重开当前合同',async()=>{
 const ids:unknown[]=[];let invoiceLookups=0
 const port:Port={guard(){},async record(){},async files(){return {}},async call(op,data){if(op==='lookup'){ids.push(data);return true}if(op==='findInvoice')return ++invoiceLookups>1;return true},async navigate(op,data){if(op==='open')ids.push(data)}}
 await execute(port,[{...first,invoices:[{id:'FP1',number:'1',code:'',fields:{},files:{},lines:[]}]}],false,batch)
 expect(ids).toEqual([locator(first),{...locator(first),existing:true}])
})


it('保存返回列表后品类编码变更或消失，继续查重且不点击任何业务按钮',async()=>{
 await list([first,second])
 for(const code of ['initial-code','returned-code','']){
  await page.evaluate(code=>{const url=new URL(location.href);if(code)url.searchParams.set('materialCategoryCod',code);else url.searchParams.delete('materialCategoryCod');history.replaceState(null,'',url)},code)
  expect(await call('lookup',locator(first))).toBe(true)
  expect(await call('lookup',locator(third))).toBe(false)
 }
 expect(await clicks()).toBe('')
},15000)
it('真实申请标识不同仍在查重前停止，说明具体原因',async()=>{
 await list([first])
 await expect(page.evaluate(data=>(window as any).__nwDraftHandle({op:'lookup',data,id:'other-application',code:''}),locator(first))).rejects.toThrow('申请标识与连接的申请不一致')
 expect(await clicks()).toBe('')
})
it('页面处于只读状态时继续保留拦截，编码变化不影响此判断',async()=>{
 await list([first])
 await page.evaluate(()=>{const url=new URL(location.href);url.searchParams.set('pageMode','readonly');history.replaceState(null,'',url)})
 await expect(call('lookup',locator(first))).rejects.toThrow('尚未恢复可编辑状态')
 expect(await clicks()).toBe('')
})
