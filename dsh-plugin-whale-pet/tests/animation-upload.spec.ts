import { mkdtemp, readdir, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { splitImage } from '../src/client/animation-frames'
import { inspectFiles, layout } from '../src/client/animation-import'
import { PackManager } from '../src/core/packs'
import { skillPackId } from '../src/core/runtime'
import { checkSpec, uploadSide } from '../src/core/model'
import { stageUpload } from '../src/forge/upload'
import { Engine } from '../src/host/engine'
import { decideVersion, newCandidate, skillVersions } from '../src/host/skill-versions'

// Two 24 × 16 solid frames (red, blue), exported with 70 and 210 ms delays.
it.each([
  [
    'GIF',
    'R0lGODlhGAAQAIEAAP8AAAAAAAAAAAAAACH5BAAHAAAALAAAAAAYABAAAAgiAAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWLGDNq3GgwIAAh+QQBFQABACwAAAAAGAAQAIEAAP8AAAAAAAAAAAAIIgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatxoMCAAOw==',
  ],
  [
    'WebP',
    'UklGRoQAAABXRUJQVlA4WAoAAAACAAAAFwAADwAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAABcAAA8AAEYAAAJWUDhMDwAAAC8XwAMABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAABcAAA8AANIAAABWUDhMDwAAAC8XwAMABxDR//4HIqL/AQA=',
  ],
  [
    'APNG',
    'iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAYAAAAMJL+VAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAAYAAAAEAAAAAAAAAAAAAcAZAAAp+7BKgAAAClJREFUeJxj/M/A8J+BhoCJloaDwKgFBMFoEBEEo0FEEIwGEUEw9IMIAHapAh7W39P2AAAAGmZjVEwAAAABAAAAGAAAABAAAAAAAAAAAAAVAGQAACa97xwAAAAtZmRBVAAAAAJ4nGNkYPj/n4GGgImWhoPAqAUEwWgQEQSjQUQQjAYRQTD0gwgAdKsCHhh1gNUAAAAASUVORK5CYII=',
  ],
])('%s keeps the original non-uniform timing and extracts still images', async (format, encoded) => {
  const bytes = new Uint8Array(Buffer.from(encoded, 'base64'))
  const source = splitImage(bytes)
  expect(source).toMatchObject({ width: 24, height: 16, format })
  expect(source.frames.map((f) => f.ms)).toEqual([70, 210])
  for (const [i, { blob }] of source.frames.entries()) {
    const still = new Uint8Array(await blob.arrayBuffer())
    expect(splitImage(still)).toMatchObject({ width: 24, height: 16 })
    if (format === 'APNG')
      expect([...PNG.sync.read(Buffer.from(still)).data.subarray(0, 4)]).toEqual(
        i ? [0, 0, 255, 255] : [255, 0, 0, 255],
      )
  }
})

it('detects grids, row offsets, sequence order, frame budgets and invalid headers', async () => {
  const signal = new AbortController().signal
  const file = (name: string) =>
    new File([new Uint8Array(PNG.sync.write(new PNG({ width: 384, height: 64 })))], name)
  const source = await inspectFiles([file('demo.png')], signal)
  expect(layout(source, 12)).toMatchObject({ count: 6, side: 64, columns: 6 })
  expect(layout({ ...source, grid: { columns: 3, rows: 2, row: 2 } }, 12)).toMatchObject({
    count: 3,
    offset: 3,
    width: 128,
    height: 32,
  })
  expect(() => layout({ ...source, grid: { columns: 5, rows: 1, row: 0 } }, 12)).toThrow('整除')
  expect(() => layout(source, 31)).toThrow('帧率')
  expect(() => layout({ ...source, grid: undefined, duration: 7 }, 8)).toThrow('48')
  const sequence = await inspectFiles([file('10.png'), file('2.png')], signal)
  expect(sequence.files.map((f) => f.name)).toEqual(['2.png', '10.png'])
  expect(() => splitImage(new Uint8Array([1, 2, 3]))).toThrow()
  expect(uploadSide(48) * 48).toBeLessThanOrEqual(8192)
  expect(uploadSide(6)).toBe(1024)
})

it.each([9, 11])('Codex 8 × %i 图集按动作取有效帧，手动分格保留完整列宽', async rows => {
  const png = PNG.sync.write(new PNG({ width:1536, height:208*rows }))
  const source = await inspectFiles([new File([new Uint8Array(png)], 'pet.png')], new AbortController().signal)
  const grid = source.grid!
  expect(grid).toEqual({ columns:8, rows, row:1 })
  for (const [i, count] of [6,8,8,4,5,8,6,6,6,8,8].slice(0, rows).entries()) {
    expect(layout({ ...source, grid:{ ...grid, row:i+1 } }, 8))
      .toMatchObject({ count, columns:8, offset:8*i, width:192, height:208 })
  }
  expect(layout({ ...source, grid:{ ...grid, frameCount:7 } }, 8).count).toBe(7)
  expect(() => layout({ ...source, grid:{ ...grid, frameCount:9 } }, 8)).toThrow('有效帧数')
  expect(() => layout({ ...source, grid:{ ...grid, row:0 } }, 8)).toThrow('48')
  expect(layout({ ...source, grid:{ ...grid, columns:4 } }, 8).count).toBe(4)
  expect(layout({ ...source, width:1024 }, 8).count).toBe(8)
})

it('stages custom colours, persists timing, restores and falls back without applying broken uploads', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whale-upload-'))
  const name = 'demo',
    id = skillPackId(name),
    directory = join(root, id)
  const durationsMs = [33, 67, 200]
  const image = new PNG({ width: 384, height: 128 })
  for (let offset = 0; offset < image.data.length; offset += 4) image.data.writeUInt32BE(0xd01576ff, offset)
  const png_base64 = PNG.sync.write(image).toString('base64')
  const stage = async (data: object = {}) => {
    const candidate = await newCandidate(directory)
    await stageUpload(root, { name, id }, candidate, { fps: 10, durationsMs, png_base64, ...data })
    return candidate.token
  }
  try {
    const first = await stage()
    const initial = await skillVersions(root, id)
    expect(initial.current).toBeUndefined()
    expect(initial.candidates[0].pack).toMatchObject({ origin: 'upload', frames: 3, durationsMs })
    expect(() => checkSpec(initial.candidates[0].pack)).toThrow()
    expect(await decideVersion(root, id, 'apply', first, initial.revision)).toBe(true)
    const current = await skillVersions(root, id)
    for (const data of [
      { fps: 31 },
      { durationsMs: [1, 2, 3] },
      { durationsMs: [50, 60] },
      { png_base64: 'AAAA' },
      { png_base64: PNG.sync.write(new PNG({ width: 192, height: 64 })).toString('base64') },
    ]) {
      await expect(stage(data)).rejects.toThrow()
    }
    expect((await skillVersions(root, id)).revision).toBe(current.revision)
    expect((await skillVersions(root, id)).candidates).toHaveLength(0)
    const second = await stage({ durationsMs: [100, 100, 100] })
    expect(await decideVersion(root, id, 'apply', second, current.revision)).toBe(true)
    const replaced = await skillVersions(root, id)
    expect(await decideVersion(root, id, 'restore', replaced.previous.token, replaced.revision)).toBe(true)
    const manager = new PackManager(root)
    await manager.reload()
    const engine = new Engine(manager)
    try {
      expect(engine.catalog().find((p) => p.id === 'custom_plugin:' + id)?.durationsMs).toEqual(durationsMs)
      expect(manager.entries.get(id)?.pack.original).toBe(true)
      const original = (await readdir(directory)).find((f) => f.startsWith('original-'))!
      await unlink(join(directory, original))
      await manager.reload()
      const entry = manager.entries.get(id)!
      expect(entry.pack).toMatchObject({ original: false, frames: 3, durationsMs })
      expect(PNG.sync.read(await entry.load()).data.readUInt32BE()).toBe(0xd01576ff)
    } finally {
      engine.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
