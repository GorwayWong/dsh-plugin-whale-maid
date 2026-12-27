import { createHash } from 'node:crypto'
import { workshopSkill, safeId, type ActivityNoticeKind, type Binding } from './model'
export const skillPackId = (name: string) => 'skill-' + createHash('sha256').update(name).digest('hex').slice(0,24)
export type PetEvent = {
  sessionId: string
  eventType: 'turn' | 'tool'
  status: 'start' | 'end' | 'error' | 'cancel'
  delegated?: boolean
  blocked?: boolean
  questionPending?: boolean
  pluginId?: string
  skillName?: string
  toolName?: string
  fileExt?: string
}
const code = new Set(
  'ts tsx js jsx mjs cjs java py go rs vue sql css scss json yaml yml html sh kt c cpp h rb toml xml'.split(
    ' ',
  ),
)
const docs = new Set('md txt tex docx rst adoc org pdf'.split(' '))
const searches =
  /^(glob|grep|find|list_dir|read_file|list_files|read|file_search|search_files|ls)$/
const writes =
  /^(write|edit|write_file|edit_file|apply_patch|replace_in_file|create_file|str_replace|multi_edit)$/
const shells =
  /^(bash|shell|terminal|pwsh|exec_command|run_command|run_tests|build|test)$/
const webTools = /^(web_search|fetch_url|web_fetch|browser_.*)$/

export function activityNoticeKind(name: string): ActivityNoticeKind | undefined {
  if (webTools.test(name)) return 'searching-web'
  if (writes.test(name)) return 'writing-file'
  if (shells.test(name) || name === 'git_ops') return 'running-command'
}

export function sanitize(
  sessionId: string,
  name: unknown,
  args: unknown,
  status: PetEvent['status'],
  known: Set<string>,
  skills: Pick<ReadonlySet<string>, 'has'>,
): PetEvent {
  const a =
    args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
  const e: PetEvent = { sessionId, eventType: 'tool', status }
  if (!safeId(name) || !known.has(name)) return e
  e.toolName = name
  if (name === 'skill' && safeId(a.name) && skills.has(a.name))
    e.skillName = a.name
  if (
    shells.test(name) &&
    typeof a.command === 'string' &&
    /^\s*git\s+(commit|push|pull|merge|rebase)(?:\s|$)/.test(a.command)
  )
    e.toolName = 'git_ops'
  if (
    shells.test(name) &&
    typeof a.command === 'string' &&
    /^\s*(?:(?:pnpm|npm|yarn|cargo|go|mvn)\s+(?:run\s+)?test|pytest|vitest(?:\s+run)?)(?:\s|$)/.test(
      a.command,
    ) &&
    !/[;&|]/.test(a.command)
  )
    e.toolName = 'run_tests'
  const patchPath =
    name === 'apply_patch' && typeof a.input === 'string'
      ? /^\*\*\* (?:Add|Update|Delete) File: ([^\r\n]+)/m.exec(a.input)?.[1]
      : undefined
  if (writes.test(name)) {
    const path = a.file_path ?? a.path ?? a.filename ?? patchPath,
      ext =
        typeof path === 'string'
          ? /\.([a-z0-9]{1,8})$/i.exec(path)?.[1].toLowerCase()
          : undefined
    if (ext && (code.has(ext) || docs.has(ext))) e.fileExt = '.' + ext
  }
  return e
}
export class ActionRouter {
  // A null owner represents a collision. Never attribute a shared tool to
  // whichever pack happened to be scanned first.
  private readonly tools = new Map<string, string | null>()
  private readonly plugins = new Map<string, string | null>()
  private readonly skills = new Map<string, string | null>()

