import {local} from './local'
import {init} from '../src/library'
import {defaults} from '../src/model'
import fs from 'node:fs/promises'
const p=process.argv[2]||'outputs/南网业绩资料库';await fs.mkdir(p,{recursive:true});await init(local(p),defaults());console.log('生成成功：'+p)
