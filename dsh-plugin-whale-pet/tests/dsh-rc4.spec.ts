import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { apply } from '../src/host/dsh-adapter'

// Public payloads of DSH 0.3.0-rc.4. Exercise the real adapter and its registered routes.
it('rc.4 会话、审批、后台任务与试播确认通过同一组宿主接口工作', async () => {
  const home = await mkdtemp(join(tmpdir(), 'whale-rc4-'))
  vi.stubEnv('DSH_HOME', home)
  vi.stubEnv('DSH_CLIENT_VERSION', '')
  const listeners = new Map<string, (...args: unknown[]) => unknown>()
  type Route = { path:string; methods:string[]; fetch:(req:Request)=>Promise<Response> }
  const routes = new Map<string, Route>()
  const waterfall = vi.fn(async (_event:string, _query:{sessionId:string}) => [] as {kind:string}[])
  const ctx = {
    connection: { fetch: { register: (route:Route) => routes.set(route.path,route) } },
    get: () => undefined,
    on: (name:string, fn:(...args:unknown[])=>unknown) => listeners.set(name,fn),
    waterfall,
    inject: (names:string[], fn:(s:unknown)=>void) => { if (names[0] === 'connection') fn(ctx) },
    effect: (fn:()=>unknown) => fn(),
  }
  async function request(path:string, body?:object) {
    const url = new URL('/api/whale-pet/' + path,'http://localhost')
    const route = routes.get(url.pathname)!
    const req = new Request(url, body && {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    })
    expect(route.methods).toContain(req.method)
    const response = await route.fetch(req)
    expect(response.status).toBe(200)
    return response.json()
  }
  let close: (()=>Promise<void>) | undefined
  try {
    close = await (apply(ctx as unknown as Parameters<typeof apply>[0]) as unknown as Promise<()=>Promise<void>>)
    const event = listeners.get('session/event')!
    const session = {id:'main'}
    const turn = (subject:object, source:string) => {
      event(subject,{type:'turn/start',data:{turn:1}})
      event(subject,{type:'user/message',data:{source:{kind:source}}})
      event(subject,{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}})
    }
    const start = await request('state')
    const poll = request('state?after=' + start.revision)
    event(session,{type:'approval/asked',data:{id:'permission'}})
    const approval = await poll
    expect(approval.notice.kind).toBe('approval')
    const resolve = {op:'resolve-mail',id:approval.inbox.pending[0].id}
    expect(await request('action', resolve)).toEqual({session:session.id,expired:false})
    event(session,{type:'approval/decided',data:{id:'permission',outcome:'allow'}})
    expect((await request('action',resolve)).expired).toBe(true)

    vi.useFakeTimers()
    for (const kind of ['job','subagent']) {
      waterfall.mockResolvedValueOnce([{kind}])
      turn(session,'user')
      await vi.advanceTimersByTimeAsync(1500)
      expect(waterfall).toHaveBeenLastCalledWith('workspace/session-activity',{sessionId:'main'},expect.any(Function))
      expect((await request('state')).inbox.recent).toEqual([])
    }
    turn({id:'child',header:{origin:'subagent',delegationDepth:1}},'user')
    turn(session,'schedule')
    await vi.advanceTimersByTimeAsync(1500)
    const quiet = await request('state')
    expect(quiet.inbox.recent.map((m:{kind:string})=>m.kind)).toEqual(['completed'])
    expect(quiet.notice).toBeNull()
    expect(waterfall).toHaveBeenCalledTimes(3)
    expect(await request('catalog')).toContainEqual(expect.objectContaining({id:'success'}))
    const trial = request('action',{op:'preview',id:'success'})
    await vi.advanceTimersByTimeAsync(0)
    const state = await request('state')
    expect(state.action).toBe('success')
    expect(state.trial).toBeTruthy()
    await request('action',{op:'trial-result',id:state.trial,result:'web'})
    expect((await trial).message).toContain('已显示首帧')
    await vi.advanceTimersByTimeAsync(3100)
    expect((await request('state')).action).toBe('idle')
  } finally {
    vi.useRealTimers()
    await close?.()
    vi.unstubAllEnvs()
    await rm(home, {recursive:true, force:true})
  }
})
