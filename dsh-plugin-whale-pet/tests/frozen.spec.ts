import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import frozen from '../assets/frozen.json'
import { digest, root } from '../src/forge/forge'
import { builtins, frameDurationMs } from '../src/core/model'
import { playbackUrl, interactionClip } from '../src/client/artwork'
import originals from '../assets/original/manifest.json'

it('冻结校准后的角色、原画、像素包和播放节奏', () => {
  for (const [file, hash] of Object.entries(frozen)) {
    const bytes = readFileSync(join(root, file))
    // Git may check out text as CRLF on Windows. Binary sprites stay byte-exact.
    expect(digest(/\.(json|md|txt)$/.test(file) ? Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n')) : bytes), file).toBe(hash)
  }
  expect(builtins.map(p => frameDurationMs(p.fps))).toEqual(
    [300, 600, 240, 171, 200, 150, 200, 171, 200, 150, 150, 150, 150],
  )
  expect(interactionClip(originals.interact_pet.original)?.frames).toEqual([0, 1, 1, 0])
  expect(interactionClip(originals.interact_drag.original)?.hold).toBe(true)
})

it('搜索和休息使用与原稿版本匹配的共享成片', () => {
  for (const id of ['search_web','sleep'] as const) {
    const name = playbackUrl(originals[id].original)
    const png = readFileSync(join(root,'assets/playback',name))
    expect(name).toMatch(/-playback\.png$/)
    expect(png.readUInt32BE(16)).toBe(4 * png.readUInt32BE(20))
  }
  expect(playbackUrl('sleep-original-other.png')).toBe('sleep-original-other.png')
})
