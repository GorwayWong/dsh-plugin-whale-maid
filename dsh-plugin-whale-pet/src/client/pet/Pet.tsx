import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { frameDurationMs, isPreferences, quiet, visibleNotice, type Inbox, type Pack, type WorkNotice } from '../../core/model'
import { emptyInbox, Mailbox, Signal, Tail, type Navigate } from './Mailbox'
import { artworkUrl, interactionClip, playbackUrl } from '../artwork'

import type { Preferences } from '../../core/model'
const warmActions = new Set(['idle', 'interact_pet', 'interact_drag'])
function stripImage(url: string) {
  const img = new Image()
  // The hit mask reads canvas pixels, including on the desktop custom scheme.
  if (url.startsWith('whale-art:')) img.crossOrigin = 'anonymous'
  return img
}
export const petSizes = [
  { scale: 2, label: '小 · 2×' },
  { scale: 3, label: '标准 · 3×' },
  { scale: 4, label: '大 · 4×' },
] as const
export type PetMenuChoice = 'bubbles' | 'focus' | 'quiet' | 'dock' | 'inbox' | 'settings' | 'workshop' | 'sound' | 'close' | `scale-${Preferences['scale']}`
const defaultPrefs: Preferences = { scale: 3, bubbles: true, sound: false, focus:true }
export function stored<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem('whale-pet:' + key) ?? 'null') ?? fallback
    )
  } catch {
    return fallback
  }
}
export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem('whale-pet:' + key, JSON.stringify(value))
  } catch {
    /* Storage may be unavailable in an embedded page. */
  }
}
export const prefs = (): Preferences => {
  const value=stored('preferences',defaultPrefs)
  return isPreferences(value)?value:defaultPrefs
}
export function setPrefs(p: Preferences, remote = false) {
  if (remote && JSON.stringify(prefs()) === JSON.stringify(p)) return
  remember('preferences', p)
  window.dispatchEvent(new CustomEvent('whale-pet-preferences', { detail: { remote } }))
}
function hitRegion(mask: CanvasRenderingContext2D, canvas: HTMLCanvasElement, scale: number) {
  mask.clearRect(0, 0, 64, 64)
  mask.drawImage(canvas, 0, 0, 64, 64)
  const rgba = mask.getImageData(0, 0, 64, 64).data,
    paths: string[] = []
  const minAlpha = 24
  let bottom = 0
  for (let y = 0; y < 64; y++) {
    let x = 0
    while (x < 64) {
      if (rgba[(y * 64 + x) * 4 + 3] < minAlpha) {
        x++
        continue
      }
      bottom = (y + 1) * scale
      const start = x
      while (x < 64 && rgba[(y * 64 + x) * 4 + 3] >= minAlpha) x++
      paths.push(
        'M' +
          start * scale +
          ' ' +
          y * scale +
          'h' +
          (x - start) * scale +
          'v' +
          scale +
          'h-' +
          (x - start) * scale +
          'Z',
      )
    }
  }
  return { path: paths.length ? 'path("' + paths.join(' ') + '")' : 'inset(50%)', bottom }
}
export function Player({
  pack,
  scale,
  hit = false,
  playback = 0,
  onComplete,
  warmPacks,
  onFrameReady,
  onFailure,
  ...events
}: {
  pack: Pack
  scale: number
  hit?: boolean
  playback?: number
  onComplete?: () => void
  onFailure?: () => void
  onFrameReady?: () => void
  warmPacks?: Pack[]
} & React.CanvasHTMLAttributes<HTMLCanvasElement>) {
  const ref = useRef<HTMLCanvasElement>(null)
  const target = useRef<HTMLCanvasElement>(null)
  const source = artworkUrl(pack.id, pack.url)
  const original = !!pack.original || source !== pack.url
  const size = 64 * scale
  const warm = useRef(new Map<string, HTMLImageElement>())
  const localPreview = useRef<HTMLImageElement | null>(null)
  const keepWarm = !!warmPacks && warmActions.has(pack.id)
  useEffect(() => {
    const cache = warm.current
    if (!warmPacks) {
      cache.clear()
      return
    }
    const urls = new Set(warmPacks.filter(p => warmActions.has(p.id))
      .map(p => playbackUrl(artworkUrl(p.id, p.url))))
    const preload = () => {
      if (document.hidden) {
        cache.clear()
        return
      }
      for (const url of cache.keys()) if (!urls.has(url)) cache.delete(url)
      for (const url of urls) {
        if (cache.has(url)) continue
        const img = stripImage(url)
        img.src = url
        cache.set(url, img)
      }
    }
    preload()
    document.addEventListener('visibilitychange', preload)
    return () => document.removeEventListener('visibilitychange', preload)
  }, [warmPacks])
  const held = pack.id === 'interact_drag'
  const wrapper = useRef<HTMLDivElement>(null)
  const wasHeld = useRef(false)
  useLayoutEffect(() => {
    const released = wasHeld.current && !held
    wasHeld.current = held
    if (
      (!held && !released) ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      return
    const movement = held
      ? wrapper.current?.animate?.(
          [
            { transform: 'rotate(0deg)' },
            { transform: 'rotate(1.5deg)' },
            { transform: 'rotate(0deg)' },
          ],
          { duration: 960, iterations: Infinity, easing: 'ease-in-out' },
        )
      : wrapper.current?.animate?.(
          [
            { transform: 'translateY(0)' },
            { transform: 'translateY(4px)', offset: 0.28 },
            { transform: 'translateY(-2px)', offset: 0.62 },
            { transform: 'translateY(0)' },
          ],
          { duration: 210, easing: 'ease-out' },
        )
    return () => movement?.cancel()
  }, [held])
  useLayoutEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')
    if (!ctx) return
    const mask = target.current?.getContext('2d', { willReadFrequently: true })
    let timer: ReturnType<typeof setTimeout>,
      dead = false,
      frame = 0,
      ready = false
    const url = playbackUrl(source)
    const cache = warm.current
    // The upload preview changes its timing independently of the Blob URL.
    if (localPreview.current?.src !== url) localPreview.current = null
    const cached = cache.get(url) ?? localPreview.current
    const img = cached ?? stripImage(url)
    const clip = interactionClip(source)
    const hitPaths = new Map<number, string>()
    function draw() {
      clearTimeout(timer)
      if (dead || !ready || document.hidden || !ctx) return
      if (pack.loops && frame >= pack.loops * pack.frames) {
        dead = true
        onComplete?.()
        return
      }
      // Crop in source coordinates. Only the live pet needs a display-sized
      // backing buffer. Retain the full source resolution in workshop previews.
      const sw = original ? img.naturalWidth / (clip?.count ?? pack.frames) : 64
      const sh = original ? img.naturalHeight : 64
      const limit = hit && original ? Math.ceil(size * (window.devicePixelRatio || 1)) : Infinity
      const width = Math.min(sw, limit), height = Math.min(sh, limit)
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      const w = canvas.width
      const h = canvas.height
      ctx.imageSmoothingEnabled = original
      if (w < sw) ctx.imageSmoothingQuality = 'high'
      ctx.clearRect(0, 0, w, h)
      const index = clip
        ? clip.frames[frame % clip.frames.length]
        : frame % pack.frames
      const zoom = clip?.scale ?? 1
      ctx.drawImage(
        img,
        index * sw,
        0,
        sw,
        sh,
        (w - w * zoom) / 2,
        ((h - h * zoom) * 58) / 64,
        w * zoom,
        h * zoom,
      )
      if (mask && target.current) {
        let path = hitPaths.get(index)
        if (path === undefined) {
          const region = hitRegion(mask, canvas, scale)
          path = region.path
          // One baseline per animation, so breathing frames do not move the panel.
          if (hitPaths.size === 0 && region.bottom && window.whale?.foot) {
            const top = wrapper.current?.parentElement?.getBoundingClientRect().top ?? 0
            window.whale.foot(top + region.bottom)
          }
          hitPaths.set(index, path)
        }
        target.current.style.clipPath = path
      }
      if (frame === 0) onFrameReady?.()
      frame++
      if (
        !clip?.hold &&
        (!pack.loops || frame < pack.loops * pack.frames || onComplete)
      )
        timer = setTimeout(draw, pack.durationsMs?.[index] ?? frameDurationMs(pack.fps))
    }
    const fail = () => {
      if (dead) return
      dead = true
      clearTimeout(timeout)
      if (cache.get(url) === img) cache.delete(url)
      if (localPreview.current === img) localPreview.current = null
      onFailure?.()
    }
    let timeout: ReturnType<typeof setTimeout>
    let started = false
    const loaded = () => {
      if (dead || ready) return
      clearTimeout(timeout)
      ready = true
      draw()
    }
    img.onerror = fail
    img.onload = loaded
    function syncVisibility() {
      clearTimeout(timer)
      clearTimeout(timeout)
      if (document.hidden || dead) return
      if (keepWarm) cache.set(url, img)
      if (ready) return draw()
      timeout = setTimeout(fail, 2500)
      if (started) return
      started = true
      if (url.startsWith('blob:')) localPreview.current = img
      if (cached && img.complete && img.naturalWidth) loaded()
      else if (!cached || img.complete) img.src = url
    }
    syncVisibility()
    // Restore the current image before the speculative preloader runs.
    document.addEventListener('visibilitychange', syncVisibility, true)
    return () => {
      dead = true
      clearTimeout(timeout)
      clearTimeout(timer)
      img.onerror = img.onload = null
      document.removeEventListener('visibilitychange', syncVisibility, true)
    }
  }, [
    source,
    keepWarm,
    original,
    pack.id,
    pack.frames,
    pack.fps,
    pack.durationsMs,
    pack.loops,
    hit,
    held,
    size,
    scale,
    playback,
    onComplete,
    onFrameReady,
    onFailure,
  ])
  return (
    <div
      ref={wrapper}
      style={{
        transformOrigin: '50% 20%',
        position: 'relative',
        width: size,
        height: size,
        pointerEvents: 'none',
      }}
    >
      <canvas
        ref={ref}
        aria-hidden={hit || undefined}
        aria-label={hit ? undefined : pack.bubble}
        style={{
          width: size,
          height: size,
          transform: held ? 'rotate(var(--whale-tilt,0deg))' : undefined,
          transition: 'transform 120ms ease-out',
          imageRendering: original ? 'auto' : 'pixelated',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
      {hit && (
        <canvas
          {...events}
          ref={target}
          width={64}
          height={64}
          aria-label={pack.bubble}
          style={{
            position: 'absolute',
            inset: 0,
            width: size,
            height: size,
            opacity: 0,
            pointerEvents: 'auto',
            touchAction: 'none',
            cursor: held ? 'grabbing' : 'grab',
            clipPath: 'inset(50%)',
          }}
        />
      )}
    </div>
  )
}
export function ActionPreview({
  pack,
  idle,
  scale,
}: {
  pack: Pack
  idle?: Pack
  scale: number
}) {
  const [resting, setResting] = useState(false)
  const finish = useCallback(() => setResting(true), [])
  return (
    <Player
      pack={resting && idle ? idle : pack}
      scale={scale}
      onFailure={!resting ? finish : undefined}
      onComplete={pack.id === 'interact_pet' && !resting ? finish : undefined}
    />
  )
}

const messages: Record<WorkNotice['kind'], string> = {
  'searching-web': '正在搜索网页',
  'running-command': '正在执行命令',
  'writing-file': '正在写文件',
  approval: '有操作需要审批',
  question: '请到会话中选择或回复',
  completed: '工作已完成',
  blocked: '工作受阻',
  'tool-error': '工具执行出错',
  failed: '本轮执行遇到问题',
}

function WorkBubble({
  notice,
  onDismiss,
  below,
}: {
  notice: WorkNotice
  onDismiss: (id: string) => Promise<void>
  below: boolean
}) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      role="status"
      style={{
        position: 'absolute',
        ...(below ? { top: '94%' } : { bottom: '94%' }),
        left: '50%',
        transform: 'translateX(-50%)',
        whiteSpace: 'nowrap',
        background: '#eef3fa',
        border: '2px solid #2e3e75',
        padding: '3px 7px',
        borderRadius: 4,
      }}
    >
      {messages[notice.kind]}
      {(['completed', 'failed', 'blocked', 'tool-error'].includes(notice.kind)) && (
        <button
          type="button"
          aria-label={failed ? '重试关闭提醒' : '关闭提醒'}
          style={{
            pointerEvents: 'auto',
            marginLeft: 4,
            border: 0,
            background: 'transparent',
            color: 'inherit',
            cursor: 'pointer',
          }}
          onClick={() => {
            void onDismiss(notice.id).catch(() => setFailed(true))
          }}
        >
          {failed ? '重试' : '×'}
        </button>
      )}
    </span>
  )
}
function beep() {
  try {
    const ctx = new AudioContext(),
      o = ctx.createOscillator(),
      g = ctx.createGain()
    o.type = 'square'
    o.frequency.value = 720
    g.gain.setValueAtTime(0.018, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07)
    o.connect(g)
    g.connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.08)
    o.onended = () => {
      void ctx.close()
    }
  } catch {
    /* User audio preference is optional. */
  }
}

