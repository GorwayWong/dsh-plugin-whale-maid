import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Player } from './pet/Pet'
import type { Pack } from '../core/model'
const packs: Pack[] = JSON.parse(
  document.getElementById('catalog')!.textContent!,
)
const names = [
  '待机',
  '小憩',
  '思考',
  '查找文件',
  '搜索网页',
  '写代码',
  '写文档',
  '运行命令',
  'Git 操作',
  '完成',
  '出错',
  '摸头',
  '拎起',
]
function Gallery() {
  const [selected, select] = useState(0),
    [scale, zoom] = useState(3)
  const pack = packs[selected]
  return (
    <main>
      <header>
        <h1>鲸鱼娘动作图鉴</h1>
        <span>64 × 64 px · 24 色</span>
      </header>
      <section className="stage">
        <div className="sprite">
          <Player key={selected} pack={pack} scale={scale} />
        </div>
        <div className="detail">
          <h2>{names[selected]}</h2>
          <code>{pack.id}</code>
          <p>
            {pack.frames} 帧 · {pack.fps} FPS ·{' '}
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
        {packs.map((p, i) => (
          <button
            key={p.id}
            aria-pressed={i === selected}
            onClick={() => select(i)}
          >
            <span
              style={{
                backgroundImage: 'url(' + p.url + ')',
                backgroundSize: p.frames * 64 + 'px 64px',
              }}
            />
            {names[i]}
          </button>
        ))}
      </nav>
    </main>
  )
}
createRoot(document.getElementById('gallery')!).render(<Gallery />)
