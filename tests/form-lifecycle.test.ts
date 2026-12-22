import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it} from 'vitest'
import {chromium,type Browser,type BrowserContext,type Page} from 'playwright'
import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
const origin='https://www.bidding.csg.cn:9090'
const url=origin+'/gmp/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=lifecycle'
const invoiceUrl=origin+'/gmp/invoicePrfInfoAdd.html'
const number='00000000000000000001'
let browser:Browser,context:BrowserContext,page:Page,helper:string
const main=`<!doctype html><meta charset="utf-8"><h1>业绩库业绩统计表</h1><button id="save">保存</button><section><span id="total"></span><table><thead><tr><th>发票号码</th><th>发票代码</th><th>操作</th></tr></thead><tbody></tbody></table><button id="add">新增</button></section>
<script>
window.fixture={shellDelay:700,rowDelay:0,removeFrame:true,commit:true};window.confirmations=0;window.opens=0;window.cancels=0;window.saves=0;
window.addRow=()=>{const row=document.querySelector('tbody').insertRow();row.insertCell().textContent='${number}';row.insertCell();row.insertCell();};
window.closeShell=frame=>{const shell=frame.parentElement;setTimeout(()=>{shell.style.display='none';window.shellFinished=true},fixture.shellDelay);if(fixture.removeFrame)frame.remove()};
window.commitLater=()=>setTimeout(()=>{addRow();if(fixture.duplicate)addRow();window.rowCommitted=true},fixture.rowDelay);
const open=()=>{window.opens++;const shell=document.createElement('div');shell.className=fixture.roleOnly?'':'c5-dialog';if(fixture.roleOnly)shell.setAttribute('role','dialog');shell.dataset.invoice='true';const frame=document.createElement('iframe');frame.src='${invoiceUrl}';shell.append(frame);document.body.append(shell)};
document.querySelector('#add').onclick=open;
document.querySelector('#save').onclick=()=>{saves++;const notice=document.createElement('div');notice.className='c5-message';notice.textContent=fixture.saveFailure?'保存失败，请核对合同附件':'保存成功';document.body.append(notice)};
</script>`
const invoice=`<!doctype html><meta charset="utf-8"><h2>发票类型</h2><button id="confirm">确定</button><button id="cancel">取消</button><script>
const owner=window.top;
const close=()=>owner.closeShell(window.frameElement);
document.querySelector('#cancel').onclick=()=>{owner.cancels++;close()};
document.querySelector('#confirm').onclick=()=>{
 owner.confirmations++;
 if(owner.fixture.failure){const e=document.createElement('div');e.setAttribute('role','alert');e.textContent='保存失败，请填写发票金额';document.body.append(e);return}
 if(owner.fixture.reload){window.frameElement.src='${invoiceUrl}?reloaded=1';return}
 if(owner.fixture.commit)owner.commitLater();
 close();
};
</script>`
beforeAll(async()=>{
 const baseline=process.env.NW_LIFECYCLE_BASELINE
 helper=(await build({...(baseline?{stdin:{contents:fs.readFileSync(baseline,'utf8'),loader:'ts',resolveDir:path.resolve('src'),sourcefile:'form.ts'}}:{entryPoints:['src/form.ts']}),bundle:true,format:'iife',write:false,target:'chrome120'})).outputFiles[0]!.text
 browser=await chromium.launch({channel:'chrome',headless:true})
},30000)
afterAll(async()=>{await browser?.close()})
beforeEach(async()=>{
 context=await browser.newContext()
 await context.route('**/*',route=>{
  const request=route.request().url()
  return request===url?route.fulfill({contentType:'text/html',body:main}):request.startsWith(invoiceUrl)?route.fulfill({contentType:'text/html',body:invoice}):route.abort()
 })
 await context.addInitScript({content:helper})
 page=await context.newPage();await page.goto(url)
})
afterEach(async()=>{await context.close()})
async function call(op:string,data:Record<string,unknown>={}){return page.evaluate(async({op,data})=>{
 try{return {data:await (window as any).__nwDraftHandle({op,data,id:'lifecycle'})}}
 catch(error:any){return {error:error.message,ui:error.uiDiagnostic}}
},{op,data})}
async function configure(config:Record<string,unknown>){await page.evaluate(config=>Object.assign((window as any).fixture,config),config)}
async function open(){expect(await call('openInvoice')).toEqual({data:true})}
async function fastTimeout(){await page.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()*30})}

