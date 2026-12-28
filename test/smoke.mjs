import { createHash,randomBytes } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'

test('web and paired client against a real server', {timeout:30000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),'lunadeck-'))
  const port=20000+Math.floor(Math.random()*20000)
  const origin='http://127.0.0.1:'+port
  const secret=randomBytes(32).toString('base64url')
  const node={id:'one',name:'test',system:'linux',keyHash:createHash('sha256').update(secret).digest('hex')}
  const env={...process.env,PORT:String(port),DATA_DIR:dir,PUBLIC_ORIGIN:origin,NODES:JSON.stringify([node]),CF_SITES:'[]',CF_ANALYTICS_TOKEN:''}
  execFileSync(process.execPath,['dist/admin.mjs','init',join(dir,'owner')],{env})
  const server=spawn(process.execPath,['dist/server.mjs'],{env,stdio:['ignore','pipe','inherit']})
  t.after(async()=>{
    if(server.exitCode===null){server.kill();await once(server,'exit')}
    rmSync(dir,{recursive:true,force:true})
  })
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('server stopped')})])
  const db=new DatabaseSync(join(dir,'lunadeck.sqlite'))
  t.after(()=>db.close())
  let cookie='',token=''
  const request=async (path,code=200,body,app=false,extra={})=>{
    const response=await fetch(origin+'/api/'+path,{
      headers:{'Content-Type':'application/json','X-Lunadeck':app?'android':'web',
        ...(app?token?{Authorization:'Bearer '+token}:{}:{origin,cookie}),...extra},
      method:body?'POST':'GET',body:JSON.stringify(body)
    })
    assert.equal(response.status,code,path)
    if(path==='login'&&code===200){
      const set=response.headers.get('set-cookie')
      assert.match(set,/Secure; HttpOnly; SameSite=Strict/)
      cookie=set.split(';')[0]
    }
    return response.json()
  }
  await request('me',401)
  await request('tasks',401)
  await request('traffic?days=7&site=0',401)
  const collector={'X-Lunadeck':'collector','X-Node-Key':secret}
  const data={memory:60,cpu:10,disk:25,uptime:120}
  await request('collect',401,data,true,{'X-Lunadeck':'collector'})
  await request('collect',400,{...data,cpu:120},true,collector)
  await request('collect',200,data,true,collector)
  await request('devices',403,undefined,true,collector)
  const password=readFileSync(join(dir,'owner'),'utf8').trim()
  await request('login',403,{password},false,{origin:'https://example.org'})
  await request('login',401,{password:'invalid'})
  await request('login',200,{password})
  assert.equal((await request('devices'))[1].cpu,10)
  await request('links',400,{action:'add',name:'unsafe',url:'javascript:void(0)'})
  const invite=async()=> (await request('pair/create',200,{})).link.split('#')[1]
  const old=await invite()
  db.exec('UPDATE pairing SET expires=0')
  await request('pair/claim',410,{invite:old,device:'test'},true)
  const claim={invite:await invite(),device:'test'}
  const {claim:key,code}=await request('pair/claim',200,claim,true)
  await request('pair/claim',410,claim,true)
  assert.equal((await request('pair/redeem',200,{claim:key},true)).waiting,true)
  await request('pair/approve',410,{code:'000000'})
  await request('pair/approve',200,{code})
  token=(await request('pair/redeem',200,{claim:key},true)).token
  await request('pair/redeem',410,{claim:key},true)
  const mobile=(await request('me',200,undefined,true)).session
  const at=Date.now(),date=n=>new Date(at-n*86400000).toISOString().slice(0,10)
  const days=[{day:date(8),requests:10,bytes:20},{day:date(1),requests:3,bytes:7}]
  const sample={at,since:date(29),sites:[{name:'Demo',days}]}
  writeFileSync(join(dir,'cloudflare.json'),JSON.stringify(sample))
  writeFileSync(join(dir,'traffic.json'),JSON.stringify(sample))
  const week=await request('traffic?days=7&site=0',200,undefined,true)
  assert.deepEqual(week.choices.map(c=>c.source),['Cloudflare','源站'])
  assert.deepEqual(week.days.map(d=>d.requests),[0,0,0,0,0,3,0])
  assert.equal((await request('traffic?days=30&site=0')).days.length,30)
  assert.deepEqual((await request('traffic?days=7&site=1')).days,[days[1]])
  await request('sessions',403,undefined,true)
  await request('tasks',200,{action:'add',title:'sync'},true)
  assert.equal((await request('tasks'))[0].title,'sync')
  for (const enabled of [false,true,true]) {
    await request('modules',200,{name:'tasks',enabled,reload:true})
    await request('tasks',enabled?200:404)
    await request('devices')
  }
  await request('revoke',200,{id:mobile.id})
  await request('me',401,undefined,true)
  await request('logout',200,{})
  await request('me',401)
})
