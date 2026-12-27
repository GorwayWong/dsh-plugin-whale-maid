import { randomBytes, createHmac, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { join } from 'node:path'
import { ActionRouter, activityNoticeKind, PetFSM, type PetEvent } from '../core/runtime'
import {
  isPreferences,
  type Mail, quiet,
  type Preferences,
  builtins, painting, mailActions,
  type ActionSpec, type Pack,
  type WorkNotice,
  type RenderPack,
} from '../core/model'
import type { PackManager } from '../core/packs'
import { assets, digest } from '../forge/forge'
import { placeholder } from '../forge/placeholders'
import { PNG } from 'pngjs'
// Background progress only gets a short window while the call is still relevant.
const progressDelay = 1000
const progressDuration = 4000
const minProgressDisplay = 1000
const resultDuration = { completed: 5000, failed: 12000, blocked: 12000, 'tool-error': 8000 }

export class Engine {
  readonly router = new ActionRouter()
  readonly fsm = new PetFSM()
  readonly bus = new EventEmitter()
  readonly key = randomBytes(32)
  sequence = 0
  catalogRevision = 0
  private timer?: NodeJS.Timeout
  constructor(readonly manager: PackManager, private settingsPath?:string, private activity?: (raw:string)=>Promise<unknown>) {
    if (settingsPath) {
      try {
        const saved = JSON.parse(readFileSync(settingsPath, 'utf8'))
        if (isPreferences(saved.preferences)) this.preferences = saved.preferences
        this.petClosed = saved.closed === true
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('桌面伙伴偏好无法读取，使用默认设置')
      }
    }
    this.bus.setMaxListeners(0)
    this.refresh([])
    this.arm()
  }
  session(raw: string) {
    const key=createHmac('sha256', this.key).update(raw).digest('hex').slice(0, 20)
    if (raw !== 'global') this.targets.set(key,raw)
    return key
  }
  // Agents can unload before the user returns. Only retain outstanding/recent
  // destinations in the Host and never serialize this map to native windows.
  private targets = new Map<string,string>()
  resolveSession(id:string) {
    const key=this.targetSession(id)
    return key && this.targets.get(key)
  }
  refresh(ids: string[]) {
    this.cached = undefined
    this.catalogRevision++
    this.router.setBindings([...this.manager.entries.values()].map(({ binding }) => binding))
    const id = ids.find((id) => this.manager.entries.has(id))
    if (id) this.preview('custom_plugin:' + id)
    else this.publish()
  }
  private sample?: { pack: Pack; hash: string; bytes: Buffer }
  artwork(id: string) {
    if (id === this.draft?.pack.id) return this.draft
    return id === this.sample?.pack.id ? this.sample : this.manager.entries.get(id)
  }
  async sheet(id: string, version: string | null) {
    const item = this.artwork(id)
    if (!item || item.hash !== version) return
    try {
      const bytes = 'load' in item ? await item.load() : item.bytes
      if (this.artwork(id) === item) return bytes
    } catch { /* A concurrent update can remove a requested revision. */ }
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
    const catalog: RenderPack[] = [
      ...packs,
      ...mailActions,
      { ...painting, original: true },
      ...[...this.manager.entries.values(), ...(this.sample ? [this.sample] : []), ...(this.draft ? [this.draft] : [])].map((e) => ({
        ...e.pack,
        id: 'custom_plugin:' + e.pack.id,
      })),
    ]
    this.cached = catalog.map(({ id, frames, fps, durationsMs, loops, bubble, url, origin, original }) => ({
      id,
      frames,
      fps,
      durationsMs,
      loops,
      bubble,
      url,
      original,
      origin,
    }))
    return this.cached
  }
  private readonly loadingSkills = new Map<string, string>()
  private pending: (Mail & { session: string; call: string; awaitingReply?: boolean })[] = []
  private recent: (Mail & {session:string})[] = []
  private aliases = new Map<string,string>()
  private nextAlias = 1
  private alias(session:string) {
    if (!this.aliases.has(session)) {
      const live = new Set([...this.pending, ...this.recent].map(m=>m.session))
      if (this.aliases.size >= 200)
        for (const key of this.aliases.keys()) if (!live.has(key)) this.aliases.delete(key)
      this.aliases.set(session, '会话 ' + this.nextAlias++)
    }
    return this.aliases.get(session)!
  }
  private reset?:string
  private requests: {token:string; target:string; expires:number}[] = []
  private expireRequests(now: number) {
    const count = this.requests.length
    while (this.requests.length && this.requests[0].expires <= now) this.requests.shift()
    return count !== this.requests.length
  }
  targetSession(id:string) {
    return [...this.pending,...this.recent].find(m=>m.id===id)?.session
  }
  // Native windows can ask the owner UI to navigate, never receive a session id.
  requestUI(target:string) {
    if (!['settings','workshop','inbox'].includes(target) && !this.targetSession(target)) return false
    const now = Date.now()
    const expired = this.expireRequests(now)
    if (this.requests.length >= 16) return false
    this.requests.push({token:randomUUID(), target, expires:now + 15000})
    if (expired || this.requests.length === 1) {
      this.publish()
      this.arm()
    }
    return true
  }
  claimUI(token:string) {
    const expired = this.expireRequests(Date.now())
    const claimed = this.requests[0]?.token === token ? this.requests.shift() : undefined
    if (expired || claimed) {
      this.publish()
      this.arm()
    }
    return claimed?.target
  }
  resetPosition() {
    this.reset=randomUUID()
    if (this.preferences?.dock) this.setPreferences({...this.preferences,dock:''})
    else this.publish()
  }
  private save() {
    const file=this.settingsPath
    if (!file) return
    try {
      mkdirSync(dirname(file),{recursive:true})
      const tmp=file+'.'+process.pid+'.tmp'
      writeFileSync(tmp, JSON.stringify({closed:this.petClosed,preferences:this.preferences}),{mode:0o600})
      renameSync(tmp,file)
    } catch { console.warn('桌面伙伴偏好仅在本次运行中生效') }
  }
  private activities: (WorkNotice & { session: string; call: string; showAt: number; expiresAt: number })[] = []
  private result?: WorkNotice & { session: string; expiresAt: number }
  private publishedNoticeId?: string

  approval(session: string, call: string, pending: boolean) {
    if (pending) this.cancelSuccess(session)
    const changed = this.updateRequest('approval', session, call, pending)
    this.publish(changed)
    if (changed) this.arm()
  }
  answerQuestion(session: string, call: string) {
    const changed = this.updateRequest('question', session, call, false)
    this.publish(changed)
    if (changed) this.arm()
  }
  private updateRequest(
    kind: 'approval' | 'question',
    session: string,
    call: string,
    open: boolean,
    awaitingReply = false,
  ) {
    const index = this.pending.findIndex(
      (n) => n.kind === kind && n.session === session && n.call === call,
    )
    if (open && index < 0) {
      // A delayed pending result may confirm an open question, never reopen a reply.
      if (awaitingReply) return false
      this.pending.push({ id: randomUUID(), kind, session, call, awaitingReply, alias:this.alias(session), at:Date.now() })
      return true
    }
    if (open && awaitingReply) this.pending[index].awaitingReply = true
    if (!open && index >= 0) {
      this.pending.splice(index, 1)
      return true
    }
    return false
  }
  dismissResult(id: string) {
    // A stale click from another window must never dismiss the next result.
    if (this.result?.id !== id) return
    this.result = undefined
    this.publish()
  }
  windowsFullscreen = false
  petClosed = false
  setPetClosed(closed: boolean) {
    if (this.petClosed === closed) return
    this.petClosed = closed
    this.bus.emit('pet-closed', closed)
    if (closed) this.cancelTrial()
    this.save()
    this.publish()
  }
  desktopReady = false
  macCovered = false
  macPageHidden = false
  private companionConnected = false
  preferences?: Preferences
  setCompanionConnected(connected: boolean) {
    if (this.companionConnected === connected) return
    this.companionConnected = connected
    this.publish()
  }
  setDesktopReady(ready: boolean, windowsFullscreen = false) {
    if (this.desktopReady === ready && this.windowsFullscreen === windowsFullscreen) return
    this.windowsFullscreen = windowsFullscreen
    this.desktopReady = ready
    this.publish()
  }
  setPreferences(value: unknown) {
    if (!isPreferences(value)) throw Error('无效的桌面伙伴设置')
    const p = this.preferences
    if (
      p &&
      p.scale === value.scale &&
      p.sound === value.sound &&
      p.bubbles === value.bubbles && p.focus === value.focus &&
      p.dock === value.dock && p.quietUntil === value.quietUntil
    )
      return
    this.preferences = value
    if (value.dock || quiet(value)) this.cancelTrial()
    this.save()
    this.publish()
    this.arm()
  }
  private currentNotice(now: number) {
    return this.pending[0] ?? (this.result && now < this.result.expiresAt ? this.result : undefined)
      ?? this.activities.find(activity =>
        activity.showAt <= now && now < activity.expiresAt &&
        (activity.id === this.publishedNoticeId || activity.expiresAt - now >= minProgressDisplay),
      )
  }
  snapshot() {
    const notice = this.currentNotice(Date.now())
    const publicMail = ({id,kind,alias,at}:Mail) => ({id,kind,alias,at})
    return {
      action: this.preferences && quiet(this.preferences) ? 'sleep' : this.fsm.action,
      trial: this.trial?.action === this.fsm.action && !this.petClosed &&
        !(this.preferences && quiet(this.preferences)) ? this.trial.id : undefined,
      inbox:{ pending:this.pending.map(publicMail), recent:this.recent.map(publicMail), reset:this.reset },
      uiRequest:this.requests[0] && Date.now() < this.requests[0].expires ? this.requests[0].token : undefined,
      desktopReady: this.desktopReady,
      companionConnected: this.companionConnected,
      petClosed: this.petClosed,
      windowsNative: process.platform === 'win32',
      windowsFullscreen: this.windowsFullscreen,
      preferences: this.preferences,
      notice: notice ? { id: notice.id, kind: notice.kind } : null,
      revision: this.sequence,
      catalog: this.catalogRevision,
    }
  }
  wake() {
    if (this.trial) {
      this.cancelTrial('用户互动中断了试播')
      this.publish()
    }
    const previous = this.fsm.action
    if (this.fsm.wake(Date.now()) !== previous) this.publish()
    this.arm()
  }
  private draft?: {pack:Pack; bytes:Buffer; hash:string}
  private trial?: {id:string; action:string; timer:NodeJS.Timeout; confirmed?:boolean; finish:(message:string)=>void}
  private cancelTrial(message = '试播已被其他动作打断') {
    if (!this.trial) return
    clearTimeout(this.trial.timer)
    this.trial.finish(message)
    this.trial = undefined
    this.fsm.stopPreview(Date.now())
    if (this.draft) {
      this.draft = undefined
      this.cached = undefined
      this.catalogRevision++
    }
  }
  reportTrial(id: unknown, result: unknown) {
    const trial = this.trial
    if (!trial || trial.confirmed || trial.id !== id || this.snapshot().trial !== id) return
    if (result === 'failed') {
      this.cancelTrial('动画加载失败，请检查文件或重新上传')
      this.publish()
      this.arm()
      return
    }
    if (result !== 'desktop' && result !== 'web') return
    trial.confirmed = true
    trial.finish(result === 'desktop' ? '桌面伙伴已显示首帧' : '页面中的鲸鱼已显示首帧')
  }
  async tryPlayback(action: string, draft?: {pack:Pack; bytes:Buffer}) {
    if (this.petClosed) return '请先显示桌面伙伴'
    if (!draft && action.startsWith('custom_plugin:trial:')) return '临时动画请从待保存列表试播'
    if (this.preferences?.dock) return '请先展开鲸鱼尾巴再试播'
    if (this.preferences && quiet(this.preferences)) return '请先结束休息再试播'
    if (!draft && !this.catalog().some(p => p.id === action)) return '动作已变化，请刷新后再试'
    this.cancelTrial()
    const id = randomUUID()
    if (draft) {
      const hash = digest(draft.bytes), key = 'trial:' + id
      this.draft = {bytes:draft.bytes, hash, pack:{...draft.pack, id:key,
        url:'api/whale-pet/sheet?' + new URLSearchParams({id:key,v:hash})}}
      this.cached = undefined
      this.catalogRevision++
      action = 'custom_plugin:' + key
    }
    return new Promise<string>(finish => {
      const timer = setTimeout(() => {
        if (this.trial?.id !== id) return
        // An in-app overlay can still confirm while the native panel is hidden.
        let message = '未收到首帧确认，请检查鲸鱼是否可见后重试'
        if (this.desktopReady && this.macCovered) message = '桌面伙伴正在避让全屏窗口，请退出全屏后重试'
        else if (this.desktopReady && this.macPageHidden) message = '桌面伙伴当前不可见，动画已暂停，请在窗口可见后重试'
        this.cancelTrial(message)
        this.publish()
      }, 3000)
      this.trial = {id, action, timer, finish}
      this.startPreview(action)
    })
  }
  preview(action: string) {
    if (!this.catalog().some((a) => a.id === action)) throw Error('未知动作')
    this.cancelTrial()
    this.startPreview(action)
  }
  private startPreview(action:string) {
    this.fsm.start('preview', action, Date.now(), 3000, 'preview')
    this.publish()
    this.arm()
  }
  private rounds = new Map<string, 'unknown' | 'manual' | 'schedule' | 'child'>()
  private settling = new Map<string, NodeJS.Timeout>()
  firstMessage(session: string, source?: string) {
    this.cancelSuccess(session)
    if (this.rounds.get(session) === 'unknown')
      this.rounds.set(session, source === 'schedule' ? 'schedule' : 'manual')
  }
  private cancelSuccess(session: string) {
    clearTimeout(this.settling.get(session))
    this.settling.delete(session)
  }
  private scheduleSuccess(session: string, silent: boolean) {
    const raw = this.targets.get(session)
    const timer = setTimeout(async () => {
      let activity: unknown
      try {
        if (raw && this.activity) {
          // Bound the wait even if a host extension never returns.
          let timeout: NodeJS.Timeout | undefined
          try {
            activity = await Promise.race([this.activity(raw), new Promise(resolve => {
              timeout = setTimeout(resolve, 2000)
            })])
          } finally { clearTimeout(timeout) }
        }
      } catch { /* Older hosts may not provide an activity service. */ }
      if (this.settling.get(session) !== timer) return
      this.settling.delete(session)
      if (this.pending.some(item => item.session === session)) return
      if (Array.isArray(activity) && activity.some(a => a?.kind === 'job' || a?.kind === 'subagent')) return
      const now = Date.now(), id = randomUUID()
      if (raw) this.targets.set(session, raw)
      // Keep failures reachable even when a single session sends many successful turns.
      this.recent = this.recent.filter(m => m.session !== session || m.kind !== 'completed')
      this.recent.unshift({id, kind:'completed', session, at:now, alias:this.alias(session)})
      this.recent.length = Math.min(5, this.recent.length)
      const priorFailure = this.result && this.result.session !== session &&
        this.result.kind !== 'completed' && this.result.expiresAt > now
      if (!silent && !priorFailure) {
        this.result = {id, kind:'completed', session, expiresAt:now + resultDuration.completed}
        this.fsm.start(session + '/turn/result', 'success', now, 1200)
      }
      this.publish()
      this.arm()
    }, 1500)
    this.settling.set(session, timer)
  }
  event(e: PetEvent, call = 'turn') {
    const now = Date.now(),
      key = e.sessionId + '/' + call
    if (e.eventType === 'tool' && e.status !== 'start' && !this.fsm.isRunning(key)) {
      this.pruneTargets()
      return
    }
    const previousAction = this.fsm.action
    const previousPending = this.pending.length
    if (e.eventType === 'turn' || e.status === 'start') this.cancelSuccess(e.sessionId)
    if (e.eventType === 'turn' && e.status === 'start')
      this.rounds.set(e.sessionId, e.delegated ? 'child' : 'unknown')
    const round = this.rounds.get(e.sessionId)
    const silent = round === 'schedule' || round === 'child'
    if (this.result?.session === e.sessionId &&
        (e.status === 'start' || (e.eventType === 'turn' && e.status === 'cancel')))
      this.result = undefined
    if (e.eventType === 'turn') {
      if (e.status !== 'start') {
        this.pending = this.pending.filter(n => n.session !== e.sessionId || n.awaitingReply)
        this.activities = this.activities.filter((n) => n.session !== e.sessionId)
      }
      if (e.status !== 'start') this.rounds.delete(e.sessionId)
      if (e.status === 'end' && !e.delegated && round !== 'child')
        this.scheduleSuccess(e.sessionId, silent)
      if (e.status === 'error') {
        const kind = e.blocked ? 'blocked' : 'failed'
        this.result = { id: randomUUID(), kind, session: e.sessionId, expiresAt: now + resultDuration[kind] }
        this.recent.unshift({id:this.result.id, kind, session:e.sessionId, at:now, alias:this.alias(e.sessionId)})
        this.recent.length=Math.min(5,this.recent.length)
      }
    } else {
      const sameCall = (n: { session: string; call: string }) => n.session === e.sessionId && n.call === call
      const kind = activityNoticeKind(e.toolName ?? '')
      if (e.status !== 'start') this.activities = this.activities.filter(n => !sameCall(n))
      else if (!silent && kind && !this.activities.some(sameCall)) {
        const showAt = now + progressDelay
        this.activities.push({ id: randomUUID(), kind, session: e.sessionId, call, showAt, expiresAt: showAt + progressDuration })
      }
      if (e.toolName === 'ask_user_question')
        this.updateRequest('question', e.sessionId, call, e.status === 'start' || !!e.questionPending, e.questionPending)
      if (e.status === 'error')
        this.result = { id: randomUUID(), kind: 'tool-error', session: e.sessionId, expiresAt: now + resultDuration['tool-error'] }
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
        if (e.eventType === 'turn') {
          if (e.status === 'error') this.fsm.start(key + '/result', outcome, now, 1200)
        } else if (e.status === 'error' || (!silent && e.toolName === 'run_tests'))
          this.fsm.toolResult(e.sessionId, key, outcome, now)
      }
    }
    // A tool event can change at most one pending item. Keep timers running even
    // when the same action and notice remain visible to both clients.
    this.publish(e.eventType === 'turn' || previousAction !== this.fsm.action || previousPending !== this.pending.length)
    this.arm()
  }
  private pruneTargets() {
    if(this.targets.size>this.pending.length+this.recent.length){
      const live=new Set([...this.pending,...this.recent].map(m=>m.session))
      for(const id of this.targets.keys())if(!live.has(id))this.targets.delete(id)
    }
  }
  private publish(changed = true) {
    this.pruneTargets()
    const notice = this.currentNotice(Date.now())?.id
    if (!changed && notice === this.publishedNoticeId) return
    this.publishedNoticeId = notice
    this.sequence++
    this.bus.emit('change')
  }
  private arm() {
    clearTimeout(this.timer)
    const now = Date.now()
    let deadline = this.currentNotice(now)?.id === this.publishedNoticeId ? this.fsm.deadline(now) : now
    for (const activity of this.activities) {
      if (activity.showAt > now) deadline = Math.min(deadline, activity.showAt)
      if (activity.expiresAt > now) deadline = Math.min(deadline, activity.expiresAt)
    }
    if (this.requests.length) deadline = Math.min(deadline, this.requests[0].expires)
    if (this.result) deadline = Math.min(deadline, this.result.expiresAt)
    const until=this.preferences?.quietUntil
    if (until) deadline=Math.min(deadline,until)
    if (Number.isFinite(deadline))
      this.timer = setTimeout(
        () => {
          const prev = this.fsm.action
          const now = Date.now()
          this.fsm.tick(now)
          if (until && now>=until && this.preferences) {
            this.preferences={...this.preferences,quietUntil:0}
            this.save()
            this.publish()
          }
          if (this.result && now >= this.result.expiresAt) this.result = undefined
          if (this.expireRequests(now) || prev !== this.fsm.action || this.currentNotice(now)?.id !== this.publishedNoticeId) this.publish()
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
    this.cancelTrial()
    for (const session of this.settling.keys()) this.cancelSuccess(session)
    this.rounds.clear()
    this.requests.length = 0
    clearTimeout(this.timer)
    this.publish()
    this.bus.removeAllListeners()
  }
}
