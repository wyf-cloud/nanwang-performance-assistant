export type FileTreeItem={path:string;projectPath:string;project:string;name:string}
export type FileTreeNode<T extends FileTreeItem=FileTreeItem>={key:string;name:string;kind:'project'|'folder'|'file';projectPath:string;item?:T;children:FileTreeNode<T>[];count:number}

const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
const clean=(value:string)=>value.trim().replaceAll('\\','/').split('/').filter(Boolean)

function sortNodes<T extends FileTreeItem>(nodes:FileTreeNode<T>[]){
 nodes.sort((a,b)=>(a.kind===b.kind?0:a.kind==='file'?1:-1)||collator.compare(a.name,b.name))
 for(const node of nodes)sortNodes(node.children)
 return nodes
}

export function buildFileTree<T extends FileTreeItem>(items:T[]):FileTreeNode<T>[] {
 const roots=new Map<string,FileTreeNode<T>>()
 for(const item of items){
  const projectPath=clean(item.projectPath).join('/'),full=clean(item.path),rootParts=clean(projectPath)
  const relative=full.slice(rootParts.length)
  const parts=relative.length?relative:[item.name]
  let node=roots.get(projectPath)
  if(!node){node={key:'project:'+projectPath,name:item.project||rootParts.at(-1)||'根目录项目',kind:'project',projectPath,item:undefined,children:[],count:0};roots.set(projectPath,node)}
  let current=node
  for(let index=0;index<parts.length;index++){
   const name=parts[index]!,isFile=index===parts.length-1,key=current.key+'/'+name
   let child=current.children.find(x=>x.name===name&&x.kind===(isFile?'file':'folder'))
   if(!child){child={key,name,kind:isFile?'file':'folder',projectPath,item:isFile?item:undefined,children:[],count:0};current.children.push(child)}
   current=child
  }
 }
 const count=(node:FileTreeNode<T>):number=>{node.count=node.kind==='file'?1:node.children.reduce((sum,child)=>sum+count(child),0);return node.count}
 for(const root of roots.values())count(root)
 return sortNodes([...roots.values()])
}

// Include hidden descendants so opening one project after "collapse all"
// reveals only its immediate children.
export function folderKeys(roots:FileTreeNode[]){
 const keys:string[]=[]
 function visit(node:FileTreeNode){
  if(node.kind==='file')return
  keys.push(node.key)
  node.children.forEach(visit)
 }
 roots.forEach(visit)
 return keys
}

export function flattenFileTree<T extends FileTreeItem>(roots:FileTreeNode<T>[],collapsed:Set<string>){
 const rows:{node:FileTreeNode<T>;depth:number}[]=[]
 const walk=(node:FileTreeNode<T>,depth:number)=>{rows.push({node,depth});if(!collapsed.has(node.key))for(const child of node.children)walk(child,depth+1)}
 for(const root of roots)walk(root,0)
 return rows
}
