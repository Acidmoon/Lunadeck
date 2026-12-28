import type { Context } from '@deepseek-ai/cordis'
import type { DatabaseSync } from 'node:sqlite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'

declare global { const __VERSION__: string }
export type Session = { id: number; kind: 'web'|'android'; name: string; expires: number }
export type Request = {
  req: IncomingMessage; res: ServerResponse; input: unknown; session: Session;
  ip: string; url: URL; native: boolean
}
export type Handler = (request: Request) => unknown
export type Access = 'web'|'user'|'public'|'collector'
export type Route = { access: Access; handle: Handler }
export type Modules = Record<string, boolean>
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export const fail = (status:number, message:string):never => { throw new ApiError(status, message) }
export const label = (size: number) => z.string().trim().min(1).max(size).refine(s => !/[\u0000-\u001f\u007f]/.test(s))
export const rowId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const https = z.url({protocol:/^https$/}).max(2048).refine(raw => {
  const u = new URL(raw)
  return !u.username && !u.password
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    db: DatabaseSync
    origin: string
    routes: Map<string, Route>
    identify: (req: IncomingMessage) => Session | undefined
    modules: Modules
    changeModule: (name:string, enabled:boolean, reload:boolean) => Promise<void>
  }
}
export function route(ctx: Context, method: 'GET'|'POST', path: string, access: Access, handle: Handler) {
  const key = method + ' /api/' + path
  const routes = ctx.routes
  if (routes.has(key)) throw Error('Duplicate route: ' + key)
  ctx.effect(() => {
    routes.set(key, {access,handle})
    return () => { routes.delete(key) }
  })
}

export function limiter(capacity:number, seconds:number) {
  const attempts = new Map<string,{count:number,until:number}>()
  return (key:string) => {
    const now = Date.now()
    let entry = attempts.get(key)
    if (!entry || entry.until < now) {
      if (attempts.size >= 5000) {
        for (const [id, a] of attempts) if (a.until < now) attempts.delete(id)
        if (attempts.size >= 5000) fail(429, '请稍后重试')
      }
      entry = {count:0, until:now+seconds*1000}
      attempts.set(key,entry)
    }
    if (++entry.count > capacity) fail(429, '请求过于频繁，请稍后重试')
  }
}
