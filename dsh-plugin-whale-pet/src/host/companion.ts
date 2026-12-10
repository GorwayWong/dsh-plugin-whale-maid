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
  let active: { ready: Promise<void>; stop: () => void } | undefined
  let disposed = false
  return {
    async open() {
      if (disposed) throw Error('桌面伙伴插件已关闭')
      if (active) {
        await active.ready
        return 'already-open'
      }
      const child = spawn(join(root, 'lib/whale-pet-mac'), ['--host-pid=' + process.pid], {
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const lines = createInterface({ input: child.stdout })
      const ready = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(Error('桌面伙伴启动超时'))
          child.kill()
        }, 15000)
        lines.on('line', (line) => {
          if (line !== 'ready' || disposed) return
          clearTimeout(timeout)
          engine.setDesktopReady(true)
          resolve()
        })
        child.once('error', reject)
        child.once('close', () => {
          clearTimeout(timeout)
          active = undefined
          engine.setDesktopReady(false)
          reject(Error('桌面伙伴窗口已退出'))
        })
      })
      active = { ready, stop: () => child.kill() }
      await ready
      return 'opened'
    },
    stop() {
      disposed = true
      active?.stop()
    },
  }
}
export async function startCompanion(engine: Engine, launchWindows?: () => Promise<string>) {
  const token = randomBytes(32).toString('hex')
  let streams = 0
  const server = createServer((req, res) => {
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
    if (native && req.method === 'GET' && path !== 'events') {
      if (path.startsWith('custom-sheet?')) {
        const query = new URLSearchParams(path.slice('custom-sheet?'.length))
        const item = engine.artwork(query.get('id') ?? '')
        if (!item || item.hash !== query.get('v')) { res.writeHead(404).end(); return }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' }).end(item.bytes)
        return
      }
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
    let last = -1
    const send = () => {
      const include = last !== engine.catalogRevision
      last = engine.catalogRevision
      res.write(
        'data: ' +
          JSON.stringify({
            ...engine.snapshot(),
            packs: include
              ? engine.catalog().map((p) => ({
                  ...p,
                  url: p.id.startsWith('custom_plugin:')
                    ? native ? 'custom-sheet?' + p.url.split('?')[1] : 'data:image/png;base64,' +
                      engine.artwork(p.id.slice(14))
                        ?.bytes.toString('base64')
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
    res.once('close', () => {
      engine.bus.off('change', send)
      if (--streams === 0) engine.setCompanionConnected(false)
    })
  })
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
