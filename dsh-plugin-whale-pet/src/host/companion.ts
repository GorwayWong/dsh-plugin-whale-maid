import { macExecutable } from '../../companion/mac-binary.mjs'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { root as packageRoot } from '../forge/forge'
import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { isPreferences } from '../core/model'
import type { Engine } from './engine'
export function macCompanion(engine: Engine, root: string) {
  let active: { ready: Promise<void>; exited: Promise<void>; stop: () => void } | undefined
  let retiring: Promise<void> | undefined
  let release: NodeJS.Timeout | undefined
  // Leave time to persist the window position and coalesce a quick reopen.
  // Docking, quiet mode and fullscreen occlusion never trigger this event.
  function onClosed(closed: boolean) {
    clearTimeout(release)
    if (!closed || !active) return
    const closing = active
    release = setTimeout(() => {
      if (active !== closing || !engine.petClosed) return
      retiring = active.exited
      active.stop()
    }, 600)
    release.unref()
  }
  engine.bus.on('pet-closed', onClosed)
  let binary: Promise<string> | undefined
  let disposed = false
  return {
    async open() {
      if (disposed) throw Error('桌面伙伴插件已关闭')
      const file = await (binary ??= macExecutable(root).catch(error => {
        binary = undefined
        throw error
      }))
      // Never let an old child's close handler reset a replacement's ready state.
      if (retiring) await retiring
      if (disposed || engine.petClosed) throw Error('桌面伙伴已关闭')
      if (active) {
        await active.ready
        return 'already-open'
      }
      const child = spawn(file, ['--host-pid=' + process.pid], {
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const lines = createInterface({ input: child.stdout })
      const exited = new Promise<void>(resolve => child.once('close', () => {
        active = undefined
        retiring = undefined
        engine.macCovered = false
        engine.macPageHidden = false
        engine.setDesktopReady(false)
        resolve()
      }))
      const ready = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(Error('桌面伙伴启动超时'))
          child.kill()
        }, 15000)
        lines.on('line', (line) => {
          if (disposed || retiring) return
          if (line === 'covered' || line === 'visible') {
            engine.macCovered = line === 'covered'
            return
          }
          if (line === 'page-hidden' || line === 'page-visible') {
            engine.macPageHidden = line === 'page-hidden'
            return
          }
          if (line !== 'ready') return
          clearTimeout(timeout)
          engine.setDesktopReady(true)
          resolve()
        })
        child.once('error', reject)
        child.once('close', () => {
          clearTimeout(timeout)
          reject(Error('桌面伙伴窗口已退出'))
        })
      })
      active = { ready, exited, stop: () => child.kill() }
      await ready
      return 'opened'
    },
    stop() {
      disposed = true
      clearTimeout(release)
      engine.bus.off('pet-closed', onClosed)
      active?.stop()
    },
  }
}
export function companionServer(engine: Engine, token: string, launchWindows?: () => Promise<string>) {
  let streams = 0
  return createServer((req, res) => {
    const auth = Buffer.from(req.headers.authorization ?? ''),
      expected = Buffer.from('Bearer ' + token)
    const prefix = '/native/' + token + '/'
    const native = req.url?.startsWith(prefix)
    const path = native ? req.url!.slice(prefix.length) : ''
    if (
      !native &&
      (auth.length !== expected.length || !timingSafeEqual(auth, expected))
    ) {
      res.writeHead(403).end()
      return
    }
    if (launchWindows && !native && req.method === 'POST' && req.url === '/launch') {
      engine.setPetClosed(false)
      void launchWindows().then(() => res.writeHead(204).end(), () => res.writeHead(503).end())
      return
    }
    const assetPath = native ? path : req.url?.slice(1)
    if (req.method === 'GET' && assetPath?.startsWith('custom-sheet?')) {
      const query = new URLSearchParams(assetPath.slice('custom-sheet?'.length))
      void engine.sheet(query.get('id') ?? '', query.get('v')).then(bytes => {
        if (!bytes) { res.writeHead(404).end(); return }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' }).end(bytes)
      })
      return
    }
    if (native && req.method === 'GET' && path !== 'events') {
      const files: Record<string, [string, string]> = {
        'index.html': ['companion/native.html', 'text/html; charset=utf-8'],
        'native.js': ['companion/native.js', 'text/javascript'],
        'companion.js': ['lib/companion.js', 'text/javascript'],
      }
      const file = /^assets\/[a-zA-Z0-9_-]+\.png$/.test(path)
        ? ['lib/' + path, 'image/png']
        : Object.hasOwn(files, path) && files[path]
      if (!file) {
        res.writeHead(404).end()
        return
      }
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
      const revisioned = /^assets\/[a-zA-Z0-9_-]+-[a-f0-9]{12}(?:-poses)?\.png$/.test(path)
      res.setHeader('Cache-Control', revisioned ? 'private, max-age=86400, immutable' : 'no-store')
      res.setHeader('Content-Type', file[1])
      const stream = createReadStream(join(packageRoot, file[0]))
      stream.on('error', () => res.writeHead(404).end())
      stream.pipe(res)
      return
    }
    const route = native ? '/' + path : req.url
    if (req.method === 'POST' && route?.startsWith('/navigate/')) {
      res.writeHead(engine.requestUI(route.slice('/navigate/'.length)) ? 204 : 409).end()
      return
    }
    if (req.method === 'POST' && route === '/preferences') {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk
        if (body.length > 1024) req.destroy()
      })
      req.on('end', () => {
        try {
          const value = JSON.parse(body)
          if (!isPreferences(value)) throw Error()
          engine.setPreferences(value)
          res.writeHead(204).end()
        } catch {
          res.writeHead(400).end()
        }
      })
      return
    }
    if (req.method === 'POST' && route === '/close-pet') {
      engine.setPetClosed(true)
      res.writeHead(204).end()
      return
    }
    if (req.method === 'POST' && route?.startsWith('/trial/')) {
      const [, , id, result] = route.split('/')
      engine.reportTrial(id, result)
      res.writeHead(204).end()
      return
    }
    if (req.method === 'POST' && route === '/wake') {
      engine.wake()
      res.writeHead(204).end()
      return
    }
    if (req.method === 'POST' && route?.startsWith('/dismiss/')) {
      engine.dismissResult(route.slice('/dismiss/'.length))
      res.writeHead(204).end()
      return
    }
    if (route !== '/events' || req.method !== 'GET') {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
    })
    let last = -1, blocked = false, dirty = false
    const drain = () => {
      blocked = false
      if (dirty) send()
    }
    const send = () => {
      if (blocked) { dirty = true; return }
      dirty = false
      const include = last !== engine.catalogRevision
      last = engine.catalogRevision
      blocked = !res.write(
        'data: ' +
          JSON.stringify({
            ...engine.snapshot(),
            packs: include
              ? engine.catalog().map((p) => ({
                  ...p,
                  url: p.id.startsWith('custom_plugin:')
                    ? 'custom-sheet?' + p.url.split('?')[1]
                    : p.url,
                }))
              : undefined,
          }) +
          '\n\n',
      )
    }
    if (++streams === 1) engine.setCompanionConnected(true)
    send()
    engine.bus.on('change', send)
    res.on('drain', drain)
    res.once('close', () => {
      engine.bus.off('change', send)
      res.off('drain', drain)
      if (--streams === 0) engine.setCompanionConnected(false)
    })
  })
}
export async function startCompanion(engine: Engine, launchWindows?: () => Promise<string>) {
  const token = randomBytes(32).toString('hex')
  const server = companionServer(engine, token, launchWindows)
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', ok)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('本地桌面伙伴启动失败')
  const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'whale-pet')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'companion-' + process.pid + '.json')
  try {
    await writeFile(file, JSON.stringify({ port: address.port, token }), {
      flag: 'wx',
      mode: 0o600,
    })
  } catch (e) {
    server.close()
    throw e
  }
  return async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(file, { force: true })
  }
}
