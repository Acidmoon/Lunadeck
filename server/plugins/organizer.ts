import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import { fail, https, label, route, rowId } from '../core'

export const tasks = {
  inject:['db','routes'],
  apply(ctx:Context) {
    const {db}=ctx
    const list=()=>db.prepare('SELECT * FROM tasks ORDER BY done,id DESC').all()
    route(ctx,'GET','tasks','user',list)
    route(ctx,'POST','tasks','user',({input})=>{
      const item=z.discriminatedUnion('action',[
        z.object({action:z.literal('add'),title:label(160)}),
        z.object({action:z.literal('set'),id:rowId,done:z.boolean()}),
        z.object({action:z.literal('remove'),id:rowId}),
      ]).parse(input)
      if(item.action==='add'){
        if(list().length>=500) return fail(409,'请清理已完成的待办')
        db.prepare('INSERT INTO tasks(title,created) VALUES(?,?)').run(item.title,Date.now())
      } else if(item.action==='set') {
        db.prepare('UPDATE tasks SET done=? WHERE id=?').run(+item.done,item.id)
      } else db.prepare('DELETE FROM tasks WHERE id=?').run(item.id)
      return list()
    })
  }
}
export const links = {
  inject:['db','routes'],
  apply(ctx:Context) {
    const {db}=ctx
    const list=()=>db.prepare('SELECT * FROM links ORDER BY id').all()
    route(ctx,'GET','links','user',list)
    route(ctx,'POST','links','user',({input})=>{
      const item=z.discriminatedUnion('action',[
        z.object({action:z.literal('add'),name:label(40),url:https}),
        z.object({action:z.literal('remove'),id:rowId})
      ]).parse(input)
      if(item.action==='add'){
        if(list().length>=120) return fail(409,'最多保存 120 个入口')
        const address = new URL(item.url)
        if(address.hash.toLowerCase().startsWith('#lunadeck')) return fail(400,'不能保存配对信息')
        if(!db.prepare('INSERT OR IGNORE INTO links(name,url) VALUES (?,?)').run(item.name,address.href).changes)
          return fail(409,'这个网址已经在列表中')
      } else db.prepare('DELETE FROM links WHERE id=?').run(item.id)
      return list()
    })
  }
}
