import { readFile, readdir, lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { watch } from 'chokidar'
import { repositoryPack } from './skill-defaults'
import { PNG } from 'pngjs'
import {
  checkBinding,
  checkSpec,
  safeId,
  type Binding,
  type Pack,
} from './model'
import { digest } from '../forge/forge'
async function packReader(base: string) {
  if (!(await lstat(base)).isDirectory()) throw Error('包目录无效')
  return async (name: string, limit: number) => {
    const path = join(base, name), stat = await lstat(path)
    if (!stat.isFile() || stat.size > limit) throw Error('包文件无效')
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
    file(versioned ? 'sheet-' + meta.sha256 + '.png' : 'sheet.png', 131072),
    file(versioned ? 'binding-' + meta.bindingHash + '.json' : 'binding.json', 8192),
  ])]
  const spec = checkSpec(meta),
    binding = checkBinding(JSON.parse(files[2].toString()))
  if (
    !['placeholder', 'api', 'codex'].includes(meta.origin) ||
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
          data.readUInt32BE(20) <= 1024 && data.readUInt32BE(20) >= 64 &&
          data.readUInt32BE(16) === data.readUInt32BE(20) * spec.frames) {
        original = data
      }
    }
  }
  const hash = digest(Buffer.concat(files)) + (original ? '-hd' : '')
  return { hash, spec, meta, original, files, binding }
}
export class PackManager {
  entries = new Map<
    string,
    { pack: Pack; binding: Binding; hash: string; bytes: Buffer }
  >()
  issues = new Set<string>()
  constructor(readonly directory: string) {}
  private loading: Promise<unknown> = Promise.resolve()
  reload() {
    const next = this.loading.then(() => this.readDirectory())
    this.loading = next.catch(() => {})
    return next
  }
  private async readDirectory() {
    await mkdir(this.directory, { recursive: true })
    const changed: string[] = []
    const folders = await readdir(this.directory, { withFileTypes: true })
    const found = new Set<string>()
    for (const d of folders) {
      if (!d.isDirectory() || !safeId(d.name)) continue
      found.add(d.name)
      try {
        const base = join(this.directory, d.name)
        const file = await packReader(base)
        const manifest = await file('pack.json', 32768)
        const metadata = JSON.parse(manifest.toString())
        if (metadata.useDefault) {
          const preset = await repositoryPack(d.name)
          if (!preset) throw Error('仓库动画不存在')
          if (this.entries.get(d.name)?.hash !== preset.hash) {
            this.entries.set(d.name, {...preset, pack:{...preset.pack,
              url:'api/whale-pet/sheet?' + new URLSearchParams({id:d.name, v:preset.hash})}})
            changed.push(d.name)
          }
          this.issues.delete(d.name)
          continue
        }
        const { hash, spec, meta, original, files, binding } = await readManifestFiles(file, manifest, d.name, metadata)
        if (this.entries.get(d.name)?.hash !== hash) {
          // Identical verified bytes have already been decoded on an earlier reload.
          // The manifest hash includes the digest of the original strip.
          PNG.sync.read(files[1])
          if (original) PNG.sync.read(original)
          this.entries.set(d.name, {
            pack: {
              ...spec,
              original: !!original,
              origin: meta.origin,
              url:
                'api/whale-pet/sheet?id=' +
                encodeURIComponent(d.name) +
                '&v=' +
                hash,
            },
            binding,
            bytes: original ?? files[1],
            hash,
          })
          changed.push(d.name)
        }
        this.issues.delete(d.name)
      } catch (error) {
        const missing = error as NodeJS.ErrnoException & {path?:string}
        if (/^skill-[a-f0-9]{24}$/.test(d.name) && missing.code === 'ENOENT' &&
            missing.path === join(this.directory, d.name, 'pack.json')) {
          if (this.entries.delete(d.name)) changed.push(d.name)
          this.issues.delete(d.name)
          continue
        }
        this.issues.add(d.name)
      }
    }
    for (const id of this.entries.keys())
      if (!found.has(id)) {
        this.entries.delete(id)
        changed.push(id)
      }
    for (const id of this.issues) if (!found.has(id)) this.issues.delete(id)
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
    usePolling: process.platform === 'darwin',
    interval: 120,
    followSymlinks: false,
    ignoreInitial: true,
  })
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      queued = queued
        .then(async () => {
          if (closed) return
          const ids = await manager.reload()
          if (ids.length && !closed) notify(ids)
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