describe('窗口切换与发票保存稳定性',()=>{
 it.each([true,false])('内容框架先移除时，等待外层窗口结束后才确认完成，C5 %s',async c5=>{
  await configure({roleOnly:!c5});await open()
  expect(await call('confirmInvoice',{number,code:''})).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).shellFinished)).toBe(true)
  expect(await page.evaluate(()=>(window as any).confirmations)).toBe(1)
 })
 it('保留框架但隐藏外壳时正确完成，不把隐藏的旧框架当作活动窗口',async()=>{
  await configure({removeFrame:false});await open()
  expect(await call('confirmInvoice',{number,code:''})).toEqual({data:true})
  expect(await page.locator('iframe').count()).toBe(1)
  expect(await call('openInvoice')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).opens)).toBe(2)
 })
 it('窗口已关闭但票号行延迟出现时，等到本次票号可见再返回',async()=>{
  await configure({shellDelay:120,rowDelay:900});await open()
  expect(await call('confirmInvoice',{number,code:''})).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).rowCommitted)).toBe(true)
  expect(await page.locator('tbody tr').count()).toBe(1)
 })
 it('本次保存报错时传递具体提示并保留窗口，保存按钮只点一次',async()=>{
  await configure({failure:true});await open()
  expect(await call('confirmInvoice',{number,code:''})).toMatchObject({error:'发票保存未完成：保存失败，请填写发票金额',ui:{stage:'confirmInvoice',invoiceFrames:1}})
  expect(await page.locator('iframe').count()).toBe(1)
  expect(await page.evaluate(()=>(window as any).confirmations)).toBe(1)
  expect(await page.evaluate(()=>(window as any).opens)).toBe(1)
 })
 it('窗口重载不等于关闭，保存结果不明时暂停并保留窗口',async()=>{
  await configure({reload:true});await open();await fastTimeout()
  expect(await call('confirmInvoice',{number,code:''})).toMatchObject({error:expect.stringContaining('保存结果'),ui:{invoiceFrames:1}})
  expect(await page.locator('iframe').count()).toBe(1)
  expect(await page.evaluate(()=>(window as any).confirmations)).toBe(1)
 })
 it('窗口关闭后目标票号仍未出现时不报告成功，也不自动重复保存',async()=>{
  await configure({shellDelay:30,commit:false});await open();await fastTimeout()
  expect(await call('confirmInvoice',{number,code:''})).toMatchObject({error:expect.stringContaining('发票列表刷新确认')})
  expect(await page.evaluate(()=>(window as any).confirmations)).toBe(1)
  expect(await page.evaluate(()=>(window as any).opens)).toBe(1)
 })
 it('重复票号会停止，不把异常记录解释成不存在',async()=>{
  await configure({shellDelay:20,duplicate:true});await open()
  expect(await call('confirmInvoice',{number,code:''})).toMatchObject({error:expect.stringContaining('重复票号')})
  expect(await page.evaluate(()=>(window as any).confirmations)).toBe(1)
 })
 it('取消核对窗口时同样等外壳消失，随后只打开一次新窗口',async()=>{
  await open();expect(await call('cancelInvoice')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).shellFinished)).toBe(true)
  await open()
  expect(await page.evaluate(()=>(window as any).cancels)).toBe(1)
  expect(await page.evaluate(()=>(window as any).opens)).toBe(2)
  expect(await page.evaluate(()=>(window as any).confirmations)).toBe(0)
 })
 it('先等待正在关闭的其他弹窗，不点它的按钮，也不提前新增',async()=>{
  await page.evaluate(()=>{const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.textContent='窗口关闭中';document.body.append(dialog);setTimeout(()=>dialog.remove(),600)})
  await open()
  expect(await page.evaluate(()=>(window as any).opens)).toBe(1)
 })
 it('持续存在的未知弹窗保留现场，超时后仍不点击新增',async()=>{
  await page.evaluate(()=>{const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.textContent='请核对平台提示';document.body.append(dialog)})
  await fastTimeout()
  expect(await call('openInvoice')).toMatchObject({error:expect.stringContaining('上一窗口尚未结束'),ui:{dialogCount:1}})
  expect(await page.evaluate(()=>(window as any).opens)).toBe(0)
 })
 it('发票列表加载时先等待，再查到已有记录，避免误判缺票',async()=>{
  await page.evaluate(()=>{const mask=document.createElement('div');mask.className='el-loading-mask';mask.textContent='加载中';document.body.append(mask);setTimeout(()=>{(window as any).addRow();mask.remove()},650)})
  expect(await call('findInvoice',{number,code:''})).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).opens)).toBe(0)
 })
 it('列表刷新中行数暂时不一致时等待稳定后查重',async()=>{
  await page.evaluate(()=>{document.querySelector('#total')!.textContent='共 1 条';setTimeout(()=>(window as any).addRow(),500)})
  expect(await call('findInvoice',{number,code:''})).toEqual({data:true})
 })
 it('发票表格被重建时等待新表加载，不立即误报布局错误',async()=>{
  await page.evaluate(()=>{const table=document.querySelector('table')!,parent=table.parentElement!;table.remove();setTimeout(()=>{parent.append(table);(window as any).addRow()},450)})
  expect(await call('findInvoice',{number,code:''})).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).opens)).toBe(0)
 })
 it('等待窗口关闭期间平台出现目标票号时，再次查重阻止重复新增',async()=>{
  await page.evaluate(()=>{const shell=document.createElement('div');shell.setAttribute('role','dialog');document.body.append(shell);setTimeout(()=>{(window as any).addRow();shell.remove()},450)})
  expect(await call('invoice',{fields:{'发票号码':number},files:{},lines:[]})).toMatchObject({error:'发票列表已变化，已停止新增'})
  expect(await page.evaluate(()=>(window as any).opens)).toBe(0)
 })
 it('合同保存错误立即显示平台提示，且只点击一次保存',async()=>{
  await configure({saveFailure:true})
  expect(await call('save')).toMatchObject({error:'合同保存未完成：保存失败，请核对合同附件'})
  expect(await page.evaluate(()=>(window as any).saves)).toBe(1)
 })
})
