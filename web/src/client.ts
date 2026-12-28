import { Capacitor, registerPlugin } from '@capacitor/core'
import { ref } from 'vue'

declare const __VERSION__: string
export const version = __VERSION__
export const mobile = Capacitor.getPlatform() === 'android'
export const plugins = { devices:'设备监控', links:'网站入口', traffic:'网站访问', tasks:'我的待办' }
export type PluginName = keyof typeof plugins
export type Session = { id:number; kind:'android'|'web'; name:string; expires:number }
export type Account = { session:Session; modules:Record<PluginName,boolean>; version:string }
export const account = ref<Account>()
export const native = ref<{paired:boolean; origin:string; version:string}>()
export const notice = ref('')
let toast: ReturnType<typeof setTimeout>
export function tell(value:unknown) {
  notice.value = value instanceof Error ? value.message : String(value)
  clearTimeout(toast)
  toast = setTimeout(() => { notice.value='' }, 4200)
}
type Deck = {
  state():Promise<{paired:boolean; origin:string; version:string}>
  ready(args:{version:string}):Promise<void>
  request(args:{path:string; body?:string; origin?:string}):Promise<{status:number;data:string}>
  scan():Promise<{link:string}>
  unpair():Promise<void>
  browse(args:{url?:string}):Promise<void>
  checkUpdate():Promise<{state:string}>
  restart():Promise<void>
}
export const deck=registerPlugin<Deck>('Deck')
export const updating=ref(false)
export const staged=ref(false)
export async function checkUpdate(quiet=false) {
  if (!mobile || updating.value) return
  updating.value = true
  try {
    const {state}=await deck.checkUpdate()
    const messages:Record<string,string>={
      staged:'新版本已验证，下次启动时生效', current:'当前已是最新版本',
      native:'本次更新需要安装新版 APK', disabled:'未配置热更新验签公钥', rollback:'已回退至上一个可用版本'
    }
    staged.value = state==='staged'
    if (!quiet || ['staged','native','rollback'].includes(state)) tell(messages[state])
  } catch (e) { if (!quiet) tell(e) }
  finally { updating.value=false }
}
export function clearAccount() {
  account.value=undefined
  native.value=undefined
  staged.value=false
}
export async function request<T=unknown>(path:string, data?:unknown, origin?:string):Promise<T> {
  let status:number, raw:string
  const body=data===undefined?undefined:JSON.stringify(data)
  try {
    if (mobile) {
      const response=await deck.request({path,body,origin})
      status=response.status
      raw=response.data
    } else {
      const response=await fetch('/api/'+path,{
        method:body?'POST':'GET',body,credentials:'same-origin',redirect:'error',cache:'no-store',
        headers:{'Content-Type':'application/json','X-Lunadeck':'web'},
        signal:AbortSignal.timeout(16000)
      })
      status=response.status
      raw=await response.text()
    }
  } catch { throw Error('连接失败，请检查网络后重试') }
  if (status===401 && path!=='login' && !path.startsWith('pair/')) clearAccount()
  let result
  try { result=JSON.parse(raw) }
  catch { throw Error('面板暂时不可用，请稍后重试') }
  if (status!==200) throw Error(result.error || '请求未完成，请稍后重试')
  return result
}
export async function identify() {
  if (mobile) {
    native.value=await deck.state()
    if (!native.value.paired) return
  }
  account.value=await request<Account>('me')
}
export function datetime(time:number) {
  return new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
}
