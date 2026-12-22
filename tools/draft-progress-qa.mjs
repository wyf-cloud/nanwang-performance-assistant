import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const output=path.resolve('artifacts/draft-progress-qa')
await fs.mkdir(output,{recursive:true})
const fixture=path.join(output,'fixture')
if(!existsSync(path.join(fixture,'南网业绩申报总表.xlsx')))execFileSync(process.execPath,['--import','tsx','tools/flow-fixture.ts',fixture],{stdio:'pipe'})
const payload=[]
async function gather(folder,prefix=''){
 for(const e of await fs.readdir(folder,{withFileTypes:true})){
  const rel=prefix+e.name
  if(e.isDirectory())await gather(path.join(folder,e.name),rel+'/')
  else payload.push([rel,(await fs.readFile(path.join(folder,e.name))).toString('base64')])
 }
}
await gather(fixture)
const server=await createServer({server:{host:'127.0.0.1',port:45123,strictPort:true,open:false,hmr:false}})
let browser
const errors=[],checks=[]
try{
 await server.listen()
 const executablePath=existsSync(chromium.executablePath())?chromium.executablePath():'C:/Program Files/Google/Chrome/Application/chrome.exe'
 browser=await chromium.launch({executablePath})
 const context=await browser.newContext({viewport:{width:1440,height:1100}})
 await context.addInitScript(()=>{
  const stateKey='nw-browser-bridge-fixture'
  const readState=()=>JSON.parse(localStorage.getItem(stateKey)||'null')||{opened:false,currentPageId:'',pages:[]}
  const writeState=value=>localStorage.setItem(stateKey,JSON.stringify(value))
  window.qaCalls=[];window.qaPage='list';window.qaScenario='new';window.qaHold=true;window.qaStage='';window.qaRelease=()=>{window.qaHold=false}
  window.qaEditable=true
  window.qaCode='local-supplier'
  const nativeFetch=window.fetch.bind(window)
  window.fetch=async(input,init={})=>{
   const url=typeof input==='string'?input:input instanceof URL?input.href:input.url
   if(!url.startsWith('http://127.0.0.1:5174/'))return nativeFetch(input,init)
   const endpoint=new URL(url).pathname,method=(init.method||(input instanceof Request?input.method:'GET')).toUpperCase()
   let result
   if(method==='GET'&&endpoint==='/api/browser/status')result=readState()
   else if(method==='POST'&&endpoint==='/api/browser/open'){
    result={opened:true,currentPageId:'7',pages:[{id:'7',url:'https://www.bidding.csg.cn/gmp/contract-performance',title:'南网模拟合同业绩列表',current:true}]};writeState(result)
   }else if(method==='POST'&&endpoint==='/api/platform/message'){
    const msg=JSON.parse(init.body||'{}');window.qaCalls.push({op:msg.op,name:msg.data?.name})
    if(msg.op==='info')result={data:{page:window.qaPage,category:window.qaCategory??msg.data.categories[0],id:'local-application-001',code:window.qaCode??'local-supplier',editable:window.qaEditable??true,ready:true,readiness:{documentReady:true,titleReady:true,actionCount:1,missingFields:[],ambiguousFields:[],loadingMarkers:[],loadingText:false}}}
    else {
     window.qaStage=msg.op
     if(msg.op==='invoice'&&window.qaHold)await new Promise(resolve=>{const id=setInterval(()=>{if(!window.qaHold){clearInterval(id);resolve()}},30)})
     if(msg.op==='open')window.qaPage='edit'
     if(msg.op==='back')window.qaPage='list'
     if(window.qaScenario==='error'&&msg.op==='confirmInvoice')result={error:'测试平台返回发票保存结果待核实'}
     else result={data:['lookup','findInvoice'].includes(msg.op)?window.qaScenario==='existing':true}
    }
   }else result={error:'未知的本地测试接口'}
   return new Response(JSON.stringify(result),{status:200,headers:{'content-type':'application/json'}})
  }
 })
 const page=await context.newPage()
 page.on('pageerror',e=>errors.push(e.message))
 const base=server.resolvedUrls.local[0]
 await page.goto(base)
 await page.waitForFunction(()=>!document.querySelector('.busy'))
 await page.evaluate(()=>{window.showDirectoryPicker=()=>navigator.storage.getDirectory()})
 await page.getByRole('button',{name:'新建资料库',exact:true}).click()
 await page.locator('.el-message-box').getByRole('button',{name:'创建',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.status')?.textContent.includes('南网2027年度业绩资料库'))
 await page.getByText('资料库已创建，填写总表并整理附件后即可预检',{exact:false}).first().waitFor()
 await page.evaluate(async payload=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('南网2027年度业绩资料库')
  for(const [rel,b64] of payload){const parts=rel.split('/'),name=parts.pop();let dir=lib;for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true});const h=await dir.getFileHandle(name,{create:true}),w=await h.createWritable();await w.write(Uint8Array.from(atob(b64),x=>x.charCodeAt(0)));await w.close()}
 },payload)
 const nav=name=>page.locator('nav').getByRole('button',{name,exact:true})
 const start=()=>page.getByRole('button',{name:'开始录入',exact:true})
 const audit=async()=>{
  await nav('数据预检').click()
  await page.getByRole('button',{name:/^(重新预检|开始整表预检)$/}).click()
  await page.waitForFunction(()=>document.querySelector('.result h2')?.textContent==='本地预检通过',null,{timeout:30000})
  await nav('资料工作台').click()
  assert.equal(await page.locator('.project-workspace').count(),1)
  await nav('草稿录入').click()
  assert.equal(await page.locator('.project-workspace').count(),1)
  assert.equal(await page.locator('.project-workspace').isVisible(),false)
 }
 await audit()
 await page.getByRole('button',{name:'打开南网浏览器',exact:true}).click()
 await page.locator('.browser-page-select').waitFor()
 await page.getByRole('button',{name:'连接申报页',exact:true}).click()
 await page.locator('.entry-ready').waitFor()
 const launch=async()=>{
  await start().click();await page.locator('.el-message-box').getByRole('button',{name:'确认',exact:true}).click()
 }
 const panel=page.locator('.draft-progress-panel')
 await launch()
 await page.waitForFunction(()=>window.qaStage==='invoice')
 await page.getByText('填写发票、物资明细及上传附件',{exact:true}).waitFor()
 assert.equal(await panel.locator('.dp-queue article').count(),2)
 assert.match(await panel.locator('.dp-invoice').innerText(),/发票 1 \/ 2/)
 assert.match(await panel.locator('.dp-summary').innerText(),/0 \/ 2/)
 assert.equal(await panel.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'14')
 checks.push('录入中展示合同总数、发票序号、真实步骤和完成节点百分比')
 const layouts=[]
 for(const width of [1440,980,600,390]){
  await page.setViewportSize({width,height:1100});await panel.scrollIntoViewIfNeeded()
  const size=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}))
  assert(size.scrollWidth<=size.width+1,JSON.stringify(size));layouts.push(size)
  await panel.screenshot({path:path.join(output,'running-'+width+'.png')})
 }
 await page.setViewportSize({width:1440,height:1100})
 await page.evaluate(()=>window.qaRelease())
 await page.waitForFunction(()=>document.querySelector('.draft-progress-panel.completed'),null,{timeout:30000})
 assert.equal(await panel.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'100')
 assert.match(await panel.locator('.dp-summary').innerText(),/2 \/ 2/)
 assert.match(await panel.locator('.dp-summary').innerText(),/3 \/ 3/)
 assert.match(await panel.locator('.dp-footer').innerText(),/录入报告已导出/)
 const reportFiles=await page.evaluate(async()=>{const files=[];async function walk(h,p=''){for await(const e of h.values()){const rel=p+e.name;if(e.kind==='directory')await walk(e,rel+'/');else if(/录入结果_|录入_/.test(e.name))files.push(rel)}}await walk(await navigator.storage.getDirectory());return files})
 assert(reportFiles.some(x=>x.endsWith('.xlsx')));assert(reportFiles.some(x=>x.endsWith('.log')))
 await panel.screenshot({path:path.join(output,'completed.png')})
 checks.push('两合同三发票处理完成后达到100%，实际OPFS录入报告与日志存在')
 await panel.getByRole('button',{name:'查看本次任务流水',exact:true}).click()
 await page.getByText('正在显示所选录入任务的完整流水',{exact:true}).waitFor()
 assert.equal(await page.locator('.items article b').filter({hasText:'已完成'}).count(),2)
 await page.reload();await page.waitForSelector('nav');await page.waitForFunction(()=>!document.querySelector('.busy'));await nav('草稿录入').click()
 await panel.locator('.dp-badge').filter({hasText:'已完成'}).waitFor()
 assert.equal(await panel.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'100')
 checks.push('任务记录可定位本次完整流水，刷新恢复完成状态')
 // Pause while an invoice command is in flight. It must wait for the command checkpoint.
 await audit();await page.getByRole('button',{name:'连接申报页',exact:true}).click();await page.locator('.entry-ready').waitFor()
 await launch();await page.waitForFunction(()=>window.qaStage==='invoice')
 await page.getByRole('button',{name:'暂停',exact:true}).click()
 assert.match(await panel.locator('.dp-badge').innerText(),/正在暂停/)
 await page.getByText('已请求暂停，当前平台操作返回后将在下一个检查点停止。请保持页面开启并等待。',{exact:true}).waitFor()
 await page.evaluate(()=>window.qaRelease())
 await page.waitForFunction(()=>document.querySelector('.draft-progress-panel.paused'),null,{timeout:15000})
 assert.match(await panel.locator('.dp-summary').innerText(),/0 \/ 3/)
 assert.equal(await page.evaluate(()=>window.qaCalls.filter(c=>c.op==='confirmInvoice').length),0)
 await panel.screenshot({path:path.join(output,'paused.png')})
 checks.push('操作执行中请求暂停有等待提示，检查点停止且未确认发票不计完成')
 // Error and verify-only branches reuse the same UI and count actual confirmed records.
 await page.evaluate(()=>{window.qaPage='list';window.qaScenario='error';window.qaHold=false;window.qaCalls=[]})
 await audit();await nav('草稿录入').click();await page.getByRole('button',{name:/连接申报页/}).click().catch(async e=>{throw Error('reconnect='+await page.evaluate(()=>document.body.innerText.slice(-1600))+' '+e.message)});await page.locator('.entry-ready').waitFor()
 await launch();await page.waitForFunction(()=>document.querySelector('.draft-progress-panel.attention'),null,{timeout:15000})
 assert.match(await panel.locator('.dp-detail').innerText(),/测试平台返回发票保存结果待核实/)
 assert.equal(await panel.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'14')
 await panel.screenshot({path:path.join(output,'attention.png')})
 checks.push('保存失败保留发票现场、具体平台原因和已确认进度')
 await page.evaluate(()=>{window.qaPage='list';window.qaScenario='existing';window.qaHold=false;window.qaCalls=[]})
 await audit();await nav('草稿录入').click();await page.getByRole('button',{name:/连接申报页/}).click();await page.locator('.entry-ready').waitFor()
 await page.locator('select[aria-label="录入模式"]').selectOption('仅核对')
 await page.getByRole('button',{name:'开始核对',exact:true}).click();await page.locator('.el-message-box').getByRole('button',{name:'确认',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.draft-progress-panel.completed'),null,{timeout:30000})
 const ops=await page.evaluate(()=>window.qaCalls.map(c=>c.op))
 assert(!ops.some(op=>['contract','invoice','confirmInvoice','save'].includes(op)))
 assert.match(await panel.locator('.dp-steps').innerText(),/逐张核对发票/)
 checks.push('仅核对模式完成统计正确，执行过程中没有新增或保存调用')
 // Restore an interrupted snapshot using a real in-flight run, then re-open the selected library.
 await page.evaluate(()=>{window.qaPage='list';window.qaScenario='new';window.qaHold=true;window.qaStage=''})
 await page.locator('select[aria-label="录入模式"]').selectOption('录入所有合同')
 await launch();await page.waitForFunction(()=>window.qaStage==='invoice')
 await page.reload();await page.waitForFunction(()=>!document.querySelector('.busy'))
 await nav('草稿录入').click()
 await page.waitForFunction(()=>document.querySelector('.draft-progress-panel.interrupted'))
 assert.match(await panel.locator('.dp-invoice').innerText(),/发票 1 \/ 2/)
 assert.equal(await panel.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'14')
 await panel.screenshot({path:path.join(output,'interrupted.png')})
 checks.push('执行中刷新恢复为中断状态，保留当前合同发票位置，始终先重新预检连接')
 assert.deepEqual(errors,[])
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify({checks,layouts,pageErrors:errors,reportFiles,platformAccess:'Only mocked local bridge APIs, no production access'},null,2))
 for(const check of checks)console.log('PASS '+check)
}finally{await browser?.close();await server.close()}
