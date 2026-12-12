import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { launchWindows, windowsCompanion } from '../src/host/windows'
import type {Engine} from '../src/host/engine'
import { spawn } from 'node:child_process'

vi.mock('../src/host/windows-build',()=>({windowsExecutable:async()=>'fixture.exe'}))
vi.mock('node:child_process',()=>({spawn:vi.fn()}))

it('并发打开共用请求，重新显示等待新的原生回执，提前退出报告失败', async () => {
  const child = Object.assign(new EventEmitter(),{
    stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill:vi.fn(),
  })
  vi.mocked(spawn).mockReturnValue(child as never)
  const engine = {catalogRevision:0,bus:new EventEmitter(),snapshot:()=>({action:'idle'}),catalog:()=>[],setDesktopReady:vi.fn()}
  const closed = vi.fn()
  const window = launchWindows(engine as unknown as Engine,'fixture',closed)
  const first = window.open()
  expect(window.open()).toBe(first)
  await vi.waitFor(()=>expect(child.stdin.readableLength).toBeGreaterThan(0))
  expect(JSON.parse(child.stdin.read().toString()).openRequest).toBe(1)
  child.stdout.write('ready 1 window\n')
  await expect(first).resolves.toBe('opened')
  const next = window.open()
  child.stdout.write('ready 1 window\nready 2 fullscreen\n')
  await expect(next).resolves.toBe('fullscreen')
  const last = window.open()
  child.emit('close',1)
  await expect(last).rejects.toThrow('独立窗口已退出')
  expect(closed).toHaveBeenCalledTimes(1)
})

it('向原生窗口发送上传动画的逐帧时长', async () => {
  const child = Object.assign(new EventEmitter(), {
    stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill:vi.fn(),
  })
  vi.mocked(spawn).mockReturnValue(child as never)
  const durationsMs = [70,210]
  const engine = {
    bus:new EventEmitter(), catalogRevision:1, catalog:()=>[], setDesktopReady:vi.fn(),
    snapshot:()=>({action:'custom_plugin:demo',trial:'sample'}), reportTrial:vi.fn(),
    artwork:()=>({hash:'abc',pack:{frames:2,fps:7,loops:0,durationsMs,original:true},bytes:Buffer.from('test')}),
  }
  const win = launchWindows(engine as unknown as Engine,'fixture',vi.fn())
  try {
    const opened = win.open()
    await vi.waitFor(()=>expect(child.stdin.readableLength).toBeGreaterThan(0))
    const state = JSON.parse(child.stdin.read().toString())
    child.stdout.write('ready 1 window\n')
    await opened
    expect(state.customPack).toMatchObject({frames:2, durationsMs, original:true})
    expect(state.trial).toBe('sample')
    child.stdout.write('trial sample desktop\n')
    expect(engine.reportTrial).toHaveBeenCalledWith('sample','desktop')
  } finally { win.stop() }
})

it('加载图片期间切回待机时丢弃迟到的帧，不把过时的图片发给原生窗口',async()=>{
  const child = Object.assign(new EventEmitter(), {
    stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill:vi.fn(),
  })
  vi.mocked(spawn).mockReturnValueOnce(child as never)
  let action='custom_plugin:demo'
  let finish!:(buffer:Buffer)=>void
  const load=vi.fn(()=>new Promise<Buffer>(resolve=>{finish=resolve}))
  const engine = {
    bus:new EventEmitter(),catalogRevision:0,catalog:()=>[],setDesktopReady:vi.fn(),
    snapshot:()=>({action}),artwork:()=>({hash:'abc',load,pack:{frames:2,fps:7,loops:0}}),
  }
  const win=launchWindows(engine as unknown as Engine,'fixture',vi.fn())
  try {
    const opened=win.open()
    await vi.waitFor(()=>expect(load).toHaveBeenCalledTimes(1))
    action='idle'
    engine.bus.emit('change')
    finish(Buffer.from('stale'))
    await vi.waitFor(()=>expect(child.stdin.readableLength).toBeGreaterThan(0))
    const state=JSON.parse(child.stdin.read().toString())
    expect(state.action).toBe('idle')
    expect(state.customPack).toBeUndefined()
    child.stdout.write('ready 1 window\n')
    await opened
  } finally {win.stop()}
})

function fixture() {
  const children = Array.from({length: 3}, () => Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
  }))
  vi.mocked(spawn).mockReset()
  for (const child of children) vi.mocked(spawn).mockReturnValueOnce(child as never)
  const engine = {
    petClosed: false, catalogRevision: 0, bus: new EventEmitter(), setDesktopReady: vi.fn(),
    snapshot: () => ({action: 'idle'}), catalog: () => [],
  }
  const desktop = windowsCompanion(engine as unknown as Engine, 'fixture')
  async function ready(index: number) {
    const child = children[index]
    await vi.waitFor(() => expect(child.stdin.readableLength).toBeGreaterThan(0))
    expect(JSON.parse(child.stdin.read().toString())).toMatchObject({openRequest: 1, packs: []})
    child.stdout.write('window\nready 1 window\n')
  }
  return {children, engine, desktop, ready}
}

it('独立窗口意外退出后重新发送图集，短时间内再次退出则保留应用内回退', async () => {
  const {children, engine, desktop, ready} = fixture()
  const opened = desktop.open()
  await ready(0)
  await opened
  children[0].emit('close', 1)
  await ready(1)
  expect(engine.setDesktopReady).toHaveBeenLastCalledWith(true, false)
  expect(engine.bus.listenerCount('change')).toBe(1)
  children[1].emit('close', 1)
  await Promise.resolve()
  expect(spawn).toHaveBeenCalledTimes(2)
  expect(engine.setDesktopReady).toHaveBeenLastCalledWith(false)
  expect(engine.bus.listenerCount('change')).toBe(0)
})

it.each(['用户关闭', '宿主卸载', '首次启动失败'])('%s 后不会自动启动桌面伙伴', async reason => {
  const {children, engine, desktop, ready} = fixture()
  const opened = desktop.open()
  if (reason === '首次启动失败') {
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    children[0].emit('close', 1)
    await expect(opened).rejects.toThrow('独立窗口已退出')
  } else {
    await ready(0)
    await opened
    if (reason === '用户关闭') engine.petClosed = true
    else desktop.stop()
    children[0].emit('close', 0)
  }
  await Promise.resolve()
  expect(spawn).toHaveBeenCalledTimes(1)
  expect(engine.bus.listenerCount('change')).toBe(0)
})
