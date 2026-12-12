import { it, expect } from 'vitest'
import { mkdtemp, writeFile, rm, mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PackManager, PackWatcher } from '../src/core/packs'
import { Engine } from '../src/host/engine'
import { scanInstalled } from '../src/host/dsh-adapter'
import { propose } from '../src/core/model'
import { buildCustom } from '../src/forge/forge'
import { startCompanion } from '../src/host/companion'
import { vi } from 'vitest'
it('code-review 扫描 → 分镜 → 编译 → 热更新 → 命中 → 回退，坏包保留最后有效版本', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'whale-pack-')),
    plugins = join(tmp, 'custom-packs'),
    entry = join(tmp, 'node_modules/code-review')
  await mkdir(entry, { recursive: true })
  await writeFile(
    join(entry, 'index.js'),
    "ctx.tools.register({name:'review_diff'});ctx.tools.register({name:'audit_pr'})",
  )
  const manager = new PackManager(plugins),
    engine = new Engine(manager)
  const stop = await PackWatcher(manager, (ids) => engine.refresh(ids))
  try {
    const registry = ['review_diff', 'audit_pr', 'mcp__docs__lookup']
    const ctx = {
      pluginManager: {
        listBundles: async () => [],
        listPlugins: async () =>
          ['@deepseek-ai/core', 'dsh-plugin-whale-pet', 'code-review'].map(
            (moduleName) => ({ moduleName }),
          ),
      },
      tools: {
        register: () => {},
        getAll: () => registry.map((name) => ({ name })),
      },
      skills: {
        register: () => () => {},
        list: async () => [
          { name: 'notes', source: 'custom', description: '笔记' },
        ],
      },
      mcpManager: { list: () => [{ name: 'docs', configured: true }] },
      loader: {
        entries: () => [
          {
            options: { name: 'code-review' },
            parent: {
              tree: { ctx: { baseUrl: pathToFileURL(tmp + '/').href } },
            },
          },
        ],
      },
    }
    const scan = await scanInstalled(ctx, manager)
    expect(scan.extensions.map((r) => r.id)).toEqual([
      'code-review',
      'notes',
      'docs',
    ])
    expect(scan.extensions[2].tools).toEqual(['mcp__docs__lookup'])
    const row = scan.extensions[0]
    expect(row.tools).toEqual(registry.slice(0, 2))
    const spec = propose(row.id, row.tools, row.description)
    expect(spec.story).toContain('红笔')
    await buildCustom(
      spec,
      { pluginId: row.id, tools: row.tools, skills: [] },
      true,
      plugins,
    )
    await vi.waitFor(() =>
      expect(engine.snapshot().action).toBe('custom_plugin:code-review'),
    )
    engine.fsm.tick(Date.now() + 3001)
    expect(engine.fsm.action).toBe('idle')
    const now = Date.now() + 3100,
      action = engine.router.route({
        sessionId: 's',
        eventType: 'tool',
        status: 'start',
        toolName: 'review_diff',
      })
    expect(engine.fsm.start('s/review', action, now)).toBe(
      'custom_plugin:code-review',
    )
    engine.fsm.end('s/review', now + 1500)
    expect(engine.fsm.tick(now + 2299)).toBe(action)
    expect(engine.fsm.tick(now + 2300)).toBe('idle')
    const last = manager.entries.get(row.id)?.hash
    await writeFile(join(plugins, row.id, 'binding.json'), '{}')
    await vi.waitFor(() => expect(manager.issues.has(row.id)).toBe(true))
    expect(manager.entries.get(row.id)?.hash).toBe(last)
  } finally {
    await stop()
    engine.close()
    await rm(tmp, { recursive: true, force: true })
  }
})
it('本机流仅接受启动令牌，事件中没有令牌或宿主目录', async () => {
  const home = await mkdtemp(join(tmpdir(), 'whale-local-'))
  vi.stubEnv('DSH_HOME', home)
  const engine = new Engine(new PackManager(join(home, 'packs')))
  const stop = await startCompanion(engine)
  try {
    const { port, token } = JSON.parse(
      await readFile(
        join(home, 'whale-pet', 'companion-' + process.pid + '.json'),
        'utf8',
      ),
    )
    const url = 'http://127.0.0.1:' + port + '/events'
    expect((await fetch(url)).status).toBe(403)
    const native = 'http://127.0.0.1:' + port + '/native/' + token + '/'
    expect((await fetch(native + 'index.html')).status).toBe(200)
    expect((await fetch(native + 'package.json')).status).toBe(404)
    expect((await fetch(native.replace(token, 'wrong') + 'index.html')).status).toBe(403)
    expect((await fetch(native + 'close-pet', {method:'POST'})).status).toBe(204)
    expect(engine.snapshot().petClosed).toBe(true)
    engine.wake()
    expect(engine.snapshot().petClosed).toBe(true)
    engine.setPetClosed(false)
    expect(engine.snapshot().petClosed).toBe(false)
    const preferences = { scale: 2, bubbles: true, sound: false }
    expect((await fetch(native + 'preferences', {
      method: 'POST', body: JSON.stringify(preferences),
    })).status).toBe(204)
    expect(engine.preferences).toEqual(preferences)
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token },
    })
    expect(response.status).toBe(200)
    const reader = response.body!.getReader()
    const msg = new TextDecoder().decode((await reader.read()).value)
    expect(msg).not.toContain(token)
    expect(msg).not.toContain(home)
    await reader.cancel()
  } finally {
    await stop()
    engine.close()
    vi.unstubAllEnvs()
    await rm(home, { recursive: true, force: true })
  }
})

