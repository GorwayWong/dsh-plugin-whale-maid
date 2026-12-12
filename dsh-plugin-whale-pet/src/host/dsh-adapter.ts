import { constants } from 'node:fs'
import { open, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { isImageProvider, imageProviders, type ImageDestination } from '../core/image-providers'
import { ImageCircuit, ImageServiceError } from '../forge/image-service'
import { stageUpload, UploadError } from '../forge/upload'
import { loadImageSettings, type ImageCredentialStore } from './image-settings'
import { newCandidate, skillVersions, versionSheet, decideVersion } from './skill-versions'
import { Engine } from './engine'
import { PackManager, PackWatcher } from '../core/packs'
import { sanitize } from '../core/runtime'
import { safeId, propose, checkSpec, workshopSkill } from '../core/model'
import {
  anchors,
  root,
  customRoot,
  buildCustom, imageKey, imageKeyHint, imageEndpoint, listImageModels,
  skillPackId, importSkillStrip,
  type ImageConfig,
} from '../forge/forge'
import { windowsCompanion } from './windows'
import { macCompanion, startCompanion } from './companion'
interface Agent {
  session: { id: string; header?: {cwd?:string; createdAt?:number} }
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
  waterfall?(name:'workspace/session-activity', query:{sessionId:string}, next:()=>Promise<unknown[]>): Promise<unknown>
  get(key: 'credentials'): ImageCredentialStore | undefined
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
      session: { id: string; header?: { origin?: string; delegationDepth?: number } },
      e: {
        type: string
        data: {
          id?: string
          reason?: { kind: string }
          source?: { kind?: string; name?: string; callId?: string }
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
function inheritedPack(row: {id:string; existingAction?:string}) {
  const source = row.existingAction?.replace(/^custom_plugin:/,'')
  return safeId(source) && source !== row.id ? source : undefined
}
export const name = 'whale-pet'
export const inject = ['credentials']
export function apply(ctx: Context, options: { companion?: boolean } = {}) {
  return ctx.effect(async () => {
    const imageSettings = await loadImageSettings(ctx.get('credentials'))
    const manager = new PackManager(customRoot())
    const engine = new Engine(manager, join(customRoot(), '..', 'appearance.json'),
      async sessionId => ctx.waterfall?.('workspace/session-activity', {sessionId}, async () => []))
    const stopWatch = await PackWatcher(manager, (ids) => engine.refresh(ids))
    engine.refresh([])
    let stopLocal: (() => Promise<void>) | undefined,
      starting: Promise<void> | undefined
    const enable = () =>
      (starting ??= (async () => {
        stopLocal = await startCompanion(engine, process.platform === 'win32' ? windowsDesktop : undefined)
      })().catch((e) => {
        starting = undefined
        throw e
      }))
    // Windows uses inherited pipes. Starting its window needs no HTTP listener.
    const desktop = windowsCompanion(engine, root)
    const windowsDesktop = desktop.open
    const macDesktop = process.platform === 'darwin' && !!process.env.DSH_CLIENT_VERSION
    const macWindow = macDesktop ? macCompanion(engine, root) : undefined
    if (macWindow) {
      try {
        await enable()
        if (!engine.petClosed) void macWindow.open().catch((err) => console.warn('桌面伙伴使用应用内显示：', err))
      } catch (err) {
        console.warn('桌面伙伴使用应用内显示：', err)
      }
    } else if (process.platform === 'win32' && (process.env.DSH_CLIENT_VERSION || options.companion)) {
      if (!engine.petClosed) void windowsDesktop().catch(error => console.warn('桌面伙伴使用应用内显示：',error))
      if (options.companion) await enable()
    } else if (options.companion) await enable()
    let cfg = imageSettings.active()
    const circuits = new Map<string, ImageCircuit>()
    const editsConfigured = () => !!imageKey(cfg)
    const modelHint = '优先使用当前 DSH 对话中具备图像生成能力的模型或工具，生成后导入透明 PNG。对话无法生图时，可请用户选择是否改用生图 API。'
    let configRevision = 0
    function syncImageConfig() {
      const latest = imageSettings.active()
      if (latest.provider !== cfg.provider || latest.baseURL !== cfg.baseURL || latest.model !== cfg.model || latest.key !== cfg.key) {
        circuits.clear()
        configRevision++
      }
      cfg = latest
    }
    async function refreshImageConfig() {
      await imageSettings.refresh()
      syncImageConfig()
    }
    function destination(config: ImageConfig = cfg): ImageDestination {
      const provider = config.provider ?? 'openai'
      const model = config.model || (provider === 'openai' && process.env.OPENAI_IMAGE_MODEL) || imageProviders[provider].model
      const service = imageProviders[provider].name
      const host = (provider === 'openai' ? imageEndpoint(config.baseURL) : new URL(imageProviders[provider].endpoint)).host
      return { service, model, host, revision: configRevision }
    }
    const asking = new Set<string>()
    async function askForApi(ex: Execution, skillName: string, story: string, target: ImageDestination) {
      const questions = ctx.get('userQuestions')
      if (!ex.agent || !questions?.ask)
        return '此客户端无法在当前会话确认。可在设置的「动作工坊」查看接收方并手动生成，或导入 PNG。'
      const session = ex.agent.session.id
      if (asking.has(session)) return '当前会话已有一项生图确认，请先处理。'
      if (ex.signal?.aborted) return '未收到本次授权，已保留分镜。'
      asking.add(session)
      const noticeSession = engine.session(session), noticeCall = 'image:' + ex.callId
      engine.approval(noticeSession, noticeCall, true)
      try {
        const { service, model, host } = target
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
      } finally {
        asking.delete(session)
        engine.approval(noticeSession, noticeCall, false)
      }
    }
    const note = (ex: Execution, status: 'start' | 'end' | 'error' | 'cancel', questionPending = false) => {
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
      if (questionPending) e.questionPending = true
      engine.event(e, ex.callId)
    }
    ctx.on('tools/execute', async (ex, next) => {
      try {
        if (!ex.signal?.aborted) note(ex, 'start')
      } catch { /* Animation observers must allow dispatch. */ }
      return next()
    })
    ctx.on('tools/result', (ex, r) => {
      if (ex.signal?.aborted) {
        note(ex, 'cancel')
        return
      }
      const value = r.value as { exitCode?: number; exit_code?: number; pending?: boolean } | null
      const code = value?.exitCode ?? value?.exit_code
      const failed = r.isError || (typeof code === 'number' && code !== 0)
      note(ex, failed ? 'error' : 'end', !failed && ex.name === 'ask_user_question' && value?.pending === true)
    })
    ctx.on('session/event', (session, e) => {
      if (e.type === 'approval/asked' || e.type === 'approval/decided') {
        if (typeof e.data.id === 'string')
          engine.approval(engine.session(session.id), e.data.id, e.type === 'approval/asked')
        return
      }
      if (e.type === 'user/message') {
        const origin = e.data.source
        engine.firstMessage(engine.session(session.id), origin?.kind)
        if (origin?.kind === 'user-question-reply' && typeof origin.callId === 'string') {
          engine.answerQuestion(engine.session(session.id), origin.callId)
          return
        }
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
        delegated: session.header?.origin === 'subagent' || (session.header?.delegationDepth ?? 0) > 0,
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
      description: '为当前可见 Skill 设计、生成和导入桌面伙伴专属动画。',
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
    async function build(a: Record<string, unknown>, agent?: Agent,
      confirm?: (story: string, target: ImageDestination) => Promise<string | undefined>, signal?: AbortSignal) {
      if (a.png_base64 === undefined && a.png_path === undefined && a.placeholder !== true)
        await refreshImageConfig()
      const row = (await visibleSkills(ctx, engine, agent)).extensions.find(s => s.name === a.skill_name)
      if (!row) throw Error('目标 Skill 当前不可见')
      const requested = a.provider
      if (requested !== undefined && !isImageProvider(requested)) throw Error('未知生图厂商')
      const selectedConfig = () => requested ? imageSettings.forProvider(requested) : cfg
      const chosen = selectedConfig()
      if (requested && !imageKey(chosen)) return '请先在生图 API 设置中配置' + imageProviders[requested].name
      if (a.png_base64 === undefined && a.png_path === undefined && a.placeholder !== true &&
          (!confirm || !imageKey(chosen))) {
        if (row.existingAction) engine.preview(row.existingAction)
        const current = row.existingAction ? '已使用该 Skill 的已有专属动画。' : '当前没有该 Skill 的专属动画。'
        return current + modelHint + (!editsConfigured() ? '备用 API 尚未配置。如用户愿意使用，请到「生图 API」设置密钥。' : '')
      }
      const spec = checkSpec(a.spec)
      if (spec.id !== row.id) throw Error('分镜与目标 Skill 不匹配')
      const binding = { pluginId: row.id, tools: [], skills: [row.name] }
      for (const value of [a.user_prompt, a.generation_prompt]) {
        if (value !== undefined && (typeof value !== 'string' || value.length > 65536)) throw Error('提示词须为 65536 字符以内的文本')
      }
      if (a.placeholder === true) return engine.previewSample(spec)
      const candidate = {...await newCandidate(join(manager.directory, row.id), inheritedPack(row)),
        userPrompt:a.user_prompt as string | undefined, generationPrompt:a.generation_prompt as string | undefined}
      const ready = '候选动画已生成。请到「设置 → 鲸鱼娘桌面伙伴 → 动作工坊」选择 ' + row.name + '，预览后决定是否应用。候选编号 ' + candidate.token
      async function stage(bytes: Buffer) {
        await importSkillStrip(spec, binding, bytes, manager.directory, 'codex', undefined, candidate)
        return ready
      }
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
        return stage(bytes)
      }
      if (a.png_base64 !== undefined) {
        if (typeof a.png_base64 !== 'string' || a.png_base64.length > 11184812) throw Error('图片过大')
        return stage(Buffer.from(a.png_base64, 'base64'))
      }
      try {
        const target = destination(chosen)
        const circuitKey = JSON.stringify([target.service, target.model, target.host])
        const imageCircuit = circuits.get(circuitKey) ?? new ImageCircuit()
        circuits.set(circuitKey, imageCircuit)
        imageCircuit.assertAvailable()
        const current: ImageConfig = { ...chosen, userPrompt:candidate.userPrompt, appearanceOverride:a.appearance_override === true, key:imageKey(chosen), model:target.model, signal,
          baseURL:chosen.provider === 'openai' ? imageEndpoint(chosen.baseURL).href : undefined }
        if (!confirm) return modelHint
        const decision = await confirm([spec.story, candidate.userPrompt].filter(Boolean).join('\n'), target)
        if (decision) return decision
        await refreshImageConfig()
        const latestConfig = selectedConfig()
        const latest = destination(latestConfig)
        if (signal?.aborted || target.revision !== latest.revision || target.host !== latest.host ||
            target.model !== latest.model || current.key !== imageKey(latestConfig) || latest.service !== target.service || (latestConfig.provider === 'openai' && current.baseURL !== imageEndpoint(latestConfig.baseURL).href))
          return '请求已取消或生图配置已改变。请重新确认，本次没有提交。'
        await imageCircuit.run(() => buildCustom(spec, binding, false, manager.directory, current, candidate))
        return ready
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
        async (_, ex) => {
          await refreshImageConfig()
          return JSON.stringify({ imagesEditConfigured: editsConfigured(),
          guidance: modelHint + '调用 request_skill_sprite_api 会向用户显示一次性确认。',
          ...await visibleSkills(s, engine, ex.agent) })
        },
      )
      register(
        'build_skill_sprite_pack', '导入当前对话生成的透明 PNG，或预览已有动作。',
        {
          skill_name: { type: 'string', description: '准确 Skill 名' },
          spec: { type: 'string', description: 'ActionSpec JSON' },
          png_base64: { type: 'string', description: '可选，透明 PNG 的 base64' },
          png_path: { type: 'string', description: '当前会话工作目录内的 PNG 路径，与 png_base64 二选一' },
          user_prompt:{type:'string',description:'用户创作要求原文'},
          generation_prompt:{type:'string',description:'实际提交给会话生图工具的提示词（若可获得）'},
          placeholder: { type: 'boolean', description: '显式离线预览' },
        },
        async (a, ex) => build({ ...a, spec: a.spec === undefined ? undefined : JSON.parse(String(a.spec)) }, ex.agent, undefined, ex.signal),
      )
      register('request_skill_sprite_api', '显式要求 API、指定厂商或会话生图失败时，请宿主确认本次外部生图。确认后才提交一次。',
        { provider:{type:'string',enum:Object.keys(imageProviders)}, user_prompt:{type:'string',description:'用户创作要求原文'}, appearance_override:{type:'boolean',description:'用户显式指定不同外观或画风'}, skill_name:{type:'string',description:'准确 Skill 名'}, spec:{type:'string',description:'本次分镜 ActionSpec JSON'} },
        async (a, ex) => build({ ...a, spec:JSON.parse(String(a.spec)) }, ex.agent,
          (story,target) => askForApi(ex, String(a.skill_name), story,target), ex.signal))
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
                  { error: err instanceof ImageServiceError || err instanceof UploadError ? err.message : '请求失败，请检查输入、凭据或资源状态。' },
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
      route('sheet', 'GET', async req => {
        const query = new URL(req.url).searchParams
        const bytes = await engine.sheet(query.get('id') ?? '', query.get('v'))
        return bytes
          ? new Response(new Uint8Array(bytes), {headers:{'Content-Type':'image/png'}})
          : new Response(null, {status:404})
      })
      route('version-sheet', 'GET', async req => {
        const query = new URL(req.url).searchParams, id = query.get('id') ?? ''
        if (!safeId(id)) throw Error()
        const bytes = await versionSheet(join(manager.directory,id), id, query.get('token') ?? '', query.get('revision') ?? '')
        return new Response(new Uint8Array(bytes), {headers:{'Content-Type':'image/png'}})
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
      route('image-config', 'GET', async () => {
        await refreshImageConfig()
        const provider = cfg.provider ?? 'openai'
        let display: ImageDestination | undefined
        try { display = destination() } catch { /* Allow correcting a malformed environment endpoint in settings. */ }
        return Response.json({ destination:display, provider, profiles:imageSettings.previews(), canListModels:true, keyHint:imageKeyHint(cfg), configured: editsConfigured(), model: cfg.model || (provider === 'openai' && process.env.OPENAI_IMAGE_MODEL) || imageProviders[provider].model, baseURL: cfg.baseURL || '' }, {headers:{'Cache-Control':'no-store'}})
      })
      route('extensions', 'GET', async req => {
        await refreshImageConfig()
        const agents = sessions()
        const ids = agents.map(a => a.session.id)
        const dialogs = agents.map(({session}) => ({id:session.id,
          project:session.header?.cwd?.split(/[\\/]/).filter(Boolean).pop(), createdAt:session.header?.createdAt}))
        const session = new URL(req.url).searchParams.get('session')
        if (!session && ids.length > 1) return Response.json({ sessions: ids, dialogs, imagesEditConfigured: editsConfigured(), extensions: [] })
        return Response.json({ sessions: ids, dialogs, imagesEditConfigured: editsConfigured(), ...await visibleSkills(s, engine, selected(session)) })
      })
      route('action', 'POST', async (req) => {
        if (
          req.headers.get('content-type')?.split(';')[0] !== 'application/json'
        )
          return new Response(null, { status: 415 })
        const a = (await req.json()) as Record<string, unknown>
        switch (a.op) {
          case 'reset-position':
            engine.resetPosition()
            break
          case 'resolve-mail': {
            const target = typeof a.token === 'string' ? engine.claimUI(a.token) : a.id
            if (typeof target !== 'string') return Response.json({ignored:true})
            if (['settings','workshop','inbox'].includes(target)) return Response.json({panel:target})
            const key=engine.targetSession(target)
            const session=engine.resolveSession(target)
            return Response.json({session, expired:!key},{headers:{'Cache-Control':'no-store'}})
          }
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
            return Response.json({message:await engine.tryPlayback(String(a.id))})
          case 'trial-result':
            engine.reportTrial(a.id, a.result === 'web' ? 'web' : 'failed')
            break
          case 'forget-image-config':
            if (!isImageProvider(a.provider)) throw Error()
            await imageSettings.forget(a.provider)
            syncImageConfig()
            return Response.json({ok:true})
          case 'list-models':
          case 'config': {
            if (
              typeof a.baseURL !== 'string' ||
              (a.op === 'config' && typeof a.model !== 'string') ||
              typeof a.key !== 'string'
            )
              throw Error()
            const provider = a.provider ?? 'openai'
            if (!isImageProvider(provider) || (provider !== 'openai' && a.baseURL)) throw Error()
            if (a.op === 'list-models') {
              await refreshImageConfig()
              const draft = imageSettings.draft(provider, a.baseURL, a.key)
              return Response.json({models:await listImageModels(draft, req.signal)})
            }
            if (typeof a.model !== 'string') throw Error()
            const saved = await imageSettings.save(provider, a.baseURL, a.key, a.model, a.activate !== false)
            syncImageConfig()
            return Response.json({ keyHint:imageKeyHint(saved), profiles:imageSettings.previews(), baseURL:saved.baseURL })
          }
          case 'close-pet':
            engine.setPetClosed(true)
            break
          case 'reopen-mac-pet': {
            if (!macWindow) throw Error('仅支持 Mac 桌面版')
            await enable()
            const wasClosed = engine.petClosed
            engine.setPetClosed(false)
            const status = await macWindow.open()
            return Response.json({ status: wasClosed ? 'opened' : status })
          }
          case 'companion':
            engine.setPetClosed(false)
            if (process.platform === 'win32') {
              await enable()
              try { return Response.json({status:await windowsDesktop()}) }
              catch { return Response.json({error:'独立窗口启动失败，已切回应用内显示。'}, {status:503}) }
            }
            await enable()
            break
          case 'upload-animation': {
            const row = (await visibleSkills(s, engine, selected(a.session))).extensions.find(r => r.id === a.id)
            if (!row) throw new UploadError('当前对话找不到这个 Skill，请重新选择')
            const candidate = await newCandidate(join(manager.directory, row.id), inheritedPack(row))
            await stageUpload(manager.directory, row, candidate, a)
            return Response.json({token: candidate.token})
          }
          case 'build-api': {
            const offered = a.destination as ImageDestination | undefined
            const confirm = async () => {
              const now = destination()
              return offered && offered.revision === now.revision && offered.model === now.model &&
                offered.host === now.host && offered.service === now.service ? undefined : '服务配置已改变，请重新查看并确认。'
            }
            return Response.json({ result: await build({ skill_name:a.skill_name, spec:a.spec, user_prompt:a.user_prompt, appearance_override:a.appearance_override }, selected(a.session), confirm, req.signal) })
          }
          case 'build':
            return Response.json({ result: await build({skill_name:a.skill_name, spec:a.spec, png_base64:a.png_base64, user_prompt:a.user_prompt, placeholder:a.placeholder}, selected(a.session)) })
          case 'use-default':
          case 'use-user':
          case 'trial-draft':
          case 'versions':
          case 'apply':
          case 'discard':
          case 'restore': {
            const row = (await visibleSkills(s, engine, selected(a.session))).extensions.find(r => r.id === a.id)
            if (!row) throw Error()
            if (a.op === 'trial-draft') {
              const versions = await skillVersions(manager.directory, row.id, inheritedPack(row))
              const draft = versions.candidates.find(v => v.token === a.token)
              if (!draft || draft.pack.url !== a.url) throw Error()
              const revision = new URL(draft.pack.url, 'http://localhost').searchParams.get('revision')!
              const bytes = await versionSheet(join(manager.directory,row.id),row.id,draft.token,revision)
              return Response.json({message:await engine.tryPlayback('', {pack:draft.pack,bytes})})
            }
            if (a.op === 'versions') return Response.json(await skillVersions(manager.directory, row.id, inheritedPack(row)))
            const done = await decideVersion(manager.directory, row.id, a.op, String(a.token), String(a.revision), inheritedPack(row))
            if (done && a.op !== 'discard') {
              const changed = await manager.reload([row.id])
              if (changed.length) engine.refresh(changed)
              if (manager.issues.has(row.id) || !engine.router.skillAction(row.name)) throw Error('动作包加载失败')
            }
            return Response.json({done})
          }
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
      macWindow?.stop()
      desktop.stop()
      await stopWatch()
      await starting
      await stopLocal?.()
      engine.close()
    }
  }, '鲸鱼娘桌面伙伴')
}
