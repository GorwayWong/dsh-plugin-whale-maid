import { Engine } from '../src/host/engine'
import { PackManager } from '../src/core/packs'
import { tmpdir } from 'node:os'
import { describe, it, expect, vi } from 'vitest'
import { PetFSM, ActionRouter, sanitize, skillPackId } from '../src/core/runtime'
import { checkBinding } from '../src/core/model'
const event = {
  sessionId: 'local',
  eventType: 'tool' as const,
  status: 'start' as const,
}
describe('事件与会话', () => {
  it('工具分类只保留白名单值，Git 命令只留下类别', () => {
    const names = new Set(['edit_file', 'bash', 'skill'])
    const args = {
      file_path: '/home/private/customer/secret.ts',
      command: 'git push private token',
      env: { key: 'secret' },
      prompt: 'customer email',
      name: 'not-installed',
    }
    expect(
      sanitize('local', 'edit_file', args, 'start', names, new Set()),
    ).toEqual({ ...event, toolName: 'edit_file', fileExt: '.ts' })
    expect(sanitize('local', 'bash', args, 'start', names, new Set())).toEqual({
      ...event,
      toolName: 'git_ops',
    })
    expect(
      sanitize('local', 'sk-dangerous', args, 'start', names, new Set()),
    ).toEqual(event)
    expect(sanitize('local', 'skill', args, 'start', names, new Set())).toEqual(
      { ...event, toolName: 'skill' },
    )
    expect(() =>
      checkBinding({ pluginId: '../escape', tools: [], skills: [] }),
    ).toThrow()
  })
  it.each([
    ['grep', '', 'search_files'],
    ['browser_open', '', 'search_web'],
    ['edit_file', '.ts', 'write_code'],
    ['write_file', '.md', 'write_docs'],
    ['bash', '', 'run_command'],
    ['git_push', '', 'git_ops'],
    ['unknown', '', 'thinking'],
  ])('%s 路由到 %s', (toolName, fileExt, want) =>
    expect(new ActionRouter().route({ ...event, toolName, fileExt })).toBe(
      want,
    ),
  )
  it('确认的绑定胜过内置分类；重名不冒认，错误立即覆盖', () => {
    const binding = { pluginId: 'a', tools: ['grep'], skills: ['review'] }
    const r = new ActionRouter([binding])
    expect(r.route({ ...event, toolName: 'grep' })).toBe('custom_plugin:a')
    expect(r.route({ ...event, skillName: 'review' })).toBe('custom_plugin:a')
    expect(r.route({ ...event, toolName: 'grep', status: 'error' })).toBe(
      'error',
    )
    r.setBindings([binding, { ...binding, pluginId: 'b' }])
    expect(r.route({ ...event, toolName: 'grep' })).toBe('search_files')
  })
  it('重建索引保留专属 Skill，消除过期绑定，同一工具的不同归属保持歧义', () => {
    const a = { pluginId: 'a', tools: ['grep'], skills: ['review'] }
    const b = { pluginId: 'b', tools: ['read'], skills: ['review'] }
    const dedicated = { pluginId: skillPackId('review'), tools: [], skills: ['review'] }
    const r = new ActionRouter([a, b])
    expect(r.skillAction('review')).toBeUndefined()
    expect(r.route({...event, pluginId:'a', toolName:'grep'})).toBe('custom_plugin:a')
    expect(r.route({...event, pluginId:'b', toolName:'grep'})).toBe('search_files')
    for (const list of [[dedicated,a,b], [a,dedicated,b], [a,b,dedicated]]) {
      r.setBindings(list)
      expect(r.skillAction('review')).toBe('custom_plugin:' + dedicated.pluginId)
    }
    r.setBindings([b])
    expect(r.route({...event, toolName:'grep'})).toBe('search_files')
    expect(r.skillAction('review')).toBe('custom_plugin:b')
    r.setBindings([])
    expect(r.knownSkills.has('review')).toBe(false)
    expect(r.knownSkills.has('whale-pet-skill-forge')).toBe(true)
  })
  it('多会话、1200ms 驻留、800ms 尾帧缓冲和 300s 休眠', () => {
    const f = new PetFSM(0)
    f.start('a/turn', 'thinking', 0)
    f.start('a/t1', 'write_code', 10)
    f.end('a/t1', 100)
    expect(f.tick(910)).toBe('write_code')
    expect(f.tick(1210)).toBe('thinking')
    f.start('b/t2', 'search_web', 1400)
    f.start('b/err', 'error', 1500, 1200)
    expect(f.tick(2699)).toBe('error')
    expect(f.tick(2700)).toBe('search_web')
    f.endSession('b', 2800)
    expect(f.tick(3900)).toBe('thinking')
    f.endSession('a', 4000)
    expect(f.tick(5100)).toBe('idle')
    expect(f.tick(304000)).toBe('sleep')
  })
})

