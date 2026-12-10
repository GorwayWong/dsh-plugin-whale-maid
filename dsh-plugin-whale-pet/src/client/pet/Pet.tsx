import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { frameDurationMs, type Pack, type WorkNotice } from '../../core/model'
import { artworkUrl, interactionClip, playbackUrl } from '../artwork'

import type { Preferences } from '../../core/model'
export const petSizes = [
  { scale: 2, label: '小 · 2×' },
  { scale: 3, label: '标准 · 3×' },
  { scale: 4, label: '大 · 4×' },
] as const
export type PetMenuChoice = 'bubbles' | 'sound' | 'close' | `scale-${Preferences['scale']}`
const defaultPrefs: Preferences = { scale: 3, bubbles: true, sound: false }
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
export const prefs = (): Preferences => ({
  ...defaultPrefs,
  ...stored('preferences', {}),
})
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
  ...events
}: {
  pack: Pack
  scale: number
  hit?: boolean
  playback?: number
  onComplete?: () => void
  onFrameReady?: () => void
  warmPacks?: Pack[]
} & React.CanvasHTMLAttributes<HTMLCanvasElement>) {
  const ref = useRef<HTMLCanvasElement>(null)
  const target = useRef<HTMLCanvasElement>(null)
  const source = artworkUrl(pack.id, pack.url)
  const original = !!pack.original || source !== pack.url
  const size = 64 * scale
  const warm = useRef(new Map<string, HTMLImageElement>())
  useEffect(() => {
    const cache = warm.current
    const urls = new Set<string>()
    for (const p of warmPacks ?? []) {
      if (!['idle', 'interact_pet', 'interact_drag'].includes(p.id)) continue
      const url = playbackUrl(artworkUrl(p.id, p.url))
      urls.add(url)
      if (cache.has(url)) continue
      const img = new Image()
      img.src = url
      cache.set(url, img)
    }
    for (const url of cache.keys()) if (!urls.has(url)) cache.delete(url)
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
          [{ transform: 'translateY(-3px)' }, { transform: 'translateY(0)' }],
          { duration: 110, easing: 'ease-out' },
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
    const cached = warm.current.get(url)
    const img = cached ?? new Image()
    const clip = interactionClip(source)
    const hitPaths = new Map<number, string>()
    function draw() {
      clearTimeout(timer)
      if (dead || !ready || document.hidden || !ctx) return
      if (pack.loops && frame >= pack.loops * pack.frames) {
        onComplete?.()
        return
      }
      const w = canvas.width
      const h = canvas.height
      ctx.imageSmoothingEnabled = original
      ctx.clearRect(0, 0, w, h)
      const index = clip
        ? clip.frames[frame % clip.frames.length]
        : frame % pack.frames
      const zoom = clip?.scale ?? 1
      ctx.drawImage(
        img,
        index * w,
        0,
        w,
        h,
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
        timer = setTimeout(draw, frameDurationMs(pack.fps))
    }
    const loaded = () => {
      if (dead) return
      canvas.width = original ? img.naturalWidth / (clip?.count ?? pack.frames) : 64
      canvas.height = original ? img.naturalHeight : 64
      ready = true
      draw()
    }
    img.onerror = () => onComplete?.()
    img.onload = loaded
    if (cached && img.complete && img.naturalWidth) loaded()
    else if (!cached || img.complete) img.src = url
    document.addEventListener('visibilitychange', draw)
    return () => {
      dead = true
      clearTimeout(timer)
      img.onerror = img.onload = null
      document.removeEventListener('visibilitychange', draw)
    }
  }, [
    source,
    original,
    pack.id,
    pack.frames,
    pack.fps,
    pack.loops,
    hit,
    held,
    scale,
    playback,
    onComplete,
    onFrameReady,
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
  const top = Math.max(0, Math.min(point.y, innerHeight - 154))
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
        <button role="menuitemcheckbox" aria-checked={pref.bubbles} onClick={() => choose('bubbles')}><span aria-hidden="true">{pref.bubbles && '✓'}</span>工作提醒气泡</button>
        <button role="menuitemcheckbox" aria-checked={pref.sound} onClick={() => choose('sound')}><span aria-hidden="true">{pref.sound && '✓'}</span>互动音效</button>
        <hr/>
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
  notice,
  onDismiss,
  onWake,
  onClose,
  onMove,
}: {
  packs: Pack[]
  action: string
  notice?: WorkNotice | null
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
  const gesture = useRef<
    | {
        pointer: number
        x: number
        y: number
        px: number
        py: number
        drag: boolean
      }
    | undefined
  >(undefined)
  const lastPosition = useRef(pos)
  const dismissMenu = useCallback(() => setMenu(undefined), [])
  const endInteraction = useCallback(() => setInteraction(''), [])
  const cancelGesture = useCallback(() => {
    if (gesture.current?.drag) {
      onWake()
      if (!desktop) remember('position', lastPosition.current)
    }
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
    if (item === 'bubbles' || item === 'sound') {
      setPrefs({...current, [item]:!current[item]})
    } else {
      const size = petSizes.find(({scale}) => item === `scale-${scale}`)
      if (size && size.scale !== current.scale) setPrefs({ ...current, scale: size.scale })
    }
  }
  const pack = packs.find((p) => p.id === (interaction || action)) ?? packs[0]
  if (!pack) return null
  const clamp = (x: number, max: number) =>
    Math.max(0, Math.min(x, max - 64 * pref.scale))
  function pet() {
    onWake()
    setInteraction('interact_pet')
    if (pref.sound) beep()
    replay((v) => v + 1)
  }
  return (
    <div
      style={{
        position: 'fixed',
        left: desktop ? 0 : clamp(pos.x, innerWidth),
        top: desktop ? 20 : clamp(pos.y, innerHeight),
        zIndex: 2147482000,
        pointerEvents: 'none',
        userSelect: 'none',
        color: '#202b54',
        font: '13px system-ui',
      }}
    >
      {pref.bubbles && notice && (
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
        onComplete={interaction === 'interact_pet' ? endInteraction : undefined}
        tabIndex={0}
        role="button"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !gesture.current) pet()
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          if (desktop && window.whale?.menu) {
            void window.whale.menu(pref).then(item => { if (item) choose(item) }).catch(console.warn)
          } else setMenu({x:e.clientX, y:e.clientY})
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || gesture.current) return
          setMenu(undefined)
          gesture.current = {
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
          if (g.drag) cancelGesture()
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
      {menu && <PetMenu key={`${menu.x},${menu.y}`} point={menu} pref={pref} choose={choose} dismiss={dismissMenu} closeFailed={closeFailed} />}
    </div>
  )
}
