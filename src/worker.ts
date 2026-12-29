import {audit,saveAudit,init,prepare,example,mark,write,cleanupLegacyDirectories,syncProjectPaths} from './library'
import {output,template} from './excel'
import {stamp} from './model'
import {workerError} from './directories'
import {scanProjects} from './project'
import {applyAIRecognitions,previewAIContractNames} from './ai-import'
self.onmessage=async({data})=>{const {kind,root,c,result}=data;try{let msg:any
 switch(kind){case 'audit':msg=await audit(root,c,text=>postMessage({text}),result?.contractOnly?'contract-only':result?.platform);await saveAudit(root,msg);break
 case 'init':await init(root,c);break
 case 'example':msg=await example(root,c);break
 case 'template':msg='空白业绩总表_'+stamp()+'.xlsx';await write(root,msg,await output(await template(c)));break
 case 'mark':await mark(root,result);break
 case 'cleanup-legacy':msg=await cleanupLegacyDirectories(root);break
 case 'project-scan':msg=await scanProjects(root);break
 case 'project-paths':msg=await syncProjectPaths(root,c);break
 case 'ai-name-preview':msg=await previewAIContractNames(root,c,result.records,result.targetFilters||result.targetText,result);break
 case 'ai-import':msg=await applyAIRecognitions(root,c,result.records,result.targetFilters||result.targetText,result);break
 default:msg=await prepare(root,c,kind)}postMessage({msg})}catch(e:any){postMessage({error:workerError(e)})}}