it('短工具保持安静，长工具只提示一次，并行工具不会打断正在阅读的进度', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.event({ ...event, toolName: 'bash' }, 'short')
    vi.advanceTimersByTime(999)
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...event, toolName: 'bash', status: 'end' }, 'short')
    engine.event({ ...event, toolName: 'web_search' }, 'one')
    const before = engine.snapshot().revision
    vi.advanceTimersByTime(1000)
    const search = engine.snapshot().notice
    expect(search?.kind).toBe('searching-web')
    expect(engine.snapshot().revision).toBeGreaterThan(before)
    engine.event({ ...event, sessionId: 'other', toolName: 'bash' }, 'two')
    vi.advanceTimersByTime(1000)
    expect(engine.snapshot().notice).toEqual(search)
    engine.approval('other', 'request', true)
    expect(engine.snapshot().notice?.kind).toBe('approval')
    engine.event({ ...event, sessionId: 'other', eventType: 'turn', status: 'cancel' })
    expect(engine.snapshot().notice).toEqual(search)
    vi.advanceTimersByTime(3000)
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...event, toolName: 'web_search' }, 'one')
    vi.advanceTimersByTime(1000)
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...event, toolName: 'apply_patch' }, 'write')
    vi.advanceTimersByTime(1000)
    expect(engine.snapshot().notice?.kind).toBe('writing-file')
    engine.event({ ...event, toolName: 'apply_patch', status: 'end' }, 'write')
    expect(engine.snapshot().notice).toBeNull()
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})

it.each([
  ['tool', false, 'tool-error', 8000],
  ['turn', true, 'blocked', 12000],
  ['turn', false, 'failed', 12000],
] as const)('%s 的 %s 错误在时限内可读，到期后通知所有窗口', async (eventType, blocked, kind, duration) => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.event({ ...event, eventType })
    engine.event({ ...event, eventType, status: 'error', blocked })
    vi.advanceTimersByTime(duration - 1)
    expect(engine.snapshot().notice?.kind).toBe(kind)
    const update = engine.wait(engine.snapshot().revision, new AbortController().signal)
    vi.advanceTimersByTime(1)
    expect((await update).notice).toBeNull()
    engine.approval('other', 'request', true)
    engine.event({ ...event, eventType })
    engine.event({ ...event, eventType, status: 'error', blocked })
    vi.advanceTimersByTime(duration)
    expect(engine.snapshot().notice?.kind).toBe('approval')
    engine.approval('other', 'request', false)
    expect(engine.snapshot().notice).toBeNull()
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})

it('审批解除时跳过已来不及阅读的进度', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.approval('other', 'request', true)
    engine.event({ ...event, toolName: 'bash' }, 'command')
    vi.advanceTimersByTime(4999)
    engine.approval('other', 'request', false)
    expect(engine.snapshot().notice).toBeNull()
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})

it('忽略已取消回合的工具结果，即使同一会话开始了新回合', () => {
  const engine = new Engine(new PackManager(tmpdir()))
  const turn = { ...event, eventType: 'turn' as const }
  const command = { ...event, toolName: 'bash' }
  try {
    engine.event(turn)
    engine.event(command, 'old')
    engine.event({ ...turn, status: 'cancel' })
    engine.event(turn)
    engine.event(command, 'new')
    engine.event({ ...command, status: 'error' }, 'old')
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...command, status: 'error' }, 'new')
    expect(engine.snapshot().notice?.kind).toBe('tool-error')
  } finally {
    engine.close()
  }
})

