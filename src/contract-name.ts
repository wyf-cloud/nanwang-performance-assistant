export type ContractNamePosition = 'prefix' | 'suffix'

export function normalizeContractName(value: unknown): string {
 return String(value ?? '').trim().normalize('NFKC').toLocaleLowerCase('en-US')
}

export function uniqueContractName(value: string, usedNames: Set<string>, position: ContractNamePosition) {
 const base = value.trim()
 const normalized = normalizeContractName(base)
 if (!normalized) return {name:base,changed:false}
 if (!usedNames.has(normalized)) {
  usedNames.add(normalized)
  return {name:base,changed:false}
 }
 for (let index=1;index<=999999;index++) {
  const number=String(index).padStart(2,'0')
  const candidate=position==='prefix'?`${number}_${base}`:`${base}_${number}`
  const key=normalizeContractName(candidate)
  if (!usedNames.has(key)) {
   usedNames.add(key)
   return {name:candidate,changed:true}
  }
 }
 throw Error(`合同名称“${base}”无法生成唯一编号`)
}
