import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {buildPageHelper} from './platform-messenger.mjs'
const helper=await buildPageHelper(),checks=[]
const expected=['国有企业（央企）','国有企业(地方国企)','民营企业(私营企业)','港澳台企业','中外合资企业','外资企业','其他企业','事业单位','机关','社会团体','医疗机构','其他单位']
const liveOptions=await readFile('artifacts/owner-selection-qa/live-owner-options.json','utf8').then(text=>JSON.parse(text).options).catch(()=>expected.map((text,i)=>({id:'fixture-owner-'+i,text:text.replace(/\(/g,'（').replace(/\)/g,'）')})))
assert.ok(liveOptions.length>5,'Need the complete owner dictionary')
const html=`<!doctype html><meta charset="utf-8"><title>业主单位类别回归</title><style>.c5-pulldown-list{display:none}.c5-pulldown-list.open{display:block}</style>
<h1>业绩库业绩统计表</h1><div class="field"><label>合同名称</label><input value=""></div>
<div class="field"><label>产品型号</label><input value="型号1"></div><div class="field"><label>销售数量</label><input value="12"></div>
<div class="field"><label>计量单位</label><select><option value="unit-tai">台</option><option>套</option></select></div>
<div class="field"><label>合同金额（万元）</label><input value="10"></div><div class="field"><label>业绩类型</label><select><option>其他国内业绩</option></select></div>
<div class="fluid-row"><div><label><span>*</span>业主单位类别：</label></div><div class="form-group"><div class="c5-pulldown" data-uid="owner-menu" databind="materialIndicatorData.vF7"><input type="text" class="form-control" autocomplete="off" placeholder="请选择"><span><i class="toggle-btn">展开</i></span></div></div></div>
<button id="save">保存</button><button id="submit">提交</button>
<script>window.ownerOptions=${JSON.stringify(liveOptions)};window.ownerState={id:'',text:'',commits:0,saves:0,submits:0};
const control=document.querySelector('.c5-pulldown'),input=control.querySelector('input');let menu;
window.renderMenu=()=>{menu?.remove();menu=document.createElement('ul');menu.className='c5-pulldown-list';menu.dataset.uid='owner-menu';menu.innerHTML=window.ownerOptions.map(({id,text})=>'<li data-id="'+id+'"><a href="#" title="'+text+'">'+text+'</a></li>').join('');document.body.append(menu);menu.addEventListener('click',event=>{const link=event.target.closest('li:not(.tip, .select-all) a');if(!link||!menu.contains(link)||link.closest('.disabled'))return;event.preventDefault();const li=link.closest('li');input.value=link.innerText;Object.assign(window.ownerState,{id:li.dataset.id,text:link.innerText,commits:window.ownerState.commits+1});menu.classList.remove('open')})};window.renderMenu();
control.addEventListener('click',event=>{if(event.target.matches('.form-control,.toggle-btn'))menu.classList.toggle('open')});
document.querySelector('#save').onclick=()=>window.ownerState.saves++;document.querySelector('#submit').onclick=()=>window.ownerState.submits++;
</script>`
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const context=await browser.newContext();await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}));await context.addInitScript({content:helper})
 const page=await context.newPage();await page.goto('https://www.bidding.csg.cn:9090/gmp/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=owner-fixture')
 const send=(op,data)=>page.evaluate(m=>window.__nwDraftHandle(m),{scope:'nw-draft',op,id:'owner-fixture',code:'',data})
 const select=(text,owners=expected)=>send('contract',{fields:{'业主单位类别':text},choices:{contract:{'业主单位类别':owners}},files:{}})
 const read=text=>send('readContract',{fields:{'业主单位类别':text},choices:{contract:{'业主单位类别':expected}},names:{}})
 const snapshot=()=>page.evaluate(()=>[...document.querySelectorAll('.field input,.field select')].map(e=>e.value))
 const before=await snapshot();assert.equal((await send('info',{})).ready,true)
 const choices=await send('choices',{names:['业主单位类别'],tags:[],categories:[]});assert.deepEqual(choices.options['业主单位类别'],liveOptions.map(o=>o.text));checks.push('完整实时字典原样读取，保留平台显示文字')
 await select('国有企业（央企）');const state=await page.evaluate(()=>window.ownerState);assert.equal(state.id,liveOptions.find(o=>o.text==='国有企业（央企）').id);await read('国有企业（央企）');checks.push('央企按完整名称选择，平台数据ID与显示文字同步')
 await page.evaluate(()=>{window.ownerOptions.reverse();window.renderMenu()});await select('国有企业（央企）');checks.push('菜单重排仍精确选中同一类别')
 await page.evaluate(()=>{window.ownerOptions=window.ownerOptions.filter(o=>!/医疗/.test(o.text));window.ownerOptions.push({id:'new-unrelated',text:'新增无关类别'});window.renderMenu()});await select('国有企业（央企）');checks.push('无关选项增减不阻断目标选择')
 await select('国有企业(地方国企)');assert.equal(await page.locator('.c5-pulldown input').inputValue(),'国有企业（地方国企）');await read('国有企业(地方国企)');checks.push('地方国企兼容旧总表半角括号，选择及回读通过')
 await select('民营企业(私营企业)');assert.equal(await page.locator('.c5-pulldown input').inputValue(),'民营企业（私营企业）');await read('民营企业(私营企业)');checks.push('民营企业兼容括号差异，选择及回读通过')
 await page.locator('.c5-pulldown input').click();await select('国有企业（央企）');await read('国有企业（央企）');checks.push('已展开的C5菜单可以继续选择')
 await page.evaluate(()=>{const other=document.createElement('ul');other.className='c5-pulldown-list open';other.dataset.uid='other-owner';other.innerHTML='<li><a href="#">国有企业（央企）</a></li>';document.body.append(other)});await select('民营企业(私营企业)');checks.push('同时展开的其他菜单按data-uid隔离')
 await assert.rejects(()=>select('央企',['央企']),/匹配 0/);assert.equal(await page.locator('.c5-pulldown input').inputValue(),'民营企业（私营企业）');checks.push('缩写与部分名称仍停止，原选择保持不变')
 await page.evaluate(()=>{window.ownerOptions=window.ownerOptions.filter(o=>o.text!=='国有企业（央企）');window.renderMenu()});await assert.rejects(()=>select('国有企业（央企）'),/匹配 0/);checks.push('目标类别缺失时停止，保持其他企业性质区分')
 await page.evaluate(()=>{window.ownerOptions.push({id:'duplicate',text:'民营企业(私营企业)'});window.renderMenu()});await assert.rejects(()=>select('民营企业(私营企业)'),/重复/);checks.push('半角与全角括号导致的等价重复仍停止')
 await page.evaluate(options=>{window.ownerOptions=options;window.renderMenu()},liveOptions);await assert.rejects(()=>select('港澳台企业',['国有企业（央企）']),/不在总表/);checks.push('总表未收录的目标类别仍停止')
 assert.deepEqual(await snapshot(),before);checks.push('合同名称、型号、数量、计量单位、金额及业绩类型保持不变')
 await send('contract',{fields:{'计量单位':'台'},choices:{contract:{'计量单位':['台','个','套','间隔']}},files:{}});await send('readContract',{fields:{'计量单位':'台'},choices:{contract:{'计量单位':['台','套','间隔']}},names:{}});checks.push('计量单位按名称选择与回读保持兼容')
 await page.evaluate(options=>{const control=document.querySelector('.c5-pulldown'),select=document.createElement('select');for(const {id,text} of options)select.add(new Option(text,id));control.replaceWith(select);document.querySelectorAll('.c5-pulldown-list').forEach(e=>e.remove())},liveOptions)
 await select('国有企业(地方国企)');await read('国有企业(地方国企)');checks.push('原生下拉同样支持旧总表括号写法与精确回读')
 assert.deepEqual(await page.evaluate(()=>({saves:window.ownerState.saves,submits:window.ownerState.submits})),{saves:0,submits:0});checks.push('所有专项验证保存与提交次数均为零')
 const result={passed:true,liveOptionCount:liveOptions.length,checks};await mkdir('artifacts/owner-selection-qa',{recursive:true});await writeFile('artifacts/owner-selection-qa/results.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2))
}finally{await browser.close()}
