import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { windowsExecutable } from './windows-build'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { artworkUrl, playbackUrl, interactionClip } from '../client/artwork'
import { frameDurationMs, isPreferences } from '../core/model'
import type { Engine } from './engine'

// Only retry a previously visible window. A broken binary or missing catalog
// should fall back to the in-app pet instead of starting a crash loop.
export function windowsCompanion(engine: Engine, root: string) {
  let current: ReturnType<typeof launchWindows> | undefined
  let stopped = false
  let lastRetry = -Infinity
  const closed = (wasReady: boolean) => {
    current = undefined
    const now = performance.now()
    if (stopped || engine.petClosed || !wasReady || now - lastRetry < 30_000) return
    lastRetry = now
    console.warn('Windows 桌面伙伴意外退出，正在重新打开独立窗口。')
    void open().catch(error => console.warn('桌面伙伴使用应用内显示：', error))
  }
  function open(): Promise<string> {
    if (stopped) return Promise.reject(new Error('桌面伙伴已停止'))
    current ??= launchWindows(engine, root, closed)
    return current.open()
  }
  return {
    open,
    stop() {
      stopped = true
      current?.stop()
    },
  }
}

export function launchWindows(engine: Engine, root: string, closed: (wasReady: boolean) => void) {
  let disposed = false
  let ready = false
  let child: ChildProcessWithoutNullStreams | undefined
  let catalog = -1
  let lastCustom: string | undefined
  let blocked = false
  let dirty = false
  let request = 0
  let pending: {promise:Promise<string>; resolve:(status:string)=>void; reject:(error:Error)=>void; timer:NodeJS.Timeout} | undefined
  let loading = false
  const publish = () => { void send().catch(finish) }
  async function send() {
    if (disposed || !child || child.stdin.destroyed) return
    if (blocked || loading) { dirty = true; return }
    dirty = false
    const { action, trial, preferences, notice, petClosed, inbox } = engine.snapshot()
    const changed = catalog !== engine.catalogRevision
    const custom = !petClosed && !preferences?.dock && action.startsWith('custom_plugin:') ? engine.artwork(action.slice(14)) : undefined
    const customKey = custom && action + '/' + custom.hash
    // Only transfer the custom strip currently on screen, even for large libraries.
    const packs = !changed ? undefined : engine.catalog().filter((p) => !p.id.startsWith('custom_plugin:')).map((p) => {
      const url = artworkUrl(p.id, p.url)
      const clip = interactionClip(url)
      const metadata = { id:p.id, frames:p.frames, frameMs:frameDurationMs(p.fps), loops:p.loops }
      const asset = (name: string) => join(root, 'lib', 'assets', basename(name))
      return {
        ...metadata,
        fallback: url !== p.url ? { ...metadata, file:asset(p.url), frameOrder:clip?.frames.map(i => i + clip.first) } : undefined,
        frameOrder: clip?.frames, storedFrames: clip?.count,
        original: !!p.original, file: asset(playbackUrl(url)),
      }
    })
    let bytes: Buffer | undefined
    if (custom && customKey !== lastCustom) {
      if ('load' in custom) {
        loading = true
        try { bytes = await custom.load() }
        catch { /* A missing revision falls back to idle. */ }
        finally { loading = false }
        if (disposed || child.stdin.destroyed) return
        if (dirty) { void publish(); return }
      } else bytes = custom.bytes
    }
    const customPack = custom && bytes ? {
      id: action, frames: custom.pack.frames, frameMs: frameDurationMs(custom.pack.fps), loops: custom.pack.loops,
      durationsMs: custom.pack.durationsMs, original: !!custom.pack.original, png: bytes.toString('base64'),
    } : undefined
    if (customKey !== lastCustom) lastCustom = customPack ? customKey : undefined
    catalog = engine.catalogRevision
    blocked = !child.stdin.write(JSON.stringify({ action, trial, preferences, notice, petClosed, inbox, openRequest:pending ? request : 0, packs, customPack }) + '\n')
  }
  const finish = (error = new Error('独立窗口已退出')) => {
    if (disposed) return
    disposed = true
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(error)
      pending = undefined
    }
    engine.bus.off('change', publish)
    child?.kill()
    engine.setDesktopReady(false)
    closed(ready)
  }
  void windowsExecutable(root).then((path) => {
    if (disposed) return
    child = spawn(path, [], { windowsHide: true, stdio: 'pipe' })
    child.stderr.on('data', (data) => console.warn('Windows 桌面伙伴：', String(data).trim()))
    child.once('error', finish)
    child.once('close', () => finish())
    child.stdin.once('error', finish)
    child.stdin.on('drain', () => { blocked = false; if (dirty) publish() })
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (disposed) return
      if (line.startsWith('trial ')) {
        const [,id,result] = line.split(' ')
        engine.reportTrial(id,result)
        return
      }
      if (pending && (line === 'ready '+request+' window' || line === 'ready '+request+' fullscreen')) {
        ready = true
        clearTimeout(pending.timer)
        pending.resolve(line.endsWith('fullscreen') ? 'fullscreen' : 'opened')
        pending = undefined
      }
      if (line === 'window' || line === 'fullscreen') {
        ready = true
        engine.setDesktopReady(true, line === 'fullscreen')
      }
      else if (line === 'close-pet') engine.setPetClosed(true)
      else if (line === 'wake') engine.wake()
      else if (line.startsWith('navigate ')) engine.requestUI(line.slice(9))
      else if (line.startsWith('dismiss ')) engine.dismissResult(line.slice(8))
      else if (line.startsWith('prefs ')) {
        try {
          const value: unknown = JSON.parse(line.slice(6))
          if (isPreferences(value)) engine.setPreferences(value)
        } catch { /* Incomplete child message. */ }
      }
    })
    engine.bus.on('change', publish)
    publish()
  }).catch((error) => {
    console.warn('Windows 桌面伙伴启动失败：', error.message)
    finish(error)
  })
  return {
    stop: () => finish(),
    open() {
      if (pending) return pending.promise
      if (disposed) return Promise.reject(new Error('独立窗口已退出'))
      request++
      let resolve!: (mode:string)=>void, reject!: (error:Error)=>void
      const promise = new Promise<string>((ok, fail) => { resolve = ok; reject = fail })
      const timer = setTimeout(() => finish(new Error('独立窗口启动超时')), 20000)
      pending = {promise,resolve,reject,timer}
      publish()
      return promise
    },
  }
}
