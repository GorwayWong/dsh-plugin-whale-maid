import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { Engine } from './engine'
import { PackManager, PackWatcher } from '../core/packs'
import { sanitize } from '../core/runtime'
import { safeId, propose, checkSpec, checkBinding } from '../core/model'
import {
  anchors,
  root,
  customRoot,
  buildCustom,
  forgePixelMaster,
  type ImageConfig,
} from '../forge/forge'
import { startCompanion } from './companion'
interface Agent {
  session: { id: string }
}
interface Execution {
  agent?: Agent
  name: string
  callId: string
  arguments: unknown
  signal: AbortSignal
}
type LocalText = string | Record<string, string>
interface Inventory {
  moduleName: string
  meta?: { title?: LocalText; description?: LocalText }
}
interface Tool {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: {
    schema: { type: string }
    render: (args: unknown, value: string) => { type: string; text: string }[]
  }
  execute: (args: Record<string, unknown>, exec: Execution) => Promise<string>
}
interface Context {
  get<K extends keyof ScanContext>(key: K): ScanContext[K] | undefined
  get(
    key: 'agentPresets',
  ): { serviceFor(agent: Agent, key: string): unknown } | undefined
  get(key: 'agents'): { list(): Agent[] } | undefined
  on(name: 'agent/created', fn: (event: { agent: Agent }) => void): void
  on(
    name: 'tools/execute',
    fn: (exec: Execution, next: () => Promise<unknown>) => Promise<unknown>,
  ): void
  on(
    name: 'tools/result',
    fn: (
      exec: Execution,
      result: { isError: boolean; value?: unknown },
    ) => void,
  ): void
  on(
    name: 'session/event',
    fn: (
      session: { id: string },
      e: {
        type: string
        data: {
          id?: string
          reason?: { kind: string }
          source?: { kind?: string; name?: string }
        }
      },
    ) => void,
  ): void
  effect(fn: () => unknown, label?: string): void
  inject(services: string[], fn: (scope: Context) => void): void
  profileContext?: { dir: string }
  tools?: {
    getAll?(agent?: Agent): { name: string }[]
    schemas?(agent?: Agent): { name: string }[]
    register(tool: Tool): void
  }
  skills?: {
    list(options: {
      cwd?: string
      scope?: Agent
    }): Promise<{ name: string; description: string; source: string }[]>
    register(s: Record<string, string>): () => void
  }
  pluginManager?: {
    listBundles(): Promise<
      {
        name: string
        official: boolean
        installed: boolean
        description?: string
        rows: { moduleName: string }[]
      }[]
    >
    listPlugins(): Promise<Inventory[]>
  }
  mcpManager?: { list(): { name: string; configured: boolean }[] }
  commands?: { list(agent: Agent): { name: string }[] }
  workingDirectory?: {
    ensure(agent: Agent, signal?: AbortSignal): Promise<string>
  }
  loader?: {
    entries(): Iterable<{
      options: { name?: string }
      parent: { tree: { ctx: { baseUrl: string } } }
    }>
  }
  connection: {
    fetch: {
      register(route: {
        path: string
        methods: string[]
        requestBody: string
        fetch: (req: Request) => Promise<Response>
      }): () => void
    }
  }
}
const title = (v: LocalText | undefined) =>
  typeof v === 'string' ? v : (v?.zh ?? v?.en)
