// Full browser regression. Every request is fulfilled in memory.
import {chromium} from 'playwright'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {execute} from '../src/jobs.ts'
const output=process.env.NW_COMPLETION_QA_OUTPUT||'artifacts/stability-review-qa/batch'
await mkdir(output,{recursive:true})
const origin='https://www.bidding.csg.cn:9090'
const list=origin+'/gmp/SupplierResourceSelfEvaluationEdit.html?reviewSupplierId=completion&materialCategoryCod=ABC'
const edit=origin+'/gmp/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=completion&materialCategoryCod=ABC'
const invoiceUrl=origin+'/gmp/invoicePrfInfoAdd.html',detailUrl=origin+'/gmp/resoInfoDirRelTagList.html'
const keys=['货物或应税劳务、服务名称','规格型号','单位','数量','单价（不含税）','金额（不含税）','税率（%）','税额','金额（含税）']
const jobs=[1,2,3].map(i=>({ht:'HT000'+i,yj:'YJ000'+i,category:'测试品类',name:'连续录入合同'+i,
 fields:{'合同名称':'连续录入合同'+i,'产品型号':'SCB-'+i,'销售数量':'1','计量单位':'台','合同金额（万元）':'0.0113','业绩类型':'其他国内业绩','业主单位类别':'公司','合同签订日期':'2026-01-02'},
 files:{'销售合同附件':['合同'+i+'.pdf']},invoices:[{id:'FP00000'+i,number:String(i).padStart(20,'0'),code:'',fields:{'发票号码':String(i).padStart(20,'0'),'开票日期':'2026-01-03','开票年份':'2026','开具金额（不含税/元）':'100','开具金额（含税/元）':'113','购买方名称':'购买方'+i,'销售方名称':'销售方'+i},
 lines:[Object.fromEntries(keys.map((key,index)=>[key,['*设备* 变压器','SCB-'+i,'台','1','100','100','13','13','113'][index]]))],
 files:{'发票附件':['发票'+i+'.pdf'],'查验结果截图':['查验'+i+'.png'],...(i===2?{'销售方名称不一致证明材料':['证明2.pdf']}:{})}}]}))