function moveMenuFocus(e: React.KeyboardEvent<HTMLDivElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const items = [...e.currentTarget.querySelectorAll('button')]
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  const step = e.key === 'ArrowDown' ? 1 : items.length - 1
  items[(index + step) % items.length].focus()
}

function PetMenu({ point, pref, choose, dismiss, closeFailed }: {
  point: { x: number; y: number }
  pref: Preferences
  choose: (item: PetMenuChoice) => void
  dismiss: () => void
  closeFailed: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const resize = useRef<HTMLButtonElement>(null)
  const sizes = useRef<HTMLDivElement>(null)
  const sizeMenuId = useId()
  const [sizeMenu, setSizeMenu] = useState<'hover' | 'active'>()
  useEffect(() => {
    const outside = (e: Event) => { if (!e.composedPath().includes(root.current!)) dismiss() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) dismiss() }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('blur', dismiss)
    window.addEventListener('keydown', key)
    resize.current?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('blur', dismiss)
      window.removeEventListener('keydown', key)
    }
  }, [dismiss])
  useLayoutEffect(() => {
    if (sizeMenu === 'active') sizes.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [sizeMenu])
  const width = 168, sizeWidth = 120
  const left = Math.max(0, Math.min(point.x, innerWidth - width - 6))
  const top = Math.max(0, Math.min(point.y, innerHeight - 348))
  const right = left + width
  const rightSpace = innerWidth - right
  const sizeLeft = rightSpace >= sizeWidth || rightSpace > left
    ? Math.max(0, Math.min(right - 4, innerWidth - sizeWidth))
    : Math.max(0, left - sizeWidth + 4)
  return (
    <div ref={root}>
      <style>{`
        .whale-context-menu { position:fixed; max-width:100vw; max-height:100vh; overflow-y:auto; box-sizing:border-box; padding:4px; border:1px solid #bdc7d1; border-radius:7px; background:#fafbfd; color:#263449; box-shadow:0 4px 14px #18243835; pointer-events:auto }
        .whale-context-menu button { display:grid; grid-template-columns:20px 1fr; gap:5px; align-items:center; width:100%; height:32px; padding:0 6px; border:0; border-radius:4px; background:transparent; color:inherit; font:14px system-ui; text-align:left; cursor:pointer }
        .whale-context-menu button:hover,.whale-context-menu button:focus-visible,.whale-context-menu button[aria-expanded=true] { background:#e5edf5 }
        .whale-context-menu button[aria-haspopup] { grid-template-columns:20px 1fr auto }
        .whale-context-menu hr { margin:3px 5px; border:0; border-top:1px solid #ccd4dd }
      `}</style>
      <div className="whale-context-menu" role="menu" aria-label="桌面伙伴" style={{ left, top, width }}
        onKeyDown={moveMenuFocus}
        onFocus={() => { if (document.activeElement !== resize.current) setSizeMenu(undefined) }}
        onMouseOver={e => {
          if (e.target instanceof Element && e.target.closest('button') !== resize.current)
            setSizeMenu(undefined)
        }}>
        <button ref={resize} role="menuitem" aria-haspopup="menu" aria-expanded={!!sizeMenu} aria-controls={sizeMenu ? sizeMenuId : undefined}
          onMouseEnter={() => setSizeMenu(v => v ?? 'hover')}
          onClick={() => setSizeMenu('active')}
          onKeyDown={e => {
            if (e.key !== 'ArrowRight') return
            e.preventDefault()
            setSizeMenu('active')
          }}>
          <span aria-hidden="true" />调整大小<span aria-hidden="true">›</span>
        </button>
      <button role="menuitem" onClick={()=>choose('inbox')}><span>✉</span>鲸鱼信箱</button>
      <button role="menuitem" onClick={()=>choose('quiet')}><span>☾</span>{quiet(pref)?'结束休息':'安静 30 分钟'}</button>
      <button role="menuitem" onClick={()=>choose('dock')}><span>↔</span>{pref.dock?'恢复显示':'贴边收起'}</button>
      <button role="menuitemcheckbox" aria-checked={!!pref.focus && pref.bubbles} onClick={()=>choose('focus')}><span>{pref.focus && pref.bubbles && '✓'}</span>专注模式</button>
      <button role="menuitemcheckbox" aria-checked={pref.bubbles} onClick={() => choose('bubbles')}><span aria-hidden="true">{pref.bubbles && '✓'}</span>工作提醒气泡</button>
        <button role="menuitemcheckbox" aria-checked={pref.sound} onClick={() => choose('sound')}><span aria-hidden="true">{pref.sound && '✓'}</span>互动音效</button>
        <hr/>
      <button role="menuitem" onClick={()=>choose('workshop')}><span>✧</span>动作工坊</button>
      <button role="menuitem" onClick={()=>choose('settings')}><span>⚙</span>桌宠设置</button>
      <button role="menuitem" onClick={() => choose('close')}><span aria-hidden="true">×</span>{closeFailed ? '重试关闭桌面伙伴' : '关闭桌面伙伴'}</button>
      </div>
      {sizeMenu && <div ref={sizes} id={sizeMenuId} className="whale-context-menu" role="menu" aria-label="调整大小"
        style={{ left: sizeLeft, top, width: sizeWidth }}
        onKeyDown={e => {
          if (e.key === 'Escape' || e.key === 'ArrowLeft') {
            e.preventDefault()
            resize.current?.focus({ preventScroll: true })
            setSizeMenu(undefined)
          } else moveMenuFocus(e)
        }}>
        {petSizes.map(({scale, label}) => (
          <button key={scale} role="menuitemradio" aria-checked={pref.scale === scale}
            onClick={() => choose(`scale-${scale}`)}>
            <span aria-hidden="true">{pref.scale === scale && '✓'}</span>{label}
          </button>
        ))}
      </div>}
    </div>
  )
}
export function Pet({
  packs,
  action,
  desktop = false,
  trial, reportTrial,
  notice:rawNotice,
  inbox=emptyInbox, navigate, onDock, onDrop,
  onDismiss,
  onWake,
  onClose,
  onMove,
}: {
  packs: Pack[]
  action: string
  trial?:string
  reportTrial?:(id:string, failed:boolean)=>void
  notice?: WorkNotice | null
  inbox?:Inbox
  navigate?:Navigate
  onDock?:(side:string,reset:boolean)=>void
  onDrop?:()=>Promise<string>
  onDismiss: (id: string) => Promise<void>
  onClose: () => Promise<void>
  onWake: () => void
  desktop?: boolean
  onMove?: (dx: number, dy: number) => void
}) {
  const [pref, setPref] = useState(prefs),
    [interaction, setInteraction] = useState(''),
    [playback, replay] = useState(0),
    [menu, setMenu] = useState<{x:number;y:number}>(),
    [closeFailed, setCloseFailed] = useState(false)
  const [pos, setPos] = useState(() =>
    stored('position', {
      x: window.innerWidth - 205,
      y: window.innerHeight - 220,
    }),
  )
  const [open,setOpen]=useState(false)
  const closeMail=useCallback(()=>setOpen(false),[])
  const [,redraw]=useState(0)
  useEffect(()=>{
    const resize=()=>redraw(n=>n+1)
    window.addEventListener('resize',resize)
    return ()=>window.removeEventListener('resize',resize)
  },[])
  const reset=useRef(stored('last-reset',''))
  useEffect(()=>{
    const restore=!!inbox.reset && reset.current!==inbox.reset
    if(restore){
      reset.current=inbox.reset!
      remember('last-reset',inbox.reset)
      const p={x:innerWidth-64*pref.scale-32,y:innerHeight-64*pref.scale-40}
      setPos(p)
      remember('position',p)
      if(pref.dock) setPrefs({...pref,dock:''})
    }
    onDock?.(restore?'':pref.dock||'',restore)
  },[inbox.reset,pref.dock,onDock])
  const side=pref.dock
  const resting=quiet(pref)
  useEffect(()=>{
    if (!pref.quietUntil) return
    const t=setTimeout(()=>redraw(n=>n+1),Math.max(0,pref.quietUntil-Date.now())+5)
    return ()=>clearTimeout(t)
  },[pref.quietUntil])
  const count=inbox.pending.length
  const signal=!!count && pref.bubbles && !resting
  const first=signal?inbox.pending[0]:undefined
  const [pose,setPose]=useState('')
  const finishPose=useCallback(()=>setPose(''),[])
  useEffect(()=>{
    if(!first || side || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {setPose('');return}
    setPose(first.kind==='approval'?'wait_approval':'wait_reply')
    replay(n=>n+1)
  },[first?.id,side])
  const notice=signal?undefined:visibleNotice(pref,rawNotice)
  const gesture = useRef<
    | {
        lastX: number
        pointer: number
        x: number
        y: number
        px: number
        py: number
        drag: boolean
      }
    | undefined
  >(undefined)
  const tilt = useRef<HTMLDivElement>(null)
  const lastPosition = useRef(pos)
  const dismissMenu = useCallback(() => setMenu(undefined), [])
  const endInteraction = useCallback(() => setInteraction(''), [])
  const cancelGesture = useCallback(() => {
    if (gesture.current?.drag) {
      onWake()
      if (!desktop) remember('position', lastPosition.current)
    }
    tilt.current?.style.removeProperty('--whale-tilt')
    gesture.current = undefined
    endInteraction()
  }, [desktop, endInteraction, onWake])
  useEffect(() => {
    const fn = () => setPref(prefs())
    window.addEventListener('whale-pet-preferences', fn)
    window.addEventListener('blur', cancelGesture)
    return () => {
      window.removeEventListener('whale-pet-preferences', fn)
      window.removeEventListener('blur', cancelGesture)
    }
  }, [cancelGesture])
  const choose = (item: PetMenuChoice) => {
    dismissMenu()
    if (item === 'close') {
      void onClose().catch(() => setCloseFailed(true))
      return
    }
    const current = prefs()
    if(item==='inbox') setOpen(true)
    else if(item==='settings'||item==='workshop') void navigate?.(item).catch(console.warn)
    else if(item==='quiet') setPrefs({...current,quietUntil:quiet(current)?0:Date.now()+1800000})
    else if(item==='focus') setPrefs({...current,focus:!current.focus||!current.bubbles,bubbles:true})
    else if(item==='dock') setPrefs({...current,dock:current.dock?'':(!desktop && pos.x+32*current.scale<innerWidth/2?'left':'right')})
    else if (item === 'bubbles' || item === 'sound') {
      setPrefs({...current, [item]:!current[item]})
    } else {
      const size = petSizes.find(({scale}) => item === `scale-${scale}`)
      if (size && size.scale !== current.scale) setPrefs({ ...current, scale: size.scale })
    }
  }
  const wanted = packs.find(p => p.id === (interaction || pose || action)) ?? packs.find(p=>p.id===action)
  const attempt = useMemo(() => Symbol('playback'),[wanted?.url,trial,playback])
  const [broken,setBroken] = useState<typeof attempt>()
  const pack = (broken !== attempt && wanted) || packs.find(p => p.id === 'idle') || packs[0]
  const playingTrial = !interaction && !pose && !side && !resting && wanted?.id === action && trial
  const ready = useCallback(() => {
    if (playingTrial && broken !== attempt) reportTrial?.(playingTrial,false)
  },[playingTrial,broken,attempt,reportTrial])
  const failed = useCallback(() => {
    if (playingTrial && broken !== attempt) reportTrial?.(playingTrial,true)
    if (interaction) endInteraction()
    else if (pose) finishPose()
    else setBroken(attempt)
  },[playingTrial,broken,attempt,reportTrial,interaction,pose,endInteraction,finishPose])
  if (!pack) return null
  const clamp = (x: number, max: number) =>
    Math.max(0, Math.min(x, max - 64 * pref.scale))
  const left=side?(side==='left'?0:innerWidth-42):desktop?0:clamp(pos.x,innerWidth)
  const top=desktop?20:clamp(pos.y,innerHeight)
  const approval=inbox.pending[0]?.kind==='approval'
  const snap=interaction==='interact_drag' && !desktop && (left<=16 || innerWidth-left-64*pref.scale<=16)
  const context=(e:React.MouseEvent)=>{
    e.preventDefault()
    if(desktop && window.whale?.menu) void window.whale.menu(pref).then(item=>{if(item)choose(item)}).catch(console.warn)
    else setMenu({x:e.clientX,y:e.clientY})
  }
  function pet() {
    onWake()
    setInteraction('interact_pet')
    if (pref.sound && !resting) beep()
    replay((v) => v + 1)
  }
  return (
    <div ref={tilt}
      style={{
        position: 'fixed',
        left,top,
        zIndex: 2147482000,
        pointerEvents: 'none',
        userSelect: 'none',
        color: '#202b54',
        font: '13px system-ui',
      }}
    >
      <style>{`
      .whale-signal,.whale-tail{pointer-events:auto;cursor:pointer;background:#e7f5ff;color:#213960;border:1px solid #92b6df;border-radius:14px;box-shadow:0 2px 8px #15255324;padding:2px;display:flex;align-items:center;justify-content:center;font:600 12px system-ui}
      .whale-signal{position:absolute;z-index:2;white-space:nowrap;height:24px;box-sizing:border-box;gap:3px;padding:0 6px;background:#f4f9ff;border:1px solid #7fa2cf}
      .whale-signal[data-point]::after{content:"";position:absolute;left:calc(50% - 4px);bottom:-5px;width:7px;height:7px;transform:rotate(45deg);border:solid #7fa2cf;border-width:0 1px 1px 0;background:#f4f9ff}
      .whale-signal[data-point="up"]::after{top:-5px;transform:rotate(225deg)}
      .whale-signal svg,.whale-tail svg{pointer-events:none}
      @media(prefers-reduced-motion:reduce){.whale-signal svg{animation:none!important}}
      `}</style>
      {snap && <div style={{position:'absolute',top:0,left:0,width:'100%',textAlign:'center',background:'#dbeeff',borderRadius:8}}>松手贴边收起</div>}
      {signal&&!snap&&<button className="whale-signal" aria-live="polite" aria-label={'鲸鱼信箱，'+count+' 件等你'}
        title={count+' 件等你 · 查看鲸鱼信箱'} onClick={()=>setOpen(true)}
        data-point={side?undefined:!desktop&&top<24?'up':'down'}
        style={{top:side?46:desktop?-20:top<24?Math.min(64*pref.scale-4,innerHeight-top-24):-24,
          left:side?(side==='left'?0:42):32*pref.scale,transform:side?(side==='left'?'none':'translateX(-100%)'):'translateX(-50%)'}}>
        <Signal approval={approval} size={16}/>
        {side?(count>9?'9+':count):count>1?count+' 件等你':approval?'待审批':'待回复'}
      </button>}
      {open && navigate && <Mailbox inbox={inbox} navigate={navigate} close={closeMail}
        position={{position:'fixed',zIndex:4,width:'min(288px, 100vw)',maxHeight:'min(360px, 95vh)',
          left:Math.max(0,Math.min(innerWidth-292,left)),top:Math.max(0,Math.min(innerHeight-365,top))}}/>}
      {side?<button className="whale-tail" aria-label="恢复显示" onClick={()=>choose('dock')} onContextMenu={context}><Tail/></button>:<>
      {notice && !snap && (
        <WorkBubble
          key={notice.id}
          notice={notice}
          onDismiss={onDismiss}
          below={!desktop && clamp(pos.y, innerHeight) < 24}
        />
      )}
      <Player
        pack={pack}
        scale={pref.scale}
        hit
        warmPacks={packs}
        playback={playback}
        onFrameReady={ready}
        onFailure={failed}
        onComplete={interaction === 'interact_pet' ? endInteraction : !interaction && pose ? finishPose : undefined}
        tabIndex={0}
        role="button"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !gesture.current) pet()
        }}
        onContextMenu={context}
        onPointerDown={(e) => {
          if (e.button !== 0 || gesture.current) return
          setMenu(undefined)
          gesture.current = {
            lastX: e.screenX,
            pointer: e.pointerId,
            x: e.screenX,
            y: e.screenY,
            px: clamp(pos.x, innerWidth),
            py: clamp(pos.y, innerHeight),
            drag: false,
          }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const g = gesture.current
          if (!g || g.pointer !== e.pointerId) return
          const dx = e.screenX - g.x,
            dy = e.screenY - g.y
          if (!g.drag && Math.hypot(dx, dy) < 4) return
          if (!g.drag) {
            onWake()
            g.drag = true
            setInteraction('interact_drag')
          }
          if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            const angle = Math.max(-5, Math.min(5, (e.screenX - g.lastX) * 0.35))
            tilt.current?.style.setProperty('--whale-tilt', angle + 'deg')
          }
          g.lastX = e.screenX
          if (desktop) {
            onMove?.(dx, dy)
            g.x = e.screenX
            g.y = e.screenY
          } else {
            const p = {
              x: clamp(g.px + dx, innerWidth),
              y: clamp(g.py + dy, innerHeight),
            }
            setPos(p)
            lastPosition.current = p
          }
        }}
        onPointerUp={(e) => {
          const g = gesture.current
          if (!g || g.pointer !== e.pointerId) return
          if (g.drag) {
            cancelGesture()
            if(desktop) void onDrop?.().then(edge=>{
              if(edge==='left'||edge==='right') setPrefs({...prefs(),dock:edge})
            }).catch(console.warn)
            else {
              const x=lastPosition.current.x
              if(x<=16 || innerWidth-x-64*pref.scale<=16)
                setPrefs({...prefs(),dock:x<=16?'left':'right'})
            }
          }
          else {
            gesture.current = undefined
            pet()
          }
        }}
        onPointerCancel={(e) => {
          if (gesture.current?.pointer === e.pointerId) cancelGesture()
        }}
        onLostPointerCapture={(e) => {
          if (gesture.current?.pointer === e.pointerId) cancelGesture()
        }}
      />
      </>}
      {menu && <PetMenu key={`${menu.x},${menu.y}`} point={menu} pref={pref} choose={choose} dismiss={dismissMenu} closeFailed={closeFailed} />}
    </div>
  )
}
