import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { PNG } from 'pngjs'
import { PackManager } from '../src/core/packs'
import { propose } from '../src/core/model'
import { writePack } from '../src/forge/forge'

it('只校验受影响的目录，按需读取、复用和淘汰图片，拒绝旧版本', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whale-cache-'))
  const write = async (id:string, colour:number) => {
    const image = new PNG({width:256, height:64})
    image.data.fill(colour)
    await writePack(join(root,id), propose(id, [], ''), image, 'placeholder',
      {pluginId:id, tools:[id], skills:[]})
    return PNG.sync.write(image)
  }
  try {
    const first = await write('first', 32)
    await write('same', 32)
    const second = await write('second', 224)
    const manager = new PackManager(root, Math.max(first.length, second.length))
    await manager.reload()
    expect(manager.cachedBytes).toBe(0)
    const entry = manager.entries.get('first')!
    const [a, b] = await Promise.all([entry.load(),entry.load()])
    expect(a).toBe(b)
    expect(a).toEqual(first)
    expect(await manager.entries.get('same')!.load()).toBe(a)
    expect(manager.cachedBytes).toBe(first.length)
    expect(await manager.entries.get('second')!.load()).toEqual(second)
    expect(manager.cachedBytes).toBe(second.length)
    expect(await entry.load()).not.toBe(a)
    await writeFile(join(root,'second','binding.json'), '{}')
    expect(await manager.reload(['first'])).toEqual([])
    expect(manager.issues.size).toBe(0)
    await manager.reload(['second'])
    expect(manager.issues.has('second')).toBe(true)
    await write('first', 128)
    expect(await manager.reload(['first'])).toEqual(['first'])
    await expect(entry.load()).rejects.toThrow('版本已变化')
    await rm(join(root,'first'), {recursive:true})
    expect(await manager.reload(['first'])).toEqual(['first'])
    expect(manager.entries.has('first')).toBe(false)
  } finally {
    await rm(root,{recursive:true,force:true})
  }
})
