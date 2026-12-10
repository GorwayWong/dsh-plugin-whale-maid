import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ActionPreview } from './pet/Pet'
import { frameDurationMs, type Pack } from '../core/model'
import { artworkUrl, interactionClip, playbackUrl } from './artwork'
const packs: Pack[] = JSON.parse(
  document.getElementById('catalog')!.textContent!,
)
function Gallery() {
  const [selected, select] = useState(0),
    [scale, zoom] = useState(3),
    [playback, replay] = useState(0)
  const pack = packs[selected]
  return (
    <main>
      <header>
        <h1>桌面伙伴动作图鉴</h1>
        <span>原画动作预览</span>
      </header>
      <section className="stage">
        <div className="sprite">
          <ActionPreview
            key={selected + '-' + playback}
            pack={pack}
            idle={packs.find((p) => p.id === 'idle')}
            scale={scale}
          />
        </div>
        <div className="detail">
          <h2>{pack.bubble}</h2>
          <code>{pack.id}</code>
          <p>
            {pack.frames} 帧 · {frameDurationMs(pack.fps)} 毫秒/帧 ·{' '}
            {pack.loops ? pack.loops + ' 次' : '循环'}
          </p>
          <div>
            {[2, 3, 4].map((n) => (
              <button
                aria-pressed={scale === n}
                key={n}
                onClick={() => zoom(n)}
              >
                {n}×
              </button>
            ))}
          </div>
        </div>
      </section>
      <nav aria-label="场景动作">
        {packs.map((p, i) => {
          const source = artworkUrl(p.id, p.url)
          const clip = interactionClip(source)
          return (
            <button
              key={p.id}
              aria-pressed={i === selected}
              onClick={() => {
                select(i)
                replay((v) => v + 1)
              }}
            >
              <span
                style={{
                  backgroundImage: 'url(' + playbackUrl(source) + ')',
                  backgroundPositionX: -(clip?.thumbnail ?? 0) * 64 + 'px',
                  imageRendering: source === p.url ? 'pixelated' : 'auto',
                  backgroundSize: (clip?.count ?? p.frames) * 64 + 'px 64px',
                }}
              />
              {p.bubble}
            </button>
          )
        })}
      </nav>
    </main>
  )
}
createRoot(document.getElementById('gallery')!).render(<Gallery />)
