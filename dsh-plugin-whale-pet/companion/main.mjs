import { app, BrowserWindow, Menu, ipcMain, screen, protocol } from 'electron'
import { fitPet, watchDisplays } from './display.mjs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { readFile, readdir, writeFile } from 'node:fs/promises'
// Keep the loopback credential in the main process, even for custom sprites.
protocol.registerSchemesAsPrivileged([{
  scheme:'whale-art', privileges:{standard:true, secure:true, supportFetchAPI:true, corsEnabled:true},
}])
let fetchSheet
const dir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'whale-pet'),
  here = dirname(fileURLToPath(import.meta.url))
app.setPath('userData', join(dir, 'companion-profile'))
let win, latest, postAction, rendererReady = false, shown = false
function present(withCatalog = true) {
  if (!rendererReady || !latest || win.isDestroyed()) return
  win.webContents.send('whale:frame', withCatalog ? latest : {...latest, packs:undefined})
  if (latest.petClosed) {
    win.hide()
    return
  }
  if (!win.isVisible()) win.showInactive()
  if (!shown) {
    shown = true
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
      fetchSheet = (query, signal) => fetch('http://127.0.0.1:' + port + '/custom-sheet?' + query, {
        headers: {Authorization:'Bearer ' + token}, redirect:'error', signal,
      })
      postAction = async (path, data) => {
        const result = await fetch('http://127.0.0.1:' + port + path, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: data && JSON.stringify(data),
          signal: stop.signal, redirect: 'error',
        })
        if (!result.ok) throw Error('桌面伙伴请求失败')
      }
      const decoder = new TextDecoder()
      let pending = ''
      for await (const bytes of response.body) {
        pending += decoder.decode(bytes, {stream:true})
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
                    : p.url.startsWith('custom-sheet?') ? 'whale-art://local/' + p.url : p.url,
                }))
              : (latest?.packs ?? []),
          }
          present(!!frame.packs)
        }
      }
      app.quit()
      return
    } catch {
      if (stop.signal.aborted) return
    }
  }
  throw Error('没有可连接的 Host。请先启用桌面伙伴事件流。')
}
app
  .whenReady()
  .then(async () => {
    protocol.handle('whale-art', async request => {
      const url = new URL(request.url)
      if (!fetchSheet || request.method !== 'GET' || url.host !== 'local' || url.pathname !== '/custom-sheet')
        return new Response(null,{status:404})
      const response = await fetchSheet(url.searchParams.toString(), request.signal)
      return new Response(response.body, {status: response.status, headers:{
        'Content-Type':'image/png','Access-Control-Allow-Origin':'*',
        'Cache-Control':response.ok ? 'private, max-age=86400' : 'no-store',
      }})
    })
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
      if (e.sender === win.webContents) postAction?.('/preferences', p).catch(console.warn)
    })
    ipcMain.on('whale:trial', (e, id, failed) => {
      if (e.sender === win.webContents && typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id))
        postAction?.('/trial/' + id + '/' + (failed ? 'failed' : 'desktop')).catch(console.warn)
    })
    ipcMain.on('whale:wake', (e) => {
      if (e.sender === win.webContents) postAction?.('/wake').catch(console.warn)
    })
    ipcMain.handle('whale:menu', (e, prefs) => {
      if (e.sender !== win.webContents) return null
      return new Promise(resolve => {
        const menu = Menu.buildFromTemplate([
          { label:'调整大小', submenu:['小 · 2×', '标准 · 3×', '大 · 4×'].map((label, index) => {
            const scale = index + 2
            return { label, type:'radio', checked:prefs.scale === scale, click:() => resolve(`scale-${scale}`) }
          }) },
          { label:'工作提醒气泡', type:'checkbox', checked:!!prefs.bubbles, click:() => resolve('bubbles') },
          { label:'鲸鱼信箱',click:()=>resolve('inbox') },
          { label:'专注模式',type:'checkbox',checked:!!prefs.focus && !!prefs.bubbles,click:()=>resolve('focus') },
          { label:prefs.quietUntil>Date.now()?'结束休息':'安静 30 分钟',click:()=>resolve('quiet') },
          { label:prefs.dock?'恢复显示':'贴边收起',click:()=>resolve('dock') },
          { label:'动作工坊',click:()=>resolve('workshop') },
          { label:'桌宠设置',click:()=>resolve('settings') },
          { label:'互动音效', type:'checkbox', checked:!!prefs.sound, click:() => resolve('sound') },
          { type:'separator' },
          { label:'关闭桌面伙伴', click:() => resolve('close') },
        ])
        menu.popup({window:win, callback:() => setImmediate(() => resolve(null))})
      })
    })
    ipcMain.handle('whale:navigate',(e,id)=>{
      if(e.sender!==win.webContents || !postAction || typeof id!=='string' || !/^[a-z0-9-]+$/.test(id))throw Error('请到 DSH 查看')
      return postAction('/navigate/'+id)
    })
    let dockSide = ''
    watchDisplays(screen,win,()=>dockSide)
    ipcMain.on('whale:dock',(e,side,reset)=>{
      if(e.sender!==win.webContents)return
      const b=win.getBounds()
      const a=(reset?screen.getPrimaryDisplay():screen.getDisplayMatching(b)).workArea
      dockSide = reset ? '' : side
      if (reset) {
        b.x = a.x+a.width-b.width-24
        b.y = a.y+a.height-b.height-24
      }
      const {x,y} = fitPet(b,a,dockSide)
      win.setPosition(x,y)
    })
    ipcMain.handle('whale:drop',e=>{
      if(e.sender!==win.webContents)return ''
      const b=win.getBounds(),a=screen.getDisplayMatching(b).workArea
      return b.x-a.x<=16?'left':a.x+a.width-b.x-b.width<=16?'right':''
    })
    ipcMain.handle('whale:close-pet', (e) => {
      if (e.sender !== win.webContents || !postAction) throw Error('无法关闭桌面伙伴')
      return postAction('/close-pet')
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
      const b = win.getBounds()
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      const {x,y} = fitPet({...b,x:b.x+dx,y:b.y+dy},area)
      win.setPosition(x,y)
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
