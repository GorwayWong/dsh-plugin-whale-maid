import { uploadLimits } from '../core/model'

// Unwrap only the animation containers. The browser decodes each still image,
// including on WebKit builds without the WebCodecs ImageDecoder API.
export type Patch = {
  blob: Blob
  x: number
  y: number
  width: number
  height: number
  ms: number
  replace: boolean
  dispose: 'keep' | 'clear' | 'previous'
}
type Bytes = Uint8Array<ArrayBuffer>
const invalid = () => {
  throw Error('文件损坏或格式不支持，请使用 GIF、PNG、WebP 或短视频')
}
const tag = (b: Bytes, p: number, n = 4) => String.fromCharCode(...b.subarray(p, p + n))
const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.length)
function add(list: Patch[], patch: Patch) {
  if (list.length >= uploadLimits.frames) throw Error('动图超过 48 帧，请缩短动画或降低帧率')
  list.push(patch)
}

function gif(b: Bytes, frames: Patch[]) {
  const u16 = (i: number) => view(b).getUint16(i, true)
  const palette = (flags: number) => (flags & 128 ? 6 << (flags & 7) : 0)
  const head = b.slice(0, 13 + palette(b[10]))
  let p = head.length,
    control = new Uint8Array()
  function blocks() {
    while (p < b.length && b[p]) p += 1 + b[p]
    if (p >= b.length) invalid()
    p++
  }
  while (p < b.length && b[p] !== 0x3b) {
    const start = p
    if (b[p] === 0x21) {
      const kind = b[p + 1]
      p += 2
      blocks()
      if (kind === 0xf9) {
        if (p - start !== 8) invalid()
        control = b.slice(start, p)
      }
      continue
    }
    if (b[p] !== 0x2c) invalid()
    const x = u16(p + 1),
      y = u16(p + 3),
      width = u16(p + 5),
      height = u16(p + 7)
    const descriptor = b.slice(p, p + 10)
    descriptor.fill(0, 1, 5)
    head.set(descriptor.subarray(5, 9), 6)
    p += 11 + palette(descriptor[9])
    blocks()
    const disposal = (control[3] >> 2) & 7
    add(frames, {
      x,
      y,
      width,
      height,
      ms: control.length ? view(control).getUint16(4, true) * 10 : 0,
      replace: false,
      dispose: disposal === 3 ? 'previous' : disposal === 2 ? 'clear' : 'keep',
      blob: new Blob([head, control, descriptor, b.subarray(start + 10, p), new Uint8Array([0x3b])], {
        type: 'image/gif',
      }),
    })
    control = new Uint8Array()
  }
  if (!frames.length || b[p] !== 0x3b) invalid()
  return [u16(6), u16(8)]
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})
function pngChunk(name: string, data: Bytes) {
  const chunk = new Uint8Array(data.length + 12)
  view(chunk).setUint32(0, data.length)
  chunk.set(new TextEncoder().encode(name), 4)
  chunk.set(data, 8)
  let crc = 0xffffffff
  for (let i = 4; i < chunk.length - 4; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ chunk[i]) & 255]
  view(chunk).setUint32(chunk.length - 4, ~crc)
  return chunk
}

