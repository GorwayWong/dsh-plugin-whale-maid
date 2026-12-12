// Run large PNG operations outside the DSH event loop. Only validated
// dimensions and image buffers cross this boundary, never filesystem paths.
const { parentPort } = require('node:worker_threads')
const { PNG } = require('pngjs')

function processStrip(bytes, frames) {
  const image = PNG.sync.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  if (!frames) return
  const side = image.height
  const small = new PNG({ width: 64 * frames, height: 64 })
  for (let i = 0; i < frames; i++) {
    let visible = false
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const sx = i * side + Math.floor(((x + 0.5) * side) / 64)
        const sy = Math.floor(((y + 0.5) * side) / 64)
        const offset = 4 * (sy * image.width + sx)
        const target = 4 * (y * small.width + i * 64 + x)
        small.data.writeUInt32LE(image.data.readUInt32LE(offset), target)
        visible ||= image.data[offset + 3] >= 16
      }
    if (!visible) return { empty: i + 1 }
  }
  return { png: PNG.sync.write(small) }
}
parentPort.on('message', ({ bytes, frames }) => {
  try {
    parentPort.postMessage(processStrip(bytes, frames) ?? {})
  } catch {
    parentPort.postMessage({ invalid: true })
  }
})
