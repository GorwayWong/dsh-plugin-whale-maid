import React, { useEffect, useRef, useState } from 'react'
import type { Pack } from '../../core/model'
export type Preferences = { scale: 2 | 3 | 4; bubbles: boolean; sound: boolean }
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
export function setPrefs(p: Preferences) {
  remember('preferences', p)
  window.dispatchEvent(new Event('whale-pet-preferences'))
}
export function Player({
  pack,
  scale,
  hit = false,
  ...events
}: {
  pack: Pack
  scale: number
  hit?: boolean
} & React.CanvasHTMLAttributes<HTMLCanvasElement>) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d', { willReadFrequently: hit })
    if (!ctx) return
    let timer: ReturnType<typeof setTimeout>,
      dead = false,
      frame = 0,
      ready = false
    const img = new Image()
    function draw() {
      clearTimeout(timer)
      if (
        dead ||
        !ready ||
        document.hidden ||
        !ctx ||
        (pack.loops && frame >= pack.loops * pack.frames)
      )
        return
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, 64, 64)
      ctx.drawImage(img, (frame % pack.frames) * 64, 0, 64, 64, 0, 0, 64, 64)
      if (hit) {
        const rgba = ctx.getImageData(0, 0, 64, 64).data,
          paths: string[] = []
        for (let y = 0; y < 64; y++) {
          let x = 0
          while (x < 64) {
            if (!rgba[(y * 64 + x) * 4 + 3]) {
              x++
              continue
            }
            const start = x
            while (x < 64 && rgba[(y * 64 + x) * 4 + 3]) x++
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
        canvas.style.clipPath = 'path("' + paths.join(' ') + '")'
      }
      frame++
      if (!pack.loops || frame < pack.loops * pack.frames)
        timer = setTimeout(draw, 1000 / pack.fps)
    }
    img.onload = () => {
      ready = true
      draw()
    }
    img.src = pack.url
    document.addEventListener('visibilitychange', draw)
    return () => {
      dead = true
      clearTimeout(timer)
      img.onload = null
      document.removeEventListener('visibilitychange', draw)
    }
  }, [pack.url, pack.frames, pack.fps, pack.loops, hit, scale])
  return (
    <canvas
      {...events}
      ref={ref}
      width={64}
      height={64}
      aria-label={pack.bubble}
      style={{
        width: 64 * scale,
        height: 64 * scale,
        imageRendering: 'pixelated',
        display: 'block',
        pointerEvents: hit ? 'auto' : 'none',
        touchAction: 'none',
        cursor: hit ? 'grab' : 'default',
      }}
    />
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
export function Pet({
  packs,
  action,
  desktop = false,
  onMove,
}: {
  packs: Pack[]
  action: string
  desktop?: boolean
  onMove?: (dx: number, dy: number) => void
}) {
  const [pref, setPref] = useState(prefs),
    [interaction, setInteraction] = useState(''),
    [menu, setMenu] = useState(false)
  const [pos, setPos] = useState(() =>
    stored('position', {
      x: window.innerWidth - 205,
      y: window.innerHeight - 220,
    }),
  )
  const dragStarted = useRef(0)
  function releaseDrag() {
    clearTimeout(timer.current)
    timer.current = setTimeout(
      () => setInteraction(''),
      Math.max(800, 1200 - (Date.now() - dragStarted.current)),
    )
  }
  const gesture = useRef<
      | { x: number; y: number; px: number; py: number; drag: boolean }
      | undefined
    >(undefined),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    const fn = () => setPref(prefs())
    window.addEventListener('whale-pet-preferences', fn)
    return () => {
      window.removeEventListener('whale-pet-preferences', fn)
      clearTimeout(timer.current)
    }
  }, [])
  const pack =
    packs.find(
      (p) =>
        p.id ===
        (['error', 'success'].includes(action)
          ? action
          : interaction || action),
    ) ?? packs[0]
  if (!pack) return null
  const clamp = (x: number, max: number) =>
    Math.max(0, Math.min(x, max - 64 * pref.scale))
  function pet() {
    setInteraction('interact_pet')
    if (pref.sound) beep()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setInteraction(''), 1200)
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
      {pref.bubbles && (
        <span
          style={{
            position: 'absolute',
            bottom: '94%',
            left: '48%',
            whiteSpace: 'nowrap',
            background: '#eef3fa',
            border: '2px solid #2e3e75',
            padding: '3px 7px',
            borderRadius: 4,
          }}
        >
          {pack.bubble}
        </span>
      )}
      <Player
        pack={pack}
        scale={pref.scale}
        hit
        tabIndex={0}
        role="button"
        onKeyDown={(e) => {
          if (e.key === 'Enter') pet()
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu(!menu)
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          setMenu(false)
          clearTimeout(timer.current)
          gesture.current = {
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
          if (!g) return
          const dx = e.screenX - g.x,
            dy = e.screenY - g.y
          if (!g.drag && Math.hypot(dx, dy) < 4) return
          if (!g.drag) dragStarted.current = Date.now()
          g.drag = true
          setInteraction('interact_drag')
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
            remember('position', p)
          }
        }}
        onPointerUp={() => {
          const g = gesture.current
          gesture.current = undefined
          if (!g) return
          if (g.drag) releaseDrag()
          else pet()
        }}
        onPointerCancel={() => {
          gesture.current = undefined
          setInteraction('')
        }}
      />
      {menu && (
        <div
          style={{
            position: 'absolute',
            bottom: '10%',
            left: 0,
            background: 'white',
            padding: 4,
            pointerEvents: 'auto',
          }}
        >
          <button
            onClick={() => {
              setPrefs({ ...pref, bubbles: !pref.bubbles })
              setMenu(false)
            }}
          >
            {pref.bubbles ? '关闭气泡' : '显示气泡'}
          </button>
          <button
            onClick={() => {
              setPrefs({ ...pref, sound: !pref.sound })
              setMenu(false)
            }}
          >
            {pref.sound ? '静音' : '开启音效'}
          </button>
        </div>
      )}
    </div>
  )
}
