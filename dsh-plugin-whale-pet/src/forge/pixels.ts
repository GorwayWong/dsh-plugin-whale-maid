import { PNG } from 'pngjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import palette from '../../assets/whale_palette.json'
export const colors = palette.map((hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
)
export const read = (path: string) => PNG.sync.read(readFileSync(path))
export const save = (path: string, image: PNG) =>
  writeFileSync(path, PNG.sync.write(image))
export const blank = (w: number, h: number) => new PNG({ width: w, height: h })
export function sliceReferenceSheet(dir: string) {
  const sheet = read(join(dir, 'whale_sheet_ref.png'))
  const { width: w, height: h, data } = sheet
  const ink = (p: number) =>
    Math.min(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]) < 224 &&
    data[p * 4 + 3] > 127
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => Number(ink(y * w + x))).reduce(
      (a, b) => a + b,
      0,
    ),
  )
  const end = rows.findIndex(
    (v, y) =>
      y > h * 0.4 &&
      v < w * 0.003 &&
      rows.slice(y, y + 4).every((n) => n < w * 0.003),
  )
  if (end < 1) throw Error('未找到三视图与细节栏之间的留白')
  // Connected components permit the tail of one view to overlap the next view's x range.
  const used = new Uint8Array(w * end)
  const figures: number[][] = []
  for (let start = 0; start < used.length; start++) {
    if (used[start] || !ink(start)) continue
    const points = [start]
    used[start] = 1
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        x = p % w
      for (const n of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (n >= 0 && n < used.length && !used[n] && ink(n)) {
          used[n] = 1
          points.push(n)
        }
      }
    }
    if (points.length > w * end * 0.035) figures.push(points)
  }
  const xmin = (points: number[]) =>
    points.reduce((v, p) => Math.min(v, p % w), w)
  figures.sort((a, b) => xmin(a) - xmin(b))
  if (figures.length !== 3) throw Error('三视图主体数量异常 ' + figures.length)
  figures.forEach((points, i) => {
    const left = xmin(points),
      right = points.reduce((v, p) => Math.max(v, p % w), 0)
    const top = points.reduce((v, p) => Math.min(v, Math.floor(p / w)), end),
      bottom = points.reduce((v, p) => Math.max(v, Math.floor(p / w)), 0)
    const out = blank(right - left + 5, bottom - top + 5)
    for (const p of points) {
      const dst =
        ((Math.floor(p / w) - top + 2) * out.width + (p % w) - left + 2) * 4
      data.copy(out.data, dst, p * 4, p * 4 + 4)
    }
    // Recover enclosed white lace, eye glints and the apron, without white margins.
    const outside = new Uint8Array(out.width * out.height),
      queue = [0]
    outside[0] = 1
    for (let j = 0; j < queue.length; j++) {
      const p = queue[j],
        x = p % out.width
      for (const n of [
        x ? p - 1 : -1,
        x + 1 < out.width ? p + 1 : -1,
        p - out.width,
        p + out.width,
      ]) {
        if (
          n >= 0 &&
          n < outside.length &&
          !outside[n] &&
          !out.data[n * 4 + 3]
        ) {
          outside[n] = 1
          queue.push(n)
        }
      }
    }
    for (let p = 0; p < outside.length; p++)
      if (!outside[p] && !out.data[p * 4 + 3]) {
        const src =
          ((Math.floor(p / out.width) + top - 2) * w +
            (p % out.width) +
            left -
            2) *
          4
        data.copy(out.data, p * 4, src, src + 4)
      }
    save(join(dir, 'ref_' + ['front', 'side', 'back'][i] + '.png'), out)
  })
}
function paletteIndex(r: number, g: number, b: number) {
  let best = 0,
    score = Infinity
  colors.forEach(([a, c, d], i) => {
    const delta = (a - r) ** 2 + (c - g) ** 2 + (d - b) ** 2
    if (delta < score) {
      score = delta
      best = i
    }
  })
  return best
}
export function pixelPostprocess(
  input: PNG,
  frames: number,
  master?: PNG,
  preserveMotion = false,
): PNG {
  if (![1, 4, 6].includes(frames) || input.width < frames)
    throw Error('无效帧数')
  const { width: w, height: h, data } = input,
    masks = new Uint8Array(w * h)
  for (let p = 0; p < masks.length; p++) {
    const [r, g, b, a] = data.subarray(p * 4, p * 4 + 4)
    masks[p] = Number(
      a >= 128 &&
        !(g > 170 && g > r * 1.7 && g > b * 1.7) &&
        !(r > 180 && b > 170 && g < r * 0.42),
    )
  }
  const seen = new Uint8Array(w * h)
  for (let start = 0; start < masks.length; start++) {
    if (!masks[start] || seen[start]) continue
    const group = [start]
    seen[start] = 1
    for (let j = 0; j < group.length; j++) {
      const p = group[j],
        x = p % w
      for (const n of [x ? p - 1 : -1, x + 1 < w ? p + 1 : -1, p - w, p + w])
        if (n >= 0 && n < masks.length && masks[n] && !seen[n]) {
          seen[n] = 1
          group.push(n)
        }
    }
    if (group.length < Math.max(2, ((w * h) / frames) * 0.00018))
      for (const p of group) masks[p] = 0
  }
  const bounds = Array.from({ length: frames }, (_, i) => {
    const x0 = Math.round((i * w) / frames),
      x1 = Math.round(((i + 1) * w) / frames)
    let l = x1,
      r = x0,
      t = h,
      b = 0
    for (let y = 0; y < h; y++)
      for (let x = x0; x < x1; x++) {
        const p = y * w + x
        if (
          !masks[p] ||
          !(
            masks[p - w] ||
            masks[p + w] ||
            (x > x0 && masks[p - 1]) ||
            (x + 1 < x1 && masks[p + 1])
          )
        )
          continue
        l = Math.min(l, x)
        r = Math.max(r, x)
        t = Math.min(t, y)
        b = Math.max(b, y)
      }
    if (l > r || t > b) throw Error('存在空帧')
    return { l, r, t, b }
  })
  if (preserveMotion && w % frames === 0) {
    const stride = w / frames
    const left = Math.min(...bounds.map((v, i) => v.l - i * stride))
    const right = Math.max(...bounds.map((v, i) => v.r - i * stride))
    const top = Math.min(...bounds.map(v => v.t)), bottom = Math.max(...bounds.map(v => v.b))
    bounds.forEach((v, i) => Object.assign(v, { l: i * stride + left, r: i * stride + right, t: top, b: bottom }))
  }
  const ratio = Math.min(
    56 / Math.max(...bounds.map((k) => k.r - k.l + 1)),
    52 / Math.max(...bounds.map((k) => k.b - k.t + 1)),
  )
  const out = blank(frames * 64, 64)
  const blueSamples: { offset: number; light: number }[] = []
  bounds.forEach(({ l, r, t, b }, i) => {
    const sw = r - l + 1,
      sh = b - t + 1,
      dw = Math.max(1, Math.round(sw * ratio)),
      dh = Math.max(1, Math.round(sh * ratio))
    for (let y = 0; y < dh; y++)
      for (let x = 0; x < dw; x++) {
        const p =
          (t + Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh))) * w +
          l +
          Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw))
        if (!masks[p]) continue
        const offset =
          ((58 - dh + y) * out.width + i * 64 + Math.floor((64 - dw) / 2) + x) *
          4
        const r = data[p * 4],
          g = data[p * 4 + 1],
          b = data[p * 4 + 2],
          index = paletteIndex(r, g, b)
        out.data.set([...colors[index], 255], offset)
        if (master && index < 8)
          blueSamples.push({ offset, light: r * 0.21 + g * 0.72 + b * 0.07 })
      }
  })
  // Match the blue hair and fabric ramp by source luminance. Keep skin, metal and props intact.
  if (master && blueSamples.length) {
    const histogram = Array<number>(8).fill(0)
    for (let p = 0; p < master.data.length; p += 4)
      if (master.data[p + 3]) {
        const index = colors.findIndex((c) =>
          c.every((v, j) => v === master.data[p + j]),
        )
        if (index >= 0 && index < 8) histogram[index]++
      }
    const total = histogram.reduce((a, b) => a + b, 0)
    if (!total) throw Error('母版缺少蓝色阶')
    const samples = blueSamples.sort((a, b) => a.light - b.light)
    let shade = 0,
      end = histogram[0] / total
    for (let i = 0; i < samples.length; i++) {
      while (shade < 7 && (i + 0.5) / samples.length > end)
        end += histogram[++shade] / total
      out.data.set(colors[shade], samples[i].offset)
    }
  }
  return out
}
export function qaCheck(sheet: PNG, master: PNG, frames: number, allowTravel = false) {
  if (
    sheet.width !== 64 * frames ||
    sheet.height !== 64 ||
    master.width !== 64 ||
    master.height !== 64
  )
    throw Error('帧尺寸异常')
  function measure(img: PNG, i: number) {
    const hist = Array<number>(8).fill(0)
    let n = 0,
      cx = 0,
      cy = 0
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const p = (y * img.width + i * 64 + x) * 4,
          a = img.data[p + 3]
        if (!a) continue
        const c = colors.findIndex((rgb) =>
          rgb.every((v, k) => v === img.data[p + k]),
        )
        if (a !== 255 || c < 0) throw Error('Alpha 或调色板异常')
        if (c < 8) hist[c]++
        n++
        cx += x
        cy += y
      }
    if (n < 4096 * 0.22 || n > 4096 * 0.78)
      throw Error('主体占比异常 ' + (n / 4096).toFixed(3))
    return { hist, x: cx / n, y: cy / n }
  }
  const base = measure(master, 0).hist,
    norm = (v: number[]) => Math.hypot(...v)
  let prev: ReturnType<typeof measure> | undefined
  for (let i = 0; i < frames; i++) {
    const m = measure(sheet, i)
    const sim =
      m.hist.reduce((s, v, j) => s + v * base[j], 0) /
      (norm(base) * norm(m.hist))
    if (!(sim >= 0.85)) throw Error('主色相似度异常 ' + sim.toFixed(3))
    if (!allowTravel && prev && Math.hypot(m.x - prev.x, m.y - prev.y) > 7)
      throw Error('相邻帧重心异常')
    prev = m
  }
}
export async function retryQA(
  attempt: () => Promise<PNG>,
  diagnostics: string,
  validate: (value: PNG) => void,
) {
  mkdirSync(diagnostics, { recursive: true })
  for (let i = 0; ; i++) {
    let value: PNG | undefined
    try {
      value = await attempt()
      validate(value)
      return value
    } catch (e) {
      if (!value) throw e
      save(join(diagnostics, 'failed-' + i + '.png'), value)
      writeFileSync(
        join(diagnostics, 'failed-' + i + '.txt'),
        e instanceof Error ? e.message : '生成失败',
      )
      if (i === 3) throw e
    }
  }
}
