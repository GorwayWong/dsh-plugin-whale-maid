import { readFile, readdir, lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { watch } from 'chokidar'
import { PNG } from 'pngjs'
import {
  checkBinding,
  checkSpec,
  safeId,
  type Binding,
  type Pack,
} from './model'
import { digest } from '../forge/forge'
export class PackManager {
  entries = new Map<
    string,
    { pack: Pack; binding: Binding; hash: string; bytes: Buffer }
  >()
  issues = new Set<string>()
  constructor(readonly directory: string) {}
  async reload() {
    await mkdir(this.directory, { recursive: true })
    const changed: string[] = []
    const folders = await readdir(this.directory, { withFileTypes: true })
    const found = new Set<string>()
    for (const d of folders) {
      if (!d.isDirectory() || !safeId(d.name)) continue
      found.add(d.name)
      try {
        const base = join(this.directory, d.name)
        const files = await Promise.all(
          ['pack.json', 'sheet.png', 'binding.json'].map(async (f) => {
            const p = join(base, f),
              s = await lstat(p)
            if (!s.isFile() || s.size > (f === 'sheet.png' ? 131072 : 8192))
              throw Error('包文件无效')
            return readFile(p)
          }),
        )
        const meta = JSON.parse(files[0].toString()),
          spec = checkSpec(meta),
          binding = checkBinding(JSON.parse(files[2].toString()))
        if (
          !['placeholder', 'api', 'codex'].includes(meta.origin) ||
          spec.id !== d.name ||
          binding.pluginId !== d.name ||
          digest(files[1]) !== meta.sha256 ||
          digest(files[2]) !== meta.bindingHash ||
          files[1].readUInt32BE(16) !== 64 * spec.frames ||
          files[1].readUInt32BE(20) !== 64
        )
          throw Error('校验失败')
        PNG.sync.read(files[1])
        const hash = digest(Buffer.concat(files))
        if (this.entries.get(d.name)?.hash !== hash) {
          this.entries.set(d.name, {
            pack: {
              ...spec,
              origin: meta.origin,
              url:
                'api/whale-pet/sheet?id=' +
                encodeURIComponent(d.name) +
                '&v=' +
                hash,
            },
            binding,
            bytes: files[1],
            hash,
          })
          changed.push(d.name)
        }
        this.issues.delete(d.name)
      } catch {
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
