import { uploadLimits, uploadSide } from '../core/model'
import { splitImage, type Patch } from './animation-frames'

type Grid = { columns: number; rows: number; row: number; frameCount?: number }
type Source = {
  files: File[]
  format: string
  width: number
  height: number
  frames: Patch[]
  grid?: Grid
  duration?: number
}

// OpenAI hatch-pet's ROW_SPECS, followed by the two v2 direction rows.
// Unused slots can be blank or contain a neutral pose, so don't infer length from alpha.
const codexLengths = [6, 8, 8, 4, 5, 8, 6, 6, 6, 8, 8]
function isCodexAtlas(width: number, height: number) {
  return width === 1536 && (height === 1872 || height === 2288)
}

export function codexRowLength({ width, height, grid }: Source) {
  if (isCodexAtlas(width, height) && grid?.columns === 8 &&
      grid.rows === height / 208 && grid.row >= 1 && grid.row <= grid.rows)
    return codexLengths[grid.row - 1]
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  const ctx = element.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('无法创建画布，请降低分辨率')
  return ctx
}

async function withVideo<T>(
  file: File,
  signal: AbortSignal,
  fn: (video: HTMLVideoElement, wait: (event: string) => Promise<void>) => Promise<T>,
) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const url = URL.createObjectURL(file)
  function wait(event: string) {
    return new Promise<void>((resolve, reject) => {
      function done() {
        clearTimeout(timer)
        video.removeEventListener(event, success)
        video.removeEventListener('error', fail)
        signal.removeEventListener('abort', fail)
      }
      function success() {
        done()
        resolve()
      }
      function fail() {
        done()
        reject(Error('当前环境无法解码这段视频，请改用透明动图或 PNG 序列'))
      }
      const timer = setTimeout(fail, 10000)
      video.addEventListener(event, success)
      video.addEventListener('error', fail)
      signal.addEventListener('abort', fail)
      if (signal.aborted) fail()
    })
  }
  try {
    const loaded = wait('loadeddata')
    video.src = url
    await loaded
    return await fn(video, wait)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

export async function inspectFiles(input: File[], signal: AbortSignal): Promise<Source> {
  signal.throwIfAborted()
  const files = [...input].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  if (!files.length || files.length > uploadLimits.frames) throw Error('请选择 1 个文件或 2–48 张序列帧')
  if (files.reduce((n, f) => n + f.size, 0) > 24 * 1024 * 1024) throw Error('原始文件合计不能超过 24 MiB')
  if (files.length === 1 && /\.(mp4|webm|mov)$/i.test(files[0].name)) {
    return withVideo(files[0], signal, async (video) => {
      const { videoWidth: width, videoHeight: height, duration } = video
      if (
        !width ||
        !height ||
        width * height > 4096 * 2160 ||
        !Number.isFinite(duration) ||
        duration <= 0 ||
        duration > 12
      )
        throw Error('请选择 12 秒以内、分辨率不超过 4K 的短视频')
      return { files, format: '短视频', width, height, duration, frames: [] }
    })
  }
  const bytes = await files[0].arrayBuffer()
  signal.throwIfAborted()
  const { width, height, frames, format } = splitImage(new Uint8Array(bytes))
  if (files.length > 1 && frames.length) throw Error('序列帧请使用静态 PNG 或 WebP')
  if (files.length === 1 && !frames.length) {
    const codex = isCodexAtlas(width, height)
    const columns = codex ? 8 : width > height && width % height === 0 ? width / height : 1
    const rows = codex ? height / 208 : height > width && height % width === 0 ? height / width : 1
    return { files, width, height, format, frames, grid: { columns, rows, row: codex ? 1 : 0 } }
  }
  if (frames.length === 1) throw Error('这张图片只有一帧，请选择动图')
  return { files, width, height, frames, format: files.length > 1 ? '序列帧' : format }
}

export function validFps(fps: number) {
  return Number.isInteger(fps) && fps >= 1 && fps <= uploadLimits.fps
}

export function layout(source: Source, fps?: number) {
  if (fps !== undefined && !validFps(fps)) throw Error('帧率请输入 1–30 的整数')
  const { grid, files, frames, duration } = source
  const { columns, rows, row } = grid ?? { columns: 1, rows: 1, row: 0 }
  const width = source.width / columns,
    height = source.height / rows
  if (
    ![columns, rows, row, width, height].every(Number.isInteger) ||
    columns < 1 ||
    rows < 1 ||
    row < 0 ||
    row > rows
  )
    throw Error('行列数须能整除图片宽高，指定行不能超出范围')
  const automatic = codexRowLength(source)
  let count = frames.length || files.length
  if (grid && automatic) {
    count = grid.frameCount ?? automatic
    if (!Number.isInteger(count) || count > columns) throw Error('指定行的有效帧数超出范围')
  } else if (grid) count = columns * (row ? 1 : rows)
  else if (duration) {
    if (fps === undefined) throw Error('请设置视频采样帧率')
    count = Math.round(duration * fps)
  }
  if (count < 2 || count > uploadLimits.frames)
    throw Error(
      '当前共 ' +
        count +
        ' 帧，需 2–48 帧。' +
        (duration ? '请调整帧率或裁短视频。' : '请检查分格或指定一行。'),
    )
  if (
    Math.min(width, height) < 16 ||
    Math.max(width, height) > 4096 ||
    width * height * count > 128 * 1024 * 1024
  )
    throw Error('单帧宽高需在 16–4096 像素之间，全部帧合计不超过 1.28 亿像素')
  const side = Math.min(uploadSide(count), Math.max(width, height, 64))
  return { width, height, count, side, columns, offset: Math.max(0, row - 1) * columns }
}

async function decode(blob: Blob, width: number, height: number, draw: (image: ImageBitmap) => void) {
  const image = await createImageBitmap(blob).catch(() => {
    throw Error('图片解码失败，请检查文件或改用 PNG 序列')
  })
  try {
    if (image.width !== width || image.height !== height) throw Error('帧尺寸不一致，请确保所有帧的画布相同')
    draw(image)
  } finally {
    image.close()
  }
}

async function drawPatches(
  { width, height, frames }: Source,
  signal: AbortSignal,
  draw: (i: number, image: CanvasImageSource) => void,
) {
  let stage: CanvasRenderingContext2D | undefined
  const coversCanvas = (f: Patch) => f.width === width && f.height === height && !f.x && !f.y
  try {
    for (const [i, f] of frames.entries()) {
      signal.throwIfAborted()
      const { x, y, width: w, height: h } = f
      const next = frames[i + 1]
      // A following replacement may still need this frame as its restore point.
      const needsState = next && !(next.replace && coversCanvas(next) && next.dispose !== 'previous')
      await decode(f.blob, w, h, image => {
        signal.throwIfAborted()
        // Independent full frames can go straight to the output sheet. A full
        // replacement with "previous" disposal leaves the old stage untouched.
        if (coversCanvas(f) && (f.replace || !stage) && (!needsState || f.dispose !== 'keep')) {
          draw(i, image)
          if (needsState && f.dispose === 'clear') stage?.clearRect(0, 0, width, height)
          return
        }
        const restore = needsState && f.dispose === 'previous'
        const prior = restore && stage?.getImageData(x, y, w, h)
        stage ??= canvas(width, height)
        if (f.replace) stage.clearRect(x, y, w, h)
        stage.drawImage(image, x, y)
        draw(i, stage.canvas)
        if (prior) stage.putImageData(prior, x, y)
        else if (restore || f.dispose === 'clear') stage.clearRect(x, y, w, h)
      })
    }
  } finally {
    if (stage) stage.canvas.width = 0
  }
}

export async function prepare(
  source: Source,
  signal: AbortSignal,
  maxSide = 1024,
  sampleFps?: number,
) {
  signal.throwIfAborted()
  const { files, grid, frames, duration } = source
  const { count, width, height, side: limit, columns, offset } = layout(source, sampleFps)
  const side = Math.min(limit, maxSide)
  const sheet = canvas(side * count, side)
  const ratio = side / Math.max(width, height)
  const w = Math.max(1, Math.round(width * ratio)),
    h = Math.max(1, Math.round(height * ratio))
  sheet.imageSmoothingEnabled = ratio < 1
  sheet.imageSmoothingQuality = 'high'
  let opaque = true
  function draw(i: number, image: CanvasImageSource, sx = 0, sy = 0) {
    signal.throwIfAborted()
    const x = i * side + Math.floor((side - w) / 2),
      y = Math.floor((side - h) / 2)
    sheet.drawImage(image, sx, sy, width, height, x, y, w, h)
    const data = sheet.getImageData(x, y, w, h).data
    let visible = false
    for (let a = 3; a < data.length; a += 4) {
      if (data[a] < 16) opaque = false
      else visible = true
      if (visible && !opaque) break
    }
    if (!visible) throw Error('第 ' + (i + 1) + ' 帧为空，请检查分格或源文件')
  }
  let blob: Blob | null
  try {
    if (grid) {
      await decode(files[0], source.width, source.height, (image) => {
        for (let i = 0; i < count; i++)
          draw(i, image, ((offset + i) % columns) * width, Math.floor((offset + i) / columns) * height)
      })
    } else if (duration) {
      await withVideo(files[0], signal, async (video, wait) => {
        for (let i = 0; i < count; i++) {
          signal.throwIfAborted()
          if (i) {
            const ready = wait('seeked')
            video.currentTime = (i * duration) / count
            await ready
          }
          draw(i, video)
        }
      })
    } else if (frames.length) {
      await drawPatches(source, signal, draw)
    } else {
      for (const [i, file] of files.entries()) {
        signal.throwIfAborted()
        const bytes = await file.arrayBuffer()
        signal.throwIfAborted()
        const info = splitImage(new Uint8Array(bytes))
        if (info.frames.length || info.width !== width || info.height !== height)
          throw Error(file.name + ' 需要是同尺寸的静态 PNG 或 WebP')
        await decode(file, width, height, (image) => draw(i, image))
      }
    }
    signal.throwIfAborted()
    blob = await new Promise<Blob | null>(resolve => sheet.canvas.toBlob(resolve, 'image/png'))
  } finally {
    sheet.canvas.width = 0
  }
  signal.throwIfAborted()
  if (!blob || blob.size > uploadLimits.bytes) throw Error('转换后超过 8 MiB 或画布过大，请缩小分辨率或减少帧数')
  return { blob, count, side, width, height, opaque }
}

export function playbackTiming({frames, duration}: Source, count: number, fps: number, originalTiming: boolean) {
  const durationsMs = Array.from({ length: count }, (_, i) => {
    if (frames.length && originalTiming) return Math.min(10000, Math.max(33, Math.round(frames[i].ms || 100)))
    const interval = duration ? (duration * 1000) / count : 1000 / fps
    return Math.max(33, Math.round((i + 1) * interval) - Math.round(i * interval))
  })
  const total = durationsMs.reduce((a, b) => a + b, 0)
  return {
    durationsMs,
    total,
    fps: Math.min(30, Math.max(1, Math.round((count * 1000) / total))),
  }
}

// Encode only when the user submits. The preview keeps the compressed Blob.
export async function uploadBase64(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    reader.onabort = reader.onerror = () => reject(Error('无法读取转换后的动画'))
    reader.onload = () => resolve(String(reader.result))
    reader.onloadend = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, {once:true})
    reader.readAsDataURL(blob)
  })
  if (!url.startsWith('data:image/png;base64,') || url.length > 22 + 4 * Math.ceil(uploadLimits.bytes / 3))
    throw Error('转换后超过 8 MiB 或画布过大，请缩小分辨率或减少帧数')
  signal.throwIfAborted()
  return url.slice('data:image/png;base64,'.length)
}
