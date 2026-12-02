import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { Engine } from './engine'
export async function startCompanion(engine: Engine) {
  const token = randomBytes(32).toString('hex')
  const server = createServer((req, res) => {
    const auth = Buffer.from(req.headers.authorization ?? ''),
      expected = Buffer.from('Bearer ' + token)
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
      res.writeHead(403).end()
      return
    }
    if (req.method === 'POST' && req.url?.startsWith('/dismiss/')) {
      engine.dismissResult(req.url.slice('/dismiss/'.length))
      res.writeHead(204).end()
      return
    }
    if (req.url !== '/events' || req.method !== 'GET') {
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
              ? engine
                  .catalog()
                  .map((p) => ({
                    ...p,
                    url: p.id.startsWith('custom_plugin:')
                      ? 'data:image/png;base64,' +
                        engine.manager.entries
                          .get(p.id.slice(14))
                          ?.bytes.toString('base64')
                      : p.url,
                  }))
              : undefined,
          }) +
          '\n\n',
      )
    }
    send()
    engine.bus.on('change', send)
    res.once('close', () => engine.bus.off('change', send))
  })
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', ok)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('本地伴侣启动失败')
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
