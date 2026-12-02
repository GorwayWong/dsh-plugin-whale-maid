import { randomBytes, createHmac, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ActionRouter, PetFSM, type PetEvent } from '../core/runtime'
import { builtins, type WorkNotice, type RenderPack } from '../core/model'
import type { PackManager } from '../core/packs'
import { assets } from '../forge/forge'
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
      (e) => e.binding,
    )
    const id = ids.find((id) => this.manager.entries.has(id))
    if (id) this.preview('custom_plugin:' + id)
    this.publish()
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
      ...[...this.manager.entries.values()].map((e) => ({
        ...e.pack,
        id: 'custom_plugin:' + e.pack.id,
      })),
    ].map(({ id, frames, fps, loops, bubble, url, origin }) => ({
      id,
      frames,
      fps,
      loops,
      bubble,
      url,
      origin,
    }))
    return this.cached
  }
  private pending: (WorkNotice & { session: string; call: string })[] = []
  private results: WorkNotice[] = []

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
    if (this.results[0]?.id !== id) return
    this.results.shift()
    this.publish()
  }
  snapshot() {
    const notice = this.pending[0] ?? this.results[0]
    return {
      action: this.fsm.action,
      notice: notice ? { id: notice.id, kind: notice.kind } : null,
      revision: this.sequence,
      catalog: this.catalogRevision,
    }
  }
  preview(action: string) {
    if (!this.catalog().some((a) => a.id === action)) throw Error('未知动作')
    this.fsm.start('preview', action, Date.now(), 3000)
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
        this.results.push({
          id: randomUUID(),
          kind: e.status === 'end' ? 'completed' : 'failed',
        })
    } else if (e.toolName === 'ask_user_question') {
      this.updateRequest('question', e.sessionId, call, e.status === 'start')
    }
    if (e.status === 'start') this.fsm.start(key, this.router.route(e), now)
    else {
      if (e.eventType === 'turn') this.fsm.endSession(e.sessionId, now)
      else this.fsm.end(key, now)
      if (
        e.status === 'error' ||
        (e.status === 'end' &&
          (e.eventType === 'turn' || e.toolName === 'run_tests'))
      )
        this.fsm.start(
          key + '/result',
          e.status === 'error' ? 'error' : 'success',
          now,
          1200,
        )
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
