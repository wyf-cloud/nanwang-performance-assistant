import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {buildPageHelper} from './platform-messenger.mjs'
const url='https://www.bidding.csg.cn:9090/gmp/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=unit-fixture'
const helper=await buildPageHelper(),checks=[]
const html=`<!doctype html><meta charset="utf-8"><title>计量单位回归</title><style>.c5-pulldown-list{display:none}.c5-pulldown-list.open{display:block}</style>
<h1>业绩库业绩统计表</h1>
<div class="field"><label>合同名称</label><input name="contract-name"></div>
<div class="field"><label>产品型号</label><input></div><div class="field"><label>销售数量</label><input></div>
<div class="fluid-row"><div><label><span>*</span>计量单位：</label></div><div class="form-group"><div class="c5-pulldown" data-uid="pulldown1" databind="materialIndicatorData.vF3"><input type="text" class="form-control" autocomplete="off" placeholder="请选择"><span><i class="toggle-btn">展开</i></span></div></div></div>
<div class="field"><label>合同金额（万元）</label><input></div><div class="field"><label>业绩类型</label><select><option>南网业绩</option></select></div><div class="field"><label>业主单位类别</label><select><option>公司</option></select></div>
<button id="save">保存</button><button id="submit">提交</button>
<script>
window.unitState={id:'',text:'',commits:0,saves:0,submits:0};window.unitOptions=[['00470001','台'],['00470002','个'],['00470012','面']];
const control=document.querySelector('.c5-pulldown'),input=control.querySelector('input');let menu;
window.renderUnitMenu=()=>{menu?.remove();menu=document.createElement('ul');menu.className='c5-pulldown-list';menu.dataset.uid='pulldown1';menu.innerHTML=window.unitOptions.map(([id,text])=>'<li data-id="'+id+'"><a href="#" title="'+text+'">'+text+'</a></li>').join('');document.body.append(menu);menu.addEventListener('click',event=>{const link=event.target.closest('li:not(.tip, .select-all) a');if(!link||!menu.contains(link)||link.closest('.disabled'))return;event.preventDefault();const li=link.closest('li');input.value=link.innerText;Object.assign(window.unitState,{id:li.dataset.id,text:link.innerText,commits:window.unitState.commits+1});menu.classList.remove('open')});};window.renderUnitMenu();
control.addEventListener('click',event=>{if(event.target.matches('.form-control,.toggle-btn'))menu.classList.toggle('open')});
document.querySelector('#save').onclick=()=>window.unitState.saves++;document.querySelector('#submit').onclick=()=>window.unitState.submits++;
</script>`
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const context=await browser.newContext();await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}));await context.addInitScript({content:helper})
 const page=await context.newPage();await page.goto(url)
 const send=(op,data)=>page.evaluate(m=>window.__nwDraftHandle(m),{scope:'nw-draft',op,id:'unit-fixture',code:'',data})
 const select=text=>send('contract',{fields:{'计量单位':text},choices:{contract:{'计量单位':['台','个','面','套']}},files:{}})
 const read=text=>send('readContract',{fields:{'计量单位':text},names:{}})
 const choices=()=>send('choices',{names:['计量单位'],tags:[],categories:[]})
 assert.equal((await send('info',{})).ready,true)
 // The platform delegates to "li:not(.tip, .select-all) a". A click on li does nothing.
 await select('台');assert.deepEqual(await page.evaluate(()=>window.unitState),{id:'00470001',text:'台',commits:1,saves:0,submits:0})
 checks.push('C5 选项内部链接生效，显示文本和平台字段值同步')
 await read('台');assert.equal(await page.locator('.c5-pulldown-list.open').count(),0);checks.push('选择后精确回读通过且菜单收起')
 assert.deepEqual((await choices()).options['计量单位'],['台','个','面']);assert.equal(await page.locator('.c5-pulldown-list.open').count(),0);checks.push('读取 C5 下拉选项后恢复关闭状态')
 await page.locator('.c5-pulldown input').click();assert.deepEqual((await choices()).options['计量单位'],['台','个','面']);assert.equal(await page.locator('.c5-pulldown-list.open').count(),1)
 await select('面');assert.equal(await page.locator('.c5-pulldown input').inputValue(),'面');checks.push('已展开菜单可读取并继续选择，无需再次切换菜单')
 await page.evaluate(()=>{const other=document.createElement('ul');other.className='c5-pulldown-list open';other.dataset.uid='other-unit';other.innerHTML='<li><a href="#">台</a></li><li><a href="#">错误选项</a></li>';document.body.append(other)})
 await select('台');await read('台');assert.equal(await page.locator('.c5-pulldown input').inputValue(),'台');checks.push('同时展开的其他菜单按控件标识隔离')
 await assert.rejects(()=>select('套'),/匹配 0/);assert.equal(await page.locator('.c5-pulldown input').inputValue(),'台');checks.push('目标选项缺失时保持原值并停止')
 await page.evaluate(()=>{window.unitOptions.push(['duplicate','台']);window.renderUnitMenu()});await assert.rejects(()=>select('台'),/重复/);checks.push('重复选项仍阻止歧义选择')
 await page.evaluate(()=>{window.unitOptions=[['00470001','台'],['00470012','面']];window.renderUnitMenu();document.querySelector('.c5-pulldown-list[data-uid="pulldown1"] li:last-child').className='disabled'})
 await assert.rejects(()=>select('面'),/匹配 0/);checks.push('禁用选项被排除')
 assert.deepEqual(await page.evaluate(()=>({saves:window.unitState.saves,submits:window.unitState.submits})),{saves:0,submits:0});checks.push('全部检查未触发保存或提交')
 await mkdir('artifacts/unit-selection-qa',{recursive:true});await writeFile('artifacts/unit-selection-qa/results.json',JSON.stringify({passed:true,checks},null,2));console.log(JSON.stringify({passed:true,checks},null,2))
}finally{await browser.close()}

