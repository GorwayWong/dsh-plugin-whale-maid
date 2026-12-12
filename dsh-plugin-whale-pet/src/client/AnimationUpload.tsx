import React, { useEffect, useRef, useState } from 'react'
import { inspectFiles, prepare } from './animation-import'
import { Player } from './pet/Pet'

type Preview = Awaited<ReturnType<typeof prepare>>
type Source = Awaited<ReturnType<typeof inspectFiles>>

export function AnimationUpload({
  busy,
  submit,
}: {
  busy: boolean
  submit: (data: { png_base64: string; fps: number; durationsMs: number[] }) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [files, choose] = useState<File[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<Source>()
  const [fps, setFps] = useState(8)
  const [maxSide, setMaxSide] = useState(1024)
  const [original, setOriginal] = useState(true)
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  function reset() {
    setError('')
    setPreview(undefined)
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
    if (!source) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      prepare(source, fps, original, ctrl.signal, maxSide)
        .then((value) => {
          if (!ctrl.signal.aborted) setPreview(value)
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) setError(e.message)
        })
    }, 180)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [source, fps, original, maxSide])
  const grid = source?.grid
  const timed = !!source?.frames.length
  return (
    <details className="wp-upload" onToggle={e => setExpanded(e.currentTarget.open)}>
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
              整张 {source.width} × {source.height} 像素。默认从左到右逐行播放，指定行填 0 可播放全部。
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
                      setSource({ ...source, grid: { ...grid, [key]: next } })
                    }}
                  />
                </label>
              ))}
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
                  onChange={(e) => {
                    reset()
                    setOriginal(e.target.checked)
                  }}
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
                      reset()
                      setFps(next)
                    }
                  }}
                />{' '}
                帧/秒
              </label>
            )}
          </div>
        )}
        {error ? (
          <p role="alert">{error}</p>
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
                onClick={() =>
                  submit({
                    fps: preview.fps,
                    durationsMs: preview.durationsMs,
                    png_base64: preview.url.split(',')[1],
                  })
                }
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
