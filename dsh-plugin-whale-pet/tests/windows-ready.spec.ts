import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { launchWindows } from '../src/host/windows'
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
