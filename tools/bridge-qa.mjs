import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {buildPageHelper,createPlatformMessenger} from './platform-messenger.mjs'
const base='https://www.bidding.csg.cn:9090/gmp/'
const list=base+'SupplierResourceSelfEvaluationEdit.html?reviewSupplierId=fixture&materialCategoryCod=ABC'
const category='10kV移开式高压开关柜'
const html=`<!doctype html><html><head><meta charset="utf-8"><title>连接回归页面</title></head><body><h1>${category}</h1><h2>合同业绩信息</h2><button>新增</button><a id="popup" href="${list}&popup=1" target="_blank">打开申报页</a></body></html>`
const browser=await chromium.launch({channel:'chrome',headless:true})
const checks=[]
try{
 const context=await browser.newContext()
 await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}))
 const page=await context.newPage()
 await page.goto(list)
 assert.equal(await page.evaluate(()=>typeof window.__nwDraftHandle),'undefined')
 let current=page
 const bridge=createPlatformMessenger({helperSource:await buildPageHelper(),getContext:()=>context,getCurrentPage:()=>current,setCurrentPage:p=>{current=p},pageById:id=>id==='existing'?page:undefined})
 const info=()=>bridge.message({pageId:'existing',op:'info',data:{categories:[category]}})
 const first=(await info()).data
 assert.deepEqual(first,{page:'list',id:'fixture',code:'ABC',category,editable:true,ready:true})
 checks.push('已加载的旧文档在首次连接时自动补加载控制程序')
 await page.evaluate(()=>{window.firstHandler=window.__nwDraftHandle})
 await Promise.all([info(),info()])
 assert.equal(await page.evaluate(()=>window.firstHandler===window.__nwDraftHandle),true)
 checks.push('重复和并发连接复用同一个页面控制程序')
 await page.evaluate(()=>{window.staleHandler=window.__nwDraftHandle;window.__nwDraftVersion='stale'})
 assert.equal((await info()).data.ready,true)
 assert.equal(await page.evaluate(()=>window.staleHandler!==window.__nwDraftHandle),true)
 checks.push('页面控制程序版本落后时，连接自动热更新到当前版本')
 await page.evaluate(()=>{delete window.__nwDraftHandle})
 assert.equal((await info()).data.ready,true)
 checks.push('控制程序缺失后自动恢复')
 await context.addInitScript({content:bridge.initScript})
 await page.reload()
 assert.equal((await info()).data.ready,true)
 checks.push('页面导航后初始化正常')
 const popupPromise=context.waitForEvent('page')
 await page.locator('#popup').click()
 const popup=await popupPromise
 await popup.waitForLoadState()
 current=popup
 assert.equal((await bridge.message({op:'info',data:{categories:[category]}})).data.ready,true)
 checks.push('平台新开标签页可连接')
 await page.goto('https://example.com/fixture')
 assert.equal(await page.evaluate(()=>typeof window.__nwDraftHandle),'undefined')
 await assert.rejects(()=>info(),/请在专用浏览器中打开南网业绩申报页面/)
 checks.push('其他站点不加载控制程序')
 await mkdir('artifacts/bridge-qa',{recursive:true})
 await writeFile('artifacts/bridge-qa/results.json',JSON.stringify({passed:true,checks},null,2))
 console.log(JSON.stringify({passed:true,checks},null,2))
}finally{await browser.close()}