function idOf(name: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)
    ? name
    : name.replace(/^@/, '').replace(/[^A-Za-z0-9_-]/g, '-')
}
async function declared(
  ctx: Pick<Context, 'loader' | 'profileContext'>,
  name: string,
) {
  const entry = Array.from(ctx.loader?.entries() ?? []).find(
    (e) => e.options.name === name,
  )
  const result = { tools: [] as string[], commands: [] as string[] }
  const bases = [
    ctx.profileContext?.dir &&
      pathToFileURL(join(ctx.profileContext.dir, 'package.json')),
    entry && new URL('whale-resolve.cjs', entry.parent.tree.ctx.baseUrl),
  ].filter((v): v is URL => v instanceof URL)
  for (const from of bases)
    try {
      const filename = createRequire(from).resolve(name),
        source = await readFile(filename, 'utf8')
      // Literal local registrations are evidence only when also present in the current registry.
      for (const m of source.matchAll(
        /\.tools\.register\(\s*(?:[\w$.]+\(\s*)?\{\s*name:\s*['"]([\w-]+)['"]/g,
      ))
        result.tools.push(m[1])
      for (const m of source.matchAll(
        /\.commands\.register\(\s*\{\s*name:\s*['"]([\w-]+)['"]/g,
      ))
        result.commands.push(m[1])
      break
    } catch {
      /* Try the loader realm when the profile does not resolve the package. */
    }
  return result
}
type ScanContext = Pick<
  Context,
  | 'profileContext'
  | 'pluginManager'
  | 'skills'
  | 'mcpManager'
  | 'tools'
  | 'workingDirectory'
  | 'commands'
  | 'loader'
>
export async function scanInstalled(
  ctx: ScanContext,
  manager: PackManager,
  agent?: Agent,
) {
  let names: string[] = []
  try {
    names = (ctx.tools?.getAll?.(agent) ?? ctx.tools?.schemas?.(agent) ?? [])
      .map((t) => t.name)
      .filter(safeId)
  } catch {
    /* A preset can have no selected root until its first turn. */
  }
  const cwd = agent && (await ctx.workingDirectory?.ensure(agent))
  const unavailable: string[] = []
  async function collect<T>(
    name: string,
    fn: () => T[] | Promise<T[]>,
  ): Promise<T[]> {
    try {
      return await fn()
    } catch {
      unavailable.push(name)
      return []
    }
  }
  const [bundles, plugins, skills, servers] = await Promise.all([
    collect('bundles', () => ctx.pluginManager?.listBundles() ?? []),
    collect('plugins', () => ctx.pluginManager?.listPlugins() ?? []),
    collect('skills', () => ctx.skills?.list({ cwd, scope: agent }) ?? []),
    collect('mcp', () => ctx.mcpManager?.list() ?? []),
  ])
  const rows: {
    id: string
    name: string
    description: string
    kind: string
    tools: string[]
    commands: string[]
    built: boolean
  }[] = []
  const add = (
    id: string,
    name: string,
    description: string,
    kind: string,
    tools: string[],
    commands: string[],
  ) => {
    if (!safeId(id) || rows.some((r) => r.id === id)) return
    rows.push({
      id,
      name,
      description,
      kind,
      tools,
      commands,
      built: manager.entries.has(id),
    })
  }
  const installed = new Map(
    bundles.filter((b) => b.installed && !b.official).map((b) => [b.name, b]),
  )
  const commands = agent
    ? (ctx.commands?.list(agent).map((c) => c.name) ?? [])
    : []
  for (const p of plugins) {
    if (
      !p.moduleName ||
      p.moduleName.startsWith('@deepseek-ai/') ||
      p.moduleName === 'dsh-plugin-whale-pet' ||
      bundles.some(
        (b) => b.official && b.rows?.some((r) => r.moduleName === p.moduleName),
      )
    )
      continue
    const id = idOf(p.moduleName),
      decl = await declared(ctx, p.moduleName),
      binding = manager.entries.get(id)?.binding
    add(
      id,
      title(p.meta?.title) ?? p.moduleName,
      title(p.meta?.description) ??
        installed.get(p.moduleName)?.description ??
        '',
      'plugin',
      names.filter((n) => decl.tools.includes(n) || binding?.tools.includes(n)),
      commands.filter((n) => decl.commands.includes(n)),
    )
  }
  for (const b of installed.values())
    if (
      b.name !== 'dsh-plugin-whale-pet' &&
      !rows.some((r) => b.rows?.some((p) => idOf(p.moduleName) === r.id))
    )
      add(idOf(b.name), b.name, b.description ?? '', 'plugin', [], [])
  for (const s of skills)
    if (s.source !== 'bundled' && s.name !== 'whale-pet-plugin-forge')
      add(s.name, s.name, s.description, 'skill', [], ['/' + s.name])
  for (const s of servers)
    if (s.configured)
      add(
        idOf(s.name),
        s.name,
        'MCP Server',
        'mcp',
        names.filter((n) => n.startsWith('mcp__' + s.name + '__')),
        [],
      )
  return { extensions: rows, candidates: names, unavailable }
}
function discovery(ctx: Context, agent?: Agent): ScanContext {
  const preset = agent ? ctx.get('agentPresets') : undefined
  function service<K extends keyof ScanContext>(
    key: K,
  ): ScanContext[K] | undefined {
    return (
      (agent &&
        (preset?.serviceFor(agent, key) as ScanContext[K] | undefined)) ??
      ctx.get(key)
    )
  }
  return {
    profileContext: ctx.get('profileContext'),
    pluginManager: ctx.get('pluginManager'),
    loader: ctx.get('loader'),
    skills: service('skills'),
    mcpManager: service('mcpManager'),
    tools: service('tools'),
    commands: service('commands'),
    workingDirectory: ctx.get('workingDirectory'),
  }
}
export const name = 'whale-pet'
export function apply(ctx: Context, options: { companion?: boolean } = {}) {
  return ctx.effect(async () => {
    const manager = new PackManager(customRoot())
    await manager.reload()
    const engine = new Engine(manager)
    const stopWatch = await PackWatcher(manager, (ids) => engine.refresh(ids))
    let stopLocal: (() => Promise<void>) | undefined,
      starting: Promise<void> | undefined
    const enable = () =>
      (starting ??= (async () => {
        stopLocal = await startCompanion(engine)
      })().catch((e) => {
        starting = undefined
        throw e
      }))
    if (options.companion) await enable()
    let cfg: ImageConfig = {}
    const note = (ex: Execution, status: 'start' | 'end' | 'error') => {
      const skills = new Set(
        [...manager.entries.values()].flatMap((v) => v.binding.skills),
      )
      const e = sanitize(
        engine.session(ex.agent?.session.id ?? 'global'),
        ex.name,
        ex.arguments,
        status,
        new Set([ex.name]),
        skills,
      )
      engine.event(e, ex.callId)
    }
    ctx.on('tools/execute', async (ex, next) => {
      note(ex, 'start')
      return next()
    })
    ctx.on('tools/result', (ex, r) => {
      const value = r.value as { exitCode?: number; exit_code?: number } | null
      const code = value?.exitCode ?? value?.exit_code
      note(
        ex,
        r.isError || (typeof code === 'number' && code !== 0) ? 'error' : 'end',
      )
    })
    ctx.on('session/event', (session, e) => {
      if (e.type === 'approval/asked' || e.type === 'approval/decided') {
        if (typeof e.data.id === 'string')
          engine.approval(engine.session(session.id), e.data.id, e.type === 'approval/asked')
        return
      }
      if (e.type === 'user/message') {
        const origin = e.data.source
        if (
          origin?.kind === 'skill-invocation' &&
          origin.name &&
          engine.router.bindings.some((b) => b.skills.includes(origin.name!))
        )
          engine.event(
            {
              sessionId: engine.session(session.id),
              eventType: 'tool',
              status: 'start',
              skillName: origin.name,
            },
            'skill',
          )
        return
      }
      if (!['turn/start', 'turn/end'].includes(e.type)) return
      const k = e.data.reason?.kind
      engine.event({
        sessionId: engine.session(session.id),
        eventType: 'turn',
        status:
          e.type === 'turn/start'
            ? 'start'
            : k === 'completed'
              ? 'end'
              : k === 'error' || k === 'blocked'
                ? 'error'
                : 'cancel',
      })
    })
    const skill = await readFile(
      join(root, 'skills/whale-pet-plugin-forge/SKILL.md'),
      'utf8',
    )
    const definition = {
      name: 'whale-pet-plugin-forge',
      source: 'runtime',
      provider: name,
      description: '为已安装扩展设计鲸鱼娘专属像素动效。',
      content: skill.replace(/^---[\s\S]*?---\s*/, ''),
    }
    ctx.inject(['skills'], (s) => {
      s.skills!.register(definition)
    })
    const presetSkills = new Map<NonNullable<Context['skills']>, () => void>()
    const attachSkill = (agent: Agent) => {
      const registry = ctx
        .get('agentPresets')
        ?.serviceFor(agent, 'skills') as Context['skills']
      if (registry && !presetSkills.has(registry))
        presetSkills.set(registry, registry.register(definition))
    }
    ctx.on('agent/created', ({ agent }) => attachSkill(agent))
    for (const agent of ctx.get('agents')?.list() ?? []) attachSkill(agent)
    async function build(a: Record<string, unknown>) {
      return buildCustom(
        checkSpec(a.spec),
        checkBinding(a.binding),
        a.placeholder === true,
        manager.directory,
        cfg,
      )
    }
    ctx.inject(['tools'], (s) => {
      const register = (
        name: string,
        description: string,
        properties: Tool['parameters'],
        fn: Tool['execute'],
      ) =>
        s.tools!.register({
          name,
          description,
          parameters: {
            type: 'object',
            properties,
            additionalProperties: false,
            required: Object.keys(properties).filter(
              (k) => k !== 'placeholder',
            ),
          },
          output: {
            schema: { type: 'string' },
            render: (_, value) => [{ type: 'text', text: value }],
          },
          execute: fn,
        })
      register(
        'scan_installed_extensions',
        '扫描当前会话可见的插件、Skill 和 MCP，返回工具候选与已生成状态。',
        {},
        async (_, ex) =>
          JSON.stringify(
            await scanInstalled(discovery(s, ex.agent), manager, ex.agent),
          ),
      )
      register(
        'build_plugin_sprite_pack',
        '根据已确认的分镜和绑定生成专属动效。',
        {
          spec: { type: 'string', description: 'ActionSpec JSON' },
          binding: { type: 'string', description: 'Binding JSON' },
          placeholder: { type: 'boolean', description: '离线绘图' },
        },
        async (a) =>
          build({
            ...a,
            spec: JSON.parse(String(a.spec)),
            binding: JSON.parse(String(a.binding)),
          }),
      )
    })
    ctx.inject(['connection'], (s) => {
      const route = (
        path: string,
        method: string,
        fn: (req: Request) => Promise<Response> | Response,
      ) =>
        s.effect(() =>
          s.connection.fetch.register({
            path: '/api/whale-pet/' + path,
            methods: [method],
            requestBody: 'buffered',
            fetch: async (req) => {
              try {
                return await fn(req)
              } catch {
                return Response.json(
                  { error: '请求失败，请检查输入、凭据或资源状态。' },
                  { status: 400 },
                )
              }
            },
          }),
        )
      route('state', 'GET', async (req) =>
        Response.json(
          await engine.wait(
            Number(new URL(req.url).searchParams.get('after') ?? -1),
            req.signal,
          ),
        ),
      )
      route('catalog', 'GET', () => Response.json(engine.catalog()))
      route('sheet', 'GET', (req) => {
        const item = manager.entries.get(
          new URL(req.url).searchParams.get('id') ?? '',
        )
        return item
          ? new Response(new Uint8Array(item.bytes), {
              headers: { 'Content-Type': 'image/png' },
            })
          : new Response(null, { status: 404 })
      })
      route('anchor', 'GET', async (req) => {
        const id = new URL(req.url).searchParams.get('id') ?? ''
        if (
          !['ref_front', 'ref_side', 'ref_back', 'whale_pixel_master'].includes(
            id,
          )
        )
          return new Response(null, { status: 404 })
        return new Response(
          new Uint8Array(await readFile(join(anchors, id + '.png'))),
          {
            headers: {
              'Content-Type': 'image/png',
              'Cache-Control': 'no-store',
            },
          },
        )
      })
      route('extensions', 'GET', async () =>
        Response.json(
          await scanInstalled(
            discovery(s, s.get('agents')?.list().at(-1)),
            manager,
            s.get('agents')?.list().at(-1),
          ),
        ),
      )
      route('action', 'POST', async (req) => {
        if (
          req.headers.get('content-type')?.split(';')[0] !== 'application/json'
        )
          return new Response(null, { status: 415 })
        const a = (await req.json()) as Record<string, unknown>
        switch (a.op) {
          case 'dismiss-notice':
            if (typeof a.id !== 'string') throw Error('无效提醒')
            engine.dismissResult(a.id)
            break
          case 'preview':
            engine.preview(String(a.id))
            break
          case 'config': {
            if (
              typeof a.baseURL !== 'string' ||
              typeof a.model !== 'string' ||
              typeof a.key !== 'string'
            )
              throw Error()
            if (
              a.baseURL &&
              a.baseURL !==
                (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1') &&
              !a.key
            )
              throw Error()
            cfg = { baseURL: a.baseURL, model: a.model, key: a.key }
            break
          }
          case 'master':
            await forgePixelMaster(cfg)
            break
          case 'companion':
            await enable()
            break
          case 'build':
            await build(a)
            break
          case 'propose': {
            const row = (
              await scanInstalled(
                discovery(s, s.get('agents')?.list().at(-1)),
                manager,
                s.get('agents')?.list().at(-1),
              )
            ).extensions.find((r) => r.id === a.id)
            if (!row) throw Error()
            return Response.json(propose(row.id, row.tools, row.description))
          }
          default:
            throw Error()
        }
        return Response.json({ ok: true })
      })
    })
    return async () => {
      for (const detach of presetSkills.values()) detach()
      await stopWatch()
      await starting
      await stopLocal?.()
      engine.close()
    }
  }, '鲸鱼娘桌宠')
}
