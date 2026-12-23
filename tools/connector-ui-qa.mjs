// Browser acceptance test with isolated local responses. Never contacts live accounts or the user's bridge.
import assert from 'node:assert/strict'
import path from 'node:path'
import {existsSync} from 'node:fs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'

const origin='http://localhost:45095'
const dist=path.resolve('dist'),directory=path.resolve('artifacts/connector-ui-qa')
await mkdir(directory,{recursive:true})
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)||chromium.executablePath()
const browser=await chromium.launch({headless:true,executablePath})
const context=await browser.newContext({viewport:{width:1440,height:1050}})
const checks=[],unexpected=[],pageErrors=[]
const user={id:'00000000-0000-4000-8000-000000000001',email:'connector-qa@example.invalid',aud:'authenticated',role:'authenticated',created_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{}}
const profile={...user,status:'active',role:'user',display_name:'连接器验收',department:null,phone:null,access_starts_at:null,access_expires_at:null}
let mode='offline',statusRequests=0
const current={opened:true,currentPageId:'page-fixture',pages:[{id:'page-fixture',url:'https://www.bidding.csg.cn/gmp/SupplierResourceSelfEvaluationEdit.html',title:'验收申报页',current:true}],diagnosticVersion:2,helperReload:true,helperVersion:'fixture-helper',product:'nanwang-connector',connectorVersion:'1.0.0-test',managed:true}
const cors={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-private-network':'true'}
function check(name,value){assert.ok(value,name);checks.push({name,passed:true});console.log('PASS '+name)}
try{
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url())
  const json=(data,status=200)=>route.fulfill({status,headers:{...cors,'content-type':'application/json'},body:JSON.stringify(data)})
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors})
  if(url.origin===origin){
   const file=path.resolve(dist,decodeURIComponent(url.pathname).slice(1)||'index.html')
   assert.ok(file===dist||file.startsWith(dist+path.sep))
   const type=file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'text/html'
   return route.fulfill({body:await readFile(file),contentType:type})
  }
  if(url.hostname.endsWith('.supabase.co')){
   if(url.pathname==='/auth/v1/token')return json({access_token:'fixture-access-token',refresh_token:'fixture-refresh-token',token_type:'bearer',expires_in:3600,user})
   if(url.pathname==='/auth/v1/user')return json(user)
   if(url.pathname==='/rest/v1/profiles')return json(profile)
   if(url.pathname==='/rest/v1/operation_logs')return json([])
   if(url.pathname.startsWith('/rest/v1/rpc/')||url.pathname.startsWith('/functions/v1/'))return json({ok:true})
  }
  if(url.origin==='http://127.0.0.1:5174'&&url.pathname==='/api/browser/status'){
   statusRequests++
   assert.equal(request.headers().authorization,'Bearer fixture-access-token')
   if(mode==='offline')return route.abort('connectionrefused')
   if(mode==='expired')return json({error:'此账号使用期限已到，请联系管理员续期。'},403)
   if(mode==='session')return json({error:'登录已失效，请重新登录。'},401)
   if(mode==='service')return json({error:'Supabase 账号状态暂时读取失败，请稍后重试。'},503)
   if(mode==='legacy')return json({...current,product:undefined,connectorVersion:undefined,managed:undefined})
   if(mode==='manual')return json({...current,connectorVersion:null,managed:false})
   return json(current)
  }
  unexpected.push(url.origin+url.pathname)
  await route.abort('blockedbyclient')
 })
 const page=await context.newPage();page.on('pageerror',error=>pageErrors.push(error.message))
 page.setDefaultTimeout(10000)
 await page.goto(origin)
 await page.getByLabel('邮箱',{exact:true}).fill(user.email)
 await page.getByLabel('密码',{exact:true}).fill('fixture-password')
 await page.getByRole('button',{name:'登录',exact:true}).click()
 await page.getByRole('button',{name:'草稿录入',exact:true}).click()
 const control=page.locator('.browser-control')
 await control.getByText('连接器未连接',{exact:true}).waitFor()
 check('网络断开时显示中文连接提示，不要求运行批处理',!(await control.innerText()).includes('.bat'))
 const before=statusRequests;await page.waitForTimeout(3300)
 check('连接失败后停止自动轮询',statusRequests===before)
 await page.screenshot({path:path.join(directory,'offline.png'),fullPage:true})
 async function refresh(next,label){mode=next;await page.getByRole('button',{name:'刷新页面列表',exact:true}).click();await control.getByText(label,{exact:true}).waitFor()}
 await refresh('connected','连接器已连接')
 check('显示连接器版本', (await control.innerText()).includes('1.0.0-test'))
 check('页面列表恢复',await page.locator('#platform-page').count()===1)
 const connectedCount=statusRequests;await page.waitForTimeout(3300)
 check('手动刷新成功后恢复自动轮询',statusRequests>connectedCount)
 await page.screenshot({path:path.join(directory,'connected.png'),fullPage:true})
 await refresh('offline','连接器未连接')
 check('连接丢失后清空旧页面列表',await page.locator('#platform-page').count()===0)
 await refresh('expired','账号已到期')
 check('账号到期显示中文续期指导',(await control.innerText()).includes('延长有效期'))
 await refresh('session','平台登录已失效')
 check('登录失效单独显示', (await control.innerText()).includes('重新登录'))
 await refresh('service','连接器服务异常')
 check('云端请求失败保持为服务异常',!(await control.innerText()).includes('账号已停用'))
 await refresh('legacy','连接器已连接')
 check('缺少新增元数据的兼容服务仍可使用',(await control.innerText()).includes('未提供'))
 await refresh('manual','连接器已连接')
 check('手动运行服务不会冒充自动运行连接器',!(await control.innerText()).includes('托管运行'))
 await page.setViewportSize({width:390,height:844})
 await page.waitForFunction(()=>!document.querySelector('.el-message'))
 check('窄屏内容没有横向溢出',await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
 await page.screenshot({path:path.join(directory,'mobile.png'),fullPage:true})
 check('页面没有脚本异常',pageErrors.length===0)
 check('未访问真实云账号、真实浏览器服务或其它网络',unexpected.length===0)
}finally{
 await writeFile(path.join(directory,'result.json'),JSON.stringify({checks,pageErrors,unexpected,statusRequests},null,2))
 await context.close();await browser.close()
}
