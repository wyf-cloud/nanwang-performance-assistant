// Isolated Chrome fixture: fulfill every navigation in-memory, never contact an external service.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {build} from 'esbuild'
import {contractLocator} from '../src/contract-identity.ts'
import {execute} from '../src/jobs.ts'
import {defaults} from '../src/model.ts'
import {mappedChoices} from '../src/choices.ts'
const bin=chromium.executablePath(),helper=(await build({entryPoints:['src/form.ts'],bundle:true,format:'iife',write:false,target:'chrome120'})).outputFiles[0].text;const context=await chromium.launchPersistentContext('',{executablePath:existsSync(bin)?bin:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
try{
 const category='10kV移开式高压开关柜',base='https://www.bidding.csg.cn:9090/gmp/static/mm/supplier/suppliermanage/supplierresourcepoolmanage/',list=base+'supplierresourceselfeval/sup_resource_eval/SupplierResourceSelfEvaluationEdit.html?reviewSupplierId=demo&materialCategoryCod=ABC',edit=base+'sup_resource_material_upload/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=demo'
 const line={'货物或应税劳务、服务名称':'开关柜','规格型号':'KYN','单位':'面','数量':'1','单价（不含税）':'100','金额（不含税）':'100','税率（%）':'13','税额':'13','金额（含税）':'113','电压等级':'10kV'}
 const fields={'合同名称':'试验一','产品型号':'KYN','销售数量':'4','计量单位':'面','合同金额（万元）':'0.0452','业绩类型':'南网业绩','业主单位类别':'公司','业主单位名称':'测试公司','合同签订日期':'2025-01-01','业主联系人':'张某','业主联系电话':'010-12345678'}
 const invoices=[1,2].map(n=>({id:'FP'+n,number:String(n).padStart(20,'0'),code:'',fields:{'发票类型':'数电发票(不含发票代码)','发票号码':String(n).padStart(20,'0'),'开票日期':'2025-01-02','开票年份':'2025','开具金额（不含税/元）':'200','开具金额（含税/元）':'226','购买方名称':'测试公司','销售方名称':'测试供货公司'},lines:[line,line],files:{'发票附件':['FP'+n+'.pdf'],'查验结果截图':['FP'+n+'.png']}}))
 const job={category,ht:'HT0001',yj:'YJ0001',fields,name:fields['合同名称'],files:{'销售合同附件':['合同.pdf']},invoices}
 const html=`<html lang="zh-CN"><meta charset="utf-8"><body><script>
 const list=${JSON.stringify(list)},edit=${JSON.stringify(edit)},job=${JSON.stringify(job)};let stored=JSON.parse(localStorage.getItem('store')||'null');const save=()=>localStorage.setItem('store',JSON.stringify(stored));const container=document.createElement('main');document.body.appendChild(container)
 function button(root,name,fn){let b=document.createElement('button');b.innerText=name;b.onclick=fn;root.append(b)}
 function table(root,cols){let t=document.createElement('table');t.innerHTML='<thead><tr>'+cols.map(n=>'<th>'+n+'</th>').join('')+'</tr></thead><tbody></tbody>';root.append(t);return t.tBodies[0]}
 const types=['南网业绩','其他国内业绩','境外业绩','国网业绩'],inv=['纸质发票/电子发票(含发票代码)','数电发票(不含发票代码)']
 function form(root,values,files,item){for(const n in values){let g=document.createElement('div');g.className='field';g.innerHTML='<label>'+n+'</label>';root.append(g)
 if(n==='发票类型'){
  for(const value of inv){let l=document.createElement('label'),r=document.createElement('input');r.type='radio';r.name='invoice-type';r.checked=item.fields[n]===value;r.onchange=()=>item.fields[n]=value;l.append(r,value);g.append(l)}continue
 }
 if(n==='计量单位'){
  const e=document.createElement('input');e.name=n;e.readOnly=true;e.placeholder='请选择';e.value=item.fields[n]||'';e.setAttribute('aria-expanded','false');e.onclick=()=>{const old=document.getElementById('unit-menu');if(old){old.remove();e.setAttribute('aria-expanded','false');return}const menu=document.createElement('ul');menu.id='unit-menu';menu.style.cssText='position:absolute;max-height:90px;overflow:auto';document.body.append(menu);e.setAttribute('aria-expanded','true');for(const v of (window.unitOptions||['面','台'])){const opt=document.createElement('li');opt.innerText=v;const commit=()=>{e.value=v;item.fields[n]=v;menu.remove();e.setAttribute('aria-expanded','false')};for(const event of ['pointerdown','mousedown','click'])opt.addEventListener(event,()=>{if((window.unitActivation||'click')===event)commit()});menu.append(opt)}};g.append(e);continue
 }
 if(n==='业绩类型'){
  let e=document.createElement('select');e.name=n;e.add(new Option('请选择',''));for(const v of types)e.add(new Option(v,v));const disabled=new Option('停用');disabled.disabled=true;e.add(disabled);e.value=item.fields[n]||'';e.onchange=()=>item.fields[n]=e.value;g.append(e);continue
 }
 if(n==='业主单位类别'){
  let input=document.createElement('input');g.append(input);input.readOnly=true;input.setAttribute('role','combobox');input.setAttribute('aria-controls','owner-menu');input.value=item.fields[n]||'';input.onclick=()=>{const old=document.getElementById('owner-menu');if(old){old.remove();return}const menu=document.createElement('ul');menu.id='owner-menu';menu.setAttribute('role','listbox');document.body.append(menu);for(const v of ['公司','其他，含分支机构']){let opt=document.createElement('li');opt.setAttribute('role','option');opt.innerText=v;opt.onclick=()=>{input.value=v;item.fields[n]=v;menu.remove()};menu.append(opt)}};continue
 }
 let inp=document.createElement('input');inp.value=item.fields[n]||'';inp.oninput=()=>item.fields[n]=inp.value;g.append(inp)}
 for(const n in files){let g=document.createElement('div');g.className='field';g.innerHTML='<label>'+n+'</label><input type=file hidden multiple><span></span>';let inp=g.querySelector('input'),s=g.querySelector('span');s.innerText=item.files[n]||'';inp.onchange=()=>{item.files[n]=Array.from(inp.files,f=>f.name).join(' ');s.innerText=item.files[n]};root.append(g)}}
 function dlg(){const e=document.createElement('div');e.setAttribute('role','dialog');document.body.append(e);return e}
 function invoice(item,cb){const d=dlg();form(d,job.invoices[0].fields,job.invoices[0].files,item);
 const items=Array.from(d.querySelectorAll('.field'))
 for(const names of [['开票日期','开票年份'],['开具金额（不含税/元）','开具金额（含税/元）'],['购买方名称','销售方名称']]){
  const row=document.createElement('div');row.className='form-row';d.append(row)
  for(const n of names){const g=items.find(el=>el.querySelector('label')?.textContent===n),title=document.createElement('div');title.append(g.querySelector('label'));g.className='form-group';row.append(title,g);if(n==='开票日期'||n==='开票年份')g.querySelector('input').placeholder=n==='开票日期'?'请选择日期':'请选择年度'}
 }
 button(d,'编辑',()=>{let md=dlg();md.innerText='发票物资明细';let keys=Object.keys(job.invoices[0].lines[0]);const body=table(md,keys);function add(line){let r=body.insertRow();for(const k of keys){let e=document.createElement(k==='电压等级'?'select':'input');if(k==='电压等级')for(const v of ['','10kV','35kV'])e.add(new Option(v,v));e.value=line[k]||'';r.insertCell().append(e);e.oninput=()=>line[k]=e.value}}item.lines.forEach(add);button(md,'添加',()=>{const line={};item.lines.push(line);add(line)});button(md,'保存',()=>md.remove());button(md,'取消',()=>md.remove())});button(d,'确定',()=>{cb();d.remove()});button(d,'取消',()=>d.remove())}
 if(location.href===list){container.innerHTML='<h1>'+job.category+'</h1><h2>合同业绩信息</h2>';button(container,'新增',()=>{localStorage.setItem('creates',String(Number(localStorage.getItem('creates'))+1));location.assign(edit)});button(container,'提交',()=>localStorage.setItem('submitted','true'));const body=table(container,['选择','序号','合同名称','产品型号','合同签订日期','合同金额（万元）','操作']);if(stored){const row=body.insertRow();row.insertCell().innerText='□';row.insertCell().innerText='1';for(const k of ['合同名称','产品型号','合同签订日期','合同金额（万元）'])row.insertCell().innerText=stored.fields[k];button(row.insertCell(),'编辑',()=>location.assign(edit))}}
 else{container.innerText='业绩库业绩统计表';stored??={fields:{},files:{},invoices:[]};form(container,job.fields,job.files,stored);button(container,'保存',()=>{save();const s=document.createElement('span');s.setAttribute('role','status');s.innerText='保存成功';document.body.append(s);setTimeout(()=>s.remove(),150)});button(container,'返回',()=>location.assign(list));const b=table(container,['发票号码','操作']);function add(item){const r=b.insertRow();r.insertCell().innerText=item.fields['发票号码'];button(r.insertCell(),'修改',()=>invoice(item,save))}stored.invoices.forEach(add);button(container,'新增',()=>{let item={fields:{},files:{},lines:[]};invoice(item,()=>{stored.invoices.push(item);add(item);save()})})}
 </script></body></html>`
 await context.route('**/*',route=>{const u=route.request().url();if(u===list||u===edit)return route.fulfill({contentType:'text/html',body:html});return route.abort()})
 const page=await context.newPage();page.on('pageerror',console.error);await page.addInitScript({content:helper});await page.goto(list);await page.waitForLoadState('load')
 const send=async(op,data={})=>{if(['lookup','open'].includes(op)&&!('key' in data))data={...contractLocator(job,[job]),...data};const arg={scope:'nw-draft',id:'demo',code:'ABC',op,data};return page.evaluate(async m=>{if(['contract','invoice'].includes(m.op))for(const [key,paths]of Object.entries(m.data.files))m.data.files[key]=paths.map(n=>new File(['TEST'],n));return window.__nwDraftHandle(m)},arg)}
 const port={guard(){},async files(a){return a},async record(j,i,state,s){console.log(i,state,s||'')},async call(op,d){return send(op,{...d,choices:entryChoices})},async navigate(op,d,next){const p=page.waitForURL(next==='list'?list:edit,{timeout:6000});try{await send(op,d)}catch(e){if(!/destroyed|closed|navigat/.test(e.message))throw e}await p;await page.waitForLoadState('load')}}
 const read=()=>send('choices',{names:['业绩类型','业主单位类别','计量单位','发票类型'],tags:['电压等级'],categories:[category]})
 const contract={'业绩类型':['南网业绩','其他国内业绩','境外业绩','国网业绩'],'计量单位':['面','台'],'业主单位类别':['公司','其他，含分支机构']}
 const entryChoices={contract:{...contract,'计量单位':mappedChoices(defaults(),category).contract['计量单位']}}
 assert.equal((await read()).category,category)
 await page.goto(edit);await page.waitForLoadState('load')
 const initialPage=await send('info',{categories:[category]});assert.equal(initialPage.editable,true);assert.equal(initialPage.ready,true)
 await page.evaluate(()=>{const mask=document.createElement('div');mask.className='loading-mask';document.body.append(mask)})
 assert.equal((await send('info',{categories:[category]})).ready,false,'loading masks must block transition readiness')
 await page.locator('.loading-mask').evaluate(e=>e.remove())
 await page.evaluate(()=>{const field=Array.from(document.querySelectorAll('.field')).find(g=>g.innerText.trim().startsWith('计量单位'));window.removedReadinessField=field;field.remove()})
 assert.equal((await send('info',{categories:[category]})).ready,false,'missing core controls must block transition readiness')
 await page.evaluate(()=>document.body.append(window.removedReadinessField))
 assert.equal((await send('info',{categories:[category]})).ready,true)
 await page.evaluate(()=>{const e=document.createElement('div');e.setAttribute('role','option');e.textContent='错误菜单';document.body.append(e)})
 const options=await read();assert.deepEqual(options.options,contract);assert.deepEqual(options.warnings,[])
 assert.equal(await page.locator('[name=业绩类型]').inputValue(),'');assert.equal(await page.locator('#owner-menu').count(),0)
 // Other controls may render as a portal and a readonly input without native ARIA options.
 await page.evaluate(()=>{
  const group=document.createElement('div');group.className='field';group.innerHTML='<label>*申报品类：</label><input readonly placeholder="请选择">';document.body.append(group)
  group.querySelector('input').onclick=()=>{
   const old=document.getElementById('cat-options');if(old){old.remove();return}
   const ul=document.createElement('ul');ul.id='cat-options';ul.className='select-dropdown';ul.innerHTML='<li>请选择</li><li>10kV固定式高压开关柜</li><li>10kV移开式高压开关柜</li>';document.body.append(ul)
  }
 })
 const cats=await send('choices',{names:['申报品类'],tags:[],categories:[category]})
 assert.deepEqual(cats.options['申报品类'],['10kV固定式高压开关柜','10kV移开式高压开关柜']);assert.equal(await page.locator('#cat-options').count(),0)
 // Exercise the same built-in unit dictionary passed by runner.run, including its extra legacy label.
 await send('contract',{fields:{'计量单位':'台'},choices:entryChoices,files:{}})
 assert.equal(await page.locator('[name=计量单位]').inputValue(),'台')
 await send('readContract',{fields:{'计量单位':'台'},choices:entryChoices,names:{}})
 await page.evaluate(()=>{window.unitOptions=['台','新增单位','面']})
 await send('readContract',{fields:{'计量单位':'台'},choices:entryChoices,names:{}})
 await send('contract',{fields:{'计量单位':'面'},choices:entryChoices,files:{}})
 assert.equal(await page.locator('[name=计量单位]').inputValue(),'面')
 await page.evaluate(()=>{window.unitOptions=['台','台','面']})
 await assert.rejects(()=>send('contract',{fields:{'计量单位':'台'},choices:entryChoices,files:{}}),/计量单位.*重复/)
 assert.equal(await page.locator('[name=计量单位]').inputValue(),'面')
 await page.evaluate(()=>{window.unitOptions=['套','台']})
 await assert.rejects(()=>send('readContract',{fields:{'计量单位':'面'},choices:entryChoices,names:{}}),/计量单位.*匹配 0/)
 await assert.rejects(()=>send('contract',{fields:{'计量单位':'面'},choices:entryChoices,files:{}}),/计量单位.*匹配 0/)
 assert.equal(await page.locator('#unit-menu').count(),0)
 // Exercise option widgets that commit on down events instead of click.
 for(const activation of ['mousedown','pointerdown']){
  await page.evaluate(mode=>window.unitActivation=mode,activation)
  await send('contract',{fields:{'计量单位':'台'},choices:entryChoices,files:{}})
  assert.equal(await page.locator('[name=计量单位]').inputValue(),'台',activation+' must select the requested unit')
  await page.evaluate(()=>{window.unitActivation='click';document.querySelector('[name=计量单位]').value=''})
 }
 // Reproduce the screenshot: events ignored, placeholder remains and the menu stays open.
 await page.evaluate(()=>{window.unitActivation='never';document.querySelector('[name=计量单位]').value=''})
 await assert.rejects(()=>send('contract',{fields:{'计量单位':'台'},choices:entryChoices,files:{}}),/计量单位 选择未生效，等待超时，请检查页面状态/)
 const unitInput=page.locator('[name=计量单位]')
 assert.equal(await unitInput.inputValue(),'')
 assert.equal(await unitInput.getAttribute('placeholder'),'请选择')
 assert.equal(await unitInput.isVisible(),true)
 assert.equal(await page.locator('#unit-menu').count(),1)
 // Resume against the already-open menu after its page event handler becomes responsive.
 await page.evaluate(()=>window.unitActivation='mousedown')
 await send('contract',{fields:{'计量单位':'台'},choices:entryChoices,files:{}})
 assert.equal(await page.locator('[name=计量单位]').inputValue(),'台')
 assert.equal(await page.locator('#unit-menu').count(),0)
 // A same-row sibling display must not be mistaken for this control's value.
 await page.evaluate(()=>{const input=document.querySelector('[name=计量单位]'),sibling=document.createElement('span');sibling.className='el-select__selected-item';sibling.textContent='相邻伪选项';input.parentElement.prepend(sibling)})
 await send('readContract',{fields:{'计量单位':'台'},choices:entryChoices,names:{}})
 await page.locator('[name=计量单位]').evaluate(input=>input.parentElement.querySelector('.el-select__selected-item').remove())
 await page.evaluate(()=>{
  const input=document.querySelector('[name=计量单位]'),e=document.createElement('select');e.name='计量单位'
  for(const value of ['请选择','台','套'])e.add(new Option(value,value==='请选择'?'':value))
  input.replaceWith(e)
 })
 await send('contract',{fields:{'计量单位':'台'},choices:entryChoices,files:{}})
 await send('readContract',{fields:{'计量单位':'台'},choices:entryChoices,names:{}})
 assert.equal(await page.locator('[name=计量单位]').inputValue(),'台')
 await assert.rejects(()=>send('contract',{fields:{'计量单位':'面'},choices:entryChoices,files:{}}),/计量单位.*匹配 0/)
 assert.equal(await page.evaluate(()=>localStorage.getItem('store')),null)
 await page.goto(edit);await page.waitForLoadState('load')
 console.log('计量单位：内置字典与实时菜单增减、重排兼容；精确选择、原生下拉、回读通过；重复和目标缺失仍暂停。')
 await assert.rejects(()=>send('contract',{fields:{'业绩类型':'南网业绩'},choices:{contract:{'业绩类型':['南网业绩']}},files:{}}),/业绩类型.*顺序/)
 await assert.rejects(()=>send('contract',{fields:{'业绩类型':'南网'},files:{}}),/业绩类型.*匹配 0/)
 await page.evaluate(()=>document.querySelector('[name=业绩类型]').add(new Option('南网业绩','copy')))
 await assert.rejects(()=>send('contract',{fields:{'业绩类型':'南网业绩'},files:{}}),/业绩类型.*重复/)
 assert.match((await read()).warnings.join(''),/业绩类型.*重复/)
 await page.getByRole('button',{name:'新增',exact:true}).click();assert.deepEqual((await read()).options,{'发票类型':['纸质发票/电子发票(含发票代码)','数电发票(不含发票代码)']})
 assert.equal(await page.locator('input:checked').count(),0)
 await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:'添加',exact:true}).click();assert.deepEqual((await read()).options,{'标签：电压等级':['10kV','35kV']})
 // Discover previously unconfigured dropdowns, but not neighboring plain text cells.
 await page.evaluate(()=>{
  const t=document.querySelector('[role=dialog] table'),row=t.tBodies[0].rows[0]
  const at=Array.from(t.tHead.rows[0].cells).findIndex(th=>th.innerText==='单位')
  row.cells[at].innerHTML='<select><option>请选择</option><option>面</option><option>台</option></select>'
  const h=document.createElement('th');h.innerText='*防护等级';t.tHead.rows[0].append(h)
  row.insertCell().innerHTML='<select><option>IP 54</option><option>IP65</option></select>'
 })
 const more=await send('choices',{names:[],tags:[],categories:[category]})
 assert.deepEqual(more.options,{'明细单位':['面','台'],'标签：电压等级':['10kV','35kV'],'标签：防护等级':['IP 54','IP65']})
 assert.equal(await page.evaluate(()=>localStorage.getItem('store')),null);await page.goto(list);await page.waitForLoadState('load')
 console.log('读取原生下拉、独立弹出菜单、发票单选、品类明细选项；重复、错项、顺序不一致均拦截，采集写入 0。')
 await page.evaluate(()=>{
  const table=document.querySelector('main table'),body=table.tBodies[0];body.replaceChildren()
  for(let i=1;i<=6;i++){const row=body.insertRow();row.insertCell().innerText='□';row.insertCell().innerText=String(i);row.insertCell().innerText='已存在合同'+i;for(const v of ['KYN','2025/01/01','0.045200'])row.insertCell().innerText=v;row.insertCell().innerText='编辑'}
  for(const label of ['合计','平均值']){const row=body.insertRow();row.insertCell().innerText='';row.insertCell().innerText=label;row.insertCell().innerText='-';row.insertCell().innerText='-';for(const v of ['KYN','2025/01/01','0.045200'])row.insertCell().innerText=v;}
  document.body.append(document.createTextNode('共 6 条'))
 })
 assert.equal(await send('lookup',{name:'本页不存在的合同'}),false,'六条合同加合计、平均值应完整核对，且未命中合同应返回 false')
 assert.equal(await send('lookup',{name:'已存在合同6'}),true,'最后一条合同应纳入查重')
 // Icon-only operation controls must be uniquely resolved within the matching row.
 await page.evaluate(()=>{
  const table=document.querySelector('main table'),body=table.tBodies[0];body.replaceChildren()
  const row=body.insertRow();row.insertCell().innerText='□';row.insertCell().innerText='1';row.insertCell().innerText='图标编辑入口合同';for(const v of ['KYN','2025/01/01','0.045200'])row.insertCell().innerText=v;
  const cell=row.insertCell()
  document.body.lastChild?.remove()
  for(let i=0;i<2;i++){const b=document.createElement('button');b.innerHTML='<svg aria-hidden="true"></svg>';b.onclick=()=>location.assign(edit);cell.append(b)}
  document.body.append(document.createTextNode('共 1 条'))
 })
 await assert.rejects(()=>send('open',{name:'图标编辑入口合同',existing:true}),/操作列编辑入口匹配到 2 项/)
 await page.locator('main table tbody tr td:last-child button').last().evaluate(e=>e.remove())
 await send('open',{name:'图标编辑入口合同',existing:true})
 await page.waitForURL(url=>url.href===edit)
 assert.equal(new URL(page.url()).pathname.endsWith('ResourceSupportingMaterialsPrfEdit.html'),true,'唯一图标入口应打开已有记录')
 await page.goto(list);await page.waitForLoadState('load')
 console.log('图标式编辑入口回归通过：唯一图标可定位，多个图标会停止并报出匹配数。')
 console.log('六条合同加合计、平均值可正确核对，汇总行不计入合同数')
 await page.evaluate(()=>{const original=document.querySelector('main table'),clone=original.cloneNode(true);clone.style.cssText='position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden';document.body.append(clone)})
 const longName='大型成套设备采购及安装服务合同'.repeat(12)
 await page.evaluate(name=>{const body=document.querySelector('main table tbody'),row=body.insertRow();row.insertCell().innerText='□';row.insertCell().innerText='7';row.insertCell().innerText=name;for(const v of ['KYN','2025/01/01','0.045200'])row.insertCell().innerText=v;row.insertCell().innerText='编辑';document.body.append(document.createTextNode('共 1 条'))},longName)
 assert.equal(await send('lookup',{name:longName}),true,'长合同名称应完整匹配')
 await page.evaluate(name=>{document.querySelector('main table tbody tr td:nth-child(3)').innerText=name.slice(0,35)+'...'},longName)
 await assert.rejects(()=>send('lookup',{name:longName}),/截断/)
 await page.evaluate(()=>{document.querySelector('main table tbody').replaceChildren();document.body.lastChild?.remove()})
 await page.evaluate(()=>{const pager=document.createElement('ul');pager.className='el-pager';pager.innerHTML='<li>1</li><li>2</li>';document.body.append(pager)})
 await assert.rejects(()=>send('lookup',{name:job.name}),/多个分页/)
 await page.locator('.el-pager').evaluate(e=>e.remove())
 assert.equal((await send('info',{categories:[category]})).category,category);const codeOptional=await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.delete('materialCategoryCod');history.replaceState({},'',u);return true});assert(codeOptional);const listInfo=await send('info',{categories:[category]});assert.equal(listInfo.page,'list');assert.equal(listInfo.editable,true);assert.equal(listInfo.id,'demo');assert.equal(listInfo.code,'');await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('materialCategoryCod','ABC');history.replaceState({},'',u)});await execute(port,[job]);await execute(port,[job]);const result=await page.evaluate(()=>[localStorage.getItem('creates'),JSON.parse(localStorage.getItem('store')),localStorage.getItem('submitted')]);assert.equal(result[0],'1');assert.equal(result[1].invoices.length,2);for(const inv of result[1].invoices){assert.equal(inv.fields['开票日期'],'2025-01-02');assert.equal(inv.fields['开票年份'],'2025')};assert.equal(result[1].invoices[0].fields['购买方名称'],'测试公司');assert.equal(result[1].invoices[0].fields['销售方名称'],'测试供货公司');assert.equal(result[1].fields['合同金额（万元）'],'0.0452');assert.equal(result[1].invoices[1].lines.length,2);assert.equal(result[2],null);console.log('重复表头副本可定位主列表、长合同名命中、截断名单暂停、多页名单暂停。两轮执行：1份合同 / 2张发票 / 4条明细，重复新增0，提交0，页面控制：无扩展注入')
}finally{await context.close()}

