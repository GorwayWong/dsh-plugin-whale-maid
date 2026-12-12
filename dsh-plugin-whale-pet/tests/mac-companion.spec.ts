import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { macExecutable } from '../companion/mac-binary.mjs'
import { macCompanion } from '../src/host/companion'
import type { Engine } from '../src/host/engine'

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
  const setDesktopReady = vi.fn()
  const pet = macCompanion({ setDesktopReady } as unknown as Engine, root)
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
    await rm(root, { recursive: true, force: true })
  }
})
