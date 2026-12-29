import {contractKey,identityFields,type ContractLocator} from './contract-identity'
import {noteLengthError} from './note-limit'
import {recognitionTiming,type RecognitionTiming} from './recognition-timing'
import {assertPlatformList,matchExactPlatformChoice,platformChoiceKey,platformChoiceText} from './platform-choice'
import type {ReadResult} from './choices'
// Isolated-world adapter. Only rendered form controls and the site's own draft actions.
import type {Info,Values,Invoice} from './jobs'
const list='SupplierResourceSelfEvaluationEdit.html',edit='ResourceSupportingMaterialsPrfEdit.html'
const sleep=(n:number)=>new Promise(r=>setTimeout(r,n))
const flat=(s:string)=>s.replace(/[\s*＊:：]/g,'').replaceAll('（','(').replaceAll('）',')').replaceAll('，',',')
const txt=(e:Element)=>flat((e as HTMLElement).innerText||e.textContent||'')
const visible=(e:Element)=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'
const all=(root:ParentNode,q:string)=>Array.from(root.querySelectorAll<HTMLElement>(q)).filter(visible)
function one<T>(xs:T[],name:string):T{if(xs.length!==1)throw Error(`${name} 匹配到 ${xs.length} 项，需核对页面`);return xs[0]}
/**
 * Wait for a state transition. DOM mutations wake the check immediately. A
 * bounded pulse remains as a fallback for widgets that update internal state
 * without changing the DOM. The timeout is only a safety boundary and never a
 * reason to advance to the next operation.
 */
async function wait<T>(fn:()=>T|undefined,name:string,ms=10000,pulseMs=300,onTimeout?:()=>Error):Promise<T>{
 const start=Date.now(),deadline=start+ms
 let result:T|undefined
 const check=()=>{try{const value=fn();if(value){result=value;return true}}catch(error){throw error}return false}
 if(check())return result as T
 while(Date.now()<deadline){
  let resolveWake!:()=>void
  const wake=new Promise<void>(resolve=>{resolveWake=resolve})
  const observers:MutationObserver[]=[]
  const observe=(doc:Document)=>{const observer=new MutationObserver(()=>resolveWake());observer.observe(doc,{subtree:true,childList:true,attributes:true,characterData:true});observers.push(observer)}
  observe(document)
  for(const frame of nestedFrames())if(frame.contentDocument&&frame.contentDocument!==document)observe(frame.contentDocument)
  const remaining=Math.max(1,deadline-Date.now())
  const pulse=setTimeout(resolveWake,Math.min(pulseMs,remaining))
  try{await wake}
  finally{clearTimeout(pulse);observers.forEach(observer=>observer.disconnect())}
  if(check())return result as T
 }
 throw onTimeout?.()??Error(name+'，等待超时，请检查页面状态')
}
const dialogSelector='[role=dialog],dialog[open],.el-dialog,.ivu-modal,.ant-modal,.mini-window,.vxe-modal--box,.c5-dialog'
const pageLoadingSelector='.el-loading-mask,.ivu-loading,.ivu-spin,.ant-spin-spinning,.vxe-loading,.layui-layer-loading,[aria-busy=true],.is-loading,.loading,.loading-mask'
const coreEditFields=['合同名称','产品型号','销售数量','计量单位','合同金额（万元）','业绩类型','业主单位类别']
const COMMAND_READY_TIMEOUT_MS=15_000
const COMMAND_READY_POLL_MS=250
const dialogs=()=>all(document,dialogSelector).filter(e=>!all(e,dialogSelector).length)
function nestedFrames(root:Document=document,seen=new Set<Document>()):HTMLIFrameElement[]{if(seen.has(root))return [];seen.add(root);const frames=Array.from(root.querySelectorAll<HTMLIFrameElement>('iframe'));return frames.flatMap(frame=>[frame,...(frame.contentDocument?nestedFrames(frame.contentDocument,seen):[])])}
function frameDocument(frame:HTMLIFrameElement){const doc=frame.contentDocument;return doc?.readyState==='complete'&&doc.body?doc:undefined}
function matchingFrames(path:string){return nestedFrames().filter(frame=>{try{return new URL(frame.src,location.href).pathname.endsWith(path)&&visible(frame)&&pageVisible(frame.ownerDocument)}catch{return false}})}
function frameFor(path:string){const frames=matchingFrames(path);return frames.length?one(frames,'业务窗口框架'):undefined}
function pageVisible(root:ParentNode):boolean{if(root.nodeType===9){const doc=root as Document;if(doc===document)return true;const frame=doc.defaultView?.frameElement as HTMLIFrameElement|null;return !!frame&&frame.isConnected&&frame.contentDocument===doc&&visible(frame)&&pageVisible(frame.ownerDocument)}return root.nodeType===1&&(root as Element).isConnected&&visible(root as Element)&&pageVisible((root as Element).ownerDocument)}
// A content document can disappear before the surrounding dialog finishes closing.
function windowLifetime(root:ParentNode){
 const host=root.nodeType===9?(root as Document).defaultView?.frameElement as HTMLElement|null:root as HTMLElement
 const shell=host?.closest<HTMLElement>(dialogSelector)
 const contentClosed=()=>!pageVisible(host||root)
 return {shell,contentClosed,closed:()=>contentClosed()&&(!shell||!pageVisible(shell))}
}
function renderedDocuments(){return [document,...nestedFrames().map(frame=>frameDocument(frame)).filter((doc):doc is Document=>!!doc&&pageVisible(doc))]}
function uiDiagnostic(stage:string){
 const docs=renderedDocuments()
 return {stage,dialogCount:docs.reduce((n,doc)=>n+all(doc,dialogSelector).length,0),invoiceFrames:matchingFrames('/invoicePrfInfoAdd.html').length,detailFrames:matchingFrames('/resoInfoDirRelTagList.html').length,loadingCount:docs.reduce((n,doc)=>n+all(doc,pageLoadingSelector).length,0)}
}
const noticeSelector='[role=status],[role=alert],.el-message,.ivu-message,.mini-messagebox,.ant-message,.c5-message,.c5-messagebox,.c5-alert'
const validationSelector='.el-form-item__error,.ivu-form-item-error-tip,.ant-form-item-explain-error,.mini-errorIcon,.c5-field-error'
function feedbackSnapshot(){return new Map(renderedDocuments().flatMap(doc=>all(doc,noticeSelector)).map(el=>[el,txt(el)]))}
function saveFeedbackFailure(before:Map<HTMLElement,string>,label:string){
 const docs=renderedDocuments(),fresh=docs.flatMap(doc=>all(doc,noticeSelector)).filter(el=>!before.has(el)||before.get(el)!==txt(el))
 const failure=fresh.find(el=>/失败|错误|必填|不能为空|请填写|请完善|不正确|不合法|不一致|超过.{0,12}(长度|字符|限制)|超时/.test(el.innerText))||docs.flatMap(doc=>all(doc,validationSelector)).find(el=>el.innerText.trim()||el.getAttribute('title'))
 if(failure)throw Error(label+'未完成：'+(failure.innerText.trim()||failure.getAttribute('title')||'请核对平台校验提示').slice(0,240))
}
async function waitInvoiceList(label:string,expected?:{number:string,code:string,lengths?:number[]}){
 let previous='',stable=0
 await wait(()=>{
  if(dialogs().length||matchingFrames('/invoicePrfInfoAdd.html').length||matchingFrames('/resoInfoDirRelTagList.html').length||all(document,pageLoadingSelector).length){stable=0;return false}
  let snapshot:string
  try{unfiltered('发票号码');snapshot=JSON.stringify(records('发票号码').map(row=>[row.at('发票号码'),row.at('发票代码')||'']))}
  catch(error){if(error instanceof Error&&/列表仍在加载|平台记录数|表体与表头列数不符|表格尚未加载或布局不兼容|表格 匹配到 0/.test(error.message)){stable=0;return false}throw error}
  const present=!expected||!!invoiceRow(expected.number,expected.code,expected.lengths)
  stable=present&&snapshot===previous?stable+1:present?1:0;previous=snapshot
  return stable>=3
 },label,20000)
}
async function closeInvoice(root:ParentNode,action:'确定'|'取消',expected?:{number:string,code:string,lengths?:number[]}){
 const lifetime=windowLifetime(root),before=feedbackSnapshot()
 click(root,action)
 await wait(()=>{saveFeedbackFailure(before,action==='确定'?'发票保存':'关闭发票窗口');return lifetime.closed()},action==='确定'?'发票窗口尚未关闭，已保留现场，请核对保存结果后继续':'发票窗口尚未关闭',20000)
 await waitInvoiceList(action==='确定'?'发票窗口已关闭，等待发票列表刷新确认':'等待发票列表恢复',expected)
}

const buttons=(root:ParentNode,name:string)=>all(root,'button,a,[role=button],.mini-button,.el-button,.ivu-btn,.ant-btn,.el-link,.ivu-link' ).filter(x=>txt(x)===flat(name)&&!x.matches(':disabled,[aria-disabled=true],.is-disabled,.disabled'))
function click(root:ParentNode,name:string){if(!['新增','编辑','修改','添加','保存','确定','返回','取消','关闭','下一页','上一页'].includes(name))throw Error('操作不在草稿范围内');one(buttons(root,name),name).click()}
function info():Info{const u=new URL(location.href),id=u.searchParams.get('reviewSupplierId')||'',code=u.searchParams.get('materialCategoryCod')||''
 if(!['www.bidding.csg.cn','bidding.csg.cn'].includes(u.hostname)||u.port!=='9090'||u.protocol!=='https:')throw Error('请重新登录并打开当前品类的合同业绩页面')
 const page=u.pathname.endsWith('/'+list)?'list':u.pathname.endsWith('/'+edit)?'edit':null
 if(!page)throw Error('不是支持的业绩页面')
 const body=document.body?.innerText||'',titleReady=body.includes(page==='list'?'合同业绩信息':'业绩库业绩统计表')
 const actionReady=buttons(document,page==='list'?'新增':'保存').length===1
 const fieldCounts=page==='list'?[]:coreEditFields.map(name=>({name,count:groups(document,name).length}))
 // The relative-positioning class remains after Element UI removes its loading mask.
 const readiness={documentReady:document.readyState==='complete',titleReady,actionCount:buttons(document,page==='list'?'新增':'保存').length,
  missingFields:fieldCounts.filter(x=>x.count===0).map(x=>x.name),ambiguousFields:fieldCounts.filter(x=>x.count>1).map(x=>x.name),
  loadingMarkers:pageLoadingSelector.split(',').filter(selector=>all(document,selector).length>0),loadingText:body.split(/\r?\n/).some(line=>/^(正在加载|加载中|数据处理中)[.。…]*$/.test(line.trim()))}
 const fieldsReady=!readiness.missingFields.length&&!readiness.ambiguousFields.length
 const loading=!readiness.documentReady||readiness.loadingMarkers.length>0||readiness.loadingText
 const editable=u.searchParams.get('isEnable')!=='false'&&!['readonly','view','detail'].includes((u.searchParams.get('pageMode')||'').toLowerCase())&&titleReady&&actionReady
 return {page,id,code,category:'',editable,ready:editable&&fieldsReady&&!loading,readiness}}
