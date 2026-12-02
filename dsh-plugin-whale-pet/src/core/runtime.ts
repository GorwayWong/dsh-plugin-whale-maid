import { safeId, type Binding } from './model'
export type PetEvent = {
  sessionId: string
  eventType: 'turn' | 'tool'
  status: 'start' | 'end' | 'error' | 'cancel'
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
export function sanitize(
  sessionId: string,
  name: unknown,
  args: unknown,
  status: PetEvent['status'],
  known: Set<string>,
  skills: Set<string>,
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
  constructor(public bindings: Binding[] = []) {}
  route(e: PetEvent): string {
    if (e.status === 'error') return 'error'
    if (e.eventType === 'turn')
      return e.status === 'end' ? 'success' : 'thinking'
    const matches = this.bindings.filter(
      (b) =>
        b.pluginId === e.pluginId ||
        (e.skillName && b.skills.includes(e.skillName)) ||
        (e.toolName && b.tools.includes(e.toolName)),
    )
    if (matches.length === 1) return 'custom_plugin:' + matches[0].pluginId
    const name = e.toolName ?? ''
    if (
      name === 'git_ops' ||
      /^git_(commit|push|pull|merge|rebase|status|diff)$/.test(name)
    )
      return 'git_ops'
    if (searches.test(name)) return 'search_files'
    if (/^(web_search|fetch_url|web_fetch|browser_.*)$/.test(name))
      return 'search_web'
    if (writes.test(name) && e.fileExt)
      return docs.has(e.fileExt.slice(1)) ? 'write_docs' : 'write_code'
    if (shells.test(name)) return 'run_command'
    return 'thinking'
  }
}
function priority(action: string) {
  if (action === 'error' || action === 'success') return 0
  if (action.startsWith('interact_')) return 1
  if (action.startsWith('custom_plugin:')) return 2
  if (['idle', 'sleep'].includes(action)) return 5
  return action === 'thinking' ? 4 : 3
}
interface Activity {
  action: string
  expires: number
  seq: number
}
export class PetFSM {
  private active = new Map<string, Activity>()
  private seq = 0
  private changed: number
  private touched: number
  action = 'idle'
  constructor(now = Date.now()) {
    this.changed = now - 1200
    this.touched = now
  }
  start(key: string, action: string, now: number, duration = Infinity) {
    this.touched = now
    this.active.set(key, { action, expires: now + duration, seq: ++this.seq })
    return this.tick(now)
  }
  end(key: string, now: number) {
    const entry = this.active.get(key)
    if (entry) entry.expires = now + 800
    this.touched = now
    return this.tick(now)
  }
  endSession(session: string, now: number) {
    for (const key of this.active.keys())
      if (key.startsWith(session + '/')) this.end(key, now)
  }
  tick(now: number) {
    for (const [key, v] of this.active)
      if (v.expires <= now) this.active.delete(key)
    const winner = [...this.active.values()].sort(
      (a, b) => priority(a.action) - priority(b.action) || b.seq - a.seq,
    )[0]
    const next =
      winner?.action ?? (now - this.touched >= 300000 ? 'sleep' : 'idle')
    if (
      next !== this.action &&
      (priority(next) < priority(this.action) || now - this.changed >= 1200)
    ) {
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
