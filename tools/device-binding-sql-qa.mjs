import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
const root=process.cwd()
const name='nanwang-device-binding-qa-'+Date.now()
const out=path.resolve('artifacts/device-binding-qa')
const run=(args,input)=>{
 const result=spawnSync('docker',args,{encoding:'utf8',input,windowsHide:true,timeout:120000,maxBuffer:4*1024*1024})
 if(result.error||result.status!==0)throw Error(result.error?.message||result.stderr||result.stdout)
 return result.stdout.trim()
}
let created=false
try{
 run(['run','--detach','--name',name,'--env','POSTGRES_PASSWORD='+randomUUID(),'postgres:17-alpine']);created=true
 let ready=false
 for(let attempt=0;attempt<50;attempt++){
  const check=spawnSync('docker',['exec',name,'pg_isready','-U','postgres'],{encoding:'utf8',windowsHide:true})
  if(check.status===0){ready=true;break}
  await new Promise(resolve=>setTimeout(resolve,300))
 }
 assert.ok(ready,'isolated PostgreSQL must start')
 const bootstrap=`create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth,public to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;
`
 const migrations=(await readdir('supabase/migrations')).filter(file=>file.endsWith('.sql')).sort()
 const sources=await Promise.all(migrations.map(file=>readFile(path.join('supabase/migrations',file),'utf8')))
 run(['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1'],bootstrap+'\n'+sources.join('\n'))
 const checks=await readFile('tests/device-binding.sql','utf8')
 const output=run(['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1'],checks)
 assert.ok(output.includes('PASS - normalization, audit'),'all database assertions must complete')
 await mkdir(out,{recursive:true})
 const report={passed:true,database:'isolated PostgreSQL 17',migrations,output}
 await writeFile(path.join(out,'database-verification.json'),JSON.stringify(report,null,2)+'\n')
 console.log(output)
 console.log('数据库迁移与权限验证通过，报告 '+path.join(out,'database-verification.json'))
}finally{
 if(created&&/^nanwang-device-binding-qa-\d+$/.test(name))run(['rm','--force',name])
}
