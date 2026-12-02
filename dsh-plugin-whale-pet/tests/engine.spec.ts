import { describe, it, expect } from 'vitest'
import { PetFSM, ActionRouter, sanitize } from '../src/core/runtime'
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
    r.bindings.push({ ...binding, pluginId: 'b' })
    expect(r.route({ ...event, toolName: 'grep' })).toBe('search_files')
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
