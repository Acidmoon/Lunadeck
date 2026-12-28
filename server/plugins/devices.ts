import { cpus, freemem, totalmem, uptime } from 'node:os'
import { statfsSync } from 'node:fs'
import { z } from 'zod'
import { timingSafeEqual } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { label, fail, limiter, route } from '../core'
import { digest } from '../storage'

const unit=z.number().min(0).max(100)
const stats=z.object({cpu:unit.nullable(),memory:unit,disk:unit.nullable(),uptime:z.number().nonnegative()})
const nodes=z.array(z.object({
  id:label(40), name:label(40), system:label(24), kind:z.enum(['server','cloud','laptop','desktop']).default('server'), keyHash:z.string().regex(/^[a-f0-9]{64}$/)
})).max(40)
type Reading = z.infer<typeof stats> & {at:number; system:string}
function times(){
  const all = cpus().map(c=>c.times)
  return {
    total:all.reduce((s,c)=>s+c.user+c.nice+c.sys+c.irq+c.idle,0),
    idle:all.reduce((s,c)=>s+c.idle,0)
  }
}
function disk(){
  try {
    const disk=statfsSync(process.env.DISK_MOUNT || '/')
    return disk.blocks>0 ? Math.round((1-disk.bavail/disk.blocks)*100) : null
  } catch { return null }
}
export const inject=['routes','db']
export function apply(ctx:Context) {
  const devices=nodes.parse(JSON.parse(process.env.NODES||'[]'))
  const {db}=ctx
  db.exec('CREATE TABLE IF NOT EXISTS readings (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
  const report=limiter(60,60)
  let previous=times()
  let cpu:number|null=null
  ctx.effect(()=>{
    const timer=setInterval(()=>{
      const now=times()
      if(now.total>previous.total) cpu=Math.min(100,Math.max(0,Math.round(100*(1-(now.idle-previous.idle)/(now.total-previous.total)))))
      previous=now
    },3000)
    return ()=>clearInterval(timer)
  })
  route(ctx,'POST','collect','collector',({input,req,ip})=>{
    report(ip)
    const key=digest(String(req.headers['x-node-key']||''))
    const device=devices.find(d=>timingSafeEqual(Buffer.from(d.keyHash),Buffer.from(key)))
    if(!device)return fail(401,'无效的采集凭据')
    const reading={...stats.parse(input),system:device.system,at:Date.now()}
    db.prepare('INSERT OR REPLACE INTO readings VALUES (?,?)').run(device.id,JSON.stringify(reading))
    return {ok:true}
  })
  route(ctx,'GET','devices','user',()=>{
    const host={kind:'server',name:process.env.NODE_LABEL||'面板主机',system:process.platform,cpu,memory:Math.round((1-freemem()/totalmem())*100),disk:disk(),uptime:Math.floor(uptime()),at:Date.now(),status:'online'}
    const groups=new Map<string,{kind:string;readings:Reading[]}>()
    for (const d of devices){
      if(!groups.has(d.name))groups.set(d.name,{kind:d.kind,readings:[]})
      const row=db.prepare('SELECT payload FROM readings WHERE id=?').get(d.id)
      if(row)groups.get(d.name)!.readings.push({...JSON.parse(String(row.payload)),system:d.system})
    }
    const remote=Array.from(groups,([name,{kind,readings}])=>{
      const ordered=readings.sort((a,b)=>b.at-a.at)
      const fresh=ordered.filter(r=>Date.now()-r.at<=90000)
      if(fresh.length===1) return {...fresh[0],name,kind,status:'online'}
      return {name,kind,system:ordered[0]?.system||'',at:ordered[0]?.at||null,status:fresh.length?'switching':'stale'}
    })
    return [host,...remote]
  })
}