it('互动唤醒后重新计时，工作与提醒由宿主继续管理', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    vi.advanceTimersByTime(300000)
    expect(engine.snapshot().action).toBe('sleep')
    engine.wake()
    expect(engine.snapshot().action).toBe('idle')
    vi.advanceTimersByTime(299999)
    engine.wake()
    vi.advanceTimersByTime(299999)
    expect(engine.snapshot().action).toBe('idle')
    vi.advanceTimersByTime(1)
    expect(engine.snapshot().action).toBe('sleep')
    engine.event({ ...event, toolName: 'web_search' }, 'web')
    engine.approval('local', 'approval', true)
    engine.wake()
    expect(engine.snapshot()).toMatchObject({ action: 'search_web', notice: { kind: 'approval' } })
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})

it.each([
  ['web_fetch', 'search_web'],
  ['review_diff', 'custom_plugin:review'],
  ['unknown', 'thinking'],
])('串行恢复时 %s 立即接替工具错误，旧错误不会重播', (toolName, action) => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.router.setBindings([{ pluginId: 'review', skills: [], tools: ['review_diff'] }])
    engine.event({ ...event, eventType: 'turn' })
    engine.event({ ...event, toolName: 'bash' }, 'first')
    vi.advanceTimersByTime(1300)
    engine.event({ ...event, toolName: 'bash', status: 'error' }, 'first')
    expect(engine.snapshot()).toMatchObject({ action: 'error', notice: { kind: 'tool-error' } })
    engine.event({ ...event, toolName }, 'next')
    expect(engine.snapshot().action).toBe(action)
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...event, toolName, status: 'end' }, 'next')
    vi.advanceTimersByTime(1200)
    expect(engine.snapshot().action).toBe('thinking')
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})

it('并行工具报错后可继续工作，失败回合保留最终提醒', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.event({ ...event, toolName: 'web_search' }, 'ongoing')
    engine.event({ ...event, toolName: 'bash' }, 'failed')
    vi.advanceTimersByTime(2400)
    engine.event({ ...event, toolName: 'bash', status: 'error' }, 'failed')
    expect(engine.snapshot().action).toBe('error')
    engine.event({ ...event, toolName: 'read' }, 'next')
    expect(engine.snapshot().action).toBe('search_files')
    engine.event({ ...event, toolName: 'read', status: 'end' }, 'next')
    vi.advanceTimersByTime(1200)
    expect(engine.snapshot().action).toBe('search_web')
    engine.event({ ...event, eventType: 'turn', status: 'error' })
    expect(engine.snapshot()).toMatchObject({ action: 'error', notice: { kind: 'failed' } })
    vi.advanceTimersByTime(1200)
    expect(engine.snapshot()).toMatchObject({ action: 'idle', notice: { kind: 'failed' } })
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})

it('skill 加载后覆盖子工具和结果，结束后恢复仍在运行的能力', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  try {
    engine.router.setBindings([
      { pluginId: 'review', skills: ['review'], tools: ['grep'] },
    ])
    const search = { ...event, sessionId: 'other', toolName: 'web_search' }
    const skill = { ...event, toolName: 'skill', skillName: 'review' }
    engine.event(search, 'web')
    engine.event(skill, 'load')
    engine.event({ ...skill, status: 'end' }, 'load')
    vi.advanceTimersByTime(1600)
    engine.event({ ...event, toolName: 'grep' }, 'files')
    engine.event({ ...event, toolName: 'grep', status: 'error' }, 'files')
    expect(engine.snapshot().action).toBe('custom_plugin:review')
    engine.event({ ...event, eventType: 'turn', status: 'cancel' })
    vi.advanceTimersByTime(2000)
    expect(engine.snapshot().action).toBe('search_web')
    engine.event({ ...event, toolName: 'skill' }, 'unbound')
    engine.event({ ...event, toolName: 'skill', status: 'end' }, 'unbound')
    engine.event({ ...event, toolName: 'write_file', fileExt: '.md' }, 'docs')
    expect(engine.snapshot().action).toBe('write_docs')
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})
