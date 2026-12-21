import React, { useEffect, useState } from 'react'
import { Pet, prefs, setPrefs } from './pet/Pet'
import { Settings, type Call } from './Settings'
import type { Pack, WorkNotice } from '../core/model'
import { emptyInbox, type Navigate } from './pet/Mailbox'
const call: Call = async (path, data, signal) => {
  const carrier = (
    globalThis as { __DSH_TRANSPORT__?: { fetch?: typeof fetch } }
  ).__DSH_TRANSPORT__
  const response = await (carrier?.fetch?.bind(carrier) ?? fetch)(
    new URL('api/whale-pet/' + path, document.baseURI),
    {
      method: data ? 'POST' : 'GET',
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      signal,
    },
  )
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}))
    throw Error(detail.error || 'Host ' + response.status)
  }
  return response.json()
}
const reportTrial = (id:string, failed:boolean) => {
  void call('action',{op:'trial-result',id,result:failed?'failed':'web'}).catch(console.warn)
}
const wake = () => { void call('action', { op: 'wake' }).catch(console.warn) }
function isDesktopClient() {
  return '__DSH_HOST_PATHS__' in window || /Electron\//.test(navigator.userAgent)
}
type Workspace={openSession:(id:string)=>unknown}
export async function navigateMail(workspace: Workspace|undefined, request:{id:string}|{token:string}, open:(panel:string)=>void) {
  const result=await call('action',{op:'resolve-mail',...request})
  if(result.ignored)return
  if(result.expired)throw Error('这件事已处理，请刷新信箱。')
  if(result.panel){ open(result.panel); return }
  if(!result.session || !workspace?.openSession) throw Error('当前会话不可用，请在 DSH 会话列表查看。')
  await workspace.openSession(result.session)
  window.focus()
}
type Bridge={
  update:(v:typeof emptyInbox)=>void
  navigate:Navigate
  claim:(token:string)=>Promise<void>
}
function Overlay({bridge}:{bridge:Bridge}) {
  const [inbox,setInbox]=useState(emptyInbox)
  const [error,setError]=useState('')
  const [packs, setPacks] = useState<Pack[]>([]),
    [closed, setClosed] = useState(false),
    [external, setExternal] = useState(false),
    [windowsMode, setWindowsMode] = useState<'window' | 'fullscreen' | null>(null),
    [focused, setFocused] = useState(() => document.hasFocus()),
    [hostFullscreen, setHostFullscreen] = useState(
      () => document.documentElement.dataset.fullscreen === 'true',
    ),
    [trial,setTrial] = useState<string>(),
    [action, setAction] = useState('idle'),
    [notice, setNotice] = useState<WorkNotice | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    const claims=new Map<string,ReturnType<typeof setTimeout>>()
    let timer: ReturnType<typeof setTimeout>,
      after = -1,
      offline = false,
      last = ''
    const desktop = isDesktopClient()
    const sync = (ev: Event) => {
      if (!(ev as CustomEvent).detail?.remote)
        void call(
          'action',
          { op: 'preferences', value: prefs() },
          ctrl.signal,
        ).catch(console.warn)
    }
    const fullscreen = new MutationObserver(() =>
      setHostFullscreen(document.documentElement.dataset.fullscreen === 'true'),
    )
    const focus = () => setFocused(document.hasFocus())
    window.addEventListener('whale-pet-preferences', sync)
    if (desktop) {
      window.addEventListener('focus', focus)
      window.addEventListener('blur', focus)
      fullscreen.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-fullscreen'],
      })
    }
    async function poll() {
      try {
        const update = await call(
          'state?after=' + after,
          undefined,
          ctrl.signal,
        )
        if (ctrl.signal.aborted) return
        if (last !== update.catalog || after === -1) {
          const catalog = await call('catalog', undefined, ctrl.signal)
          if (ctrl.signal.aborted) return
          setPacks(catalog)
          last = update.catalog
        }
        setClosed(!!update.petClosed)
        if (desktop) {
          setExternal(!!update.desktopReady)
          setWindowsMode(update.windowsNative ? (update.windowsFullscreen ? 'fullscreen' : 'window') : null)
        }
        if (update.preferences) setPrefs(update.preferences, true)
        else if (after===-1) await call('action',{op:'preferences',value:prefs()},ctrl.signal)
        if (ctrl.signal.aborted) return
        setTrial(update.trial)
        setAction(update.action)
        // Long-poll timeouts return the same revision with fresh object identities.
        if (offline || after !== update.revision) {
          setNotice(update.notice ?? null)
          setInbox(update.inbox ?? emptyInbox)
          bridge.update(update.inbox ?? emptyInbox)
        }
        offline = false
        after = update.revision
        if(update.uiRequest && !claims.has(update.uiRequest)){
          const token=update.uiRequest
          // Give the desktop shell the first chance to consume its native request.
          // A browser-only profile can also be paired with a companion.
          claims.set(token,setTimeout(()=>{
            claims.delete(token)
            if(!ctrl.signal.aborted) void bridge.claim(token).catch(e=>setError(e.message))
          },desktop?0:document.hasFocus()?180:500))
        }
        if (!ctrl.signal.aborted) void poll()
      } catch {
        if (!ctrl.signal.aborted) {
          if (!offline) {
            offline = true
            setInbox(old=>({...old,offline:true}))
            bridge.update({...emptyInbox,offline:true})
          }
          timer = setTimeout(poll, 1600)
        }
      }
    }
    void poll()
    return () => {
      fullscreen.disconnect()
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', focus)
      window.removeEventListener('whale-pet-preferences', sync)
      ctrl.abort()
      claims.forEach(id=>clearTimeout(id))
      clearTimeout(timer)
    }
  }, [])
  const banner = error ? React.createElement('button',{style:{position:'fixed',bottom:25,right:15,zIndex:2147482001,pointerEvents:'auto'},onClick:()=>setError('')},error+' ×') : null
  if (closed) return banner
  if (external && !(hostFullscreen && (windowsMode === null || (windowsMode === 'fullscreen' && focused)))) return banner
  return React.createElement(React.Fragment, null, banner, React.createElement(Pet, {
    packs,
    action, trial, reportTrial,
    inbox, navigate:bridge.navigate,
    notice,
    onWake: wake,
    onClose: () => call('action', {op:'close-pet'}),
    onDismiss: (id: string) => call('action', { op: 'dismiss-notice', id }),
  }))
}
interface Slots {
  inject(name: string, fn: () => unknown): void
  register(
    spec: Record<string, unknown>,
    component: React.ComponentType,
  ): unknown
}
export const inject = ['slots','uiWorkspace']
export function apply(ctx: { slots: Slots; uiWorkspace?:Workspace }) {
  let current=emptyInbox
  const listeners=new Set<()=>void>()
  let show:((panel:string)=>void)|undefined
  const panel=(value:string)=>{window.focus(); show?.(value)}
  const bridge:Bridge={
    update(v){current=v;listeners.forEach(fn=>fn())},
    navigate:async id=>{
      if(['settings','workshop','inbox'].includes(id)) return panel(id)
      await navigateMail(ctx.uiWorkspace,{id},panel)
    },
    claim:token=>navigateMail(ctx.uiWorkspace,{token},panel)
  }
  function Section({close,initial}:{close?:()=>void;initial?:string}) {
    const inbox=React.useSyncExternalStore(fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},()=>current)
    return React.createElement(Settings,{call,initial,inbox,
      navigate:async id=>{await bridge.navigate(id);close?.()},
      macDesktop:isDesktopClient() && /Mac/i.test(navigator.platform)})
  }
  function Surface(){
    const [page,setPage]=useState('')
    const ref=React.useRef<HTMLDialogElement>(null)
    useEffect(()=>{show=setPage;return ()=>{show=undefined}},[])
    useEffect(()=>{if(page)ref.current?.showModal()},[page])
    const close=()=>setPage('')
    return React.createElement(React.Fragment,null,React.createElement(Overlay,{bridge}),
      page&&React.createElement('dialog',{ref,onClose:close,'aria-label':'桌宠设置',className:'whale-sheet',
        style:{width:'min(640px,90vw)',maxHeight:'85vh',overflow:'auto',padding:0,border:'none',borderRadius:16,background:'Canvas',color:'CanvasText'}},
        React.createElement('button',{onClick:close,style:{float:'right'},'aria-label':'关闭设置'},'×'),
        React.createElement(Section,{close,initial:page,key:page})))
  }
  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register({ name: 'shell.overlay', id: 'whale-pet' }, Surface),
  )
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'whale-pet',
        order: 65,
        label: () => '鲸鱼娘桌面伙伴',
      },
      Section,
    ),
  )
}
