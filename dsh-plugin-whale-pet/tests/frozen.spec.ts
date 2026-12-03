import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import frozen from '../assets/frozen.json'
import { digest, root } from '../src/forge/forge'
import { builtins, frameDurationMs } from '../src/core/model'
import { interactionClip } from '../src/client/artwork'
import originals from '../assets/original/manifest.json'

it('冻结校准后的角色、原画、像素包和播放节奏', () => {
  for (const [file, hash] of Object.entries(frozen))
    expect(digest(readFileSync(join(root, file))), file).toBe(hash)
  expect(builtins.map(p => frameDurationMs(p.fps))).toEqual(
    [300, 600, 240, 171, 200, 150, 200, 171, 200, 150, 150, 150, 150],
  )
  expect(interactionClip(originals.interact_pet.original)?.frames).toEqual([0, 1, 1, 0])
  expect(interactionClip(originals.interact_drag.original)?.hold).toBe(true)
})
