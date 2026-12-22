/** Family selectors accept series suffixes. Full specifications retain their boundaries. */
export function normalizeModel(value:string){return value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,'').trim()}
export function matchesModel(model:string,targets:Iterable<string>){
 const value=normalizeModel(model)
 return [...targets].some(raw=>{
  const target=normalizeModel(raw);if(!target||!value)return false
  if(value===target)return true
  const family=/^[a-z]+[0-9]*$/.test(target),letters=/^[a-z]+$/.test(target)
  const escaped=target.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const end=letters?'(?=[0-9]|[^a-z0-9]|$)':family?'(?=[^a-z0-9]|$)':'(?=[^a-z0-9./_-]|$)'
  return new RegExp('(?:^|[^a-z0-9])'+escaped+end).test(value)
 })
}
