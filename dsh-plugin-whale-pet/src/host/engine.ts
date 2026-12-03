import { randomBytes, createHmac, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActionRouter, PetFSM, type PetEvent } from '../core/runtime'
import {
  isPreferences,
  type Preferences,
  builtins, painting,
  type ActionSpec, type Pack,
  type WorkNotice,
  type RenderPack,
} from '../core/model'
import type { PackManager } from '../core/packs'
import { assets, digest, skillPackId } from '../forge/forge'
import { placeholder } from '../forge/placeholders'
import { PNG } from 'pngjs'
export class Engine {
  readonly router = new ActionRouter()
  readonly fsm = new PetFSM()
  readonly bus = new EventEmitter()
  readonly key = randomBytes(32)
  sequence = 0
  catalogRevision = 0
  private timer?: NodeJS.Timeout
  constructor(readonly manager: PackManager) {
    this.bus.setMaxListeners(0)
    this.refresh([])
    this.arm()
  }
  session(raw: string) {
    return createHmac('sha256', this.key).update(raw).digest('hex').slice(0, 20)
  }
  refresh(ids: string[]) {
    this.cached = undefined
    this.catalogRevision++
    this.router.bindings = [...this.manager.entries.values()].map(
      ({ binding }) => ({ ...binding, skills: binding.skills.filter(name => {
        const preferred = this.manager.entries.get(skillPackId(name))
        return !preferred?.binding.skills.includes(name) || preferred.binding.pluginId === binding.pluginId
      }) }),
    )
    const id = ids.find((id) => this.manager.entries.has(id))
    if (id) this.preview('custom_plugin:' + id)
    this.publish()
  }
  private sample?: { pack: Pack; hash: string; bytes: Buffer }
  artwork(id: string) {
    return id === this.sample?.pack.id ? this.sample : this.manager.entries.get(id)
  }
  previewSample(spec: ActionSpec) {
    const bytes = PNG.sync.write(placeholder(spec))
    const hash = digest(bytes)
    // The colon keeps this in-memory preview outside the persistent pack namespace.
    const id = 'sample:' + spec.id
    this.sample = { bytes, hash, pack: { ...spec, id, origin: 'placeholder',
      url: 'api/whale-pet/sheet?id=' + encodeURIComponent(id) + '&v=' + hash } }
    this.cached = undefined
    this.catalogRevision++
    this.preview('custom_plugin:' + id)
    return id
  }
  private cached?: RenderPack[]
  catalog(): RenderPack[] {
    if (this.cached) return this.cached
    const packs = builtins.map((a) => {
      const meta = JSON.parse(
        readFileSync(join(assets, 'builtin', a.id, 'pack.json'), 'utf8'),
      )
      return {
        ...a,
        original: false,
        origin: meta.origin,
        url:
          'plugins/dsh-plugin-whale-pet/assets/' +
          a.id +
          '-' +
          meta.revision +
          '.png',
      }
    })
    this.cached = [
      ...packs,
      { ...painting, original: true },
      ...[...this.manager.entries.values(), ...(this.sample ? [this.sample] : [])].map((e) => ({
        ...e.pack,
        id: 'custom_plugin:' + e.pack.id,
      })),
    ].map(({ id, frames, fps, loops, bubble, url, origin, original }) => ({
      id,
      frames,
      fps,
      loops,
      bubble,
      url,
      original,
      origin,
    }))
    return this.cached
  }
  private readonly loadingSkills = new Map<string, string>()
  private pending: (WorkNotice & { session: string; call: string })[] = []
  private result?: WorkNotice

