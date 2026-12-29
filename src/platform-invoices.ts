import {dirs,invoiceDirs,type Attachment,type Row} from './model'

type Group={folder:string,invoice:string[],screen:string[],proof:string[]}
type Problem=(row:Row,path:string,why:string,fix:string)=>void

// A folder name alone (e.g. 发票_01 or HT0001) is not unique across projects.
function location(path:string){
 const parts=path.split('/'),at=parts.findIndex(p=>dirs.includes(p))
 if(at<0)return
 const project=parts.slice(0,at).join('/'),kind=dirs.indexOf(parts[at])
 const rest=parts.slice(at+1),ht=/^HT\d{4,16}$/i.test(rest[0])?rest.shift()!:''
 const scope=[project,ht].join('/').toLowerCase()
 return {scope,project,kind,rest,base:[project,dirs[1],ht].filter(Boolean).join('/')}
}

export function platformGroups(contracts:Row[],attachments:Attachment[],resolve:(row:Row)=>string[],problem:Problem){
 const owners=new Map<string,Row[]>(),groups=new Map<Row,Map<string,Group>>()
 const sizes=new Map(attachments.map(a=>[a.path,a.size]))
 for(const row of contracts){
  const paths=resolve(row)
  if(!paths.length)continue // The contract attachment check reports missing paths.
  const places=paths.map(location),first=places[0]
  if(!first||places.some(p=>p?.kind!==0||p.scope!==first.scope)){
   problem(row,paths.join('；'),'合同附件跨项目或目录不正确','请把同一合同的原件放在同一项目的 01_合同附件 目录中。')
   continue
  }
  const entries=owners.get(first.scope)||[]
  entries.push(row);owners.set(first.scope,entries)
 }
 for(const {path} of attachments){
  const loc=location(path)
  if(!loc||!loc.kind)continue
  const rows=owners.get(loc.scope)
  if(rows?.length!==1)continue
  const row=rows[0],parts=loc.rest
  const nested=loc.kind===1?parts.findIndex(p=>invoiceDirs.includes(p)):-1
  const slot=nested>=0?invoiceDirs.indexOf(parts[nested]):loc.kind-1
  // New libraries: one group per invoice subfolder. Legacy: match the full
  // relative path without extension, never pair files by enumeration order.
  const leaf=nested>=0?parts.slice(0,nested).join('/'):parts.join('/').replace(/\.[^.]+$/,'')
  const folder=loc.base+'/'+leaf
  const key=(nested>=0?'folder:':'file:')+folder.toLowerCase()
  const byFolder=groups.get(row)||new Map<string,Group>()
  const group=byFolder.get(key)||{folder,invoice:[],screen:[],proof:[]}
  const list=[group.invoice,group.screen,group.proof][slot]
  list.push(path);byFolder.set(key,group);groups.set(row,byFolder)
 }
 const result=new Map<Row,Group[]>()
 for(const rows of owners.values())for(const row of rows){
  const base=location(resolve(row)[0])!.base
  if(rows.length>1){
   problem(row,base,'多份合同共用发票目录，无法判断发票归属','请按合同拆分项目目录，或在合同和发票目录下使用对应的 HT 编号。')
   continue
  }
  const list=[...(groups.get(row)?.values()||[])].sort((a,b)=>a.folder.localeCompare(b.folder,'zh-CN',{numeric:true}))
  if(!list.length)problem(row,base,'未找到待识别的发票','请为每张发票建立独立文件夹，并放入发票附件和查验结果截图。')
  for(const g of list){
   for(const [files,label,dir,count,mb] of [[g.invoice,'发票附件',invoiceDirs[0],10,5],[g.screen,'查验结果截图',invoiceDirs[1],1,10],[g.proof,'销售方名称不一致证明材料',invoiceDirs[2],10,100]] as const){
    if(files===g.proof&&!files.length)continue
    if(!files.length||files.length>count)problem(row,g.folder+'/'+dir+'/',label+'数量为 '+files.length,'请在每张发票的对应目录中放入'+(count===1?' 1 个':' 1 至 10 个')+label+'文件，旧版目录请保持原件与截图同名。')
    for(const file of files){
     const size=sizes.get(file)!
     if(!size||size>mb*1024*1024||!/\.(pdf|png|jpe?g)$/i.test(file))problem(row,file,label+'为空、过大或格式不支持','请放入不超过 '+mb+' MB 的 PDF、PNG 或 JPG 文件，再重新预检。')
    }
   }
  }
  result.set(row,list)
 }
 return result
}
