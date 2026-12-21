import React, { useEffect, useMemo, useRef, useState } from 'react'
import { codexRowLength, inspectFiles, playbackTiming, prepare, validFps } from './animation-import'
import { Player } from './pet/Pet'

type Sheet = Awaited<ReturnType<typeof prepare>> & { url: string; signal: AbortSignal }
type Source = Awaited<ReturnType<typeof inspectFiles>>

export function AnimationUpload({
  busy,
  submit,
}: {
  busy: boolean
  submit: (data: { blob: Blob; signal: AbortSignal; fps: number; durationsMs: number[] }) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [files, choose] = useState<File[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<Source>()
  const [fps, setFps] = useState(8)
  const [maxSide, setMaxSide] = useState(1024)
  const [original, setOriginal] = useState(true)
  const [sheet, setSheet] = useState<Sheet>()
  const [error, setError] = useState('')
  const timed = !!source?.frames.length
  const invalidRate = !!source && !(timed && original) && !validFps(fps)
  // Only video sampling changes the pixels when the playback rate changes.
  const sampleFps = source?.duration ? fps : undefined
  const preview = useMemo(() => {
    if (!source || !sheet || invalidRate) return
    return { ...sheet, ...playbackTiming(source, sheet.count, fps, original) }
  }, [source, sheet, invalidRate, fps, original])
  function reset() {
    setError('')
    setSheet(undefined)
  }
  useEffect(() => {
    if (!files.length) return
    const ctrl = new AbortController()
    inspectFiles(files, ctrl.signal)
      .then((value) => {
        if (ctrl.signal.aborted) return
        setFps(value.duration ? Math.min(12, Math.floor(48 / value.duration)) : 8)
        setOriginal(true)
        setMaxSide(1024)
        setSource(value)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof RangeError ? '图片数据不完整，请重新导出。' : e.message)
      })
    return () => ctrl.abort()
  }, [files])
  useEffect(() => {
    if (!source || !expanded) return
    const ctrl = new AbortController()
    let url: string | undefined
    setError('')
    const timer = setTimeout(() => {
      prepare(source, ctrl.signal, maxSide, sampleFps)
        .then((value) => {
          if (ctrl.signal.aborted) return
          url = URL.createObjectURL(value.blob)
          setSheet({ ...value, url, signal: ctrl.signal })
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) setError(e.message)
        })
    }, 180)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [source, sampleFps, maxSide, expanded])
  const grid = source?.grid
  const automatic = source && codexRowLength(source)
  return (
    <details className="wp-upload" onToggle={e => {
      setExpanded(e.currentTarget.open)
      if (!e.currentTarget.open) setSheet(undefined)
    }}>
      <summary>上传自己的动画</summary>
      <div className="wp-stack">
        <small>
          选择 GIF、动态 WebP、APNG、PNG / WebP 图集，或多选同尺寸序列帧。也可以导入 12 秒以内的
          MP4、WebM、MOV 视频。
        </small>
        <small>
          共 2–48 帧，文件合计不超过 24 MiB。建议使用透明背景，每帧 192–512 像素。视频支持取决于当前浏览器。
        </small>
        <input
          type="file"
          hidden
          ref={picker}
          aria-label="选择动画文件"
          disabled={busy}
          multiple
          accept=".gif,.png,.apng,.webp,.mp4,.mov,.webm"
          onChange={(e) => {
            const selected = Array.from(e.currentTarget.files ?? [])
            if (!selected.length) return
            reset()
            setSource(undefined)
            choose(selected)
            e.currentTarget.value = ''
          }}
        />
        <div className="wp-actions">
          <button disabled={busy} onClick={() => picker.current?.click()}>
            {files.length ? '重新选择' : '选择动画文件'}
          </button>
          {!!files.length && (
            <button type="button" disabled={busy} onClick={() => {
              reset()
              setSource(undefined)
              choose([])
            }}>清除文件</button>
          )}
          {!!files.length && (
            <small>
              {source && source.format + ' · '}
              {source?.files[0].name ?? files[0].name}
              {source &&
                files.length > 1 &&
                ' … ' + source.files[files.length - 1].name + '（按文件名数字顺序）'}
            </small>
          )}
        </div>
        {source && grid && (
          <>
            <small>
              整张 {source.width} × {source.height} 像素。指定行从 1 起算，填 0 播放整张（最多 48 帧）。
              {automatic && ' 已识别 Codex 图集，自动跳过行尾预留格。'}
            </small>
            <div className="wp-actions">
              {(['columns', 'rows', 'row'] as const).map((key, i) => (
                <label key={key}>
                  {['列数', '行数', '指定行'][i]}{' '}
                  <input
                    type="number"
                    min={key === 'row' ? 0 : 1}
                    max={key === 'row' ? grid.rows : key === 'rows' ? source.height : source.width}
                    disabled={busy}
                    value={grid[key]}
                    onChange={(e) => {
                      const next = Number(e.target.value)
                      if (next === grid[key]) return
                      reset()
                      setSource({ ...source, grid: { ...grid, [key]: next, frameCount: undefined } })
                    }}
                  />
                </label>
              ))}
              {automatic && <label>
                有效帧数{' '}
                <select disabled={busy} value={grid.frameCount ?? ''} onChange={e => {
                  reset()
                  setSource({ ...source, grid: { ...grid, frameCount: Number(e.target.value) || undefined } })
                }}>
                  <option value="">自动（{automatic} 帧）</option>
                  {[2,3,4,5,6,7,8].map(n => <option key={n} value={n}>{n} 帧</option>)}
                </select>
              </label>}
            </div>
          </>
        )}
        {source && (
          <div className="wp-actions">
            <label>
              单帧上限{' '}
              <select
                value={maxSide}
                disabled={busy}
                onChange={(e) => {
                  reset()
                  setMaxSide(Number(e.target.value))
                }}
              >
                <option value={1024}>自动（最高 1024 像素）</option>
                {[512, 256, 192, 128, 64].map((n) => (
                  <option key={n} value={n}>
                    {n} 像素
                  </option>
                ))}
              </select>
            </label>
            {timed && (
              <label>
                <input
                  type="checkbox"
                  checked={original}
                  disabled={busy}
                  onChange={(e) => setOriginal(e.target.checked)}
                />
                沿用原帧时长
              </label>
            )}
            {(!timed || !original) && (
              <label>
                {source.duration ? '视频采样' : '播放速度'}{' '}
                <input
                  type="number"
                  min="1"
                  max="30"
                  disabled={busy}
                  value={fps || ''}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    if (next !== fps) {
                      if (source.duration) reset()
                      setFps(next)
                    }
                  }}
                />{' '}
                帧/秒
              </label>
            )}
          </div>
        )}
        {invalidRate || error ? (
          <p role="alert">{invalidRate ? '帧率请输入 1–30 的整数' : error}</p>
        ) : (
          !!files.length && !preview && <p role="status">正在本地解析动画…</p>
        )}
        {preview && (
          <div className="wp-stage">
            <div className="wp-water">
              {expanded && <Player
                scale={3}
                pack={{
                  id: 'upload-preview',
                  origin: 'upload',
                  original: true,
                  view: 'front',
                  story: '',
                  bubble: '',
                  url: preview.url,
                  frames: preview.count,
                  fps: preview.fps,
                  durationsMs: preview.durationsMs,
                  loops: 0,
                }}
              />}
            </div>
            <div className="wp-preview">
              <h4>本地预览</h4>
              <small>
                {preview.count} 帧 · 每轮 {(preview.total / 1000).toFixed(2)} 秒<br />
                平均 {((1000 * preview.count) / preview.total).toFixed(1)} 帧/秒
                <br />
                原帧 {preview.width} × {preview.height}
                <br />
                输出 {preview.side} × {preview.side} 像素
              </small>
              {timed && original && source?.frames.some((f) => f.ms < 33 || f.ms > 10000) && (
                <small>帧时长限制在 33 毫秒到 10 秒。未设置时长的帧按 100 毫秒播放。</small>
              )}
              {preview.opaque && (
                <small>未检测到透明背景。桌面会显示底色，如出现黑底，请换用透明 PNG 序列。</small>
              )}
              <button
                className="wp-primary"
                disabled={busy}
                onClick={() => submit(preview)}
              >
                上传为候选动画
              </button>
            </div>
          </div>
        )}
        <small>只上传转换后的画面和播放参数到当前 DSH。选择「保存并使用」后才会替换当前动画。</small>
      </div>
    </details>
  )
}
