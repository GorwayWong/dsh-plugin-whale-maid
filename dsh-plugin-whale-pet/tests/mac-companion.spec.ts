import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { macExecutable } from '../companion/mac-binary.mjs'
import { macCompanion } from '../src/host/companion'
import { Engine } from '../src/host/engine'
import { PackManager } from '../src/core/packs'

it('uses a shipped native binary directly when executable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whale-mac-native-'))
  try {
    await mkdir(join(root,'lib'))
    const binary = join(root, 'lib', 'whale-pet-mac')
    await writeFile(binary,'fixture',{mode:0o755})
    expect(await macExecutable(root,join(root,'cache'))).toBe(binary)
    if (process.platform !== 'win32') {
      await chmod(binary, 0o644)
      const copy = await macExecutable(root,join(root,'cache'))
      expect(copy).not.toBe(binary)
      expect(await readFile(copy,'utf8')).toBe('fixture')
      expect(await macExecutable(root,join(root,'cache'))).toBe(copy)
    }
  } finally { await rm(root,{recursive:true,force:true}) }
})

it.skipIf(process.platform === 'win32')('Mac 自动启动和重复点击共用进程，退出后可以重开', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whale-mac-'))
  const engine = new Engine(new PackManager(root))
  const setDesktopReady = vi.spyOn(engine, 'setDesktopReady')
  const pet = macCompanion(engine, root)
  try {
    await mkdir(join(root, 'lib'))
    await writeFile(join(root, 'lib/whale-pet-mac'), [
      '#!/bin/sh',
      'echo $$ >> "$(dirname "$0")/pids"',
      'echo ready',
      'exec sleep 30',
    ].join('\n'), { mode: 0o755 })
    expect(await Promise.all([pet.open(), pet.open()])).toEqual(['opened', 'already-open'])
    expect(await pet.open()).toBe('already-open')
    const pids = async () => (await readFile(join(root, 'lib/pids'), 'utf8')).trim().split('\n')
    const started = await pids()
    expect(started).toHaveLength(1)
    process.kill(Number(started[0]))
    await vi.waitFor(() => expect(setDesktopReady).toHaveBeenLastCalledWith(false))
    expect(await pet.open()).toBe('opened')
    expect(await pids()).toHaveLength(2)
  } finally {
    pet.stop()
    engine.close()
    await rm(root, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32')('主动关闭回收进程，快速重开复用，退出中重开等待旧进程结束', async () => {
  const root = await mkdtemp(join(tmpdir(), 'whale-reopen-'))
  const engine = new Engine(new PackManager(root))
  const pet = macCompanion(engine, root)
  try {
    await mkdir(join(root, 'lib'))
    await writeFile(join(root, 'lib/whale-pet-mac'), [
      '#!/bin/sh',
      'echo $$ >> "$(dirname "$0")/pids"',
      'trap \'echo retiring > "$(dirname "$0")/retiring"; sleep 0.3; exit 0\' TERM',
      'echo covered',
      'echo page-hidden',
      'echo ready',
      'while :; do sleep 0.05; done',
    ].join('\n'), { mode: 0o755 })
    const pids = async () => (await readFile(join(root, 'lib/pids'), 'utf8')).trim().split('\n')
    expect(await pet.open()).toBe('opened')
    expect(engine.macCovered).toBe(true)
    expect(engine.macPageHidden).toBe(true)
    engine.approval(engine.session('a'), 'call', true)
    engine.setPetClosed(true)
    engine.setPetClosed(false)
    expect(await pet.open()).toBe('already-open')
    await new Promise(resolve => setTimeout(resolve, 720))
    expect(await pids()).toHaveLength(1)
    expect(engine.desktopReady).toBe(true)
    engine.setPetClosed(true)
    await vi.waitFor(() => readFile(join(root, 'lib/retiring')), {timeout: 2500})
    engine.setPetClosed(false)
    expect(await Promise.all([pet.open(), pet.open()])).toEqual(['opened', 'already-open'])
    expect(await pids()).toHaveLength(2)
    expect(engine.desktopReady).toBe(true)
    expect(engine.snapshot().inbox.pending).toHaveLength(1)
    engine.setPetClosed(true)
    await vi.waitFor(() => expect(engine.desktopReady).toBe(false), {timeout:2500})
    expect(engine.macCovered).toBe(false)
    expect(engine.macPageHidden).toBe(false)
    pet.stop()
    expect(engine.bus.listenerCount('pet-closed')).toBe(0)
    await expect(pet.open()).rejects.toThrow('插件已关闭')
  } finally {
    pet.stop()
    engine.close()
    await rm(root, { recursive:true, force:true })
  }
}, 10000)