const rowSelector='.el-form-item,.ivu-form-item,.ant-form-item,.form-group,.form-item,.field,.ant-form-item-row,.form-row,.fluid-row,.layui-form-item,.vxe-form--item,tr,fieldset'
const ctrl='input:not([type=hidden]):not([type=file]),textarea,select'
// Invoice rows may alternate label and control columns inside one shared row.
const pairedFields=['开票日期','开票年份','开具金额（不含税/元）','开具金额（含税/元）','购买方名称','销售方名称','发票号码','发票代码']
const labelSelector='label,legend,.el-form-item__label,.ivu-form-item-label,.control-label,.c5-form-item-label,span,td,div,th'
const fieldVisible=(e:HTMLElement)=>!e.closest('[hidden],[aria-hidden=true],[inert]')&&visible(e)
function fieldLabels(root:ParentNode,name:string){
 const labels=all(root,labelSelector).filter(x=>fieldVisible(x)&&txt(x)===flat(name))
 return labels.filter(x=>!labels.some(y=>x!==y&&x.contains(y)))
}
function dateKind(e:HTMLElement){
 const hint=flat(e.getAttribute('placeholder')||'')
 if(/^(请选择)?(年度|年份|年)$|^yyyy$/i.test(hint))return '开票年份'
 if(e.matches('input[type=date]')||/^(请选择)?日期$|^yyyy[-/]mm[-/]dd$/i.test(hint))return '开票日期'
 return ''
}
function pairedControls(root:ParentNode,name:string){
 const found=new Set<HTMLElement>()
 for(const label of fieldLabels(root,name)){
  const explicit=label.closest('label[for]') as HTMLLabelElement|null
  if(explicit?.control){const target=explicit.control;if(root.contains(target)&&target.matches(ctrl)&&fieldVisible(target))found.add(target);continue}
  let part:HTMLElement|null=label
  while(part&&part!==root&&part!==label.ownerDocument.body){
   const controls=all(part,ctrl).filter(fieldVisible)
   // A neighbour's sole input must not become the missing field's input.
   if(controls.length===1&&pairedFields.some(n=>n!==name&&txt(part!).includes(flat(n))))break
   if(controls.length){
    if(controls.length===1)found.add(controls[0])
    else if(name==='开票日期'||name==='开票年份'){
     const typed=controls.filter(c=>dateKind(c)===name)
     for(const c of typed.length&&controls.every(c=>dateKind(c))?typed:controls)found.add(c)
    }else for(const c of controls)found.add(c)
    break
   }
   // Adjacent column only. Never jump over a label to the next field.
   const next=part.nextElementSibling as HTMLElement|null
   if(next&&txt(part)===flat(name)&&fieldVisible(next)&&!next.matches('label,legend')&&!next.querySelector('label,legend,.control-label,.c5-form-item-label')&&!pairedFields.some(n=>txt(next).includes(flat(n)))){
    const adjacent=next.matches(ctrl)?[next]:all(next,ctrl).filter(fieldVisible)
    if(adjacent.length){
     const siblings=part.parentElement
     const candidates=next.matches(ctrl)&&siblings&&txt(siblings)===flat(name)?all(siblings,ctrl).filter(fieldVisible):adjacent
     for(const c of candidates)found.add(c)
     break
    }
   }
   if(part.matches(rowSelector)&&!part.matches('.form-group,.field,.form-item'))break
   if(part.matches('.form-group,.field,.form-item')&&part.querySelector('button,a,input[type=hidden],input[type=file]'))break
   part=part.parentElement
  }
 }
 return [...found].filter(c=>!dateKind(c)||dateKind(c)===name)
}
function structure(e:HTMLElement){
 const chain:string[]=[]
 for(let p:HTMLElement|null=e;p&&chain.length<6;p=p.parentElement)chain.push(p.tagName.toLowerCase()+(p.matches(rowSelector)?'.row':''))
 return {chain,type:e.matches('input')?(e as HTMLInputElement).type:e.tagName.toLowerCase(),readOnly:e.hasAttribute('readonly'),disabled:e.matches(':disabled'),hint:dateKind(e)}
}
function fieldFailure(root:ParentNode,name:string,stage:string,candidates:HTMLElement[],error:unknown){
 const labels=fieldLabels(root,name),doc=(root.nodeType===9?root:root.ownerDocument) as Document
 const known=[...pairedFields,...coreEditFields,'发票类型','合同签订日期','业主单位名称','业主联系人','业主联系电话']
 const metadata={field:known.includes(name)?name:'其他字段',stage,frame:doc===document?'main':'iframe',dialog:doc!==document||root!==document?'dialog':'page',labelCount:labels.length,labels:labels.slice(0,5).map(structure),candidateCount:candidates.length,candidates:candidates.slice(0,8).map(structure)}
 return Object.assign(error instanceof Error?error:Error('字段处理失败'),{fieldDiagnostic:metadata})
}
function groups(root:ParentNode,name:string){
 const roots=new Set<HTMLElement>()
 const singleGroup=(e:HTMLElement)=>{
  const fields=all(e,'input:not([type=hidden]):not([type=file]):not([type=radio]):not([type=checkbox]),textarea,select'),radios=all(e,'input[type=radio],[role=radio]')
  return fields.length===1||(fields.length===0&&radios.length>0&&new Set(radios.map(r=>r.getAttribute('name')||r.getAttribute('role'))).size===1)
 }
 for(const label of fieldLabels(root,name)){
  let e:HTMLElement|null=label
  while(e&&e!==root&&e!==label.ownerDocument.body){
   // Platform forms put the label column beside the form-group control column.
   const next=e.nextElementSibling as HTMLElement|null
   if(next&&txt(e)===flat(name)&&fieldVisible(next)&&!next.matches('label,legend')&&
    !all(next,'label,legend,.control-label,.c5-form-item-label').some(l=>txt(l)!==flat(name)&&!l.querySelector('input[type=radio],input[type=checkbox]'))&&singleGroup(next)){
    roots.add(next);break
   }
   if(e.matches(rowSelector)&&singleGroup(e)){roots.add(e);break}
   if(e.matches('.form-row,.fluid-row,tr'))break
   e=e.parentElement
  }
 }
 return [...roots].filter(x=>![...roots].some(y=>x!==y&&x.contains(y)))
}
function group(root:ParentNode,name:string){return one(groups(root,name),name)}
function equal(name:string,a:string,b:string){
 if(name==='合同签订日期')return a.trim().replaceAll('/','-')===b.trim().replaceAll('/','-')
 if(/数量|金额|单价|税率|税额/.test(name)&&/^\d+(\.\d+)?$/.test(a)&&/^\d+(\.\d+)?$/.test(b))return a.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')===b.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');return a.trim()===b.trim()}
