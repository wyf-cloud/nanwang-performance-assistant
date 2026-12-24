import {createApp,h,ref} from 'vue'
import ProjectWorkspace from '../src/ProjectWorkspace.vue'
import {sampleConfig} from '../src/model'
import {LocalDB} from '../src/runner'
import type {Root} from '../src/library'
import type {ProjectDocument,ProjectScan} from '../src/project'

export async function mountTargetFiltersQA(){
 const name='nanwang-target-filters-qa-'+crypto.randomUUID(),database=new LocalDB(name),library=ref('filter-library-a'),busy=ref(''),calls:{kind:string;result:unknown}[]=[]
 await database.keep('ai:'+library.value,{targetModels:'SCB;KYN28A-12'})
 const documents:ProjectDocument[]=[
  {name:'测试合同.png',path:'项目甲/01_合同附件/测试合同.png',project:'项目甲',projectPath:'项目甲',contractFolder:'',directory:0,size:7,file:new File(['fixture'],'测试合同.png',{type:'image/png'})},
  {name:'测试发票.png',path:'项目甲/02_发票附件/发票_01/01_发票附件/测试发票.png',project:'项目甲',projectPath:'项目甲',contractFolder:'',directory:1,size:7,file:new File(['fixture'],'测试发票.png',{type:'image/png'})}
 ]
 const scan:ProjectScan={projects:[{name:'项目甲',path:'项目甲',invoiceCount:1,contractCount:1,otherAttachmentCount:0}],files:documents,contracts:[documents[0]!],invoices:[documents[1]!],unsupported:[]}
 const runWorker=async(kind:string,result?:unknown)=>{
  calls.push({kind,result:result?JSON.parse(JSON.stringify(result)):undefined})
  if(kind==='project-scan')return scan
  if(kind==='ai-name-preview')return {renamedContracts:[]}
  if(kind==='ai-import')return {contractsAdded:0,contractsMerged:0,invoicesAdded:1,invoicesMerged:0,detailsAdded:1,backup:'测试备份'}
  throw Error('unexpected worker '+kind)
 }
 let app:ReturnType<typeof createApp>|undefined
 function mount(){
  const host=document.querySelector('#app')! as HTMLElement&{__vue_app__?:ReturnType<typeof createApp>}
  if(app)app.unmount();else host.__vue_app__?.unmount()
  host.innerHTML=''
  app=createApp({setup:()=>()=>h('main',{class:'project-workspace qa-target-workspace',style:'max-width:1040px;margin:28px auto;padding:0 20px;box-sizing:border-box'},[h(ProjectWorkspace,{root:{name:'筛选测试库'} as Root,config:sampleConfig(),library:library.value,busy:busy.value,database,accountId:'target-filter-qa',runWorker})])})
  app.mount(host)
 }
 mount()
 ;(window as any).targetFilterQA={database,calls,remount:mount,switchLibrary:(value:string)=>{library.value=value},setBusy:(value:string)=>{busy.value=value},dispose:async()=>{app?.unmount();await database.delete()}}
 return {name}
}