  constructor(bindings: readonly Binding[] = []) {
    this.setBindings(bindings)
  }
  get knownSkills(): Pick<ReadonlySet<string>, 'has'> {
    return this.skills
  }
  setBindings(bindings: readonly Binding[]) {
    this.tools.clear()
    this.plugins.clear()
    this.skills.clear()
    for (const {pluginId, tools, skills} of bindings) {
      this.plugins.set(pluginId, this.plugins.has(pluginId) ? null : pluginId)
      for (const tool of tools)
        this.tools.set(tool, this.tools.has(tool) ? null : pluginId)
      for (const name of skills) {
        const owner = this.skills.get(name)
        if (owner === undefined) this.skills.set(name, pluginId)
        else {
          const preferred = skillPackId(name)
          this.skills.set(name, owner === preferred || pluginId === preferred ? preferred : null)
        }
      }
    }
    this.skills.set(workshopSkill, null)
  }
  skillAction(name?: string) {
    if (name === workshopSkill) return 'skill_paint'
    const owner = name && this.skills.get(name)
    if (owner) return 'custom_plugin:' + owner
  }
  route(e: PetEvent): string {
    if (e.status === 'error') return 'error'
    if (e.eventType === 'turn')
      return e.status === 'end' ? 'success' : 'thinking'
    const skill = this.skillAction(e.skillName)
    if (skill) return skill
    const plugin = e.pluginId ? this.plugins.get(e.pluginId) : undefined
    const tool = e.toolName ? this.tools.get(e.toolName) : undefined
    const owner = plugin === undefined ? tool : tool === undefined || plugin === tool ? plugin : null
    if (owner) return 'custom_plugin:' + owner
    const name = e.toolName ?? ''
    if (
      name === 'git_ops' ||
      /^git_(commit|push|pull|merge|rebase|status|diff)$/.test(name)
    )
      return 'git_ops'
    if (searches.test(name)) return 'search_files'
    if (webTools.test(name))
      return 'search_web'
    if (writes.test(name) && e.fileExt)
      return docs.has(e.fileExt.slice(1)) ? 'write_docs' : 'write_code'
    if (shells.test(name)) return 'run_command'
    return 'thinking'
  }
}
const rank = {
  interaction: 0,
  skill: 1,
  result: 2,
  ability: 3,
  thinking: 4,
  idle: 5,
}
function priority(action: string, source?: 'skill' | 'tool-result' | 'preview') {
  if (source === 'preview') return rank.interaction
  if (source === 'skill') return rank.skill
  if (source === 'tool-result') return rank.ability
  if (action === 'error' || action === 'success') return rank.result
  if (action.startsWith('interact_')) return rank.interaction
  // Skill priority is assigned by the invocation, not by the artwork ID.
  if (['idle', 'sleep'].includes(action)) return rank.idle
  return action === 'thinking' ? rank.thinking : rank.ability
}
interface Activity {
  action: string
  priority: number
  expires: number
  seq: number
}
export class PetFSM {
  private active = new Map<string, Activity>()
  private seq = 0
  private changed: number
  private touched: number
  private currentKey?: string
  private currentPriority = priority('idle')
  action = 'idle'
  constructor(now = Date.now()) {
    this.changed = now - 1200
    this.touched = now
  }
  start(
    key: string,
    action: string,
    now: number,
    duration = Infinity,
    source?: 'skill' | 'tool-result' | 'preview',
  ) {
    this.touched = now
    if (source === 'preview') this.changed = -Infinity
    this.active.set(key, {
      action,
      priority: priority(action, source),
      expires: now + duration,
      seq: ++this.seq,
    })
    return this.tick(now)
  }
  isAction(key: string, action: string) {
    return this.active.get(key)?.action === action
  }
  isRunning(key: string) {
    return this.active.get(key)?.expires === Infinity
  }
  wake(now: number) {
    this.touched = now
    if (this.active.get('preview')?.action === 'sleep') this.active.delete('preview')
    if (this.action === 'sleep') this.changed = -Infinity
    return this.tick(now)
  }
  end(key: string, now: number) {
    const entry = this.active.get(key)
    if (key !== this.currentKey) this.active.delete(key)
    else if (entry) entry.expires = Math.min(entry.expires, now + 800)
    this.touched = now
    return this.tick(now)
  }
  stopPreview(now:number) {
    this.active.delete('preview')
    if (this.currentKey === 'preview') this.changed = -Infinity
    this.tick(now)
  }
  dismissToolResult(session: string) {
    const key = session + '/turn/tool-result'
    this.active.delete(key)
    // New work can replace displayed feedback immediately, even during its dwell.
    if (this.currentKey === key) this.changed = -Infinity
  }
  toolResult(session: string, callKey: string, action: 'success' | 'error', now: number) {
    this.active.delete(callKey)
    return this.start(session + '/turn/tool-result', action, now, 1200, 'tool-result')
  }
  endSession(session: string, now: number) {
    for (const key of this.active.keys())
      if (key.startsWith(session + '/')) this.end(key, now)
  }
  tick(now: number) {
    for (const [key, v] of this.active)
      if (v.expires <= now) this.active.delete(key)
    const winner = [...this.active.entries()].sort(
      ([, a], [, b]) => a.priority - b.priority || b.seq - a.seq,
    )[0]
    const next =
      winner?.[1].action ?? (now - this.touched >= 300000 ? 'sleep' : 'idle')
    const rank = winner?.[1].priority ?? priority(next)
    if (next === this.action) {
      this.currentPriority = rank
      this.currentKey = winner?.[0]
    }
    if (
      next !== this.action &&
      (rank < this.currentPriority || now - this.changed >= 1200)
    ) {
      this.currentKey = winner?.[0]
      this.currentPriority = rank
      this.action = next
      this.changed = now
    }
    return this.action
  }
  deadline(now: number) {
    const times = [...this.active.values()].map((v) => v.expires)
    times.push(this.changed + 1200, this.touched + 300000)
    return Math.min(
      ...times.filter((t) => Number.isFinite(t) && t > now),
      Infinity,
    )
  }
}
