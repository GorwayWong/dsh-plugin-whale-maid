import { expect, it, vi } from 'vitest'
import { Engine } from '../src/host/engine'
import { PackManager } from '../src/core/packs'
import { tmpdir } from 'node:os'

it('coalesces successes, preserves errors and skips child, busy and stale completions',async()=>{
  vi.useFakeTimers()
  const query = vi.fn(async (_raw:string):Promise<unknown>=>[])
  const engine = new Engine(new PackManager(tmpdir()),undefined,query)
  const turn=(name:string,status:'start'|'end'|'error',delegated=false)=>
    engine.event({sessionId:engine.session(name),eventType:'turn',status,delegated})
  const recent=()=>engine.snapshot().inbox.recent
  try {
    turn('B','error')
    turn('A','end')
    await vi.advanceTimersByTimeAsync(1499)
    expect(recent()).toHaveLength(1)
    turn('A','start')
    turn('A','end')
    turn('child','end',true)
    await vi.advanceTimersByTimeAsync(1500)
    expect(query).toHaveBeenCalledTimes(1)
    expect(engine.snapshot().notice?.kind).toBe('failed')
    expect(engine.resolveSession(recent()[0].id)).toBe('A')
    turn('A','end')
    await vi.advanceTimersByTimeAsync(1500)
    expect(recent().map(m=>m.kind)).toEqual(['completed','failed'])
    query.mockResolvedValueOnce([{kind:'job'}])
    turn('busy','end')
    await vi.advanceTimersByTimeAsync(1500)
    let release!:()=>void
    query.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve}))
    turn('stale','end')
    await vi.advanceTimersByTimeAsync(1500)
    turn('stale','start')
    release()
    await vi.advanceTimersByTimeAsync(10)
    expect(recent()).toHaveLength(2)
  } finally {engine.close();vi.useRealTimers()}
})
it('scheduled turns are quiet but still surface approvals and failures', async()=>{
  vi.useFakeTimers()
  const e=new Engine(new PackManager(tmpdir()))
  const turn={sessionId:e.session('s'),eventType:'turn' as const}
  try {
    e.event({...turn,status:'start'})
    e.firstMessage(turn.sessionId,'schedule')
    e.firstMessage(turn.sessionId,'user')
    e.approval(turn.sessionId,'a',true)
    expect(e.snapshot().notice?.kind).toBe('approval')
    e.approval(turn.sessionId,'a',false)
    e.event({...turn,status:'end'})
    await vi.advanceTimersByTimeAsync(1500)
    expect(e.snapshot().notice).toBeNull()
    expect(e.snapshot().action).not.toBe('success')
    expect(e.snapshot().inbox.recent).toHaveLength(1)
    e.event({...turn,status:'start'})
    e.firstMessage(turn.sessionId,'schedule')
    e.event({...turn,status:'error'})
    expect(e.snapshot().notice?.kind).toBe('failed')
  } finally {e.close();vi.useRealTimers()}
})

it('uses local evidence on old hosts, and never commits after unload',async()=>{
  vi.useFakeTimers()
  const query=vi.fn(async()=>{throw Error('unavailable')})
  const e=new Engine(new PackManager(tmpdir()),undefined,query)
  try {
    e.event({sessionId:e.session('manual'),eventType:'turn',status:'end'})
    await vi.advanceTimersByTimeAsync(1500)
    expect(e.snapshot().notice?.kind).toBe('completed')
    e.event({sessionId:e.session('later'),eventType:'turn',status:'end'})
    e.close()
    await vi.advanceTimersByTimeAsync(1500)
    expect(query).toHaveBeenCalledOnce()
    expect(e.snapshot().inbox.recent).toHaveLength(1)
  } finally {e.close();vi.useRealTimers()}
})