  approval(session: string, call: string, pending: boolean) {
    this.updateRequest('approval', session, call, pending)
    this.publish()
  }
  private updateRequest(
    kind: 'approval' | 'question',
    session: string,
    call: string,
    open: boolean,
  ) {
    const index = this.pending.findIndex(
      (n) => n.kind === kind && n.session === session && n.call === call,
    )
    if (open && index < 0)
      this.pending.push({ id: randomUUID(), kind, session, call })
    if (!open && index >= 0) this.pending.splice(index, 1)
  }
  dismissResult(id: string) {
    // A stale click from another window must never dismiss the next result.
    if (this.result?.id !== id) return
    this.result = undefined
    this.publish()
  }
  windowsFullscreen = false
  desktopReady = false
  preferences?: Preferences
  setDesktopReady(ready: boolean, windowsFullscreen = false) {
    if (this.desktopReady === ready && this.windowsFullscreen === windowsFullscreen) return
    this.windowsFullscreen = windowsFullscreen
    this.desktopReady = ready
    this.publish()
  }
  setPreferences(value: unknown) {
    if (!isPreferences(value)) throw Error('无效的桌宠设置')
    const p = this.preferences
    if (
      p &&
      p.scale === value.scale &&
      p.sound === value.sound &&
      p.bubbles === value.bubbles
    )
      return
    this.preferences = value
    this.publish()
  }
  snapshot() {
    const notice = this.pending[0] ?? this.result
    return {
      action: this.fsm.action,
      desktopReady: this.desktopReady,
      windowsNative: process.platform === 'win32',
      windowsFullscreen: this.windowsFullscreen,
      preferences: this.preferences,
      notice: notice ? { id: notice.id, kind: notice.kind } : null,
      revision: this.sequence,
      catalog: this.catalogRevision,
    }
  }
  wake() {
    const previous = this.fsm.action
    if (this.fsm.wake(Date.now()) !== previous) this.publish()
    this.arm()
  }
  preview(action: string) {
    if (!this.catalog().some((a) => a.id === action)) throw Error('未知动作')
    this.fsm.start('preview', action, Date.now(), 3000, 'preview')
    this.publish()
    this.arm()
  }
  event(e: PetEvent, call = 'turn') {
    const now = Date.now(),
      key = e.sessionId + '/' + call
    if (e.eventType === 'turn') {
      if (e.status !== 'start')
        this.pending = this.pending.filter((n) => n.session !== e.sessionId)
      if (e.status === 'end' || e.status === 'error')
        this.result = {
          id: randomUUID(),
          kind: e.status === 'end' ? 'completed' : e.blocked ? 'blocked' : 'failed',
        }
    } else {
      if (e.toolName === 'ask_user_question')
        this.updateRequest('question', e.sessionId, call, e.status === 'start')
      if (e.status === 'error')
        this.result = { id: randomUUID(), kind: 'tool-error' }
    }
    if (e.status === 'start') {
      this.fsm.dismissToolResult(e.sessionId)
      const action = this.router.route(e)
      const skill = this.router.skillAction(e.skillName)
      if (e.toolName === 'skill') {
        this.loadingSkills.set(key, skill ?? '')
        this.fsm.start(key, 'thinking', now)
      } else this.fsm.start(key, action, now, Infinity, skill ? 'skill' : undefined)
    } else {
      // The skill tool returns its instructions before the agent executes them.
      const loaded = this.loadingSkills.get(key)
      this.loadingSkills.delete(key)
      if (loaded !== undefined && e.status === 'end') {
        const activeSkill = e.sessionId + '/loaded-skill'
        if (!this.fsm.isAction(activeSkill, painting.id)) {
          if (loaded) this.fsm.start(activeSkill, loaded, now, Infinity, 'skill')
          else this.fsm.end(activeSkill, now)
        }
      }
      if (e.eventType === 'turn') {
        this.fsm.dismissToolResult(e.sessionId)
        for (const pending of this.loadingSkills.keys())
          if (pending.startsWith(e.sessionId + '/'))
            this.loadingSkills.delete(pending)
        this.fsm.endSession(e.sessionId, now)
      } else this.fsm.end(key, now)
      const outcome = e.status === 'error' ? 'error' : 'success'
      if (e.status === 'error' || e.status === 'end') {
        if (e.eventType === 'turn')
          this.fsm.start(key + '/result', outcome, now, 1200)
        else if (e.status === 'error' || e.toolName === 'run_tests')
          this.fsm.toolResult(e.sessionId, key, outcome, now)
      }
    }
    this.publish()
    this.arm()
  }
  private publish() {
    this.sequence++
    this.bus.emit('change')
  }
  private arm() {
    clearTimeout(this.timer)
    const now = Date.now(),
      deadline = this.fsm.deadline(now)
    if (Number.isFinite(deadline))
      this.timer = setTimeout(
        () => {
          const prev = this.fsm.action
          this.fsm.tick(Date.now())
          if (prev !== this.fsm.action) this.publish()
          this.arm()
        },
        Math.max(1, deadline - now),
      )
  }
  async wait(revision: number, signal: AbortSignal) {
    if (revision === this.sequence && !signal.aborted)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          this.bus.off('change', done)
          signal.removeEventListener('abort', done)
          resolve()
        }
        const timer = setTimeout(done, 25000)
        this.bus.once('change', done)
        signal.addEventListener('abort', done, { once: true })
      })
    return this.snapshot()
  }
  close() {
    clearTimeout(this.timer)
    this.publish()
    this.bus.removeAllListeners()
  }
}