for(const [index,job] of jobs.entries()){
 const first=job.invoices[0]
 job.fields['销售数量']='3';job.fields['合同金额（万元）']='0.0339'
 job.invoices=[0,1,2].map(offset=>{
  const invoice=structuredClone(first),id=index*3+offset+1
  invoice.id='FP'+String(id).padStart(6,'0');invoice.number=String(id).padStart(20,'0');invoice.fields['发票号码']=invoice.number
  invoice.files=Object.fromEntries(Object.entries(first.files).map(([name,files])=>[name,files.map(file=>id+'-'+file)]))
  return invoice
 })
}
// The site's own DOM handlers are modelled here, including a persistent detail shell.
const script=`
const list=${JSON.stringify(list)},edit=${JSON.stringify(edit)},jobs=${JSON.stringify(jobs)},keys=${JSON.stringify(keys)};
window.closeInvoiceShell=frame=>{const shell=frame.parentElement;frame.remove();setTimeout(()=>shell.remove(),550)};
window.finishInvoice=frame=>{const shell=frame.parentElement;frame.remove();setTimeout(()=>shell.remove(),550);setTimeout(()=>window.saveInvoice(),900)};
const emit=action=>{const trace=JSON.parse(localStorage.getItem('trace')||'[]');trace.push(action);localStorage.setItem('trace',JSON.stringify(trace))};
const button=(root,label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;root.append(b);return b};
const table=(root,labels)=>{const el=document.createElement('table');el.innerHTML='<thead><tr>'+labels.map(l=>'<th>'+l+'</th>').join('')+'</tr></thead><tbody></tbody>';root.append(el);return el.tBodies[0]};
const upload=(root,name,files,owner)=>{const row=document.createElement('div');row.className='field';row.innerHTML='<label>'+name+'</label><input type="file" hidden multiple><span class="files"></span>';row.querySelector('span').textContent=(files[name]||[]).join(' ');row.querySelector('input').onchange=event=>{if(top.document.querySelector('iframe')?.contentDocument?.querySelector('iframe'))throw Error('Detail still open');files[name]=Array.from(event.target.files,f=>f.name);row.querySelector('span').textContent=files[name].join(' ');emit(owner+':upload:'+name)};root.append(row)};
const fields=(root,schema,values)=>{for(const name in schema){const row=document.createElement('div');row.className='field';row.innerHTML='<label>'+name+'</label><input>';let input=row.querySelector('input');if(['计量单位','业绩类型','业主单位类别'].includes(name)){const select=document.createElement('select');for(const value of ['',schema[name]])select.add(new Option(value,value));input.replaceWith(select);input=select}input.value=values[name]||'';input.oninput=input.onchange=()=>values[name]=input.value;root.append(row)}};
const shell=(parent,src)=>{const box=parent.createElement('div');box.className='c5-dialog';const frame=parent.createElement('iframe');frame.src=src;frame.style.cssText='width:1000px;height:600px';const close=parent.createElement('a');close.className='dialog-win-close';close.textContent='×';close.onclick=()=>{emit(top.activeName+':detail-close');frame.remove();setTimeout(()=>box.remove(),350)};box.append(close,frame);parent.body.append(box);return box};
if(location.pathname.endsWith('resoInfoDirRelTagList.html')){
 const item=top.activeInvoice,body=table(document.body,keys);document.body.insertAdjacentHTML('afterbegin','<h2>发票物资明细</h2>');
 const add=line=>{const row=body.insertRow();for(const key of keys){const input=document.createElement('input');input.value=line[key]||'';row.insertCell().append(input)}};
 item.lines.forEach(line=>{const row=body.insertRow();for(const key of keys)row.insertCell().textContent=line[key]||''});
 button(document.body,'添加',()=>add({}));button(document.body,'保存',()=>{emit(top.activeName+':detail-save');item.lines=Array.from(body.rows,row=>Object.fromEntries(keys.map((key,i)=>[key,row.cells[i].querySelector('input')?.value??row.cells[i].textContent])));for(const input of body.querySelectorAll('input'))input.parentElement.textContent=input.value;const notice=document.createElement('div');notice.setAttribute('role','status');notice.textContent='保存成功';document.body.append(notice)});
}else if(location.pathname.endsWith('invoicePrfInfoAdd.html')){
 const item=top.activeInvoice;document.body.innerHTML='<h2>发票类型</h2>';fields(document.body,jobs[0].invoices[0].fields,item.fields);button(document.body,'编辑',()=>shell(document,${JSON.stringify(detailUrl)}));
 for(const name of ['发票附件','查验结果截图','销售方名称不一致证明材料'])upload(document.body,name,item.files,top.activeName);
 button(document.body,'确定',()=>{emit(top.activeName+':invoice-confirm');top.finishInvoice(window.frameElement)});button(document.body,'取消',()=>top.closeInvoiceShell(window.frameElement));
}else{
 const records=JSON.parse(localStorage.getItem('records')||'{}');
 if(location.href===list){document.body.innerHTML='<h1>合同业绩信息</h1>';const body=table(document.body,['合同名称','产品型号','合同签订日期','合同金额（万元）','操作']);for(const item of Object.values(records)){const row=body.insertRow();for(const key of ['合同名称','产品型号','合同签订日期','合同金额（万元）'])row.insertCell().textContent=item.fields[key];button(row.insertCell(),'编辑',()=>{sessionStorage.setItem('current',item.fields['合同名称']);location.assign(edit)})}button(document.body,'新增',()=>{emit('list:add');sessionStorage.removeItem('current');location.assign(edit)});
 }else{document.body.innerHTML='<h1>业绩库业绩统计表</h1>';const item=records[sessionStorage.getItem('current')]||{fields:{},files:{},invoices:[]};window.activeName=item.fields['合同名称']||'';fields(document.body,jobs[0].fields,item.fields);upload(document.body,'销售合同附件',item.files,'contract');
 const save=()=>{window.activeName=item.fields['合同名称'];records[window.activeName]=item;localStorage.setItem('records',JSON.stringify(records))};
 button(document.body,'保存',()=>{save();emit(window.activeName+':contract-save');const notice=document.createElement('div');notice.setAttribute('role','status');notice.textContent='保存成功';document.body.append(notice);setTimeout(()=>notice.remove(),160)});
 button(document.body,'返回',()=>{emit((item.fields['合同名称']||'')+':list');location.assign(list)});
 const body=table(document.body,['发票号码','操作']);const addInvoice=invoice=>{const row=body.insertRow();row.insertCell().textContent=invoice.fields['发票号码'];button(row.insertCell(),'编辑',()=>open(invoice,false))};
 const open=(invoice,create)=>{window.activeName=item.fields['合同名称'];window.activeInvoice=structuredClone(invoice);window.saveInvoice=()=>{if(create){item.invoices.push(window.activeInvoice);addInvoice(window.activeInvoice)}save()};shell(document,${JSON.stringify(invoiceUrl)})};
 item.invoices.forEach(addInvoice);button(document.body,'新增',()=>open({fields:{},files:{},lines:[]},true));
 }
}
`
const html='<!doctype html><meta charset="utf-8"><script>'+script+'</script>'
const helper=(await build({...(process.env.NW_COMPLETION_QA_BASELINE?{stdin:{contents:await readFile(process.env.NW_COMPLETION_QA_BASELINE,'utf8'),loader:'ts',resolveDir:path.resolve('src'),sourcefile:'form.ts'}}:{entryPoints:['src/form.ts']}),bundle:true,format:'iife',write:false,target:'chrome120'})).outputFiles[0].text
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 await context.route('**/*',route=>[list,edit,invoiceUrl,detailUrl].includes(route.request().url())?route.fulfill({contentType:'text/html',body:html.replace('<script>','<body><script>')}):route.abort())
 await context.addInitScript({content:helper})
 const page=await context.newPage(),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(list)
 const send=(op,data={})=>page.evaluate(m=>window.__nwDraftHandle(m),{id:'completion',code:'ABC',op,data})
 const port={guard(){},async files(group){return Object.fromEntries(Object.entries(group).map(([key,names])=>[key,names.map(name=>({__nwFile:true,name,type:'application/pdf',base64:'VEVTVA=='}))]))},async record(){},async call(op,data){return send(op,data)},async navigate(op,data,next){const navigation=page.waitForURL(next==='list'?list:edit);try{await send(op,data)}catch(e){if(!/destroyed|navigat/.test(e.message))throw e}await navigation;await page.waitForLoadState('load')}}
 await execute(port,jobs)
 const first=await page.evaluate(()=>({records:JSON.parse(localStorage.getItem('records')),trace:JSON.parse(localStorage.getItem('trace')),url:location.href}))
 assert.equal(Object.keys(first.records).length,3)
 assert.equal(first.url,list)
 assert.equal(first.trace.filter(s=>s==='list:add').length,3)
 for(const [i,job] of jobs.entries()){
  const stored=first.records[job.name];assert.deepEqual(stored.fields,job.fields);assert.equal(stored.invoices.length,3);for(const [n,invoice] of job.invoices.entries()){assert.deepEqual(stored.invoices[n].fields,invoice.fields);assert.deepEqual(stored.invoices[n].lines,invoice.lines);assert.deepEqual(stored.invoices[n].files,invoice.files)}
  const steps=['detail-save','detail-close','upload:发票附件','upload:查验结果截图',...(i===1?['upload:销售方名称不一致证明材料']:[]),'invoice-confirm','contract-save','list']
  let cursor=-1;for(const step of steps){cursor=first.trace.indexOf(job.name+':'+step,cursor+1);assert(cursor>=0,'Missing ordered step '+job.name+':'+step)}
  if(i<jobs.length-1)assert(first.trace.indexOf('list:add',cursor+1)>cursor)
 }
 assert.equal(first.trace.filter(s=>s.endsWith(':detail-close')).length,9)
 await execute(port,jobs)
 const final=await page.evaluate(()=>({records:JSON.parse(localStorage.getItem('records')),trace:JSON.parse(localStorage.getItem('trace'))}))
 assert.deepEqual(final.records,first.records)
 assert.equal(final.trace.filter(s=>s==='list:add').length,3)
 assert.equal(final.trace.filter(s=>s.endsWith(':detail-save')).length,9)
 assert.equal(final.trace.filter(s=>s.endsWith(':invoice-confirm')).length,9)
 assert.equal(final.trace.filter(s=>s.endsWith(':detail-close')).length,18)
 assert.deepEqual(errors,[])
 await page.screenshot({path:output+'/three-contracts.png',fullPage:true})
 const report={passed:true,contracts:3,invoices:9,detailSaves:9,detailCloseRequestsIncludingReadback:18,invoiceConfirmations:9,delayedDetailShellMs:350,delayedInvoiceShellMs:550,delayedInvoiceListMs:900,listAdds:3,repeatedRunDuplicates:0,proofAttachmentTested:true,finalPage:'合同业绩汇总列表',externalRequests:0,trace:final.trace,errors}
 await writeFile(output+'/browser-regression.json',JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify(report,null,2))
}finally{await browser.close()}
