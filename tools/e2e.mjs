import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import Excel from 'exceljs'
const dist=path.resolve('dist');await fs.mkdir('artifacts/no-config-qa',{recursive:true})
const errors=[]
const browserPath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync)||chromium.executablePath()
const ctx=await chromium.launchPersistentContext('',{headless:true,executablePath:browserPath})
try{
 const addr='http://localhost:45090/'
 // This regression covers the local workbench. Keep status polling in memory
 // so an isolated test origin never contacts the user's running browser bridge.
 await ctx.addInitScript(()=>{
  const originalFetch=window.fetch.bind(window)
  window.fetch=(input,init)=>{
   const url=typeof input==='string'?input:input instanceof URL?input.href:input.url
   if(url==='http://127.0.0.1:5174/api/browser/status')return Promise.resolve(new Response(JSON.stringify({opened:false,currentPageId:'',pages:[],diagnosticVersion:2}),{headers:{'content-type':'application/json'}}))
   return originalFetch(input,init)
  }
 })
 const page=await ctx.newPage();
 await page.route(addr+'**',async r=>{const relative=new URL(r.request().url()).pathname.slice(1)||'index.html';const file=path.resolve(dist,relative);if(file!==dist&&!file.startsWith(dist+path.sep))throw Error('测试资源路径越界');const contentType=relative.endsWith('.js')?'application/javascript':relative.endsWith('.css')?'text/css':relative.endsWith('.woff2')?'font/woff2':'text/html';await r.fulfill({path:file,contentType})});page.on('pageerror',e=>{console.error(e);errors.push(e.message)});page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,250))});page.setDefaultTimeout(8000)
 await page.goto(addr);await page.waitForSelector('h1');await page.setViewportSize({width:1300,height:845});await page.screenshot({path:'artifacts/home.png'});await page.goto(addr+'?panel');await page.setViewportSize({width:386,height:865});await page.waitForSelector('h1');await page.screenshot({path:'artifacts/panel.png'});
 await page.evaluate(()=>{window.permissionRequests=0;FileSystemDirectoryHandle.prototype.requestPermission=async function(){window.permissionRequests++;return 'granted'};window.showDirectoryPicker=async()=>navigator.storage.getDirectory()});await page.getByText('新建资料库',{exact:true}).click();await page.getByRole('button',{name:'创建',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.banner')?.textContent?.includes('已创建')||document.querySelector('.banner.err'),null,{timeout:18000});console.log(await page.locator('.banner').innerText());assert.equal(await page.locator('.banner.err').count(),0)
 assert.equal((await page.locator('.library-location code').innerText()).trim(),'南网2027年度业绩资料库');await page.evaluate(()=>{window.permissionRequests=0})
 await page.evaluate(()=>{window.locationPickerStart='';window.showDirectoryPicker=async options=>{window.locationPickerStart=options.startIn.name;return options.startIn}})
 await page.getByRole('button',{name:'在系统中查看完整位置'}).click()
 await page.waitForFunction(()=>window.locationPickerStart==='南网2027年度业绩资料库')
 console.log('当前资料库目录名称可见，系统位置选择器从当前目录打开')
 await page.screenshot({path:'artifacts/no-config-qa/library-location.png'})
 await page.getByText('开始整表预检').click();await page.waitForSelector('.result',{timeout:20000});await page.screenshot({path:'artifacts/check.png'});assert.match(await page.locator('.result').innerText(),/整表已暂停/);assert.equal(await page.evaluate(()=>window.permissionRequests),1,'预检必须在当前网页请求目录读写权限')
 const docs=await page.evaluate(async()=>{const files=[];async function rec(h){for await(const it of h.values()){if(it.kind==='directory')await rec(it);else files.push(it.name)}}await rec(await navigator.storage.getDirectory());return files});assert(docs.some(f=>f.endsWith('.log'))&&docs.filter(f=>f.endsWith('.xlsx')).length>=3);console.log('浏览器端初始化、预检、报告、日志已核实',docs.length)
 const names=['资料工作台','数据预检','草稿录入','任务记录']
 assert.deepEqual(await page.locator('nav button span').allTextContents(),names)
 assert.equal(await page.getByText('申报配置',{exact:true}).count(),0)
 assert.equal(await page.getByText('保存规则',{exact:true}).count(),0)
 assert.doesNotMatch(await page.locator('.items').innerText(),/申报配置|E7001|E7003/)
 let multipleSellers=''
 const fixture=await fs.mkdtemp(path.join(os.tmpdir(),'nw-browser-flow-'))
 try{
  execFileSync(process.execPath,['--import','tsx','tools/flow-fixture.ts',fixture],{stdio:'pipe'})
  const payload=[]
  async function gather(folder,prefix=''){for(const entry of await fs.readdir(folder,{withFileTypes:true})){const relative=prefix+entry.name;if(entry.isDirectory())await gather(path.join(folder,entry.name),relative+'/');else payload.push([relative,(await fs.readFile(path.join(folder,entry.name))).toString('base64')])}}
  await gather(fixture)
  const book=new Excel.Workbook();await book.xlsx.load(Buffer.from(payload.find(([name])=>name==='南网业绩申报总表.xlsx')[1],'base64'));book.getWorksheet('发票信息').getCell('I3').value='另一家电气有限公司';multipleSellers=Buffer.from(await book.xlsx.writeBuffer()).toString('base64')
  await page.evaluate(async payload=>{
   const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('南网2027年度业绩资料库')
   for(const [relative,base64] of payload){const parts=relative.split('/'),name=parts.pop();let target=lib;for(const part of parts)target=await target.getDirectoryHandle(part,{create:true});const h=await target.getFileHandle(name,{create:true}),stream=await h.createWritable();await stream.write(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));await stream.close()}
  },payload)
 }finally{await fs.rm(fixture,{recursive:true,force:true})}
 await page.getByRole('button',{name:'重新预检',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.result h2')?.textContent==='本地预检通过',null,{timeout:20000})
 assert.match(await page.locator('.result').innerText(),/2 份合同.*3 张发票.*4 条明细.*8 个有效附件/)
 await page.screenshot({path:'artifacts/no-config-qa/audit-passed.png'})
 console.log('默认新库直接填写，两份合同、三张发票、四条明细、八份附件通过浏览器预检')
 await page.evaluate(async base64=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('南网2027年度业绩资料库'),h=await lib.getFileHandle('南网业绩申报总表.xlsx'),stream=await h.createWritable();await stream.write(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));await stream.close()
 },multipleSellers)
 await page.getByRole('button',{name:'重新预检',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.result h2')?.textContent==='整表已暂停',null,{timeout:20000})
 assert.equal(await page.getByRole('button',{name:'记录人工复核依据',exact:true}).count(),3)
 for(let n=0;n<3;n++){
  await page.getByRole('button',{name:'记录人工复核依据',exact:true}).first().click()
  await page.locator('.el-message-box__input input').fill('已核对平台申请主体与销售方名称变更证明')
  await page.locator('.el-message-box').getByRole('button',{name:'记录复核',exact:true}).click()
  await page.waitForFunction(n=>document.querySelectorAll('.items article button').length===2-n||!!document.querySelector('.banner.err'),n)
  assert.equal(await page.locator('.banner.err').count(),0)
 }
 assert.equal(await page.locator('.result h2').innerText(),'本地预检通过')
 console.log('多销售方逐项人工复核、保存依据及复检通过，无配置入口依赖')

 for(const name of names){await page.locator('nav').getByRole('button',{name,exact:true}).click();assert.equal(await page.locator('h1').innerText(),name);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
 await page.locator('nav').getByRole('button',{name:names[0],exact:true}).click()
 assert.deepEqual(await page.locator('.flow button').allTextContents(),['1整理合同与发票','2整表预检','3保存草稿'])
 await page.locator('.flow button').nth(1).click();assert.equal(await page.locator('h1').innerText(),'数据预检')
 await page.reload();await page.waitForFunction(()=>document.querySelector('.status')?.textContent?.includes('南网2027年度业绩资料库'))
 assert.equal(await page.locator('.banner.err').count(),0)
 await page.screenshot({path:'artifacts/no-config-qa/panel.png'})
 await page.goto(addr);await page.waitForFunction(()=>document.querySelector('.status')?.textContent?.includes('南网2027年度业绩资料库'));await page.setViewportSize({width:1360,height:900});await page.screenshot({path:'artifacts/no-config-qa/home.png'})
 assert.deepEqual(await page.locator('nav button span').allTextContents(),names)
 assert.equal(errors.length,0);console.log('四项导航、三步流程、无配置预检、刷新恢复和窄屏布局通过')
}finally{await ctx.close()}
