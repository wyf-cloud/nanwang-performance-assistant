// Uses an isolated browser profile and fixture credentials. No real API request.
import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'

const out='artifacts/api-key-persistence-qa'
await fs.mkdir(out,{recursive:true})
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'nanwang-api-key-qa-'))
const server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}})
const bin=chromium.executablePath(),executablePath=existsSync(bin)?bin:'C:/Program Files/Google/Chrome/Application/chrome.exe'
let context,page,origin,apiRequests=0
const errors=[],checks=[]
const field=()=>page.getByLabel('DeepSeek API Key',{exact:true})
async function startBrowser(){
 context=await chromium.launchPersistentContext(profile,{headless:true,executablePath,viewport:{width:1440,height:1100}})
 await context.route('https://api.deepseek.com/**',async route=>{apiRequests++;await route.abort()})
 await context.addInitScript(()=>{window.showDirectoryPicker=async()=>navigator.storage.getDirectory()})
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
 page=await context.newPage()
 await page.goto(origin)
}
async function ready(){await field().waitFor({timeout:20000});await page.waitForSelector('.welcome button.primary:enabled')}
async function createLibrary(name){
 await page.getByRole('button',{name:'新建资料库',exact:true}).click()
 await page.locator('.el-message-box input').fill(name)
 await page.getByRole('button',{name:'创建',exact:true}).click()
 await ready()
}
async function expectKey(value){
 await page.waitForFunction(value=>document.querySelector('#ai-api-key')?.value===value,value)
 assert.equal(await field().inputValue(),value)
}
function passed(description){checks.push(description);console.log('PASS '+description)}
try{
 await server.listen();origin=server.resolvedUrls.local[0]
 await startBrowser()
 await createLibrary('持久化验证甲')
 assert.equal(await field().inputValue(),'')
 await field().fill('qa-fixture-key-a')
 assert.equal(await page.evaluate(()=>localStorage.getItem('nanwang:deepseek-api-key')),'qa-fixture-key-a')
 assert.match(await page.locator('#ai-key-help').innerText(),/已自动保存/)
 await page.reload();await ready();await expectKey('qa-fixture-key-a')
 passed('填写后立即保存，刷新页面自动恢复')
 await page.getByRole('button',{name:'数据预检',exact:true}).click()
 await page.getByRole('button',{name:'资料工作台',exact:true}).click()
 await ready();await expectKey('qa-fixture-key-a')
 passed('页面切换后自动恢复')
 await page.close();page=await context.newPage();await page.goto(origin);await ready();await expectKey('qa-fixture-key-a')
 passed('关闭网页再开新页面后自动恢复')
 await context.close();context=undefined
 await startBrowser();await ready();await expectKey('qa-fixture-key-a')
 assert.equal(await page.locator('.connection.connected').count(),0)
 passed('完全退出并重启浏览器后自动恢复，连接状态等待重新验证')
 await createLibrary('持久化验证乙');await expectKey('qa-fixture-key-a')
 await page.reload();await ready();await expectKey('qa-fixture-key-a')
 passed('新建并切换资料库后沿用已保存的密钥')
 const second=await context.newPage();await second.goto(origin);await second.locator('#ai-api-key').waitFor()
 await field().fill('qa-fixture-key-b')
 await second.waitForFunction(()=>document.querySelector('#ai-api-key')?.value==='qa-fixture-key-b')
 passed('更新密钥后其他已打开页面同步更新')
 await field().fill('')
 await second.waitForFunction(()=>document.querySelector('#ai-api-key')?.value==='')
 assert.equal(await page.evaluate(()=>localStorage.getItem('nanwang:deepseek-api-key')),null)
 await page.reload();await ready();await expectKey('')
 passed('清空输入框即删除本机密钥，其他页面同步清空且刷新后保持为空')
 await field().fill('qa-fixture-key-c')
 await page.locator('.ai-settings').screenshot({path:out+'/saved-desktop.png'})
 await page.setViewportSize({width:386,height:865})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.locator('.ai-settings').screenshot({path:out+'/saved-mobile.png'})
 await field().fill('')
 await second.close()
 const originalRead=await page.evaluate(()=>!!Storage.prototype.getItem)
 assert(originalRead)
 await page.evaluate(()=>{Storage.prototype.setItem=function(){throw new DOMException('fixture quota failure','QuotaExceededError')}})
 await field().fill('qa-fixture-never-saved')
 assert.match(await page.locator('#ai-key-help[role="alert"]').innerText(),/尚未保存/)
 assert.equal(await page.evaluate(()=>localStorage.getItem('nanwang:deepseek-api-key')),null)
 passed('本地存储写入失败明确提示，不误报保存成功')
 await page.reload();await ready();await expectKey('')
 await page.evaluate(()=>Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('fixture blocked storage','SecurityError')}}))
 await page.getByRole('button',{name:'数据预检',exact:true}).click()
 await page.getByRole('button',{name:'资料工作台',exact:true}).click()
 await ready()
 assert.match(await page.locator('#ai-key-help[role="alert"]').innerText(),/阻止/)
 passed('本地存储被禁用时页面正常打开并提示原因')
 assert.equal(apiRequests,0)
 assert.deepEqual(errors,[])
 await fs.writeFile(out+'/results.json',JSON.stringify({passed:true,checks,viewportChecks:[1440,386],pageErrors:errors,apiRequests,realCredentialsUsed:false},null,2))
}finally{
 await context?.close();await server.close()
}
