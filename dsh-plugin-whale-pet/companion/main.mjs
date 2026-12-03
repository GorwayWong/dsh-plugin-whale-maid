import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { readFile, readdir, writeFile } from 'node:fs/promises'
const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'whale-pet'),
  here = dirname(fileURLToPath(import.meta.url))
app.setPath('userData', join(dir, 'companion-profile'))
let win, latest, postAction, rendererReady = false, shown = false
function present() {
  if (!rendererReady || !latest || win.isDestroyed()) return
  win.webContents.send('whale:frame', latest)
  if (!shown) {
    shown = true
    win.showInactive()
    process.send?.('ready')
  }
}
process.on('disconnect', () => app.quit())
const stop = new AbortController()
async function connect() {
  const files = (await readdir(dir)).filter((n) =>
    /^companion-\d+\.json$/.test(n),
  )
  const preferred = process.argv
    .find((s) => /^--host-pid=\d+$/.test(s))
    ?.split('=')[1]
  for (const f of files.filter(
    (n) => !preferred || n === 'companion-' + preferred + '.json',
  )) {
    try {
      const { port, token } = JSON.parse(await readFile(join(dir, f), 'utf8'))
      if (
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        !/^\w{64}$/.test(token)
      )
        continue
      const response = await fetch('http://127.0.0.1:' + port + '/events', {
        headers: { Authorization: 'Bearer ' + token },
        signal: stop.signal,
        redirect: 'error',
      })
      if (!response.ok) continue
      postAction = async (path) => {
        const result = await fetch('http://127.0.0.1:' + port + path, {
          method: 'POST', headers: { Authorization: 'Bearer ' + token },
          signal: stop.signal, redirect: 'error',
        })
        if (!result.ok) throw Error('桌宠请求失败')
      }
      let pending = ''
      for await (const bytes of response.body) {
        pending += Buffer.from(bytes).toString()
        let end
        while ((end = pending.indexOf('\n\n')) >= 0) {
          const data = pending.slice(0, end)
          pending = pending.slice(end + 2)
          if (!data.startsWith('data: ')) continue
          const frame = JSON.parse(data.slice(6))
          latest = {
            ...frame,
            packs: frame.packs
              ? frame.packs.map((p) => ({
                  ...p,
                  url: p.url.startsWith('plugins/dsh-plugin-whale-pet/assets/')
                    ? '../lib/assets/' + p.url.split('/').pop()
                    : p.url,
                }))
              : (latest?.packs ?? []),
          }
          present()
        }
      }
      app.quit()
      return
    } catch {
      if (stop.signal.aborted) return
    }
  }
  throw Error('没有可连接的 Host。请先启用桌面伴侣事件流。')
}
app
  .whenReady()
  .then(async () => {
    const pos = JSON.parse(
      await readFile(join(dir, 'window.json'), 'utf8').catch(() => '{}'),
    )
    const area = screen.getDisplayNearestPoint({
      x: Number(pos.x) || 0,
      y: Number(pos.y) || 0,
    }).workArea
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi))
    win = new BrowserWindow({
      show: false,
      acceptFirstMouse: true,
      width: 266,
      height: 282,
      x: clamp(
        Number.isFinite(pos.x) ? pos.x : area.x + area.width - 266,
        area.x,
        area.x + area.width - 266,
      ),
      y: clamp(
        Number.isFinite(pos.y) ? pos.y : area.y + area.height - 282,
        area.y,
        area.y + area.height - 282,
      ),
      transparent: true,
      frame: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      webPreferences: {
        preload: join(here, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    })
    win.setIgnoreMouseEvents(true, { forward: true })
    win.webContents.on('render-process-gone', () => app.quit())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    ipcMain.on('whale:ready', (e) => {
      if (e.sender !== win.webContents) return
      rendererReady = true
      present()
    })
    ipcMain.on('whale:preferences', (e, p) => {
      if (e.sender === win.webContents) process.send?.(p)
    })
    ipcMain.on('whale:wake', (e) => {
      if (e.sender === win.webContents) postAction?.('/wake').catch(console.warn)
    })
    ipcMain.handle('whale:dismiss', (e, id) => {
      if (e.sender !== win.webContents || typeof id !== 'string' || !postAction)
        throw Error('无法关闭提醒')
      return postAction('/dismiss/' + encodeURIComponent(id))
    })
    ipcMain.on('whale:pass', (e, v) => {
      if (e.sender === win.webContents)
        win.setIgnoreMouseEvents(v === true, { forward: true })
    })
    ipcMain.on('whale:move', (e, dx, dy) => {
      if (e.sender !== win.webContents || ![dx, dy].every(Number.isFinite))
        return
      const [x, y] = win.getPosition()
      const bounds = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      win.setPosition(
        clamp(Math.round(x + dx), bounds.x, bounds.x + bounds.width - 266),
        clamp(Math.round(y + dy), bounds.y, bounds.y + bounds.height - 282),
      )
    })
    win.on('moved', () => {
      const [x, y] = win.getPosition()
      void writeFile(join(dir, 'window.json'), JSON.stringify({ x, y })).catch(
        () => {},
      )
    })
    win.on('closed', () => {
      stop.abort()
      app.quit()
    })
    await win.loadFile(join(here, 'index.html'))
    try {
      await connect()
    } catch (e) {
      console.error(e.message)
      app.quit()
    }
  })
  .catch((e) => {
    console.error(e.message)
    app.quit()
  })
