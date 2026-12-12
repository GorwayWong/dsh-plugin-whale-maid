import { readFile, readdir, lstat, mkdir } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { watch } from 'chokidar'
import { repositoryPack } from './skill-defaults'
import { processStrip } from '../forge/image-worker'
import {
  checkBinding,
  checkSpec,
  uploadSide,
  safeId,
  type Binding,
  type Pack,
} from './model'
import { digest } from '../forge/forge'
type Stamps = Map<string, string>
async function describe(path: string) {
  const stat = await lstat(path, {bigint:true})
  if (!stat.isFile()) throw Error('包文件无效')
  return {size:stat.size, stamp:[stat.ino,stat.size,stat.ctimeNs,stat.mtimeNs].join('/')}
}
async function unchanged(stamps: Stamps) {
  try {
    const result = await Promise.all([...stamps].map(async ([path, stamp]) => (await describe(path)).stamp === stamp))
    return result.every(Boolean)
  } catch { return false }
}
async function packReader(base: string, stamps?: Stamps) {
  if (!(await lstat(base)).isDirectory()) throw Error('包目录无效')
  return async (name: string, limit: number) => {
    const path = join(base, name), stat = await describe(path)
    if (stat.size > limit) throw Error('包文件无效')
    stamps?.set(path, stat.stamp)
    return readFile(path)
  }
}
export async function readPackFiles(base: string, id: string, filename = 'pack.json') {
  const file = await packReader(base)
  const manifest = await file(filename, 32768)
  return readManifestFiles(file, manifest, id)
}
async function readManifestFiles(file: Awaited<ReturnType<typeof packReader>>, manifest: Buffer, id: string, meta = JSON.parse(manifest.toString())) {
  const versioned = meta.format === 2
  if (versioned && ![meta.sha256, meta.bindingHash].every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)))
    throw Error('包版本无效')
  const files = [manifest, ...await Promise.all([
    file(versioned ? 'sheet-' + meta.sha256 + '.png' : 'sheet.png', meta.origin === 'upload' ? 1024 * 1024 : 131072),
    file(versioned ? 'binding-' + meta.bindingHash + '.json' : 'binding.json', 8192),
  ])]
  const spec = checkSpec(meta, meta.origin === 'upload'),
    binding = checkBinding(JSON.parse(files[2].toString()))
  if (
    !['placeholder', 'api', 'codex', 'upload'].includes(meta.origin) ||
    spec.id !== id ||
    binding.pluginId !== id ||
    digest(files[1]) !== meta.sha256 ||
    digest(files[2]) !== meta.bindingHash ||
    files[1].readUInt32BE(16) !== 64 * spec.frames ||
    files[1].readUInt32BE(20) !== 64
  )
    throw Error('校验失败')
  let original: Buffer | undefined
  if (typeof meta.originalHash === 'string' && /^[a-f0-9]{64}$/.test(meta.originalHash)) {
    const data = await file('original-' + meta.originalHash + '.png', 8 * 1024 * 1024).catch(() => undefined)
    if (data) {
      if (digest(data) === meta.originalHash && data.length >= 33 &&
          data.readUInt32BE(20) <= uploadSide(spec.frames) && data.readUInt32BE(20) >= 64 &&
          data.readUInt32BE(16) === data.readUInt32BE(20) * spec.frames) {
        original = data
      }
    }
  }
  const hash = digest(Buffer.concat(files)) + (original ? '-hd' : '')
  return { hash, spec, meta, original, files, binding }
}
type Entry = {
  pack: Pack
  binding: Binding
  hash: string
  imageKey: string
  load: () => Promise<Buffer>
}

export class PackManager {
  readonly entries = new Map<string, Entry>()
  readonly issues = new Set<string>()
  private readonly images = new Map<string, Buffer>()
  private readonly pending = new Map<string, Promise<Buffer>>()
  private readonly stamps = new Map<string, Stamps>()
  private readonly decoded = new Set<string>()
  private used = 0
  get cachedBytes() { return this.used }
  constructor(readonly directory: string, private readonly budget = 16 * 1024 * 1024) {}

  private async validate(bytes: Buffer, sha: string) {
    if (this.decoded.has(sha)) return
    await processStrip(bytes)
    if (this.decoded.size >= 256) this.decoded.delete(this.decoded.values().next().value!)
    this.decoded.add(sha)
  }

  private evict(key: string) {
    this.used -= this.images.get(key)?.length ?? 0
    this.images.delete(key)
  }
  private invalidate(id: string) {
    const old = this.entries.get(id)
    if (old) this.evict(old.imageKey)
    this.pending.delete(id)
  }

  // Retain identifiers only. Identical PNGs shared by several skills occupy one slot.
  private loader(id: string, hash: string, key: string, filename?: string) {
    return async () => {
      if (this.entries.get(id)?.hash !== hash) throw Error('动画版本已变化')
      const hit = this.images.get(key)
      if (hit) {
        this.images.delete(key)
        this.images.set(key, hit)
        return hit
      }
      const active = this.pending.get(id)
      if (active) return active
      const task = this.readBytes(id, key, filename).then(bytes => {
        if (this.entries.get(id)?.hash !== hash) throw Error('动画版本已变化')
        if (bytes.length <= this.budget && !this.images.has(key)) {
          while (this.used + bytes.length > this.budget && this.images.size)
            this.evict(this.images.keys().next().value!)
          this.images.set(key, bytes)
          this.used += bytes.length
        }
        return bytes
      })
      this.pending.set(id, task)
      try { return await task }
      finally { if (this.pending.get(id) === task) this.pending.delete(id) }
    }
  }

