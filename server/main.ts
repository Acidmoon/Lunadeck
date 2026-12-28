import { Context, type Fiber, type Plugin } from '@deepseek-ai/cordis'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { database, directory } from './storage'
import { fail, route, type Modules } from './core'
import * as auth from './plugins/auth'
import * as http from './plugins/http'
import * as devices from './plugins/devices'
import * as traffic from './plugins/traffic'
import { links, tasks } from './plugins/organizer'

process.umask(0o077)
const origin=new URL(process.env.PUBLIC_ORIGIN||'http://localhost:8174')
if((origin.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(origin.hostname))||origin.username||origin.password
   ||origin.pathname!=='/'||origin.search||origin.hash) throw Error('Expected a bare HTTPS origin')
const activeState: Fiber['state']=2 // Cordis FiberState.ACTIVE is a compile-time enum.
const root=new Context()
const db=database()
const optional:Record<string,Plugin>={links,tasks,devices,traffic}
const fibers=new Map<string,Fiber>()
const modules:Modules=Object.create(null)
let changing=false
async function change(name:string,enabled:boolean,reload=false){
  if(!Object.hasOwn(optional,name))return fail(400,'未找到插件')
  if(changing)return fail(409,'请等待插件操作完成')
  changing=true
  try {
    const fiber=fibers.get(name)
    if(fiber&&(!enabled||reload)){
      await fiber.dispose()
      fibers.delete(name)
    }
    if(enabled&&!fibers.has(name)){
      const next=await root.plugin(optional[name])
      if(next.state!==activeState){
        await next.dispose()
        throw Error('Plugin unavailable')
      }
      fibers.set(name,next)
    }
    db.prepare('INSERT OR REPLACE INTO modules VALUES(?,?)').run(name,+enabled)
  }finally{modules[name]=fibers.has(name);changing=false}
}
await root.plugin({
  name:'services',
  apply(ctx){
    ctx.provide('origin',origin.origin)
    ctx.provide('db',db)
    ctx.provide('routes',new Map())
    ctx.provide('modules',modules)
    ctx.provide('changeModule',change)
  }
})
await root.plugin(auth)
for(const name of Object.keys(optional)){
  const saved=db.prepare('SELECT enabled FROM modules WHERE name=?').get(name)
  try{ await change(name,saved?.enabled!==0) }
  catch{ console.warn('Disabled unavailable plugin:',name) }
}
await root.plugin({
  name:'shell', inject:['modules','changeModule','routes','identify'],
  apply(ctx){
    route(ctx,'GET','me','user',({session})=>({session,modules:ctx.modules,version:__VERSION__}))
    route(ctx,'POST','modules','web',async({input})=>{
      const {name,enabled,reload}=z.object({name:z.string(),enabled:z.boolean(),reload:z.boolean().default(false)}).parse(input)
      await ctx.changeModule(name,enabled,reload)
      return {modules:ctx.modules}
    })
    route(ctx,'GET','update','user',async()=>{
      try {
        const manifest=JSON.parse(await readFile(join(directory,'update.json'),'utf8'))
        return z.object({version:z.string(),runtime:z.number(),sha256:z.string(),signature:z.string(),size:z.number()}).parse(manifest)
      }catch{return {version:null}}
    })
  }
})
const transport=await root.plugin(http)
if (transport.state!==activeState) throw Error('Transport failed to initialize')
async function stop(){await root.fiber.dispose();db.close()}
process.once('SIGTERM',stop)
process.once('SIGINT',stop)
