import {it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PackManager} from '../src/core/packs'
import {Engine} from '../src/host/engine'
import {isPreferences,visibleNotice} from '../src/core/model'

it('信箱独立去重，先回答第二项，旧请求不会切换至其他会话',async ()=>{
  vi.useFakeTimers()
  const engine=new Engine(new PackManager(tmpdir()))
  try {
    const a=engine.session('secret-A')
    engine.approval(a,'private-id',true)
    engine.approval(a,'private-id',true)
    const b=engine.session('secret-B')
    engine.event({sessionId:b,eventType:'tool',status:'start',toolName:'ask_user_question'},'private-question')
    const state=engine.snapshot()
    const [first,second]=state.inbox.pending
    expect(state.inbox.pending.map(m=>m.kind)).toEqual(['approval','question'])
    expect(first.alias).not.toBe(second.alias)
    expect(JSON.stringify(state)).not.toMatch(/private|secret/)
    expect(JSON.stringify(state)).not.toContain(a)
    expect(engine.targetSession(second.id)).toBe(b)
    expect(engine.resolveSession(second.id)).toBe('secret-B')
    expect(engine.requestUI(second.id)).toBe(true)
    const token=engine.snapshot().uiRequest!
    expect(engine.claimUI(token)).toBe(second.id)
    expect(engine.claimUI(token)).toBeUndefined()
    engine.answerQuestion(b,'private-question')
    expect(engine.requestUI(second.id)).toBe(false)
    expect(engine.resolveSession(second.id)).toBeUndefined()
    expect(engine.snapshot().inbox.pending).toEqual([first])
    for(let n=0;n<7;n++)engine.event({sessionId:b,eventType:'turn',status:'end'})
    await vi.advanceTimersByTimeAsync(1500)
    expect(engine.snapshot().inbox.recent).toHaveLength(1)
    expect(engine.snapshot().inbox.recent[0].alias).toBe(second.alias)
    expect(engine.snapshot().notice?.id).toBe(first.id)
  }finally{engine.close();vi.useRealTimers()}
})

it('连续打开面板时依次领取，过期后自动推进并限制队列长度', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.requestUI('settings')
    const first = engine.snapshot().uiRequest!
    engine.requestUI('workshop')
    expect(engine.snapshot().uiRequest).toBe(first)
    expect(engine.claimUI(first)).toBe('settings')
    expect(engine.claimUI(first)).toBeUndefined()
    const second = engine.snapshot().uiRequest!
    vi.advanceTimersByTime(1000)
    engine.requestUI('inbox')
    const revision = engine.sequence
    vi.advanceTimersByTime(14000)
    expect(engine.sequence).toBeGreaterThan(revision)
    expect(engine.claimUI(second)).toBeUndefined()
    expect(engine.claimUI(engine.snapshot().uiRequest!)).toBe('inbox')
    expect(engine.snapshot().uiRequest).toBeUndefined()
    for (let i = 0; i < 16; i++) expect(engine.requestUI('settings')).toBe(true)
    expect(engine.requestUI('inbox')).toBe(false)
    vi.advanceTimersByTime(15000)
    expect(engine.snapshot().uiRequest).toBeUndefined()
  } finally { engine.close(); vi.useRealTimers() }
})

it('已回答后迟到的结果不会重新打开问题，另一条未答问题仍在', () => {
  const engine = new Engine(new PackManager(tmpdir()))
  const tool = {sessionId:'s', eventType:'tool' as const, toolName:'ask_user_question'}
  try {
    for (const call of ['a','b']) engine.event({...tool, status:'start'}, call)
    const second = engine.snapshot().inbox.pending[1]
    engine.answerQuestion('s', 'a')
    for (const call of ['a','b']) engine.event({...tool, status:'end', questionPending:true}, call)
    engine.event({sessionId:'s', eventType:'turn', status:'end'})
    expect(engine.snapshot().inbox.pending).toEqual([second])
  } finally { engine.close() }
})

it('重复审批和未改变画面的工具事件不会反复唤醒客户端', () => {
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    const tool = {sessionId:'s', eventType:'tool' as const, toolName:'read_file', status:'start' as const}
    engine.approval('s', 'a', true)
    engine.event(tool, 'first')
    const changed = vi.fn()
    engine.bus.on('change', changed)
    for (let i = 0; i < 100; i++) {
      engine.approval('s', 'a', true)
      engine.event(tool, 'read-' + i)
    }
    expect(changed).not.toHaveBeenCalled()
    engine.approval('s', 'b', true)
    expect(changed).toHaveBeenCalledOnce()
  } finally { engine.close() }
})

it('兼容原始偏好、定时休息、恢复主屏和关闭后重启',()=>{
  vi.useFakeTimers()
  const dir=mkdtempSync(join(tmpdir(),'whale-prefs-'))
  const file=join(dir,'ui.json')
  const manager=new PackManager(dir)
  const engine=new Engine(manager,file)
  const legacy={bubbles:true,sound:false,scale:3 as const}
  try{
    expect(isPreferences(legacy)).toBe(true)
    expect(isPreferences({...legacy,dock:'outside'})).toBe(false)
    const done={id:'a',kind:'completed' as const}
    expect(visibleNotice(legacy,done)).toEqual(done)
    expect(visibleNotice({...legacy,focus:true},done)).toBeUndefined()
    engine.approval('internal','internal',true)
    engine.setPreferences({...legacy,focus:true,dock:'right',quietUntil:Date.now()+1800000})
    expect(visibleNotice(engine.preferences!,engine.snapshot().notice)).toBeUndefined()
    expect(engine.snapshot().action).toBe('sleep')
    vi.advanceTimersByTime(1800000)
    expect(visibleNotice(engine.preferences!,engine.snapshot().notice)?.kind).toBe('approval')
    engine.resetPosition()
    expect(engine.snapshot().inbox.reset).toBeTruthy()
    engine.setPetClosed(true)
    const next=new Engine(manager,file)
    expect(next.snapshot()).toMatchObject({petClosed:true,preferences:{dock:'',focus:true,quietUntil:0}})
    expect(next.snapshot().inbox.pending).toHaveLength(0)
    next.close()
  }finally{
    engine.close()
    vi.useRealTimers()
    rmSync(dir,{recursive:true,force:true})
  }
})