  private async readBytes(id: string, key: string, filename?: string) {
    if (!filename) {
      const item = await repositoryPack(id)
      if (item?.hash === key) return item.bytes
    } else {
      const file = await packReader(join(this.directory, id))
      const bytes = await file(filename, 8 * 1024 * 1024)
      if (digest(bytes) === key) return bytes
    }
    throw Error('动画版本已变化')
  }

  private loading: Promise<unknown> = Promise.resolve()
  reload(ids?: Iterable<string>) {
    const affected = ids && new Set([...ids].filter(safeId))
    const next = this.loading.then(() => this.readDirectory(affected))
    this.loading = next.catch(() => {})
    return next
  }

  private async readDirectory(affected?: Set<string>) {
    const changed: string[] = []
    if (!affected) {
      await mkdir(this.directory, { recursive: true })
      const folders = await readdir(this.directory, { withFileTypes: true })
      affected = new Set([...this.entries.keys(), ...this.issues])
      for (const d of folders) if (d.isDirectory() && safeId(d.name)) affected.add(d.name)
    }
    for (const id of affected) {
      const base = join(this.directory, id)
      try {
        const stamps: Stamps = new Map()
        const file = await packReader(base, stamps)
        const previousStamps = this.stamps.get(id)
        if (previousStamps && await unchanged(previousStamps)) continue
        this.stamps.delete(id)
        const manifest = await file('pack.json', 32768)
        const metadata = JSON.parse(manifest.toString())
        const previous = this.entries.get(id)
        if (metadata.useDefault) {
          const preset = await repositoryPack(id)
          if (!preset) throw Error('仓库动画不存在')
          if (previous?.hash !== preset.hash) {
            this.invalidate(id)
            this.entries.set(id, {
              hash: preset.hash, binding: preset.binding, imageKey:preset.hash,
              load: this.loader(id, preset.hash, preset.hash),
              pack:{...preset.pack, url:'api/whale-pet/sheet?' + new URLSearchParams({id, v:preset.hash})},
            })
            changed.push(id)
          }
        } else {
          const {hash, spec, meta, original, files, binding} = await readManifestFiles(file, manifest, id, metadata)
          if (previous?.hash !== hash) {
            await this.validate(files[1], meta.sha256)
            if (original) await this.validate(original, meta.originalHash)
            this.invalidate(id)
            const imageKey = original ? meta.originalHash : meta.sha256
            const filename = original ? 'original-' + imageKey + '.png'
              : meta.format === 2 ? 'sheet-' + imageKey + '.png' : 'sheet.png'
            this.entries.set(id, {
              pack: {...spec, original: !!original, origin: meta.origin,
                url:'api/whale-pet/sheet?' + new URLSearchParams({id, v:hash})},
              binding, hash, imageKey, load: this.loader(id, hash, imageKey, filename),
            })
            changed.push(id)
          }
          // A missing HD strip may reappear without a manifest change.
          if (!meta.originalHash || original) this.stamps.set(id, stamps)
        }
        this.issues.delete(id)
      } catch (error) {
        this.stamps.delete(id)
        const missing = error as NodeJS.ErrnoException & {path?:string}
        if (missing.code === 'ENOENT' && (missing.path === base ||
            (/^skill-[a-f0-9]{24}$/.test(id) && missing.path === join(base, 'pack.json')))) {
          this.invalidate(id)
          if (this.entries.delete(id)) changed.push(id)
          this.issues.delete(id)
        } else this.issues.add(id)
      }
    }
    return changed
  }
}
export async function PackWatcher(
  manager: PackManager,
  notify: (ids: string[]) => void,
) {
  let queued = Promise.resolve(),
    timer: ReturnType<typeof setTimeout> | undefined,
    closed = false
  await mkdir(manager.directory, { recursive: true })
  const watcher = watch(manager.directory, {
    depth: 2,
    // Native filesystem events also avoid polling every draft on macOS.
    usePolling: false,
    ignored: (path, stat) => !!stat?.isFile() && !/^(pack\.json|(?:sheet|binding|original)(?:-[a-f0-9]{64})?\.(?:png|json))$/.test(basename(path)),
    followSymlinks: false,
    ignoreInitial: true,
  })
  const dirty = new Set<string>()
  function schedule(_event: string, path: string) {
    const [id] = relative(manager.directory, path).split(sep)
    if (!safeId(id)) return
    dirty.add(id)
    clearTimeout(timer)
    timer = setTimeout(() => {
      queued = queued
        .then(async () => {
          if (closed || !dirty.size) return
          const affected = [...dirty]
          dirty.clear()
          const changes = await manager.reload(affected)
          if (changes.length && !closed) notify(changes)
        })
        .catch(() => {})
    }, 65)
  }
  watcher.on('all', schedule)
  await new Promise<void>((ok, fail) => {
    watcher.once('ready', ok)
    watcher.once('error', fail)
  })
  await manager.reload()
  return async () => {
    closed = true
    clearTimeout(timer)
    await watcher.close()
    await queued
  }
}
