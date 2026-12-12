import { expect, it, vi } from 'vitest'
import { Engine } from '../src/host/engine'
import { PackManager } from '../src/core/packs'
import { tmpdir } from 'node:os'
import { builtins } from '../src/core/model'

it('waits for matching frame, reports stale/failed/hidden requests and frees drafts',async()=>{
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    const first = engine.tryPlayback('idle')
    const stale = engine.snapshot().trial
    const pack = {...builtins[0],origin:'upload' as const,url:'draft',durationsMs:[100,200]}
    const next = engine.tryPlayback('', {pack,bytes:Buffer.from('fixture')})
    expect(await first).toContain('打断')
    const {action,trial} = engine.snapshot()
    expect(action).toContain('custom_plugin:trial:')
    expect(engine.catalog().find(p=>p.id===action)?.durationsMs).toEqual(pack.durationsMs)
    engine.reportTrial(stale,'failed')
    engine.reportTrial(trial,'desktop')
    expect(await next).toContain('桌面伙伴已显示首帧')
    engine.reportTrial(trial,'failed')
    expect(engine.snapshot().action).toBe(action)
    await vi.advanceTimersByTimeAsync(3000)
    expect(engine.artwork(action.slice(14))).toBeUndefined()
    expect(engine.snapshot().action).toBe('idle')
    const failed = engine.tryPlayback('idle')
    engine.reportTrial(engine.snapshot().trial,'failed')
    expect(await failed).toContain('失败')
    const timeout = engine.tryPlayback('idle')
    await vi.advanceTimersByTimeAsync(3000)
    expect(await timeout).toContain('未收到')
    const interrupted = engine.tryPlayback('success')
    engine.wake()
    expect(await interrupted).toContain('中断')
    expect(engine.snapshot().trial).toBeUndefined()
    engine.setPetClosed(true)
    expect(await engine.tryPlayback('idle')).toContain('先显示')
  } finally {engine.close();vi.useRealTimers()}
})
