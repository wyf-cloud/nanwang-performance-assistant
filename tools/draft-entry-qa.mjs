import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const output=path.resolve('artifacts/draft-entry-qa')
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
const server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}})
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
  window.qaCalls=[]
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
    if(msg.op==='info')result={data:{page:'list',category:window.qaCategory??msg.data.categories[0],id:'local-application-001',code:window.qaCode??'local-supplier',editable:window.qaEditable??true}}
    else result={error:'本地测试在查重处停止'}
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
 assert(await start().isDisabled())
 assert.match(await page.locator('.entry-blockers').innerText(),/打开南网专用浏览器/)
 assert.match(await page.locator('.entry-progress').innerText(),/本地预检已通过/)
 assert(await page.getByRole('button',{name:'连接申报页',exact:true}).isDisabled())
 checks.push('切换到草稿录入后，项目扫描工作台仍挂载并保留组件状态')
 checks.push('普通网页提示需启动本机专用浏览器并连接具体申报页')
 assert.equal(await page.getByRole('button',{name:'打开南网浏览器',exact:true}).count(),1)
 assert.equal(await page.getByText('识别当前品类',{exact:true}).count(),0)
 await page.getByRole('button',{name:'打开南网浏览器',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('#platform-page option')?.value==='7')
 assert.match(await page.locator('.browser-control').innerText(),/南网专用浏览器已运行/)
 const connectButton=page.getByRole('button',{name:'连接申报页',exact:true})
 const oldStatus=await page.evaluate(()=>{
  const key='nw-browser-bridge-fixture',previous=localStorage.getItem(key)
  const status={...JSON.parse(previous),profileDir:'mock',diagnosticVersion:1,helperVersion:'1136217f35770a56ec8258cf6357f758b9e1beadb37ce48902fa7fdce4aa8d72'}
  localStorage.setItem(key,JSON.stringify(status));return previous
 })
 await page.getByRole('button',{name:'刷新页面列表'}).click()
 await page.getByRole('button',{name:'更新浏览器服务',exact:true}).waitFor()
 await connectButton.click()
 await page.waitForFunction(()=>document.querySelector('.connection-badge')?.textContent==='已连接（只读）')
 await page.getByRole('button',{name:'更新浏览器服务',exact:true}).click()
 await page.getByRole('button',{name:'暂不更新'}).click()
 await page.waitForTimeout(3300)
 assert.equal(await page.locator('#platform-page').inputValue(),'7')
 assert.equal(await page.locator('.connection-badge').innerText(),'已连接（只读）')
 assert.match(await page.locator('.entry-blockers').innerText(),/先更新浏览器服务/)
 assert(await start().isDisabled())
 assert.deepEqual(await page.evaluate(()=>window.qaCalls.map(c=>c.op)),['info'])
 await page.evaluate(previous=>localStorage.setItem('nw-browser-bridge-fixture',previous),oldStatus)
 await page.getByRole('button',{name:'刷新页面列表'}).click()
 await connectButton.waitFor();assert(await connectButton.isEnabled())
 assert(await start().isDisabled())
 checks.push('旧版只读连接，取消更新和轮询保留选择；升级后需重新连接，预检仍有效')
 await page.screenshot({path:path.join(output,'draft-desktop.png'),fullPage:true})
 await page.locator('.draft-connection').screenshot({path:path.join(output,'browser-connect.png')})
 const layouts=[]
 for(const width of [1920,1440,1024,768,430,386,320]){
  await page.setViewportSize({width,height:1100})
  const state=await page.evaluate(()=>{const panel=document.querySelector('.draft-connection');return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,panelOverflow:panel.scrollWidth>panel.clientWidth+1}})
  assert.equal(state.overflow,false,`page ${width}`)
  assert.equal(state.panelOverflow,false,`connection panel ${width}`)
  layouts.push(state)
  if([386,320].includes(width))await page.screenshot({path:path.join(output,`draft-${width}.png`),fullPage:true})
 }
 checks.push('普通网页连接区在 7 种宽度无页面横向溢出')
 await page.goto(base+'?panel')
 await page.waitForFunction(()=>document.querySelector('.status')?.textContent.includes('南网2027年度业绩资料库'))
 await nav('草稿录入').click()
 assert(await start().isDisabled())
 assert.match(await page.locator('.entry-blockers').innerText(),/完成数据预检/)
 await audit()
 assert(await start().isDisabled())
 assert.doesNotMatch(await page.locator('.entry-blockers').innerText(),/打开南网专用浏览器|完成数据预检/)
 await page.getByRole('button',{name:'连接申报页',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.connection-badge')?.textContent==='页面已连接')
 await page.waitForFunction(()=>!document.querySelector('.entry-blockers'))
 assert(await start().isEnabled())
 assert.equal(await page.locator('select[aria-label="录入模式"]').inputValue(),'录入所有合同')
 assert.deepEqual(await page.locator('select[aria-label="录入模式"] option').allTextContents(),['录入选中的合同','录入所有合同','仅核对'])
 assert.equal(await page.locator('select[aria-label="选择试录合同"]').count(),0)
 await page.setViewportSize({width:386,height:1000})
 await page.screenshot({path:path.join(output,'draft-ready-panel.png'),fullPage:true})
 checks.push('普通网页完成预检并连接模拟申报页，已准备 2 份合同并启用开始按钮')
 // Cancel first. A subsequent trial uses the read-only mock above.
 await start().click()
 await page.locator('.el-message-box').waitFor()
 assert.match(await page.locator('.el-message-box').innerText(),/共 2 份合同/)
 await page.locator('.el-message-box').getByRole('button',{name:'取消',exact:true}).click()
 await page.waitForFunction(()=>!document.querySelector('.el-message-box__wrapper')||getComputedStyle(document.querySelector('.el-message-box__wrapper')).display==='none')
 checks.push('默认批量模式的开始确认覆盖本批次 2 份合同，取消后无草稿写入')
 await page.getByRole('button',{name:'重新连接申报页',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.connection-badge')?.textContent==='页面已连接')
 await page.waitForFunction(()=>!document.querySelector('.entry-blockers'))
 assert(await start().isEnabled())
 await page.locator('select[aria-label="录入模式"]').selectOption('录入选中的合同')
 assert.equal(await page.locator('select[aria-label="选择试录合同"] option:not([disabled])').count(),2)
 assert.equal(await page.locator('.banner.warn').count(),0)
 checks.push('单份模式显示本批次全部 2 份合同供用户选择，申报页品类不参与筛选')
 await page.evaluate(()=>{window.qaCategory=''})
 await page.getByRole('button',{name:'重新连接申报页',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.connection-badge')?.textContent==='页面已连接')
 await page.waitForFunction(()=>!document.querySelector('.entry-blockers'))
 assert(await start().isEnabled())
 assert.equal(await page.locator('select[aria-label="选择试录合同"] option:not([disabled])').count(),2)
 checks.push('申报页没有可识别品类标题时仍可建立页面绑定并保留待录入合同')
 await page.locator('select[aria-label="录入模式"]').selectOption('录入选中的合同')
 await page.evaluate(()=>{window.qaEditable=false})
 await page.getByRole('button',{name:'重新连接申报页',exact:true}).click()
 await page.locator('.banner.err').waitFor()
 assert(await start().isDisabled())
 await page.evaluate(()=>{window.qaEditable=true;window.qaCode=''})
 await page.getByRole('button',{name:'连接申报页',exact:true}).click()
 await page.locator('.entry-ready').waitFor()
 assert(await start().isEnabled())
 checks.push('可编辑汇总页缺少 materialCategoryCod 时仍能用申请标识建立绑定并准备批量队列')
 await page.evaluate(()=>{window.qaCode='local-supplier'})
 await page.getByRole('button',{name:'重新连接申报页',exact:true}).click()
 await page.locator('.entry-ready').waitFor()
 await page.locator('select[aria-label="录入模式"]').selectOption('录入选中的合同')
 const selector=page.locator('select[aria-label="选择试录合同"]')
 await selector.selectOption({index:2})
 const expectedName=(await selector.locator('option:checked').innerText()).split(' · ').at(-1)
 await start().click()
 await page.locator('.el-message-box').getByRole('button',{name:'确认',exact:true}).click()
 await page.waitForFunction(()=>window.qaCalls.some(c=>c.op==='lookup'),null,{timeout:10000}).catch(async e=>{throw Error((await page.locator('body').innerText())+' '+e.message)})
 assert.deepEqual(await page.evaluate(()=>window.qaCalls.filter(c=>c.op!=='info')),[{op:'lookup',name:expectedName}])
 checks.push('从两份中只选第二份，确认后通过执行前复检并到达指定合同查重，模拟页面在此停止')
 assert.deepEqual(errors,[])
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify({checks,layouts,pageErrors:errors,platformAccess:'mocked local bridge API, no real website save'},null,2))
 for(const c of checks)console.log('PASS '+c)
}finally{await browser?.close();await server.close()}