it('工作提醒跨越休眠，待办处理后收起，只保留最新结果', () => {
  vi.useFakeTimers()
  const engine = new Engine(new PackManager(tmpdir()))
  const turn = { eventType: 'turn' as const, sessionId: 'one' }
  const tool = { eventType: 'tool' as const, sessionId: 'one', toolName: 'ask_user_question' }
  try {
    engine.preview('success')
    engine.event({ ...turn, status: 'start' })
    expect(engine.snapshot().notice).toBeNull()
    engine.approval('one', 'a', true)
    engine.approval('two', 'a', false)
    expect(engine.snapshot().notice?.kind).toBe('approval')
    engine.approval('one', 'a', false)
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...tool, status: 'start' }, 'q')
    expect(engine.snapshot().notice?.kind).toBe('question')
    engine.event({ ...tool, status: 'end' }, 'q')
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...turn, status: 'end' })
    vi.advanceTimersByTime(1499)
    expect(engine.snapshot().notice).toBeNull()
    vi.advanceTimersByTime(1)
    expect(engine.snapshot().notice?.kind).toBe('completed')
    const completed = engine.snapshot().notice!
    vi.advanceTimersByTime(4999)
    expect(engine.snapshot().notice).toEqual(completed)
    vi.advanceTimersByTime(1)
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...turn, status: 'start' })
    engine.event({ ...turn, status: 'error' })
    engine.event({ ...turn, status: 'cancel' })
    engine.approval('two', 'a', true)
    engine.event({ ...tool, status: 'start' }, 'q2')
    vi.advanceTimersByTime(60 * 60 * 1000)
    const approval = engine.snapshot().notice!
    expect(approval.kind).toBe('approval')
    engine.dismissResult(approval.id)
    expect(engine.snapshot().notice).toEqual(approval)
    engine.approval('two', 'a', false)
    expect(engine.snapshot().notice?.kind).toBe('question')
    engine.event({ ...tool, status: 'end' }, 'q2')
    expect(engine.snapshot().notice).toBeNull()
    engine.event({ ...turn, status: 'error' })
    engine.dismissResult(completed.id)
    engine.dismissResult(completed.id)
    const failed = engine.snapshot().notice!
    expect(failed.kind).toBe('failed')
    engine.event({ ...turn, status: 'error', blocked: true })
    engine.dismissResult(failed.id)
    expect(engine.snapshot().notice?.kind).toBe('blocked')
    engine.dismissResult(engine.snapshot().notice!.id)
    expect(engine.snapshot().notice).toBeNull()
  } finally {
    engine.close()
    vi.useRealTimers()
  }
})