const disabled=':disabled,[aria-disabled=true],.is-disabled,.disabled,.ivu-select-item-disabled,.ant-select-item-option-disabled,.ant-select-item-option-group-disabled,.el-select-dropdown__item.is-disabled,.mini-listbox-item-disabled,.vxe-select-option.is--disabled,.is--disabled,[hidden],[aria-hidden=true]'
const optionSelector='.c5-pulldown-list li,[role=option],[role=menuitem],.el-select-dropdown__item,.ivu-select-item,.mini-listbox-item,.ant-select-item-option,.vxe-select-option,.vxe-select--option,.layui-anim dd,.t-select-option,.arco-select-option,.el-select-dropdown li,.select-dropdown li,.select-options li,.dropdown-menu li,[role=listbox] li,[role=menu] li,ul li'
const comboSelector='.c5-pulldown,[role=combobox],[aria-haspopup=listbox],.el-select,.ivu-select,.mini-combobox,.ant-select,.vxe-select,.t-select,.arco-select,.layui-form-select'
const placeholder=/^(?:[-—\s]*请选择(?:[.。…]+)?[-—\s]*|暂无数据|暂无选项|加载中[.。…]*)$/
const menuForControl=new WeakMap<HTMLElement,HTMLElement>()
const labelText=(e:HTMLElement)=>platformChoiceText(e.innerText||e.textContent||'')
const enabled=(e:HTMLElement)=>!e.closest(disabled)
type Item={text:string,el:HTMLElement,checked?:()=>boolean}
function radioItems(root:ParentNode){
 const items:Item[]=[]
 for(const input of root.querySelectorAll<HTMLInputElement>('input[type=radio]')){
  const label=input.labels?.[0]||input.closest<HTMLElement>('[role=radio]')
  if(label&&visible(label)&&enabled(label)&&enabled(input))items.push({text:labelText(label),el:label,checked:()=>input.checked})
 }
 for(const r of all(root,'[role=radio]'))if(enabled(r)&&!r.querySelector('input[type=radio]')&&!r.matches('input'))items.push({text:labelText(r),el:r,checked:()=>r.getAttribute('aria-checked')==='true'})
 return items
}
function selectItems(e:HTMLSelectElement){return Array.from(e.options).filter(x=>enabled(x)&&x.label.trim()&&!placeholder.test(x.label.trim())&&getComputedStyle(x).display!=='none').map(x=>({text:platformChoiceText(x.label),el:x}))}
function combo(root:ParentNode){
 const controls=all(root,comboSelector+',input[readonly],input[placeholder="请选择"]')
 return controls.filter(e=>!controls.some(a=>a!==e&&a.contains(e)))
}
function comboValue(_root:ParentNode,e:HTMLElement){
 // Read this field's own display only; sibling selected values must never satisfy its check.
 const shown=all(e,'.el-select__selected-item:not(.is-hidden),.ivu-select-selected-value,.ant-select-selection-item,.mini-textbox-input,.vxe-input--inner').find(x=>labelText(x))
 const input=(e.matches('input')?e:e.querySelector('input')) as HTMLInputElement|null
 return shown?labelText(shown):platformChoiceText(input?.value||e.getAttribute('aria-valuetext')||(!input?e.innerText:''))
}
async function activateOption(item:Item,selected:()=>boolean){
 // C5 delegates selection to the link inside each li. Clicking the li
 // itself never reaches that handler, even when the event bubbles.
 const el=item.el.matches('.c5-pulldown-list > li')?one(all(item.el,'a').filter(enabled),'下拉选项点击目标'):item.el
 const mouse=(type:string,buttons:number)=>el.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,composed:true,view:window,button:0,buttons}))
 const pointer=(type:'pointerdown'|'pointerup',buttons:number)=>typeof PointerEvent==='undefined'||el.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,composed:true,view:window,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons}))
 for(const [type,buttons] of [['pointerdown',1],['mousedown',1],['pointerup',0],['mouseup',0]] as const){
  if(!el.isConnected||!visible(el)||!enabled(el))return
  if(type.startsWith('pointer'))pointer(type as 'pointerdown'|'pointerup',buttons);else mouse(type,buttons)
  await sleep(0)
  if(selected()||!el.isConnected||!visible(el))return
 }
 if(enabled(el))el.click()
}
// Prefer the list explicitly owned by this control. For portal menus with no
// aria link, only accept options newly displayed by opening this exact field.
async function withMenu<T>(root:ParentNode,name:string,fn:(items:Item[])=>T|Promise<T>,select=false){
 const anchor=one(combo(root),name),target=anchor.querySelector<HTMLElement>('input,[role=combobox],.el-select__wrapper')||anchor
 if(!enabled(anchor)||!enabled(target))throw Error(name+' 控件不可用')
 const before=new Set(all(document,optionSelector)),wasOpen=()=>[anchor,target].some(e=>e.getAttribute('aria-expanded')==='true'),wasExpanded=wasOpen()
 function owned(){
  const ids=[anchor,target,...Array.from(anchor.querySelectorAll('[aria-controls],[aria-owns]'))].flatMap(x=>[x.getAttribute('aria-controls'),x.getAttribute('aria-owns')]).filter(Boolean) as string[]
  const cached=menuForControl.get(anchor)
  const uid=anchor.matches('.c5-pulldown')?anchor.getAttribute('data-uid'):null
  const linked=uid?all(document,'.c5-pulldown-list[data-uid]').filter(e=>e.getAttribute('data-uid')===uid):[]
  return [...new Set([...ids.flatMap(id=>id.split(/\s+/)).map(id=>document.getElementById(id)),...linked,...(cached?[cached]:[])].filter((x):x is HTMLElement=>x instanceof HTMLElement&&visible(x)))]
 }
 const open=wasOpen()||owned().some(x=>all(x,optionSelector).length>0)
 if(!select&&open&&!owned().length&&!all(anchor,optionSelector).length)throw Error(name+' 菜单已展开，请收起后重新读取')
 if(!open)target.click()
 let chosen=false,items:Item[]=[]
 try{
  const scan=()=>{
   const lists=owned(),candidates=all(document,optionSelector).filter(x=>lists.length?lists.some(l=>l.contains(x)):anchor.contains(x)||!before.has(x))
   const els=candidates.filter(x=>!candidates.some(child=>x!==child&&x.contains(child)))
   const menus=new Set(els.map(el=>el.closest('[role=listbox],ul,.mini-listbox,.ant-select-dropdown,.vxe-select-option--wrapper')||el.parentElement))
   if(menus.size>1)throw Error(name+' 存在多个候选菜单')
   const menu=[...menus][0];if(menu instanceof HTMLElement)menuForControl.set(anchor,menu)
   if(els.some(x=>x.closest('[aria-busy=true],.is-loading')))return []
   if(els.some(x=>/…$|\.\.\.$/.test(labelText(x))&&!placeholder.test(labelText(x))))throw Error(name+' 存在截断选项，请核对完整原文')
   if(els.some(x=>x.closest('.el-select-v2__wrapper,.rc-virtual-list-holder,.virtual-list,[data-virtualized=true]')||Number(x.getAttribute('aria-setsize'))>els.length))throw Error(name+' 为分段加载列表，请核对完整选项')
   return els.filter(x=>enabled(x)&&labelText(x)&&!placeholder.test(labelText(x))).map(el=>({text:labelText(el),el}))
  }
  let last='';items=await wait(()=>{const current=scan(),key=JSON.stringify(current.map(x=>x.text));if(current.length&&last===key)return current;last=key;return undefined},name+' 尚未显示完整选项',2500)
  const result=await fn(items);chosen=select;return result
 }finally{
  if(!chosen&&!open&&(wasOpen()||items.some(x=>visible(x.el))||all(document,optionSelector).some(x=>!before.has(x)))){target.click();await wait(()=>!wasOpen()&&!all(document,optionSelector).some(x=>!before.has(x))?true:undefined,'下拉菜单尚未关闭',1000).catch(()=>undefined)}
 }
}
function optionText(items:Item[],name:string){return assertPlatformList(name,items.map(x=>x.text))}
async function readChoices(root:ParentNode,name:string){
 if(root.querySelector('input[type=radio],[role=radio]'))return optionText(radioItems(root),name)
 const selects=all(root,'select') as HTMLSelectElement[]
 if(selects.length)return optionText(selectItems(one(selects,name)),name)
 if(combo(root).length)return withMenu(root,name,items=>optionText(items,name))
 throw Error(name+'：未识别到下拉或单选控件')
}
async function collect(d:{names:string[],tags:string[],categories:string[]},state:Info):Promise<ReadResult>{
 const result:ReadResult={options:{},warnings:[],page:state.page==='list'?'合同列表':'业绩统计表'}
 const pageLines=new Set(document.body.innerText.split('\n').map(line=>line.trim()))
 const cats=d.categories.filter(c=>pageLines.has(c));if(cats.length===1)result.category=cats[0]
 const wins=dialogs(),detailWin=wins.find(x=>txt(x).includes('发票物资明细')&&all(x,'thead th').length)
 if(detailWin){
  result.page='发票物资明细'
  const {head,hs,rows}=table(detailWin,'规格型号'),body=rows().map(r=>all(r,'td'))
  if(!body.length)throw Error('明细暂无可读行，请打开带有标签控件的明细行')
  // 只读真实的下拉/单选，不将票面自由文本、行号、操作栏当成品类标签。
  const fixed=['序号','操作','货物或应税劳务、服务名称','规格型号','数量','单价（不含税）','金额（不含税）','税率（%）','税额','金额（含税）'].map(flat)
  const headers=all(head,'thead th')
  for(const [at,key] of hs.entries()){
   if(!key||fixed.includes(key))continue
   const tag=d.tags.find(n=>flat(n)===key)||labelText(headers[at]).replace(/^[*＊]\s*/,'').trim()
   const cell=body.map(r=>r[at]).find(x=>all(x,comboSelector+',select,input[type=radio],[role=radio],input[readonly][placeholder*="选择"]').length)
   if(!cell)continue
   try{
    if(hs.indexOf(key)!==hs.lastIndexOf(key))throw Error(tag+' 表头重复')
    if(!tag||tag.length>35||/…|\.\.\./.test(tag))throw Error('请核对明细列的完整名称：'+tag)
    result.options[key==='单位'?'明细单位':'标签：'+tag]=await readChoices(cell,tag)
   }catch(e:any){result.warnings.push(e.message)}
  }
 }else{
  const root=wins.length?one(wins,'弹窗'):document
  if(wins.length)result.page='当前弹窗'
  const required=wins.length&&txt(wins[0]).includes('发票类型')?['发票类型']:state.page==='edit'&&!wins.length?['业绩类型','业主单位类别','计量单位']:[]
  for(const name of d.names){
   const roots=groups(root,name)
   if(!roots.length){if(required.includes(name))result.warnings.push(name+'：未找到控件，请检查当前页面或联动条件');continue}
   try{result.options[name]=await readChoices(one(roots,name),name)}catch(e:any){result.warnings.push(e.message)}
  }
 }
 if(!Object.keys(result.options).length&&!result.warnings.length)result.warnings.push('未找到下拉或单选控件。请打开业绩统计表、发票弹窗或处于编辑状态的明细行。')
 return result
}
async function set(root:ParentNode,name:string,value:string,read=false,expected?:string[]){
 const match=(items:Item[])=>matchExactPlatformChoice(items,value,x=>x.text,name,expected)
 if(root.nodeType===1&&(root as HTMLElement).matches(ctrl)){
  await fillText(root as HTMLInputElement|HTMLTextAreaElement,name,value,read);return
 }
 if(root.nodeType===1&&(root as HTMLElement).matches('[contenteditable=true]')){
  const e=root as HTMLElement,shown=e.innerText.trim()
  if(equal(name,shown,value))return
  if(read)throw Error(name+' 回读不一致，已暂停')
  if(!enabled(e)||e.getAttribute('aria-readonly')==='true')throw Error(name+' 控件不可编辑，已暂停')
  e.textContent=value
  for(const ev of ['input','change','blur'])e.dispatchEvent(new e.ownerDocument.defaultView!.Event(ev,{bubbles:true}))
  await wait(()=>equal(name,e.innerText.trim(),value),name+' 填写未生效',2000);return
 }
 if(root.querySelector('input[type=radio],[role=radio]')){
  const item=match(radioItems(root));if(item.checked!())return
  if(read)throw Error(name+' 回读不一致，已暂停')
  item.el.click();await wait(()=>radioItems(root).some(r=>r.text===item.text&&r.checked!()),name+' 单选未生效',2000);return
 }
 const selects=all(root,'select') as HTMLSelectElement[]
 if(selects.length){
  const e=one(selects,name),item=match(selectItems(e)),opt=item.el as HTMLOptionElement
  if(opt.selected)return
  if(read)throw Error(name+' 回读不一致，已暂停')
  if(e.disabled)throw Error(name+' 控件不可编辑，已暂停')
  e.selectedIndex=opt.index;for(const ev of ['input','change','blur'])e.dispatchEvent(new (e.ownerDocument.defaultView!.Event)(ev,{bubbles:true}));await wait(()=>opt.selected,name+' 选择未生效',2000);return
 }
 const editable=all(root,'[contenteditable=true]')
 if(editable.length){
  const e=one(editable,name),shown=e.innerText.trim()
  if(equal(name,shown,value))return
  if(read)throw Error(name+' 回读不一致，已暂停')
  if(!enabled(e)||e.getAttribute('aria-readonly')==='true')throw Error(name+' 控件不可编辑，已暂停')
  e.textContent=value
  for(const ev of ['input','change','blur'])e.dispatchEvent(new e.ownerDocument.defaultView!.Event(ev,{bubbles:true}))
  await wait(()=>equal(name,e.innerText.trim(),value),name+' 填写未生效',2000);return
 }
 const combos=combo(root)
 if(combos.length){
  const e=one(combos,name),ok=()=>platformChoiceKey(name,comboValue(root,e))===platformChoiceKey(name,value)
  if(read){
   if(!ok()&&!(name==='合同签订日期'&&equal(name,comboValue(root,e),value)))throw Error(name+' 回读不一致，已暂停')
   if(expected)await withMenu(root,name,items=>match(items))
   return
  }
  if(/日期|年份/.test(name)&&!e.matches(comboSelector)){if(ok())return;throw Error(name+' 为只读日历，需适配后继续')}
  if(ok()&&!expected)return
  const change=!ok();await withMenu(root,name,async items=>{const opt=match(items);if(change)await activateOption(opt,ok)},change)
  await wait(ok,name+' 选择未生效',4000);return
 }
 if(expected||['业绩类型','业主单位类别','计量单位','发票类型'].includes(name))throw Error(name+' 未识别到平台选项，已暂停')
 const e=one(all(root,ctrl),name) as HTMLInputElement|HTMLTextAreaElement
 await fillText(e,name,value,read)
}
async function fillText(e:HTMLInputElement|HTMLTextAreaElement,name:string,value:string,read:boolean){
 if(equal(name,e.value,value))return
 if(read)throw Error(name+' 回读不一致，已暂停')
 if(e.disabled||e.readOnly)throw Error(name+' 控件不可编辑，已暂停')
 const win=e.ownerDocument.defaultView!,proto=e.tagName==='TEXTAREA'?win.HTMLTextAreaElement.prototype:win.HTMLInputElement.prototype
 Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(e,value)
 for(const ev of ['input','change','blur'])e.dispatchEvent(new win.Event(ev,{bubbles:true}));await wait(()=>equal(name,e.value,value),name+' 填写未生效',2000)
}
async function values(root:ParentNode,fields:Values,read=false,expected:Record<string,string[]>={},optional:Values={}){
 const remarkError=noteLengthError(optional['备注']??fields['备注']??'');if(remarkError)throw Error(remarkError)
 for(const [name,v] of Object.entries({...fields,...optional})){
  const paired=pairedFields.includes(name)
  const roots=paired?pairedControls(root,name):groups(root,name)
  if(!roots.length&&Object.hasOwn(optional,name)&&!fieldLabels(root,name).length)continue
  let stage='match'
  try{
   const target=one(roots,name)
   stage=read?'read':'write'
   if(paired){
    if(!target.matches('input:not([type=radio]):not([type=checkbox]),textarea'))throw Error(name+' 控件类型不符')
    if(target.hasAttribute('readonly')&&!equal(name,(target as HTMLInputElement).value,v))throw Error(name+' 为只读控件，请核对页面')
    await fillText(target as HTMLInputElement|HTMLTextAreaElement,name,v,read)
   }else await set(target,name,v,read,expected[name])
   await Promise.resolve()
  }catch(error){throw fieldFailure(root,name,stage,roots,error)}
 }
}
// C5 activates a whole row and can replace the original cells while mounting editors.
function hasEditor(cell:HTMLElement){
 return all(cell,ctrl+','+comboSelector+',[role=radio],[contenteditable=true]').length>0
}
const textEditorSelector='input:not([type]),input[type=text],input[type=search],input[type=tel],input[type=email],input[type=url],input[type=number],textarea,[contenteditable=true]'
const materialName='货物或应税劳务、服务名称'
function tableEditorRoot(cell:HTMLElement):HTMLElement|undefined{
 if(hasEditor(cell))return cell
 // C5 can mount the active inline editor in a body-level overlay instead of
 // inside its td. Accept only the focused editor when its rendered area
 // overlaps this exact cell, so a neighboring field cannot be mistaken for it.
 const active=cell.ownerDocument.activeElement
 const view=cell.ownerDocument.defaultView
 if(!view||!(active instanceof view.HTMLElement)||!active.matches(textEditorSelector)||!visible(active)||!enabled(active))return
 const a=cell.getBoundingClientRect(),b=active.getBoundingClientRect()
 const overlapWidth=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))
 const overlapHeight=Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))
 const overlap=overlapWidth*overlapHeight
 const cellArea=a.width*a.height,editorArea=b.width*b.height
 if(cellArea<=0||editorArea<=0||overlap/cellArea<0.5||overlap/editorArea<0.5)return
 return active
}
function clickLike(element:HTMLElement,detail:1|2){
 const view=element.ownerDocument.defaultView||window
 const rect=element.getBoundingClientRect()
 const event={bubbles:true,cancelable:true,composed:true,view,button:0,detail,clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2}
 for(const [type,buttons] of [['pointerdown',1],['mousedown',1],['pointerup',0],['mouseup',0],['click',0],['dblclick',0]] as const){
  if(!element.isConnected||!enabled(element)||type==='dblclick'&&detail!==2)return
  if(type.startsWith('pointer')){
   if(typeof view.PointerEvent!=='undefined')element.dispatchEvent(new view.PointerEvent(type,{...event,buttons,pointerId:1,pointerType:'mouse',isPrimary:true}))
  }else element.dispatchEvent(new view.MouseEvent(type,{...event,buttons}))
 }
}
const actionSelector='a,button,[role=link],[role=button],input,select,textarea,[contenteditable=true]'
function tableActivationTargets(cell:HTMLElement){
 const rect=cell.getBoundingClientRect()
 const hit=cell.ownerDocument.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)
 const candidates=[hit&&cell.contains(hit)?hit as HTMLElement:null,cell.querySelector<HTMLElement>('.table-empty'),cell.querySelector<HTMLElement>('[data-field]'),cell.querySelector<HTMLElement>(':scope > div'),cell]
 return [...new Set(candidates.filter((e):e is HTMLElement=>!!e&&visible(e)&&enabled(e)&&!e.closest('[inert],'+actionSelector)))]
}
const DETAIL_CELL_TIMEOUT=20_000,DETAIL_ROWS_TIMEOUT=45_000
// Leave a quiet interval for widgets that restart their render timer on every
// gesture. This pauses clicks only; DOM readiness is still observed throughout.
const ACTIVATION_BACKOFF_MS=[1200,1800,3000,6500]
type CellWaitReason='loading'|'grid'|'row'|'cell'|'disabled'|'editor'
type CellResolver=()=>HTMLElement|CellWaitReason
function editorReady(root:HTMLElement,name:string,value:string){
 if(!enabled(root)||root.closest('[inert]'))return false
 if(name===materialName){
  const controls=root.matches(textEditorSelector)?[root]:all(root,textEditorSelector)
  return controls.length===1&&enabled(controls[0])&&!controls[0].closest('[inert],[readonly],[aria-readonly=true],'+comboSelector)
 }
 // Native read-only inputs inside a dropdown are normal. A plain input,
 // however, may still be locked while C5 is preparing its validation rules.
 if(all(root,comboSelector).some(enabled))return true
 const controls=root.matches(ctrl+',[contenteditable=true]')?[root]:all(root,ctrl+',[contenteditable=true],[role=radio]')
 return controls.some(e=>enabled(e)&&!e.closest('[inert],[aria-readonly=true]')&&(!e.hasAttribute('readonly')||equal(name,(e as HTMLInputElement).value,value)))
}
async function waitForTableCell(resolve:CellResolver,name:string,value:string,read:boolean,budget:{remaining:number}){
 const start=Date.now(),limit=start+Math.min(budget.remaining,DETAIL_CELL_TIMEOUT)
 let attempts=0,nextAction=0,pending:{target:HTMLElement,at:number}|undefined
 let reason:CellWaitReason='cell'
 const timeout=()=>{
  const waitMs=Date.now()-start
  const hints={loading:'仍有加载标志',grid:'表格正在重绘',row:'目标行尚未就绪',cell:'目标单元格尚未就绪',disabled:'控件仍不可编辑',editor:'平台未返回可编辑控件'}
  return Object.assign(Error(name+(read?' 单元格未就绪':' 单元格未进入编辑状态')+'，'+hints[reason]+'（等待 '+Math.round(waitMs/1000)+' 秒，尝试激活 '+attempts+' 次），已保留明细窗口'),{cellDiagnostic:{attempts,waitMs,reason}})
 }
 // Mutations wake this check immediately. Only the activation gesture may be
 // retried; never repeat Add, the value write, or Save on a slow response.
 const state=await wait(()=>{
  if(Date.now()>=limit)throw timeout()
  const cell=resolve()
  if(typeof cell==='string'){reason=cell;pending=undefined;return}
  const editor=tableEditorRoot(cell)
  if(read)return {cell,editor}
  if(!enabled(cell)||cell.closest('[inert],[aria-readonly=true]')||editor&&!editorReady(editor,name,value)){
   reason='disabled';pending=undefined;return
  }
  if(editor)return {cell,editor}
  reason='editor'
  const now=Date.now()
  if(now<nextAction)return
  cell.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
  const targets=tableActivationTargets(cell)
  if(!targets.length){reason='cell';pending=undefined;return}
  // A repaint can invalidate the entire row, including the original hot
  // spot. Never send the second click to a stale element or another row.
  if(pending&&targets.includes(pending.target)){
   const {target,at}=pending
   pending=undefined
   nextAction=now+ACTIVATION_BACKOFF_MS[Math.min(attempts,ACTIVATION_BACKOFF_MS.length)-1]
   // Background-tab timers can be throttled past the double-click window.
   if(now-at>450){
    clickLike(target,1)
    if(resolve()!==cell||tableEditorRoot(cell)||!target.isConnected)return
   }
   clickLike(target,2)
  }else{
   const target=targets[attempts%targets.length]
   pending={target,at:now}
   nextAction=now+120
   attempts++
   clickLike(target,1)
  }
  // A synchronous editor can appear before the mutation observer is armed.
  const current=resolve()
  if(typeof current!=='string'){
   const root=tableEditorRoot(current)
   if(root&&enabled(current)&&!current.closest('[inert],[aria-readonly=true]')&&editorReady(root,name,value))return {cell:current,editor:root}
  }
 },name,Math.max(1,limit-start),140,timeout)
 // Charge stalled controls, not ordinary work on a long, responsive grid.
 budget.remaining-=Math.max(0,Date.now()-start-250)
 return {...state,attempts,waitMs:Date.now()-start}
}
async function setTableCell(resolve:CellResolver,name:string,value:string,read:boolean,budget:{remaining:number},expected?:string[]){
 const {cell,editor}=await waitForTableCell(resolve,name,value,read,budget)
 if(!editor){
  // A collapsed row shows formatted values, not labels. Keep punctuation and spaces intact.
  if(!equal(name,cell.innerText.trim(),value))throw Error(name+' 回读不一致，已暂停')
  return
 }
 // Unlike a dropdown, the C5 invoice unit is a plain text field. Still enforce the workbook list.
 if(name==='单位'&&expected&&!combo(editor||cell).length&&(cell.querySelector('[data-field="itemUnit"] .c5-input input[type=text]')||!!editor&&editor!==cell&&editor.matches('input[type=text]'))){
  matchExactPlatformChoice(expected,value,v=>v,name)
  expected=undefined
 }
 await set(editor||cell,name,value,read,expected)
}
function detailColumns(head:HTMLElement,line:Values,contractUnit?:string){
 const headers=all(head,'thead th').map((th,index)=>({index,field:th.dataset.field,label:txt(th)}))
 return Object.entries(line).flatMap(([name,value])=>{
  const key=flat(name),matches=headers
   .filter(h=>h.label===key||key==='数量'&&h.field==='itemCountUnit'&&/^数量\(.+\)$/.test(h.label))
  if(!matches.length)throw Error('缺失明细列 '+name)
  const converted=name==='数量'&&matches.find(h=>h.field==='itemCountUnit')
  if(converted){
   if(matches.length!==2||!matches.some(h=>h.field==='itemCount'))throw Error('请核对发票数量与申报数量列')
   const unit=converted.label.match(/^数量\((.+)\)$/)?.[1]
   if(!contractUnit||line['单位']!==contractUnit||unit&&unit!==flat(contractUnit))throw Error('发票单位与申报计量单位未核实一致，请核对两列数量及单位换算')
  }else one(matches,'明细列 '+name)
  return matches.map(({index,field})=>({index,field,name,value}))
 })
}
function transferredFile(value:any,realm:Window & typeof globalThis=window):File{
 if(value instanceof File||value instanceof realm.File)return value
 if(!value||value.__nwFile!==true||typeof value.base64!=='string')throw Error('附件数据未能传递到平台页面')
 const binary=atob(value.base64),bytes=new Uint8Array(binary.length)
 for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
 return new realm.File([bytes],value.name,{type:value.type||'application/octet-stream',lastModified:value.lastModified||Date.now()})
}
const attachmentControlSelector='input[type=file],.el-upload,.el-upload-dragger,.ivu-upload,.ant-upload,.mini-upload,.webuploader-pick,[uitype=atmSep],[class*=upload]'
const attachmentLabelSelector='label,legend,.el-form-item__label,.ivu-form-item-label,.control-label,.c5-form-item-label'
const attachmentItemSelector='.el-upload-list__item,.ivu-upload-list-file,.ant-upload-list-item,.wu-container .file-list'
function hasAttachmentControl(e:HTMLElement){return e.matches(attachmentControlSelector)||!!e.querySelector(attachmentControlSelector)||/附件上传/.test(txt(e))}
function attachmentGroup(root:ParentNode,name:string){
 const wanted=flat(name),labels=all(root,'label,legend,.el-form-item__label,.ivu-form-item-label,.control-label,span,td,div,th').filter(e=>txt(e)===wanted)
 const candidates=new Set<HTMLElement>()
 for(const label of labels){
  if(root===document&&label.closest(dialogSelector))continue
  let e:HTMLElement|null=label
  while(e&&e!==root&&e!==document.body&&e!==document.documentElement){
   if(hasAttachmentControl(e)){
    // Never cross another field's label to borrow its upload input. A missing
    // field must not silently resolve to a neighbouring attachment or dialog.
    const otherLabel=all(e,attachmentLabelSelector).some(l=>txt(l)&&txt(l)!==wanted&&!l.contains(label)&&!label.contains(l))
    const otherDialog=all(e,dialogSelector).length>0
    if(!otherLabel&&!otherDialog)candidates.add(e)
    break
   }
   e=e.parentElement
  }
 }
 const nearest=[...candidates].filter(e=>![...candidates].some(other=>other!==e&&e.contains(other)))
 return nearest.length?one(nearest,name):null
}
function attachmentScope(g:HTMLElement):HTMLElement|null{
 const frames=all(g,'iframe') as HTMLIFrameElement[]
 if(!frames.length)return g
 const frame=one(frames,'附件框架')
 if(new URL(frame.src,location.href).origin!==location.origin)throw Error('附件框架与申报页来源不一致，请核对页面')
 const doc=frame.contentDocument
 return doc?.readyState==='complete'?doc.body:null
}
const ATTACHMENT_RETRY_DELAYS_MS=[500,1000,2000]
const ATTACHMENT_RETRY_LIMIT=ATTACHMENT_RETRY_DELAYS_MS.length
const attachmentRowSelector='.wu-container .file-list,.el-upload-list__item,.ivu-upload-list-file,.ant-upload-list-item,.files'
function attachmentState(scope:HTMLElement,names:string[]){
 const failed=all(scope,'.upload-error,.is-fail,.is-error')
 const busy=all(scope,'[aria-busy=true],.is-uploading,.upload-waiting,.upload-prepare,.upload-percent,.upload-merage').length>0||/上传中|正在上传/.test(scope.innerText)
 const platformItems=all(scope,'.wu-container .file-list')
 const done=platformItems.length
  ?names.every(name=>platformItems.some(item=>!!item.querySelector('.file-operate')&&all(item,'.name-text').some(e=>(e.getAttribute('title')||e.innerText)===name)))
  :names.every(name=>scope.innerText.includes(name))
 return {failed,busy,done}
}
function attachmentFailureMessage(failed:HTMLElement[]){
 return failed.map(e=>e.getAttribute('title')||e.getAttribute('data-message')||e.innerText.trim()).filter(Boolean).join(' ')
}
function attachmentFailureRow(error:HTMLElement){
 return error.closest<HTMLElement>(attachmentRowSelector)||error.parentElement
}
function attachmentRowName(row:HTMLElement|null|undefined){
 if(!row)return ''
 const name=all(row,'.name-text,[data-file-name],[title]').map(e=>e.getAttribute('data-file-name')||e.getAttribute('title')||e.innerText.trim()).find(Boolean)
 return name||''
}
function attachmentRetryControl(row:HTMLElement|null|undefined){
 if(!row)return undefined
 const controls=all(row,'a,button,span,div,[role=button],.upload-retry,.retry,[title],[aria-label]').filter(e=>e!==row)
 return controls.find(e=>/重试|retry/i.test(e.getAttribute('title')||e.getAttribute('aria-label')||e.innerText.trim())&&(!e.children.length||/^\s*(重试|retry)\s*$/i.test(e.innerText)))
}
function attachmentFailureRetryable(message:string){
 return !/(大小限制|格式不支持|类型不支持|不支持.*文件|无权限|权限不足|登录失效|请登录)/i.test(message)
}
function attachmentDone(scope:HTMLElement,names:string[]){
 const state=attachmentState(scope,names)
 if(state.failed.length)throw Error('附件上传失败，请核对页面提示 '+attachmentFailureMessage(state.failed))
 if(state.busy)return false
 return state.done
}
async function waitAttachments(root:ParentNode,key:string,names:string[],read:boolean){
 const timeout=read?3000:90000,start=Date.now()
 let attempts=0
 while(Date.now()-start<timeout){
  const g=attachmentGroup(root,key),scope=g&&attachmentScope(g)
  if(!scope){await sleep(110);continue}
  const state=attachmentState(scope,names)
  if(state.failed.length){
   const message=attachmentFailureMessage(state.failed)||'平台未提供失败原因'
   if(read)throw Error('附件上传失败，请核对页面提示 '+message)
   if(!attachmentFailureRetryable(message))throw Error(`${key} 附件上传失败，平台提示不可通过重试解决，请核对页面提示 ${message}`)
   if(attempts>=ATTACHMENT_RETRY_LIMIT)throw Error(`${key} 附件上传失败，已自动重试 ${attempts} 次，请核对页面提示 ${message}`)
   const rows=state.failed.map(attachmentFailureRow)
   const relevant=rows.filter(row=>{const rowName=attachmentRowName(row);return !rowName||names.includes(rowName)})
   const controls=relevant.map(attachmentRetryControl).filter((e):e is HTMLElement=>!!e)
   if(!controls.length)throw Error(`${key} 附件上传失败，平台没有提供可用的重试入口，请核对页面提示 ${message}`)
   await sleep(ATTACHMENT_RETRY_DELAYS_MS[attempts]!)
   // Re-read after backoff because the widget may have completed late or redrawn.
   const latestGroup=attachmentGroup(root,key),latestScope=latestGroup&&attachmentScope(latestGroup)
   if(!latestScope){continue}
   const latest=attachmentState(latestScope,names)
   if(!latest.failed.length){continue}
   const latestControls=latest.failed.map(attachmentFailureRow).map(attachmentRetryControl).filter((e):e is HTMLElement=>!!e)
   if(!latestControls.length)throw Error(`${key} 附件上传失败，平台没有提供可用的重试入口，请核对页面提示 ${message}`)
   for(const control of latestControls)control.click()
   attempts++
   continue
  }
  if(!state.busy&&state.done)return true
  await sleep(110)
 }
 throw Error(key+' 上传或回读未完成，等待超时，请检查页面状态后重试')
}
const proofLabel='销售方名称不一致证明材料'
// Allow the existing attachment list to finish loading. Never replace another proof.
async function proofFieldEmpty(win:ParentNode,names:string[],number:string){
 let previous:HTMLElement|null=null,since=0
 const state=await wait(()=>{
  const group=attachmentGroup(win,proofLabel),scope=group&&attachmentScope(group)
  if(!scope||all(scope,pageLoadingSelector).length){previous=null;return}
  const status=attachmentState(scope,names)
  if(status.failed.length)throw Error('发票 '+number+' 的证明材料加载失败，请检查平台提示。')
  if(status.busy){previous=null;return}
  // A suffix match (e.g. 旧说明.pdf vs 说明.pdf) is not an existing proof.
  const named=all(scope,'.name-text,.el-upload-list__item-name,.ivu-upload-list-file-name,.ant-upload-list-item-name,[data-file-name],.files')
  if(status.done&&(all(scope,'.wu-container .file-list').length||names.every(name=>
   named.some(e=>(e.getAttribute('data-file-name')||e.title||e.innerText).trim()===name)||
   scope.innerText.split(/\s+/).includes(name))))return 'present'
  if(previous!==scope){previous=scope;since=Date.now()}
  if(Date.now()-since<3000)return
  if(scope.querySelector(attachmentItemSelector)||all(scope,'.files').some(e=>e.innerText.trim())||/下载|预览|删除|[.](pdf|png|jpe?g)\b/i.test(scope.innerText))
   throw Error('发票 '+number+' 已有其他或部分证明材料，已暂停以免重复上传。请对照 L 列核对：'+names.join('；'))
  if(scope.querySelector('input[type=file]'))return 'empty'
 },'请核对发票 '+number+' 的销售方证明材料上传栏',12000,150)
 return state==='empty'
}
async function attachments(root:ParentNode,sets:Record<string,File[]|string[]>,read=false){for(const [key,fs] of Object.entries(sets)){
 if(!read&&!fs.length)throw Error(key+' 文件为空，已暂停')
 await wait(()=>attachmentGroup(root,key),key+' 控件尚未加载或页面正在重绘',10000)
 if(!read){
  const target=await wait(()=>{const g=attachmentGroup(root,key);const scope=g&&attachmentScope(g);return scope&&scope.querySelector('input[type=file]')?scope:undefined},key+' 文件选择控件尚未加载',10000)
  if(target.querySelector(attachmentItemSelector)||(key===proofLabel&&all(target,'.files').some(e=>e.innerText.trim())))throw Error(key+' 当前控件已有附件，已暂停')
  const input=one(Array.from(target.querySelectorAll<HTMLInputElement>('input[type=file]')),key)
  if(input.disabled)throw Error(key+' 控件不可编辑，已暂停')
  if(!input.multiple&&fs.length>1)throw Error(key+' 控件仅支持单个文件，已暂停')
  const realm=input.ownerDocument.defaultView as Window & typeof globalThis
  const dt=new realm.DataTransfer();for(const item of fs)dt.items.add(transferredFile(item,realm))
  input.files=dt.files;input.dispatchEvent(new realm.Event('change',{bubbles:true}))
 }
 const names=fs.map(f=>typeof f==='string'?f.split(/[\\/]/).pop()!:f.name)
 // Upload widgets may replace the whole field after change. Re-resolve on each
 // sample instead of checking a detached element until the timeout expires.
 await waitAttachments(root,key,names,read)
 }}
