import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { windowsExecutable } from './windows-build'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { artworkUrl, playbackUrl, interactionClip } from '../client/artwork'
import { frameDurationMs, isPreferences } from '../core/model'
import type { Engine } from './engine'

export function launchWindows(engine: Engine, root: string, closed: () => void) {
  let disposed = false
  let child: ChildProcessWithoutNullStreams | undefined
  let catalog = -1
  let lastCustom: string | undefined
  let blocked = false
  let dirty = false
  const publish = () => {
    if (disposed || !child || child.stdin.destroyed) return
    if (blocked) { dirty = true; return }
    dirty = false
    const { action, preferences, notice } = engine.snapshot()
    const changed = catalog !== engine.catalogRevision
    const custom = action.startsWith('custom_plugin:') ? engine.artwork(action.slice(14)) : undefined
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
    const customPack = custom && (changed || customKey !== lastCustom) ? {
      id: action, frames: custom.pack.frames, frameMs: frameDurationMs(custom.pack.fps), loops: custom.pack.loops,
      original: !!custom.pack.original, png: custom.bytes.toString('base64'),
    } : undefined
    lastCustom = customKey
    catalog = engine.catalogRevision
    blocked = !child.stdin.write(JSON.stringify({ action, preferences, notice, packs, customPack }) + '\n')
  }
  const finish = () => {
    if (disposed) return
    disposed = true
    engine.bus.off('change', publish)
    child?.kill()
    engine.setDesktopReady(false)
    closed()
  }
  void windowsExecutable(root).then((path) => {
    if (disposed) return
    child = spawn(path, [], { windowsHide: true, stdio: 'pipe' })
    child.stderr.on('data', (data) => console.warn('Windows 桌宠：', String(data).trim()))
    child.once('error', finish)
    child.once('close', finish)
    child.stdin.once('error', finish)
    child.stdin.on('drain', () => { blocked = false; if (dirty) publish() })
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (disposed) return
      if (line === 'window' || line === 'fullscreen') engine.setDesktopReady(true, line === 'fullscreen')
      else if (line === 'wake') engine.wake()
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
    console.warn('Windows 桌宠启动失败：', error.message)
    finish()
  })
  return finish
}
