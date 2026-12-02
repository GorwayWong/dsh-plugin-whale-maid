import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { builtins } from '../src/core/model'
import { blank, read } from '../src/forge/pixels'

// Import a generated RGBA strip without resampling its artwork or indexing its colors.
const [id, path] = process.argv.slice(2)
const action = builtins.find((action) => action.id === id)
if (!action || !path) throw Error('用法：tsx scripts/import-original.ts <内置动作> <RGBA 动作条路径>')
const image = read(path)
const width = image.width / action.frames
if (!Number.isInteger(width)) throw Error('动作条必须等宽分帧')
const bounds = Array.from({ length: action.frames }, (_, i) => {
  let left = width, right = -1, top = image.height, bottom = -1
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * image.width + i * width + x) * 4
      // The generated PNGs include a low-opacity matte around the opaque character.
      const alpha = image.data[p + 3]
      image.data[p + 3] = Math.round(255 * Math.max(0, Math.min(1, (alpha - 150) / 85)))
      if (alpha < 180) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < left) throw Error('原画存在空帧')
  return {
    left: Math.max(0, left - 2),
    right: Math.min(width - 1, right + 2),
    top: Math.max(0, top - 2),
    bottom: Math.min(image.height - 1, bottom + 2),
  }
})
// Use the same 56 × 52 content area and foot baseline as the legacy 64-unit canvas.
const side = Math.ceil(64 * Math.max(...bounds.flatMap((b) => [
  (b.right - b.left + 1) / 56, (b.bottom - b.top + 1) / 52,
])))
const out = blank(side * action.frames, side)
for (const [i, b] of bounds.entries()) {
  const w = b.right - b.left + 1, h = b.bottom - b.top + 1
  const dx = Math.round((side - w) / 2), dy = Math.round(side * 58 / 64) - h
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = ((b.top + y) * image.width + i * width + b.left + x) * 4
      if (!image.data[src + 3]) continue
      const dst = ((dy + y) * out.width + i * side + dx + x) * 4
      image.data.copy(out.data, dst, src, src + 4)
    }
  }
}
const dir = 'assets/original'
mkdirSync(dir, { recursive: true })
const bytes = PNG.sync.write(out)
writeFileSync(join(dir, id + '.png'), bytes)
const file = join(dir, 'manifest.json')
const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const legacy = JSON.parse(readFileSync('assets/builtin/' + id + '/pack.json', 'utf8'))
manifest[id] = {
  sourceSha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
  pixel: id + '-' + legacy.revision + '.png',
  original: id + '-original-' + createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '.png',
}
writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n')