// Support regular tables and header/body split grids. Some platforms render a
// second visible copy for fixed columns, so resolve equivalent copies by their
// complete header, rows, and rendered size instead of failing on raw count.
function table(root:ParentNode,header:string){
 const candidates=all(root,'table').filter(t=>!t.closest('.el-table__fixed,.el-table__fixed-right,.ivu-table-fixed,.ivu-table-fixed-right,.ant-table-fixed-left,.ant-table-fixed-right,.vxe-table--fixed-left-wrapper,.vxe-table--fixed-right-wrapper')&&all(t,'thead th').some(e=>txt(e)===flat(header)))
 const parsed=candidates.map(head=>{
  const hs=all(head,'thead th').map(txt),serialIndex=hs.findIndex(n=>n==='序号'),wrapper=head.closest('.el-table,.ivu-table,.ant-table,.vxe-table,.table-wrapper')
  const split=wrapper?all(wrapper,'.el-table__body-wrapper table,.ivu-table-body table,.ant-table-body table,.vxe-table--body-wrapper table').filter(t=>!t.closest('.vxe-table--fixed-left-wrapper,.vxe-table--fixed-right-wrapper')):[]
  const body=split.length===1?split[0]:head
  const rows=()=>all(body,'tbody tr').filter(tr=>{
   if(tr.matches('.el-table__row--hidden,.ant-table-measure-row'))return false
   const cells=all(tr,'td');if(serialIndex>=0&&cells.length===hs.length&&/^(合计|总计|小计|平均值)$/.test(txt(cells[serialIndex])))return false;if(cells.length===hs.length)return true
   if(cells.length===1&&/^(暂无数据|暂无记录|没有数据|无数据)$/.test(txt(tr)))return false
   throw Error(header+'表体与表头列数不符，已暂停')
  })
  let rowList:HTMLElement[]=[]
  try{rowList=rows()}catch{}
  const rect=head.getBoundingClientRect(),region=head.closest('section,.el-card,.ivu-card,.ant-card,.panel,.el-table,.ivu-table,.ant-table,.vxe-table,.table-wrapper')||head.parentElement
  const controls=region?[...region.querySelectorAll('input:not([type=hidden]),button,a,[role=button]')].filter(e=>visible(e as HTMLElement)):[]
  const hasSearch=controls.some(e=>/合同名称|查询|搜索/.test((e as HTMLElement).innerText||e.getAttribute('placeholder')||''))
  const signature=JSON.stringify([hs,rowList.map(r=>all(r,'td').map(txt))])
  return {head,hs,body,rows,signature,score:[hs.length,rowList.length,hasSearch?1:0,Math.round(rect.width*rect.height)] as const}
 }).filter(x=>x.hs.filter(n=>n===flat(header)).length===1&&!!x.body.querySelector('tbody'))
 if(!parsed.length)throw Error(header+'表格尚未加载或布局不兼容')
 parsed.sort((a,b)=>{for(let i=0;i<a.score.length;i++){const d=b.score[i]-a.score[i];if(d)return d}return 0})
 const best=parsed[0],ties=parsed.filter(x=>x.score.every((v,i)=>v===best.score[i]))
 if(ties.some(x=>x.signature!==best.signature))throw Error(header+'表格有多个不同数据区，需核对页面')
 const body=best.body,hs=best.hs,rows=best.rows
 return {head:best.head,hs,rows}
}
function records(header:string){const {hs,rows}=table(document,header);return rows().map(tr=>{
  const cells=all(tr,'td'),at=(k:string)=>{
   const column=flat(k),index=hs.indexOf(column)
   if(index!==hs.lastIndexOf(column))throw Error(k+' 列重复，已暂停查重')
   return cells[index]?.innerText.trim()
  }
  if(!at(header)||/…|\.\.\./.test(at(header)!))throw Error(header+'存在空白或截断，已暂停查重')
  return {tr,at}
 })}