function png(b: Bytes, frames: Patch[]) {
  const u32 = (i: number) => view(b).getUint32(i)
  const u16 = (i: number) => view(b).getUint16(i)
  const header = b.slice(16, 29),
    palette: Bytes[] = []
  const end = pngChunk('IEND', new Uint8Array())
  let count = 0,
    current: Omit<Patch, 'blob'> | undefined,
    data: Bytes[] = []
  function finish() {
    if (!current) return
    if (!data.length) invalid()
    view(header).setUint32(0, current.width)
    view(header).setUint32(4, current.height)
    add(frames, {
      ...current,
      blob: new Blob([b.subarray(0, 8), pngChunk('IHDR', header), ...palette, ...data, end], {
        type: 'image/png',
      }),
    })
    data = []
  }
  if (tag(b, 12) !== 'IHDR' || u32(8) !== 13) invalid()
  let chunks = 0
  for (let p = 33; p < b.length; ) {
    const n = u32(p),
      name = tag(b, p + 4),
      q = p + 8
    if (++chunks > 16384 || q + n + 4 > b.length) invalid()
    if (name === 'acTL') count = u32(q)
    if (name === 'PLTE' || name === 'tRNS') {
      if (n > 768 || palette.length >= 2) invalid()
      palette.push(b.subarray(p, q + n + 4))
    }
    if (name === 'fcTL') {
      if (!count || n !== 26) invalid()
      finish()
      current = {
        width: u32(q + 4),
        height: u32(q + 8),
        x: u32(q + 12),
        y: u32(q + 16),
        ms: (1000 * u16(q + 20)) / (u16(q + 22) || 100),
        replace: b[q + 25] === 0,
        dispose: b[q + 24] === 2 ? 'previous' : b[q + 24] === 1 ? 'clear' : 'keep',
      }
    }
    if (current && name === 'IDAT') data.push(b.subarray(p, q + n + 4))
    if (current && name === 'fdAT') data.push(pngChunk('IDAT', b.subarray(q + 4, q + n)))
    if (name === 'IEND') {
      finish()
      break
    }
    p = q + n + 4
  }
  if (frames.length !== count) invalid()
  return [u32(16), u32(20)]
}

function webp(b: Bytes, frames: Patch[]) {
  const u24 = (i: number) => b[i] + b[i + 1] * 256 + b[i + 2] * 65536
  const kind = tag(b, 12)
  if (kind === 'VP8 ') return [view(b).getUint16(26, true) & 16383, view(b).getUint16(28, true) & 16383]
  if (kind === 'VP8L') {
    const bits = view(b).getUint32(21, true)
    return [(bits & 16383) + 1, ((bits >>> 14) & 16383) + 1]
  }
  if (kind !== 'VP8X') invalid()
  for (let p = 30; p < b.length; ) {
    const n = view(b).getUint32(p + 4, true),
      q = p + 8
    if (q + n > b.length) invalid()
    if (tag(b, p) === 'ANMF') {
      if (n < 24) invalid()
      const head = b.slice(0, 30)
      view(head).setUint32(4, n + 6, true)
      head[20] &= 16 // retain only the alpha flag
      head.set(b.subarray(q + 6, q + 12), 24)
      add(frames, {
        x: 2 * u24(q),
        y: 2 * u24(q + 3),
        width: u24(q + 6) + 1,
        height: u24(q + 9) + 1,
        ms: u24(q + 12),
        replace: !!(b[q + 15] & 2),
        dispose: b[q + 15] & 1 ? 'clear' : 'keep',
        blob: new Blob([head, b.subarray(q + 16, q + n)], { type: 'image/webp' }),
      })
    }
    p = q + n + (n & 1)
  }
  if (b[20] & 2 && !frames.length) invalid()
  return [u24(24) + 1, u24(27) + 1]
}

export function splitImage(b: Bytes) {
  const frames: Patch[] = []
  const format =
    tag(b, 0, 3) === 'GIF'
      ? 'GIF'
      : tag(b, 0) === 'RIFF' && tag(b, 8) === 'WEBP'
        ? 'WebP'
        : b[0] === 137 && tag(b, 1, 3) === 'PNG'
          ? 'PNG'
          : invalid()
  const [width, height] = { GIF: gif, PNG: png, WebP: webp }[format](b, frames)
  if (!width || !height || Math.max(width, height) > 16384 || width * height > 16 * 1024 * 1024)
    throw Error('图片过大，请缩小到 1600 万像素以内，单边不超过 16384 像素')
  if (frames.some((f) => !f.width || !f.height || f.x + f.width > width || f.y + f.height > height)) invalid()
  return { width, height, frames, format: format === 'PNG' && frames.length ? 'APNG' : format }
}
