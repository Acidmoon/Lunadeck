import type { Context } from '@deepseek-ai/cordis'
import { randomInt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import QRCode from 'qrcode'
import { digest, passwordKey, random } from '../storage'
import { fail, label, limiter, route, rowId, type Session } from '../core'

const cookie = '__Host-lunadeck'
const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const maxWebAge = 12 * 3600
const cookieFor = (token:string, age:number) => `${cookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`
const expired = () => fail(410,'配对已失效，请在网页上重新生成二维码')
export const inject = ['db','routes','origin']
export function apply(ctx: Context) {
  const { db, origin } = ctx
  if (!db.prepare('SELECT id FROM account').get()) throw Error('Initialize the owner account before starting')
  const loginLimit = limiter(7, 600)
  const loginGlobal = limiter(80, 600)
  const claimLimit = limiter(18, 120)
  const issueLimit = limiter(12, 120)
  const redeemLimit = limiter(180,120)
  let pending = 0
  function issue(kind:'web'|'android', name:string) {
    const token = random()
    const now = Date.now()
    const expires = now + (kind === 'web' ? maxWebAge : 30*86400) * 1000
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now)
    db.prepare('INSERT INTO sessions(token,kind,name,created,used,expires) VALUES (?,?,?,?,?,?)')
      .run(digest(token),kind,name,now,now,expires)
    return {token,expires}
  }
  ctx.provide('identify', req => {
    const bearer = req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1]
    const token = bearer || req.headers.cookie?.split(/;\s*/).find(t=>t.startsWith(cookie+'='))?.slice(cookie.length+1)
    if (!token || !opaque.safeParse(token).success) return
    const session = db.prepare('SELECT id,kind,name,expires FROM sessions WHERE token=? AND expires>? AND kind=?')
      .get(digest(token),Date.now(),bearer?'android':'web') as Session | undefined
    if (session) db.prepare('UPDATE sessions SET used=? WHERE id=? AND used<?').run(Date.now(),session.id,Date.now()-60000)
    return session
  })
  route(ctx, 'POST','login','public', async ({ip,input,res,native})=>{
    if (native) return fail(403,'移动端请通过设备配对登录')
    loginLimit(ip)
    loginGlobal('global')
    if (pending>=2) return fail(429,'请稍后重试')
    const {password} = z.object({password:z.string().min(1).max(128)}).parse(input)
    const account = db.prepare('SELECT salt,hash FROM account').get() as {salt:string;hash:string}
    ++pending
    try {
      const key = await passwordKey(password, account.salt)
      if (!timingSafeEqual(key,Buffer.from(account.hash,'hex')) ||
          !db.prepare('SELECT id FROM account WHERE salt=?').get(account.salt)) return fail(401,'登录口令不正确')
      const {token} = issue('web','网页')
      res.setHeader('Set-Cookie',cookieFor(token,maxWebAge))
      return {ok:true}
    } finally { --pending }
  })
  route(ctx,'POST','logout','user',({session,res})=>{
    db.prepare('DELETE FROM sessions WHERE id=?').run(session.id)
    if (session.kind==='web') res.setHeader('Set-Cookie',cookieFor('',0))
    return {ok:true}
  })
  route(ctx,'GET','sessions','web',({session})=>{
    const rows = db.prepare('SELECT id,kind,name,created,used,expires FROM sessions WHERE expires>? ORDER BY used DESC').all(Date.now())
    return {rows,current:session.id}
  })
  route(ctx,'POST','revoke','web',({session,input})=>{
    const {id} = z.object({id:rowId}).parse(input)
    if (id === session.id) return fail(409,'请使用退出登录')
    db.prepare('DELETE FROM sessions WHERE id=?').run(id)
    return {ok:true}
  })

  const purge = () => {
    db.prepare('DELETE FROM pairing WHERE expires<=?').run(Date.now())
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
  }
  ctx.effect(()=> {
    purge()
    const timer = setInterval(purge, 30000)
    return ()=>clearInterval(timer)
  })
  route(ctx,'POST','pair/create','web', async ({session})=>{
    issueLimit(String(session.id))
    const invite = random()
    const expires = Date.now()+120000
    db.prepare('INSERT OR REPLACE INTO pairing(owner,invite,expires) VALUES (?,?,?)').run(session.id,digest(invite),expires)
    const link = 'lunadeck://pair?v=1&origin='+encodeURIComponent(origin)+'#'+invite
    const qr = await QRCode.toDataURL(link,{errorCorrectionLevel:'M',margin:3,width:360})
    return {qr,link,expires}
  })
  route(ctx,'GET','pair/status','web',({session})=>{
    const record = db.prepare('SELECT code,device,approved,expires FROM pairing WHERE owner=? AND expires>?').get(session.id,Date.now())
    return record ?? {ended:true}
  })
  route(ctx,'POST','pair/cancel','web',({session})=>{
    db.prepare('DELETE FROM pairing WHERE owner=?').run(session.id)
    return {ok:true}
  })
  route(ctx,'POST','pair/claim','public',({input,ip,native})=>{
    if (!native) return fail(403,'请使用移动端')
    claimLimit(ip)
    const {invite,device} = z.object({invite:opaque, device:label(50)}).parse(input)
    const claim = random()
    const code = String(randomInt(100000,1000000))
    const result = db.prepare('UPDATE pairing SET claim=?,code=?,device=? WHERE invite=? AND claim IS NULL AND expires>? RETURNING expires')
      .get(digest(claim),code,device,digest(invite),Date.now())
    if (!result) return expired()
    return {claim,code,expires:result.expires}
  })
  route(ctx,'POST','pair/approve','web',({session,input})=>{
    const {code} = z.object({code:z.string().regex(/^\d{6}$/)}).parse(input)
    const ok = db.prepare('UPDATE pairing SET approved=1 WHERE owner=? AND code=? AND expires>? AND approved=0')
      .run(session.id,code,Date.now())
    if (!ok.changes) return expired()
    return {ok:true}
  })
  route(ctx,'POST','pair/redeem','public',({input,ip,native})=>{
    if (!native) return fail(403,'请使用移动端')
    redeemLimit(ip)
    const {claim} = z.object({claim:opaque}).parse(input)
    const key = digest(claim)
    const row = db.prepare(`SELECT device,approved FROM pairing p JOIN sessions s ON p.owner=s.id
      WHERE claim=? AND p.expires>? AND s.expires>?`).get(key,Date.now(),Date.now())
    if (!row) return expired()
    if (!row.approved) return {waiting:true}
    const used = db.prepare('DELETE FROM pairing WHERE claim=? AND expires>? AND approved=1').run(key,Date.now())
    if (!used.changes) return expired()
    return issue('android',String(row.device))
  })
}
