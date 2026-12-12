import { lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { acquirePackLock, atomic, digest } from '../forge/forge'
import { readPackFiles } from '../core/packs'
import { repositoryPack } from '../core/skill-defaults'
import { safeId, checkSpec } from '../core/model'

const hash = /^[a-f0-9]{64}$/
const candidateName = /^candidate-([a-f0-9-]{36})\.json$/
const managedFile = /^(?:history|prompt|sheet|binding|source|original)-[a-f0-9]{64}\.(?:png|jpg|json)$/
async function readRecord(dir: string, file: string, limit: number) {
  const path = join(dir, file)
  const info = await lstat(path)
  if (!info.isFile() || info.size > limit) throw Error('版本记录无效')
  return readFile(path)
}
async function manifest(dir: string, file: string) {
  return JSON.parse((await readRecord(dir, file, 32768)).toString())
}
async function prompts(dir: string, key?: string) {
  if (!key) return {}
  if (!hash.test(key)) throw Error('提示词编号无效')
  const bytes = await readRecord(dir, 'prompt-' + key + '.json', 1024 * 1024)
  if (digest(bytes) !== key) throw Error('提示词记录无效')
  const {userPrompt, generationPrompt} = JSON.parse(bytes.toString())
  return {userPrompt, generationPrompt}
}
async function current(dir: string) {
  try {
    if (!(await lstat(dir)).isDirectory()) throw Error('版本目录无效')
    return await manifest(dir, 'pack.json')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}
function revision(meta: unknown) {
  return meta ? digest(Buffer.from(JSON.stringify(meta))) : ''
}
async function activePack(dir: string, inherited?: string) {
  const local = await current(dir)
  const shared = inherited ?? local?.inherited
  const source = !local?.id && safeId(shared) ? join(dirname(dir), shared) : dir
  const meta = source === dir ? (local?.id ? {...local} : undefined) : await current(source)
  if (meta) delete meta.useDefault
  const selected = !!local?.useDefault
  const state = selected ? revision({default:true, user:meta ?? null}) : revision(meta)
  return {dir:source, meta, selected, state, shared}
}
export async function newCandidate(dir: string, inherited?: string) {
  return {token:randomUUID(), base:(await activePack(dir,inherited)).state}
}
function filename(token: string) {
  if (token === 'current') return 'pack.json'
  if (hash.test(token)) return 'history-' + token + '.json'
  const name = 'candidate-' + token + '.json'
  if (!candidateName.test(name)) throw Error('版本编号无效')
  return name
}
async function names(dir: string): Promise<string[]> {
  try { return await readdir(dir) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}
export async function skillVersions(root: string, id: string, inherited?: string) {
  const dir = join(root, id), effective = await activePack(dir,inherited), active = effective.meta
  async function item(token: string, meta: Awaited<ReturnType<typeof manifest>>, source = dir) {
    const prompt = await prompts(source, meta.promptHash)
    const url = 'api/whale-pet/version-sheet?' + new URLSearchParams({id:meta.id, token, revision:revision(meta)})
    return {token, ...prompt, base:meta.base, pack:{...checkSpec(meta, meta.origin === 'upload'), origin:meta.origin, original:!!meta.originalHash, url}}
  }
  const candidates = []
  for (const name of await names(dir)) {
    const match = candidateName.exec(name)
    if (!match) continue
    try {
      candidates.push(await item(match[1], await manifest(dir, name)))
    } catch {
      // One unreadable draft must not hide the current version or other drafts.
    }
  }
  const preset = await repositoryPack(id)
  const repository = preset && {token:'default', pack:preset.pack}
  const user = active && await item('current', active,effective.dir)
  return {revision:effective.state, repository, usingDefault:effective.selected, user,
    current:effective.selected ? repository : user,
    previous:effective.dir === dir && active?.previous && await item(active.previous, await manifest(dir, filename(active.previous))), candidates}
}
export async function versionSheet(dir: string, id: string, token: string, expected: string) {
  if (token === 'default') {
    const preset = await repositoryPack(id)
    if (!preset || preset.hash !== expected) throw Error('仓库动画已变化')
    return preset.bytes
  }
  const pack = await readPackFiles(dir, id, filename(token))
  delete pack.meta.useDefault
  if (revision(pack.meta) !== expected) throw Error('版本已变化')
  return pack.original ?? pack.files[1]
}
async function collect(dir: string) {
  const files = await names(dir), keep = new Set<string>()
  const retain = (m: Awaited<ReturnType<typeof manifest>>) => {
    for (const file of ['sheet-' + m.sha256 + '.png', 'binding-' + m.bindingHash + '.json',
      'source-' + m.sourceHash + '.jpg', 'source-' + m.sourceHash + '.png',
      'original-' + m.originalHash + '.png', 'prompt-' + m.promptHash + '.json']) keep.add(file)
  }
  const active = await current(dir)
  if (active) {
    retain(active)
    if (active.previous) {
      const name = filename(active.previous)
      keep.add(name)
      retain(await manifest(dir, name))
    }
  }
  for (const name of files) if (candidateName.test(name)) retain(await manifest(dir, name))
  for (const name of files) if (managedFile.test(name) && !keep.has(name)) await rm(join(dir, name))
}
export async function decideVersion(root: string, id: string, operation: string, token: string, expected: string, inherited?: string) {
  const dir = join(root, id)
  await mkdir(dir, {recursive:true})
  if (!(await lstat(dir)).isDirectory()) throw Error('版本目录无效')
  const release = await acquirePackLock(dir)
  try {
    const effective = await activePack(dir,inherited), active = effective.meta
    if (operation === 'use-default' || operation === 'use-user') {
      if (effective.state !== expected) return false
      if (operation === 'use-default') {
        if (token !== 'default' || !await repositoryPack(id)) throw Error('仓库动画不存在')
        const local = effective.dir === dir ? active : {inherited:effective.shared}
        await atomic(join(dir, 'pack.json'), JSON.stringify({...local, useDefault:true}))
      } else {
        if (token !== 'current' || !effective.selected || !active) throw Error('用户动画不存在')
        if (effective.dir === dir) await atomic(join(dir, 'pack.json'), JSON.stringify(active))
        else await rm(join(dir, 'pack.json'))
      }
      return true
    }
    const name = filename(token)
    const candidate = candidateName.test(name)
    if (operation === 'discard' && candidate) {
      await rm(join(dir, name))
    } else {
      if (effective.state !== expected) return false
      if (!(operation === 'apply' && candidate || operation === 'restore' && hash.test(token) && active?.previous === token))
        throw Error('版本选择无效')
      const {meta:next} = await readPackFiles(dir, id, name)
      await prompts(dir, next.promptHash)
      let previous: string | undefined
      if (active) {
        const prior = await readPackFiles(effective.dir, active.id)
        delete prior.meta.useDefault
        if (revision(prior.meta) !== revision(active)) return false
        const archive = {...active}
        if (effective.dir !== dir) {
          // Snapshot the inherited animation with the target's dedicated binding.
          // Other skills and tools keep using the original plugin pack.
          Object.assign(archive, {id, format:2, bindingHash:next.bindingHash})
          await atomic(join(dir, 'sheet-' + archive.sha256 + '.png'), prior.files[1])
          if (prior.original) await atomic(join(dir, 'original-' + archive.originalHash + '.png'), prior.original)
          if (archive.promptHash) {
            await prompts(effective.dir, archive.promptHash)
            const file = 'prompt-' + archive.promptHash + '.json'
            await atomic(join(dir,file), await readRecord(effective.dir,file,1024 * 1024))
          }
          if (hash.test(archive.sourceHash)) {
            for (const ext of ['png','jpg']) {
              const file = 'source-' + archive.sourceHash + '.' + ext
              if ((await names(effective.dir)).includes(file)) {
                const bytes = await readRecord(effective.dir,file,16 * 1024 * 1024)
                if (digest(bytes) !== archive.sourceHash) throw Error('原图校验失败')
                await atomic(join(dir,file),bytes)
              }
            }
          }
        }
        delete archive.previous
        previous = revision(archive)
        await atomic(join(dir, filename(previous)), JSON.stringify(archive))
      }
      delete next.base
      await atomic(join(dir, 'pack.json'), JSON.stringify({...next, previous}))
    }
    try {
      if (operation === 'apply') await rm(join(dir, name), {force:true})
      await collect(dir)
    } catch {
      console.warn('动画版本操作已完成，暂时无法清理未引用的文件。')
    }
    return true
  } finally { await release() }
}
