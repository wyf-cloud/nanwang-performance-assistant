import {defaults,categoryNames,fields,units,normalizeConfig} from '../src/model.ts'
const c=defaults()
console.log(JSON.stringify({batch:c.batch,supplier:c.supplier,start:c.start,owners:c.owners,types:c.types,categoryChoices:c.categoryChoices,categories:Object.keys(c.categories).map(k=>({k,detailUnits:c.categories[k]?.detailUnits,tags:c.categories[k]?.tags})) ,categoryNames:categoryNames(c),headers:fields(c).map(x=>x.map(f=>f.n))},null,2))
