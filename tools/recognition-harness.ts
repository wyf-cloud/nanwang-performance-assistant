import {createApp,h,ref} from 'vue'
import {sampleConfig} from '../src/model'
import RecognitionList from '../src/RecognitionList.vue'
import {classifyRecognition,type Recognition} from '../src/ai'
export function mountRecognitionQA(){
 const targets=ref(['SCB']),selected=ref<string[]>([]),records=ref<Recognition[]>([]),imports=ref(0),retries=ref<string[]>([])
 for(let i=1;i<=65;i++){
  const kind=i%2?'contract':'invoice',model=i%5===0?'OTHER-100':'SCB13-800/10',review=i%7===0
  const doc={name:(kind==='contract'?'合同':'发票')+'_'+String(i).padStart(3,'0')+'_设备采购及销售业绩资料.pdf',path:'01_项目数据/示例项目'+(i%3)+'/附件/'+i+'.pdf',project:'示例项目'+(i%3),projectPath:'01_项目数据/示例项目'+(i%3),contractFolder:'',directory:kind==='contract'?0:1,size:10,file:new File(['fixture'],'fixture.pdf')}
  const extracted=kind==='contract'?{complete:!review,contract:{head:{name:'电力电器设备买卖合同',owner:'示例采购单位',ownerType:'',signed:'2022-02-11',type:'',person:'',phone:'',note:''},items:[{model,qty:'1',unit:'台',totalYuan:'51940.00',note:''}]}}:{complete:!review,invoice:{head:{invoiceType:'增值税专用发票',code:'',number:String(24532000000000000000n+BigInt(i)),date:'2024-03-13',net:'45964.60',gross:'51940.00',buyer:'示例采购单位',seller:'示例销售单位'},items:[{goods:'干式变压器',model,unit:'台',qty:'1',price:'45964.60',net:'45964.60',rate:'13%',tax:'5975.40',gross:'51940.00',tags:{}}]}}
  if(i===2)records.value.push({document:doc as any,kind:'invoice',status:'error',reason:'OCR 未识别到可用文字（本地模拟失败）',matchedCount:0,totalCount:0,matchedModels:[]})
  else records.value.push(classifyRecognition({document:doc as any,kind,status:'review',reason:'',extracted,matchedCount:0,totalCount:0,matchedModels:[],qualityIssues:review?['OCR 结果可能截断，请核对原件。']:[]},targets.value,sampleConfig()))
 }
 const app=createApp({setup(){return()=>h('section',{class:'panel qa-panel',style:'padding:24px;margin:24px auto;max-width:1180px;box-sizing:border-box'},[h(RecognitionList,{config:sampleConfig(),records:records.value,onReview:(record:Recognition)=>{records.value=records.value.map(r=>r.document.path===record.document.path?record:r)},targets:targets.value,selectedPaths:selected.value,disabled:false,'onUpdate:selectedPaths':(v:string[])=>selected.value=v,onImport:()=>imports.value++,onRetry:(record:Recognition)=>retries.value.push(record.document.path)})])}})
 document.querySelector('#app')!.innerHTML='';app.mount('#app')
 ;(window as any).recognitionQA={records,selected,targets,imports,retries,refilter:(next:string[])=>{targets.value=next;records.value=records.value.map(r=>classifyRecognition(r,next,sampleConfig()));selected.value=[]}}
 return {count:records.value.length,ready:records.value.filter(r=>r.status==='ready').length}
}
