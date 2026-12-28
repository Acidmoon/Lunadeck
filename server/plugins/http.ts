import { createServer, type IncomingMessage } from 'node:http'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname, join } from 'node:path'
import { isIP } from 'node:net'
import type { Context } from '@deepseek-ai/cordis'
import { ZodError } from 'zod'
import { ApiError, fail, limiter, type Session } from '../core'

const mime: Record<string,string> = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2'
}
async function readJSON(req:IncomingMessage) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return fail(415,'需要 JSON')
  const chunks:Buffer[]=[]
  let length=0
  for await (const part of req) {
    if ((length+=part.length)>16384) return fail(413,'请求过大')
    chunks.push(part)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) as unknown }
  catch { return fail(400,'请求格式错误') }
}
export const inject=['origin','routes','identify']
export async function apply(ctx:Context) {
  const web=fileURLToPath(new URL('./web/',import.meta.url))
  const files=new Map<string,Buffer>()
  for (const name of readdirSync(web,{recursive:true,encoding:'utf8'}))
    if (mime[extname(name)]) files.set('/'+name,readFileSync(join(web,name)))
  const burst=limiter(260,60)
  const { routes, origin, identify } = ctx
  const host=new URL(origin).host
  const server = createServer({maxHeaderSize:16384,requestTimeout:15000,headersTimeout:10000}, async (req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try {
      if (req.headers.host!==host) return fail(421,'服务地址不匹配')
      const path = req.url||'/'
      if (!path.startsWith('/')||path.startsWith('//')||path.includes('\\')) return fail(400,'请求错误')
      const url = new URL(path,origin)
      if (req.method==='GET'||req.method==='HEAD'){
        const key = url.pathname==='/' ? '/index.html' : url.pathname
        const data=files.get(key)
        if (data) {
          res.setHeader('Content-Type',mime[extname(key)])
          res.end(req.method==='HEAD'?undefined:data)
          return
        }
      }
      const api = routes.get(req.method+' '+url.pathname)
      if (!api) return fail(404,'功能未启用或路径不存在')
      const forwarded = req.headers['x-real-ip']
      const ip = process.env.TRUST_PROXY==='1' && typeof forwarded==='string' && isIP(forwarded) ? forwarded : (req.socket.remoteAddress||'local')
      burst(ip)
      const client = req.headers['x-lunadeck']
      const native = client==='android'
      const source = req.headers.origin
      const collector = client==='collector'
      if ((api.access==='collector')!==collector) return fail(403,'无效的上报请求')
      if ((native||collector) && (source||req.headers.cookie)) return fail(403,'无效的客户端')
      if (source && source!==origin) return fail(403,'拒绝跨站访问')
      if (req.method==='POST' && !native && !collector && (source!==origin||client!=='web')) return fail(403,'请从面板访问')
      if (req.headers.authorization && !native) return fail(403,'无效的凭据类型')
      const session = identify(req)
      if (api.access!=='public'&&api.access!=='collector') {
        if (!session) return fail(401,'请登录')
        if (api.access==='web' && session.kind!=='web') return fail(403,'请在网页版管理')
      }
      const input = req.method==='POST'?await readJSON(req):null
      const result = await api.handle({req,res,session:session as Session,ip,url,native,input})
      res.end(JSON.stringify(result??{}))
    } catch (error) {
      const apiError = error instanceof ApiError?error:error instanceof ZodError?new ApiError(400,'参数不符合要求'):new ApiError(500,'处理请求时出错')
      if (apiError.status===500) console.error('request failed',error instanceof Error?error.name:'unknown')
      if (!res.headersSent) res.statusCode=apiError.status
      res.end(JSON.stringify({error:apiError.message}))
    }
  })
  server.keepAliveTimeout=5000
  const port=Number(process.env.PORT||8174)
  await new Promise<void>((resolve,reject)=>{
    server.once('error',reject)
    server.listen(port,'127.0.0.1',resolve)
  })
  ctx.effect(()=>()=>{server.close();server.closeAllConnections()})
  console.log('Lunadeck ready',__VERSION__)
}