// Never infer that a mismatching draft is absent. Only a known sibling from
// the same workbook can be excluded when deciding to create a new record.
function listRow(target:ContractLocator){
 if(!target.key)throw Error('合同查重缺少型号、签订日期或金额，请刷新助手并重新预检')
 const same=records('合同名称').filter(r=>r.at('合同名称')===target.name)
 if(!same.length)return
 const rows=same.map(r=>({tr:r.tr,key:contractKey(Object.fromEntries(identityFields.map(k=>[k,r.at(k)])))}))
 if(rows.some(r=>!r.key))throw Error('同名合同的产品型号、签订日期或金额缺失或截断，请核对平台列表')
 if(new Set(rows.map(r=>r.key)).size!==rows.length)throw Error('平台同名合同的型号、签订日期及金额重复，已暂停，请核对附件')
 const match=rows.find(r=>r.key===target.key)
 if(match)return match.tr
 if(rows.some(r=>!target.otherKeys.includes(r.key)))throw Error('平台存在未能与总表对应的同名合同，请核对产品型号、签订日期、金额和附件，已暂停新增')
}
async function lookupContract(target:ContractLocator){
 const href=location.href
 let previous='',stable=0
 // Observe the rendered list until the same complete snapshot is confirmed.
 const result=await wait(()=>{
  if(location.href!==href||dialogs().length)throw Error('合同列表已切换，请重新连接')
  if(!info().ready){stable=0;return undefined}
  unfiltered('合同名称')
  const snapshot=JSON.stringify(records('合同名称').map(r=>['合同名称',...identityFields].map(r.at)))
  stable=snapshot===previous?stable+1:1;previous=snapshot
  return stable>=3?{found:!!listRow(target)}:undefined
 },'合同列表尚未稳定，已暂停查重，请刷新后重新连接',10_000)
 return result.found
}
// Ready controls can precede their values. Re-resolve after every redraw and
// require simultaneous matches; never call set(), open a menu or dispatch events here.
async function stableContract(fields:Values){
 const names=['合同名称',...identityFields].filter(k=>Object.hasOwn(fields,k))
 if(!names.length)return
 const href=location.href,until=Date.now()+6000
 let stable=0
 for(;;){
  if(location.href!==href||dialogs().length||!info().editable)throw Error('合同页面已改变，请重新连接并核对草稿')
  let mismatch:Error|undefined
  for(const name of names){
   const roots=groups(document,name),controls=roots.length===1?all(roots[0],ctrl):[]
   if(roots.length>1||controls.length>1)throw fieldFailure(document,name,'match',roots,Error(name+' 匹配不唯一，已暂停'))
   const input=controls[0] as HTMLInputElement|HTMLTextAreaElement|undefined
   if(input&&equal(name,input.value,fields[name]))continue
   const reason=!input?'控件尚未加载':!input.value.trim()?'平台值仍为空':'平台值与总表不一致'
   mismatch=fieldFailure(document,name,'read',controls,Error(name+'：'+reason+'，已等待 6 秒。请核对同名合同的型号、签订日期、金额及附件'))
   break
  }
  stable=mismatch||all(document,pageLoadingSelector).length?0:stable+1
  if(stable===3)return
  if(Date.now()>=until)throw mismatch||Error('合同数据尚未稳定，已暂停，请核对页面加载状态')
  await sleep(300)
 }
}
function invoiceRow(number:string,code:string,lengths:number[]=[8,20]){const rs=records('发票号码');if(rs.some(r=>!/^\d+$/.test(r.at('发票号码')!)||!lengths.includes(r.at('发票号码')!.length)))throw Error('平台票号显示不完整，停止新增');const same=rs.filter(r=>r.at('发票号码')===number);if(code&&same.some(r=>!r.at('发票代码')))throw Error('同号发票缺少代码，需人工核实');const matches=same.filter(r=>!code||r.at('发票代码')===code);if(matches.length>1)throw Error('平台存在重复票号');return matches[0]?.tr}
function unfiltered(header:string){const t=table(document,header),region=t.head.closest('section,.el-card,.ivu-card,.panel')||document.body;
 if(all(region,'.el-loading-mask,.ivu-spin,.ant-spin-spinning,[aria-busy=true]').length)throw Error('列表仍在加载，请稍后再核对')
 const counts=Array.from((region.textContent||'').matchAll(/共\s*(\d+)\s*条/g))
 const actual=t.rows().length,reported=counts.map(m=>Number(m[1])),pageControls=all(region,'.el-pager li,.ivu-page-item,.ant-pagination-item,.vxe-pager--num-btn,[aria-label="下一页"]:not([disabled]):not([aria-disabled=true])'),multiplePages=pageControls.some(e=>Number(e.innerText)>1||e.matches('[aria-label="下一页"]:not([disabled]):not([aria-disabled=true])'));if(reported.some(n=>n!==actual)||multiplePages)throw Error(`表格有多个分页或行数不全，请先调大每页条数并完成全量核对（平台记录数 ${reported.join(',')||'未显示'}，读取 ${actual} 条，分页标记 ${pageControls.map(e=>e.innerText.trim()).join(',')||'无'}）`)
 const query=header==='合同名称'?'input[placeholder*="合同名称"]':'input[placeholder*="发票代码"],input[placeholder*="发票号码"]'
 if(all(region,query+',input[placeholder*=查询]').some(x=>(x as HTMLInputElement).value))throw Error('请清除表格搜索条件')
}
function editAction(row:HTMLElement,header:string){
 const named=['修改','编辑'].find(k=>buttons(row,k).length===1)
 if(named){click(row,named);return}
 const t=table(document,header),matches=t.rows().filter(r=>r===row)
 if(matches.length!==1)throw Error('目标记录不属于当前可见列表，停止打开')
 const indexes=t.hs.map((h,i)=>flat(h)==='操作'?i:-1).filter(i=>i>=0)
 if(indexes.length!==1)throw Error('列表缺少唯一的操作列，需核对页面')
 const cells=all(row,'td'),cell=cells[indexes[0]]
 if(!cell)throw Error('目标记录缺少操作单元格，停止打开')
 const selectors='button,a,[role=button],[onclick],.el-button,.ivu-btn,.ant-btn,.mini-button'
 const candidates=all(cell,selectors).filter(e=>!e.matches(':disabled,[aria-disabled=true],.is-disabled,.disabled'))
 if(candidates.length!==1)throw Error(`操作列编辑入口匹配到 ${candidates.length} 项，需核对页面`)
 candidates[0].click()
}
async function openInvoiceDialog(expected?:{number:string,code:string,lengths?:number[]}){
 await waitInvoiceList('上一窗口尚未结束，等待发票列表恢复后再新增')
 if(expected&&invoiceRow(expected.number,expected.code,expected.lengths))throw Error('发票列表已变化，已停止新增')
 click(document,'新增')
 return dialog('发票类型')
}
async function dialog(name:string){return wait(()=>{const frame=frameFor('/invoicePrfInfoAdd.html'),doc=frame&&frameDocument(frame);if(doc&&txt(doc.documentElement).includes(name))return doc;return dialogs().find(e=>txt(e).includes(name))},name+' 发票窗口')}
function detailLoading(md:ParentNode){
 if(!pageVisible(md))throw Error('发票物资明细窗口已关闭或页面已更新，已暂停')
 const host=md.nodeType===9?(md as Document).defaultView?.frameElement:md as HTMLElement
 if(host?.closest('[aria-busy=true]'))return true
 // Some C5 grids retain a .loading container around the actual table.
 return all(md,pageLoadingSelector).some(e=>!e.matches('.loading:not([aria-busy=true])')||!e.querySelector('table'))
}
function detailSnapshot(md:ParentNode){
 if(detailLoading(md))return 'loading' as const
 try{
  // A split table can replace just its body while retaining the original
  // header. Re-resolve both parts instead of holding a closure on old rows.
  const grid=table(md,'规格型号')
  return {grid,rows:grid.rows()}
 }catch(error){
  if(error instanceof Error&&/表格尚未加载|表体与表头列数不符/.test(error.message))return 'grid' as const
  throw error
 }
}
// Manual diagnosis must not create a row, change values or advance the form.
// Re-check the guards on every activation attempt, including after a redraw.
async function checkDetailEditor(id:string,href:string){
 if(!id?.trim()||new URL(href).searchParams.get('reviewSupplierId')!==id)throw Error('明细检查需要匹配当前申请标识，请重新连接')
 const invoice=frameFor('/invoicePrfInfoAdd.html'),frame=frameFor('/resoInfoDirRelTagList.html')
 const md=frame&&frameDocument(frame)
 if(!invoice||!md)throw Error('请先打开新增发票及发票物资明细窗口，保留一行空白明细')
 const invoiceDoc=invoice.contentDocument,invoiceUrl=invoiceDoc?.URL,detailUrl=md.URL
 let seenRow=false
 const resolve:CellResolver=()=>{
  if(location.href!==href||frameFor('/invoicePrfInfoAdd.html')!==invoice||frameFor('/resoInfoDirRelTagList.html')!==frame||
   invoice.contentDocument!==invoiceDoc||invoiceDoc?.URL!==invoiceUrl||frame.contentDocument!==md||md.URL!==detailUrl)throw Error('发票窗口已变化，已停止检查')
  const current=detailSnapshot(md)
  if(typeof current==='string')return current
  const {grid,rows}=current
  if(seenRow&&!rows.length)return 'row'
  const row=one(rows,'明细检查需要唯一一行，当前明细行')
  seenRow=true
  const {index,field}=one(detailColumns(grid.head,{[materialName]:''}),'明细名称列')
  const cell=all(row,'td')[index]
  if(!cell)return 'cell'
  if(field&&[cell,...all(cell,'[data-field]')].some(e=>e.dataset.field&&e.dataset.field!==field))throw Error('明细名称列与输入框不一致，已停止检查')
  const focus=md.activeElement,editor=tableEditorRoot(cell)
  if(focus?.matches(ctrl+',[contenteditable=true],'+comboSelector)&&focus!==editor&&!cell.contains(focus))throw Error('其他控件正在编辑，已停止检查')
  if(!editor&&all(cell,actionSelector).length)throw Error('明细首格含有其他操作控件，已停止检查')
  const controls=editor&&editor!==cell?[editor]:all(cell,ctrl+',[contenteditable=true]')
  const text=cell.innerText.trim(),placeholder=!editor&&text==='empty'&&all(cell,'.table-empty').some(e=>e.innerText.trim()===text)
  if(text&&!placeholder||controls.some(e=>e.matches(ctrl)?(e as HTMLInputElement).value.length:e.innerText.trim()))throw Error('明细首格已有内容，已停止检查')
  if(!editor&&all(row,'td').some(e=>e!==cell&&all(e,textEditorSelector).length))throw Error('其他单元格正在编辑，已停止检查')
  return cell
 }
 const {attempts,waitMs}=await waitForTableCell(resolve,materialName,'',false,{remaining:DETAIL_CELL_TIMEOUT})
 return {attempts,waitMs}
}
const DETAIL_REOPEN_LIMIT=3
function detailRoot(d:ParentNode){
 const frame=frameFor('/resoInfoDirRelTagList.html')
 if(frame)return frameDocument(frame)
 const matches=dialogs().filter(e=>e!==d&&txt(e).includes('发票物资明细')&&!e.querySelector('iframe'))
 return matches.length?one(matches,'发票物资明细窗口'):undefined
}
function closeDetailWindow(md:ParentNode,lifetime:ReturnType<typeof windowLifetime>){
 const scope=lifetime.shell||md
 const close=all(scope,'.dialog-win-close,[aria-label=关闭],[title=关闭],.el-dialog__headerbtn,.ivu-modal-close,.ant-modal-close,.mini-tools-close')
  .filter(e=>enabled(e)&&(!lifetime.shell||e.closest(dialogSelector)===lifetime.shell))
 one(close,'明细关闭按钮').click()
}
// A stale grid can lose the just-added row when C5 finishes its initial query.
// Only discard an empty grid or one entirely blank draft row, never user data.
function blankDetail(md:ParentNode){
 const state=detailSnapshot(md)
 if(typeof state==='string'||state.rows.length>1)return false
 const active=(md.nodeType===9?md as Document:(md as HTMLElement).ownerDocument).activeElement
 if(active&&md.contains(active)&&active.matches(textEditorSelector)&&!active.closest('td')&&
    (active.matches(ctrl)?(active as HTMLInputElement).value:active.textContent?.trim()))return false
 if(!state.rows.length)return true
 const cells=all(state.rows[0],'td')
 return cells.every((cell,index)=>{
  const text=cell.innerText.trim()
  if(state.grid.hs[index]==='序号'&&text==='1')return true
  if(text&&!(text==='empty'&&all(cell,'.table-empty').some(e=>e.innerText.trim()===text)))return false
  return !all(cell,ctrl).some(e=>!e.matches('input[type=checkbox],input[type=radio]')&&(e as HTMLInputElement).value)
 })
}
async function openDetail(d:ParentNode,hasLines:boolean,guard:()=>void){
 await wait(()=>{guard();return buttons(d,'编辑').length===1&&!detailLoading(d)},'发票物资明细编辑按钮',15000)
 guard()
 if(frameFor('/resoInfoDirRelTagList.html')||detailRoot(d))throw Error('已有物资明细窗口，已停止重复打开')
 click(d,'编辑')
 return wait(()=>{
  guard()
  const root=detailRoot(d)
  if(!root||detailLoading(root))return
  if(hasLines){try{table(root,'规格型号')}catch{return}}else if(!buttons(root,'保存').length)return
  return root
 },'发票物资明细页面',20000)
}
async function detail(d:ParentNode,lines:Values[],read:boolean,choices:Record<string,string[]>={},contractUnit?:string){
 const href=location.href,invoiceDoc=d.nodeType===9?d as Document:(d as HTMLElement).ownerDocument,invoiceUrl=invoiceDoc.URL
 const ticket=()=>pairedControls(d,'发票号码').map(e=>(e as HTMLInputElement).value)
 const original=ticket()
 const guard=()=>{
  if(href!==location.href||!pageVisible(d)||invoiceDoc.URL!==invoiceUrl)throw Error('发票页面已变化，已停止操作')
 }
 const checkTicket=()=>{
  guard()
  const current=ticket()
  if(original.length!==1||!original[0]||current.length!==1||current[0]!==original[0])throw Error('发票号码已变化或无法核对，已停止重开明细')
 }
 let reopens=0
 let md=await openDetail(d,!!lines.length,guard)
 while(lines.length){
  const currentWindow=md
  const assertCurrent=()=>{
   guard()
   if(!pageVisible(currentWindow)||detailRoot(d)!==currentWindow)throw Error('发票物资明细窗口已变化，已暂停')
  }
  const budget={remaining:DETAIL_ROWS_TIMEOUT}
  const snapshot=()=>{assertCurrent();return detailSnapshot(currentWindow)}
  let firstCell=true
  try{
   for(const [i,line] of lines.entries()){
    let emptySince=0
    const start=Date.now()
    const ready=await wait(()=>{
     const current=snapshot()
     if(typeof current==='string'){emptySince=0;return}
     const {grid,rows}=current
     if(rows.length>lines.length)throw Error('物资明细行数不一致')
     if(!rows[i]){
      if(read||rows.length!==i||buttons(md,'添加').length!==1){emptySince=0;return}
      // Require a stable empty slot, not just a blank frame during refresh.
      if(!emptySince)emptySince=Date.now()
      if(Date.now()-emptySince<250)return
     }
     return {columns:detailColumns(grid.head,line,contractUnit),add:!rows[i],headers:grid.hs}
    },read?'发票物资明细行尚未加载':'发票物资明细表格或添加按钮尚未就绪',Math.min(20000,budget.remaining))
    budget.remaining-=Math.max(0,Date.now()-start-350)
    if(reopens&&firstCell){
     checkTicket()
     if(!blankDetail(md))throw Error('重开后发现已有明细内容，已停止并保留现场')
    }
    if(ready.add)click(md,'添加')
    for(const {index,field,name,value} of ready.columns){
     const resolve:CellResolver=()=>{
      const current=snapshot()
      if(typeof current==='string')return current
      const {grid,rows}=current
      if(rows.length>lines.length)throw Error('物资明细行数不一致')
      if(!rows[i])return 'row'
      if(grid.hs.length!==ready.headers.length||grid.hs.some((h,j)=>h!==ready.headers[j]))throw Error('明细表头已变化，已暂停：'+name)
      const cells=all(rows[i],'td'),cell=cells[index]
      const serial=cells[grid.hs.indexOf('序号')]
      if(serial&&/^\d+$/.test(txt(serial))&&Number(txt(serial))!==i+1)throw Error('明细行序号不一致，已暂停')
      if(!cell)return 'cell'
      const headerField=all(grid.head,'thead th')[index]?.dataset.field
      if(headerField!==field||field&&[cell,...all(cell,'[data-field]')].some(e=>e.dataset.field&&e.dataset.field!==field))throw Error('明细列与输入框不一致：'+name)
      return cell
     }
     await setTableCell(resolve,name,value,read,budget,choices[name])
     firstCell=false
    }
   }
   await wait(()=>{
    const current=snapshot()
    if(typeof current==='string'||current.rows.length<lines.length)return
    if(current.rows.length!==lines.length)throw Error('物资明细行数不一致')
    return true
   },'物资明细行数不一致',Math.min(10000,budget.remaining))
   break
  }catch(error){
   // Only waitForTableCell creates this diagnostic, before any value write.
   if(read||!firstCell||!(error instanceof Error)||!('cellDiagnostic' in error))throw error
   Object.assign(error.cellDiagnostic as object,{reopens})
   if(reopens>=DETAIL_REOPEN_LIMIT){
    error.message+='（首次打开及重新打开 '+reopens+' 次均未成功）'
    throw error
   }
   assertCurrent()
   checkTicket()
   const lifetime=windowLifetime(md)
   const invoiceHost=d.nodeType===9?invoiceDoc.defaultView?.frameElement:d
   if((invoiceHost&&lifetime.shell?.contains(invoiceHost))||!blankDetail(md)){
    error.message+='；无法确认明细窗口为空，已停止自动重开'
    throw error
   }
   try{closeDetailWindow(md,lifetime)}catch{
    error.message+='；未找到唯一可用的明细关闭按钮，已停止自动重开'
    throw error
   }
   await wait(()=>{guard();return lifetime.closed()&&!frameFor('/resoInfoDirRelTagList.html')&&!detailRoot(d)},'等待旧明细窗口完全关闭',10000)
   reopens++
   md=await openDetail(d,true,checkTicket)
  }
 }
 // C5 saves the rows while keeping the detail window open. Close only this
 // window after observing a new save acknowledgement or committed row editors.
 const lifetime=windowLifetime(md)
 const closed=()=>lifetime.closed()
 const closeDetail=()=>closeDetailWindow(md,lifetime)
 if(read){
  if(buttons(md,'取消').length)click(md,'取消')
  else if(buttons(md,'关闭').length)click(md,'关闭')
  else closeDetail()
 }else{
  await wait(()=>!detailLoading(md)&&buttons(md,'保存').length===1,'发票物资明细保存按钮尚未就绪',15000)
  if(reopens)checkTicket()
  const doc=md.nodeType===9?md as Document:(md as Element).ownerDocument
  const docs=[...new Set([document,doc,...nestedFrames().map(f=>frameDocument(f)).filter((d):d is Document=>!!d)])]
  const notices=()=>docs.flatMap(d=>all(d,'[role=status],[role=alert],.el-message,.ivu-message,.mini-messagebox,.ant-message,.c5-message,.c5-messagebox,.c5-alert'))
  const before=new Map(notices().map(e=>[e,txt(e)]))
  const editors=()=>all(md,'tbody input:not([type=hidden]):not([type=checkbox]):not([type=radio]),tbody textarea,tbody select,tbody [contenteditable=true]')
  const hadEditors=editors().length>0
  click(md,'保存')
  let stable=0,acknowledged=false
  await wait(()=>{
   if(lifetime.contentClosed())return true
   if(!pageVisible(md))throw Error('发票物资明细页面已更新，请核对本次保存结果')
   const fresh=notices().filter(e=>!before.has(e)||before.get(e)!==txt(e))
   const failure=fresh.find(e=>/失败|错误|必填|不能为空|请填写|请完善|不正确|不合法|不一致/.test(e.innerText))
   if(failure)throw Error('发票物资明细保存未完成：'+failure.innerText.trim())
   acknowledged=acknowledged||fresh.some(e=>/保存成功|操作成功/.test(e.innerText))
   const committed=hadEditors&&!editors().length
   stable=(acknowledged||committed)&&!detailLoading(md)?stable+1:0
   return stable>=3
  },'发票物资明细保存尚未确认，已保留窗口供核对',10000)
  if(!closed())closeDetail()
 }
 await wait(closed,'关闭明细窗口')
}
async function waitForCommandReady(expectedId:string,expectedPage:Info['page']):Promise<Info>{
 const start=Date.now();let last:Info|undefined
 while(Date.now()-start<COMMAND_READY_TIMEOUT_MS){
  let current:Info
  try{current=info()}catch(error){
   // During a platform navigation the document can briefly have an incomplete URL or DOM.
   // Keep polling that transient state. A host or path error still stops immediately.
   if(/请重新登录|不是支持的业绩页面/.test((error as Error).message))throw error
   await sleep(COMMAND_READY_POLL_MS);continue
  }
  last=current
  if(current.id&&expectedId&&current.id!==expectedId)throw Error('当前页面申请标识与连接的申请不一致，请重新连接当前申报页')
  const params=new URL(location.href).searchParams
  const forcedReadOnly=current.page===expectedPage&&current.id===expectedId&&(params.get('isEnable')==='false'||['readonly','view','detail'].includes((params.get('pageMode')||'').toLowerCase()))
  if(forcedReadOnly)throw Error('当前页面尚未恢复可编辑状态，请等待页面加载完成后重试')
  const r=current.readiness
  const usable=!!r&&r.documentReady&&r.titleReady&&r.actionCount===1&&!r.loadingMarkers.length&&!r.loadingText
  if(current.page!==expectedPage||!current.id||!current.editable||!usable){await sleep(COMMAND_READY_POLL_MS);continue}
  return current
 }
 const detail=last?.readiness?.loadingMarkers?.length?`，仍有加载标志 ${last.readiness.loadingMarkers.join('、')}`:''
 throw Error(`当前页面尚未具备下一步操作条件，已等待${Math.ceil(COMMAND_READY_TIMEOUT_MS/1000)}秒${detail}，请稍后重试`)
}
type RecognitionSession={timing:RecognitionTiming,win:ParentNode,href:string,token:string,needsCode:boolean,numberLengths:number[],codeLengths:number[],clicks:number,missingModel?:boolean}
let recognition:RecognitionSession|undefined
function currentRecognition(token:string){
 const session=recognition
 if(!session||session.token!==token||session.href!==location.href||!pageVisible(session.win))
  throw Error('新增发票窗口已切换。请核对当前发票，关闭窗口后从合同列表重新连接。')
 return session
}
// Read displayed fields only. The platform, not the local workbook, fills them.
function recognizedTicket(session:RecognitionSession){
 const values:Values={}
 for(const name of pairedFields){
  if(name==='发票代码'&&!session.needsCode)continue
  const inputs=pairedControls(session.win,name)
  if(!inputs.length)return
  const value=(one(inputs,name) as HTMLInputElement).value?.trim()
  if(!value)return
  values[name]=value
 }
 const number=values['发票号码'],code=values['发票代码']||''
 if(!/^\d+$/.test(number)||!session.numberLengths.includes(number.length))return
 if(session.needsCode&&(!/^\d+$/.test(code)||!session.codeLengths.includes(code.length)))return
 return {number,code}
}
async function recognizeOnce(token:string,lengths:number[]){
 const session=currentRecognition(token),{win}=session
 if(session.missingModel)throw Error('发票物资明细缺少规格型号，请退出当前发票并人工补录。')
 if(session.clicks>session.timing.retryCount)throw Error('本张发票已达到识别次数上限，请核对发票原件。')
 const timeout=Error('识别超时')
 const readyTicket=()=>all(win,pageLoadingSelector).length?undefined:recognizedTicket(session)
 try{
  // The site may finish between the timeout and the next RPC. Never overwrite a late result.
  const next=await wait(()=>{
   currentRecognition(token)
   const late=session.clicks>0&&readyTicket()
   if(late)return {ticket:late}
   const matches=buttons(win,'识别填充')
   if(matches.length)return {button:one(matches,'识别填充')}
   if(!all(win,'button,.el-button,[role=button]').some(el=>/识别中|识别填充/.test(txt(el))))throw Error('新增发票窗口中未找到“识别填充”，请检查发票类型和附件是否上传成功。')
  },'等待识别填充按钮可用',10_000,200)
  let ticket=next.ticket
  if(!ticket){
   const before=feedbackSnapshot()
   session.clicks++
   next.button!.click()
   // This wait is the retry interval; there is no second sleep between attempts.
   ticket=await wait(()=>{
    currentRecognition(token)
    const failed=[...feedbackSnapshot()].some(([el,text])=>before.get(el)!==text&&/识别失败|无法识别|未识别到|识别异常/.test(text))
    if(failed||!buttons(win,'识别填充').length)return
    return readyTicket()
   },'等待南网识别填充',session.timing.intervalSeconds*1000,200,()=>timeout)
  }
  if(invoiceRow(ticket.number,ticket.code,lengths)){
   await closeInvoice(win,'取消');recognition=undefined
   return {status:'existing',...ticket}
  }
  return {status:'ready',...ticket}
 }catch(error){
  if(error===timeout)return {status:'timeout'}
  throw error
 }
}
async function confirmRecognized(d:any){
 const session=currentRecognition(d.token),ticket=recognizedTicket(session)
 if(!ticket||ticket.number!==d.number||ticket.code!==d.code||invoiceRow(ticket.number,ticket.code,d.choices?.lengths))
  throw Error('票号或发票列表已变化，已停止确认。请核对原票与平台已有记录。')
 try{
  await closeInvoice(session.win,'确定',{...ticket,lengths:d.choices?.lengths})
  recognition=undefined
  return 'saved'
 }catch(error){
  if(error instanceof Error&&/^发票保存未完成：发票物资明细[-—－]?规格型号不能为空/.test(error.message.replace(/\s/g,''))){
   currentRecognition(d.token).missingModel=true
   return 'missing-model'
  }
  throw error
 }
}
async function handle(m:any){let state=info();const {op,data:d}=m;if(op==='inspectInvoice'){
  if(state.page!=='edit')throw Error('请在业绩编辑页检查发票弹窗')
  const win=await dialog('发票类型')
  return {version:(window as any).__nwDraftVersion,fields:pairedFields.map(name=>fieldFailure(win,name,'inspect',pairedControls(win,name),Error()).fieldDiagnostic)}
 }
 if(op==='choices')return collect(d,state);if(op==='info'){if(state.page==='list'){const labels=new Set(document.body.innerText.split('\n').map(t=>t.trim()));const matches=(d.categories||[]).filter((c:string)=>labels.has(c));state.category=matches.length===1?matches[0]:''}return {...state,platformRecognition:true,invoiceProofRepair:true,customRecognitionTiming:true,recognitionFirstWaitMs:10_000}}
 // Every business command gets its own readiness gate. This covers the short interval
 // between a stable navigation sample and the following command.
 const expectedPage:Info['page']=(op==='lookup'||op==='open')?'list':'edit'
 const commandHref=location.href
 state=await waitForCommandReady(m.id||'',expectedPage)
 if(state.page==='list'){
 if(dialogs().length)throw Error('请关闭弹窗后继续')
 if(op==='lookup')return lookupContract(d)
 if(op==='open'){
  if(!state.ready)throw Error('合同列表正在加载，请稍后再核对')
  unfiltered('合同名称');const row=listRow(d)
  if(!!row!==d.existing)throw Error('列表发生变化，停止新增');if(row)editAction(row,'合同名称');else click(document,'新增');return true}
 }else switch(op){
 case 'contract':if(new URL(location.href).searchParams.get('primaryValue')||dialogs().length||(one(all(group(document,'合同名称'),ctrl),'合同名称') as HTMLInputElement).value)throw Error('新增页面存在数据，已暂停');await values(document,d.fields,false,d.choices?.contract,d.optional);await attachments(document,d.files);return true
 case 'readContract':await stableContract(d.fields);await values(document,d.fields,true,d.choices?.contract,d.optional);await attachments(document,d.names,true);return true
 case 'save':{if(dialogs().length)throw Error('请先关闭弹窗');const success=()=>all(document,noticeSelector).filter(e=>/保存成功|操作成功/.test(e.innerText));await wait(()=>!success().length,'上次保存提示尚未消失',6000);const before=feedbackSnapshot();click(document,'保存');await wait(()=>{saveFeedbackFailure(before,'合同保存');return success().length>0},'未收到保存成功反馈',20000);return true}
 case 'findInvoice':await waitInvoiceList('等待发票列表稳定');return !!invoiceRow(d.number,d.code,d.choices?.lengths)
 case 'beginRecognition':{
  // The published 1.15.3 website sends no timing and expects its original 10 s / 9 retries.
  const timing=recognitionTiming(d.timing===undefined?{intervalSeconds:10,retryCount:9}:d.timing)
  const win=await openInvoiceDialog(),type=d.invoiceType
  await values(win,{'发票类型':type},false,d.choices?.invoice)
  if(pairedControls(win,'发票号码').some(input=>(input as HTMLInputElement).value?.trim()))throw Error('新窗口已有票号，请先核对现有记录。')
  await attachments(win,d.files)
  recognition={timing,win,href:commandHref,token:crypto.randomUUID(),needsCode:d.needsCode,numberLengths:d.numberLengths,codeLengths:d.codeLengths,clicks:0}
  return recognition.token
 }
 case 'recognizeInvoice':return recognizeOnce(d.token,d.choices?.lengths)
 case 'confirmRecognized':return confirmRecognized(d)
 case 'cancelRecognition':await closeInvoice(currentRecognition(d.token).win,'取消');recognition=undefined;return true
 case 'verifyRecognized':{
  await waitInvoiceList('等待已有发票列表稳定')
  const row=invoiceRow(d.number,d.code,d.choices?.lengths)
  if(!row)throw Error('未找到已识别的发票，请核对发票列表和票号。')
  editAction(row,'发票号码')
  const win=await dialog('发票类型')
  await values(win,{'发票类型':d.invoiceType,'发票号码':d.number,...(d.code?{'发票代码':d.code}:{})},true,d.choices?.invoice)
  await attachments(win,d.names,true)
  await closeInvoice(win,'取消');return true
 }
 case 'openInvoice':await openInvoiceDialog();return true
 case 'checkDetailEditor':return checkDetailEditor(m.id,commandHref)
 case 'cancelInvoice':{const win=await dialog('发票类型');await closeInvoice(win,'取消');return true}
 case 'invoice':{const win=await openInvoiceDialog({number:d.fields['发票号码'],code:d.fields['发票代码']||'',lengths:d.choices?.lengths});await values(win,d.fields,false,d.choices?.invoice,d.optional);await detail(win,d.lines,false,d.choices?.detail,d.contractUnit);await attachments(win,d.files);return true}
 case 'confirmInvoice':{const win=await dialog('发票类型');await closeInvoice(win,'确定',d.number?{number:d.number,code:d.code||'',lengths:d.choices?.lengths}:undefined);return true}
 case 'completeInvoiceProof':
 case 'verifyInvoice':{
  const v=d.invoice as Invoice,repair=op==='completeInvoiceProof'
  await waitInvoiceList('等待已有发票列表稳定')
  const row=await wait(()=>invoiceRow(v.number,v.code,d.choices?.lengths),'发票记录缺失')
  editAction(row,'发票号码')
  const win=await dialog('发票类型')
  await values(win,v.fields,true,d.choices?.invoice,v.optional)
  const {[proofLabel]:proof,...others}=v.files
  await attachments(win,others,true)
  await detail(win,v.lines,true,d.choices?.detail,d.contractUnit)
  if(proof?.length){
   const names=proof.map(p=>p.split(/[\\/]/).pop()!)
   const empty=await proofFieldEmpty(win,names,v.number)
   if(empty){
    if(!repair)throw Error('发票 '+v.number+' 缺少'+proofLabel+'：'+proof.join('；')+'。请核对 L 列并使用录入模式补传。')
    const files=d.files?.[proofLabel]
    if(!Array.isArray(files)||files.length!==names.length||files.some((f,i)=>f?.name!==names[i]))throw Error('证明材料与预检清单不一致，请重新预检。')
    if(location.href!==commandHref||v.fields['发票号码']!==v.number)throw Error('发票页面或票号已变化，请重新核对。')
    await values(win,{'发票号码':v.number,...(v.code?{'发票代码':v.code}:{})},true,d.choices?.invoice)
    await attachments(win,{[proofLabel]:files})
    await closeInvoice(win,'确定',{number:v.number,code:v.code,lengths:d.choices?.lengths})
    return 'uploaded'
   }
  }
  await closeInvoice(win,'取消')
  return repair?'present':true
 }
 case 'back':if(dialogs().length)throw Error('仍有弹窗');click(document,'返回');return true
 }
 throw Error('当前页面与业务阶段不匹配')}
let busy=false
;(window as any).__nwDraftHandle=async(m:any)=>{
 if(busy)throw Error('上一项尚未结束')
 busy=true
 try{return await handle(m)}catch(error){
  try{
   if(error instanceof Error){
    const diagnostic=uiDiagnostic(m.op)
    if('cellDiagnostic' in error)Object.assign(diagnostic,{cell:error.cellDiagnostic})
    Object.assign(error,{uiDiagnostic:diagnostic})
   }
  }catch{}
  throw error
 }finally{busy=false}
}


