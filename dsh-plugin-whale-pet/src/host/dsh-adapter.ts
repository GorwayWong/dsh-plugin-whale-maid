import { constants } from 'node:fs'
import { open, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { isImageProvider, imageProviders, type ImageDestination } from '../core/image-providers'
import { ImageCircuit, ImageServiceError } from '../forge/image-service'
import { Engine } from './engine'
import { PackManager, PackWatcher } from '../core/packs'
import { sanitize } from '../core/runtime'
import { safeId, propose, checkSpec, workshopSkill } from '../core/model'
import {
  anchors,
  root,
  customRoot,
  buildCustom, imageKey, imageEndpoint,
  skillPackId, importSkillStrip,
  type ImageConfig,
} from '../forge/forge'
import { launchWindows } from './windows'
import { launchDesktop, startCompanion } from './companion'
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
  get(key: 'userQuestions'): Context['userQuestions']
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
  userQuestions?: {
    ask(request: {
      agent: Agent; signal: AbortSignal
      questions: { id:string; question:string; detail:string; options:{label:string}[]
        intent:{ kind:'approval'; approve:string; reject:string } }[]
    }): Promise<{ answers:{ id:string; selected:string[]; custom?:string }[] }>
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
async function visibleSkills(ctx: Context, engine: Engine, agent?: Agent) {
  const cwd = agent && await ctx.get('workingDirectory')?.ensure(agent)
  const registry = (agent && ctx.get('agentPresets')?.serviceFor(agent, 'skills') as Context['skills']) ?? ctx.get('skills')
  const rows = await registry?.list({ cwd, scope: agent }) ?? []
  return {
    references: { front: join(anchors, 'ref_front.png'), side: join(anchors, 'ref_side.png'),
      master: join(anchors, 'whale_pixel_master.png'), idle: join(root, 'assets/original/idle.png'), writeDocs: join(root, 'assets/original/write_docs.png') },
    extensions: rows.filter(s => safeId(s.name) && s.name !== workshopSkill).map(s => ({
      id: skillPackId(s.name), name: s.name, description: s.description, kind: 'skill',
      existingAction: engine.router.skillAction(s.name),
      built: !!engine.router.skillAction(s.name),
    })),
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
        stopLocal = await startCompanion(engine, process.platform === 'win32' ? windowsDesktop : undefined)
      })().catch((e) => {
        starting = undefined
        throw e
      }))
    let stopDesktop: (() => void) | undefined
    // Windows uses inherited pipes. Starting its window needs no HTTP listener.
    const windowsDesktop = () => (stopDesktop ??= launchWindows(engine, root, () => {
      stopDesktop = undefined
    }))
    const macDesktop = process.platform === 'darwin' && !!process.env.DSH_CLIENT_VERSION
    if (macDesktop) {
      try {
        await enable()
        stopDesktop = launchDesktop(engine, root)
      } catch (err) {
        console.warn('桌宠使用应用内显示：', err)
      }
    } else if (process.platform === 'win32' && (process.env.DSH_CLIENT_VERSION || options.companion)) {
      windowsDesktop()
      if (options.companion) await enable()
    } else if (options.companion) await enable()
    const initialProvider = process.env.WHALE_PET_IMAGE_PROVIDER
    let cfg: ImageConfig = { provider: isImageProvider(initialProvider) ? initialProvider : 'openai' }
    let imageCircuit = new ImageCircuit()
    const editsConfigured = () => !!imageKey(cfg)
    const modelHint = '优先使用当前 DSH 对话中具备图像生成能力的模型或工具，生成后导入透明 PNG。对话无法生图时，可请用户选择是否改用生图 API。'
    let configRevision = 0
    function destination(): ImageDestination {
      const provider = cfg.provider ?? 'openai'
      const model = cfg.model || (provider === 'openai' && process.env.OPENAI_IMAGE_MODEL) || imageProviders[provider].model
      const service = imageProviders[provider].name
      const host = (provider === 'openai' ? imageEndpoint(cfg.baseURL) : new URL(imageProviders[provider].endpoint)).host
      return { service, model, host, revision: configRevision }
    }
    const asking = new Set<string>()
    async function askForApi(ex: Execution, skillName: string, story: string) {
      const questions = ctx.get('userQuestions')
      if (!ex.agent || !questions?.ask)
        return '此客户端无法在当前会话确认。可在设置的「动作工坊」查看接收方并手动生成，或导入 PNG。'
      const session = ex.agent.session.id
      if (asking.has(session)) return '当前会话已有一项生图确认，请先处理。'
      asking.add(session)
      try {
        const { service, model, host } = destination()
        const approve = '仅本次使用 API', reject = '保留分镜'
        const answer = await questions.ask({ agent: ex.agent, signal: ex.signal, questions: [{
          id: 'generate', question: '为 ' + skillName + ' 改用生图 API 吗？',
          detail: '接收方为 ' + service + '（' + host + '），模型为 ' + model + '。将发送角色朝向图、像素母版和本次动作提示词。服务商可能按次计费。\n本次分镜：' + story,
          options: [{label:reject}, {label:approve}], intent:{kind:'approval', approve, reject},
        }] })
        const choice = answer.answers[0]
        if (!ex.signal?.aborted && answer.answers.length === 1 && choice?.id === 'generate' &&
            !choice.custom && choice.selected.length === 1 && choice.selected[0] === approve) return
        return '已保留分镜，本次没有调用生图 API。'
      } catch {
        return '未收到本次授权。分镜可继续使用，也可在设置的「动作工坊」手动生成或导入。'
      } finally { asking.delete(session) }
    }
    const note = (ex: Execution, status: 'start' | 'end' | 'error') => {
      const skills = new Set(
        [workshopSkill, ...engine.router.bindings.flatMap((v) => v.skills)],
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
      try { note(ex, 'start') } catch { /* Animation observers must allow dispatch. */ }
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
          safeId(origin.name)
        )
          engine.event(
            {
              sessionId: engine.session(session.id),
              eventType: 'tool',
              status: 'start',
              skillName: origin.name,
            },
            'loaded-skill',
          )
        return
      }
      if (!['turn/start', 'turn/end'].includes(e.type)) return
      const k = e.data.reason?.kind
      engine.event({
        sessionId: engine.session(session.id),
        eventType: 'turn',
        blocked: k === 'blocked',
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
      join(root, 'skills/whale-pet-skill-forge/SKILL.md'),
      'utf8',
    )
    const definition = {
      name: workshopSkill,
      source: 'runtime',
      provider: name,
      description: '为当前可见 Skill 设计、生成和导入鲸鱼伙伴专属动画。',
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
    async function publishPack(id: string) {
      const changed = await manager.reload()
      if (changed.length) engine.refresh(changed)
      if (manager.issues.has(id) || !manager.entries.has(id)) throw Error('动作包加载失败')
      return id
    }
    async function build(a: Record<string, unknown>, agent?: Agent,
      confirm?: (story: string) => Promise<string | undefined>, signal?: AbortSignal) {
      const row = (await visibleSkills(ctx, engine, agent)).extensions.find(s => s.name === a.skill_name)
      if (!row) throw Error('目标 Skill 当前不可见')
      if (a.png_base64 === undefined && a.png_path === undefined && a.placeholder !== true &&
          (!confirm || !editsConfigured())) {
        if (row.existingAction) engine.preview(row.existingAction)
        const current = row.existingAction ? '已使用该 Skill 的已有专属动画。' : '当前没有该 Skill 的专属动画。'
        return current + modelHint + (!editsConfigured() ? '备用 API 尚未配置。如用户愿意使用，请到「生图 API」设置密钥。' : '')
      }
      const spec = checkSpec(a.spec)
      if (spec.id !== row.id) throw Error('分镜与目标 Skill 不匹配')
      const binding = { pluginId: row.id, tools: [], skills: [row.name] }
      if (a.png_path !== undefined) {
        if (!agent || typeof a.png_path !== 'string' || a.png_base64 !== undefined) throw Error('需要当前会话中的单个 PNG 文件')
        const dir = await ctx.get('workingDirectory')?.ensure(agent, signal)
        if (!dir) throw Error('当前会话没有可用工作目录，请从设置页导入 PNG')
        const base = await realpath(dir), path = await realpath(resolve(base, a.png_path))
        const rel = relative(base, path)
        if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('只可导入当前会话工作目录中的 PNG')
        const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
        let bytes: Buffer
        try {
          const st = await handle.stat()
          if (!st.isFile() || st.size > 8 * 1024 * 1024) throw Error('需要 8 MiB 以内的 PNG 文件')
          bytes = Buffer.alloc(st.size)
          let offset = 0
          while (offset < bytes.length) {
            signal?.throwIfAborted()
            const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset)
            if (!bytesRead) throw Error('PNG 文件读取不完整，请在生成完成后导入')
            offset += bytesRead
          }
        } finally { await handle.close() }
        return publishPack(await importSkillStrip(spec, binding, bytes, manager.directory))
      }
      if (a.png_base64 !== undefined) {
        if (typeof a.png_base64 !== 'string' || a.png_base64.length > 11184812) throw Error('图片过大')
        return publishPack(await importSkillStrip(spec, binding, Buffer.from(a.png_base64, 'base64'), manager.directory))
      }
      if (a.placeholder === true) return engine.previewSample(spec)
      try {
        imageCircuit.assertAvailable()
        const target = destination()
        const current: ImageConfig = { ...cfg, key:imageKey(cfg), model:target.model, signal,
          baseURL:cfg.provider === 'openai' ? imageEndpoint(cfg.baseURL).href : undefined }
        if (!confirm) return modelHint
        const decision = await confirm(spec.story)
        if (decision) return decision
        const latest = destination()
        if (signal?.aborted || target.revision !== latest.revision || target.host !== latest.host ||
            target.model !== latest.model || current.key !== imageKey(cfg))
          return '请求已取消或生图配置已改变。请重新确认，本次没有提交。'
        return await publishPack(await imageCircuit.run(() => buildCustom(spec, binding, false, manager.directory, current)))
      } catch (err) {
        const fallback = engine.router.skillAction(row.name)
        if (fallback && engine.catalog().some(pack => pack.id === fallback)) {
          engine.preview(fallback)
          return (err instanceof ImageServiceError ? err.message : '本次生成失败。') + '已恢复已有专属动画。' + modelHint
        }
        return (err instanceof ImageServiceError ? err.message : '本次生成失败，请检查服务配置和返回的动作条。') + modelHint
      }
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
              (k) => k === 'skill_name' || (k === 'spec' && name === 'request_skill_sprite_api'),
            ),
          },
          output: {
            schema: { type: 'string' },
            render: (_, value) => [{ type: 'text', text: value }],
          },
          execute: fn,
        })
      register(
        'list_animation_skills', '列出调用者可见的 Skill、职责与角色参考图路径。', {},
        async (_, ex) => JSON.stringify({ imagesEditConfigured: editsConfigured(),
          guidance: modelHint + '调用 request_skill_sprite_api 会向用户显示一次性确认。',
          ...await visibleSkills(s, engine, ex.agent) }),
      )
      register(
        'build_skill_sprite_pack', '导入当前对话生成的透明 PNG，或预览已有动作。',
        {
          skill_name: { type: 'string', description: '准确 Skill 名' },
          spec: { type: 'string', description: 'ActionSpec JSON' },
          png_base64: { type: 'string', description: '可选，透明 PNG 的 base64' },
          png_path: { type: 'string', description: '当前会话工作目录内的 PNG 路径，与 png_base64 二选一' },
          placeholder: { type: 'boolean', description: '显式离线预览' },
        },
        async (a, ex) => build({ ...a, spec: a.spec === undefined ? undefined : JSON.parse(String(a.spec)) }, ex.agent, undefined, ex.signal),
      )
      register('request_skill_sprite_api', '当前对话无法完成生图时，请宿主询问用户是否仅本次改用外部生图 API。确认后才提交一次。',
        { skill_name:{type:'string',description:'准确 Skill 名'}, spec:{type:'string',description:'本次分镜 ActionSpec JSON'} },
        async (a, ex) => build({ skill_name:a.skill_name, spec:JSON.parse(String(a.spec)) }, ex.agent,
          story => askForApi(ex, String(a.skill_name), story), ex.signal))
    })
    ctx.inject(['connection'], (s) => {
      const sessions = () => [...new Map((s.get('agents')?.list() ?? []).map(agent =>
        [agent.session.id, agent] as const)).values()]
      const selected = (session: unknown) => {
        const agents = sessions()
        if (!session && agents.length <= 1) return agents[0]
        const agent = agents.find(a => a.session.id === session)
        if (!agent) throw Error('请选择目标会话')
        return agent
      }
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
              } catch (err) {
                return Response.json(
                  { error: err instanceof ImageServiceError ? err.message : '请求失败，请检查输入、凭据或资源状态。' },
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
        const item = engine.artwork(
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
      route('image-config', 'GET', () => {
        const provider = cfg.provider ?? 'openai'
        let display: ImageDestination | undefined
        try { display = destination() } catch { /* Allow correcting a malformed environment endpoint in settings. */ }
        return Response.json({ destination:display, provider, configured: editsConfigured(), model: cfg.model || (provider === 'openai' && process.env.OPENAI_IMAGE_MODEL) || imageProviders[provider].model, baseURL: cfg.baseURL || '' })
      })
      route('extensions', 'GET', async req => {
        const ids = sessions().map(a => a.session.id)
        const session = new URL(req.url).searchParams.get('session')
        if (!session && ids.length > 1) return Response.json({ sessions: ids, imagesEditConfigured: editsConfigured(), extensions: [] })
        return Response.json({ sessions: ids, imagesEditConfigured: editsConfigured(), ...await visibleSkills(s, engine, selected(session)) })
      })
      route('action', 'POST', async (req) => {
        if (
          req.headers.get('content-type')?.split(';')[0] !== 'application/json'
        )
          return new Response(null, { status: 415 })
        const a = (await req.json()) as Record<string, unknown>
        switch (a.op) {
          case 'wake':
            engine.wake()
            break
          case 'preferences':
            engine.setPreferences(a.value)
            break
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
            const provider = a.provider ?? 'openai'
            if (!isImageProvider(provider) || (provider !== 'openai' && a.baseURL)) throw Error()
            if (provider === 'openai') imageEndpoint(a.baseURL)
            const key = a.key.trim() || ((cfg.provider ?? 'openai') === provider && (cfg.baseURL || '') === a.baseURL ? cfg.key : undefined)
            if (a.baseURL && a.baseURL !== (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1') && !key)
              throw new ImageServiceError('更改兼容 API 地址时，请同时填写该地址的密钥。')
            if (!key && !process.env[imageProviders[provider].env]) throw new ImageServiceError('请粘贴所选服务商的 API Key，或设置对应环境变量。')
            if (provider !== cfg.provider || a.baseURL !== (cfg.baseURL || '') || a.model.trim() !== (cfg.model || '') || key !== cfg.key) {
              imageCircuit = new ImageCircuit()
              configRevision++
            }
            cfg = { provider, baseURL: a.baseURL, model: a.model.trim(), key }
            break
          }
          case 'companion':
            if (process.platform === 'win32') windowsDesktop()
            await enable()
            break
          case 'build-api': {
            const offered = a.destination as ImageDestination | undefined
            const confirm = async () => {
              const now = destination()
              return offered && offered.revision === now.revision && offered.model === now.model &&
                offered.host === now.host && offered.service === now.service ? undefined : '服务配置已改变，请重新查看并确认。'
            }
            return Response.json({ result: await build({ skill_name:a.skill_name, spec:a.spec }, selected(a.session), confirm, req.signal) })
          }
          case 'build':
            return Response.json({ result: await build({skill_name:a.skill_name, spec:a.spec, png_base64:a.png_base64, placeholder:a.placeholder}, selected(a.session)) })
          case 'propose': {
            const row = (
              await visibleSkills(
                s,
                engine,
                selected(a.session),
              )
            ).extensions.find((r) => r.id === a.id)
            if (!row) throw Error()
            return Response.json(propose(row.id, [row.name], row.description))
          }
          default:
            throw Error()
        }
        return Response.json({ ok: true })
      })
    })
    return async () => {
      for (const detach of presetSkills.values()) detach()
      stopDesktop?.()
      await stopWatch()
      await starting
      await stopLocal?.()
      engine.close()
    }
  }, '鲸鱼娘桌宠')
}
