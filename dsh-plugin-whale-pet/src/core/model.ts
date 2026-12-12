import actions from '../../assets/actions.json'
// Generated and bundled actions use the original 20% slowdown.
export function frameDurationMs(fps: number) {
  return Math.round(1200 / fps)
}

export type Preferences = {
  scale: 2 | 3 | 4
  bubbles: boolean
  sound: boolean
  focus?: boolean
  quietUntil?: number
  dock?: 'left' | 'right' | ''
}
export interface Mail extends WorkNotice {
  alias: string
  at: number
}
export interface Inbox {
  pending: Mail[]
  recent: Mail[]
  reset?: string
  offline?: boolean
}
export const quiet = (p:Preferences) => (p.quietUntil ?? 0) > Date.now()
export function visibleNotice(p:Preferences, notice?:WorkNotice|null) {
  if (!p.bubbles || quiet(p) || !notice) return
  return !p.focus || ['approval','question','blocked','failed'].includes(notice.kind) ? notice : undefined
}
export function isPreferences(value: unknown): value is Preferences {
  const p = value as Partial<Preferences> | null
  return (
    !!p &&
    (p.scale === 2 || p.scale === 3 || p.scale === 4) &&
    typeof p.bubbles === 'boolean' &&
    typeof p.sound === 'boolean' &&
    (p.focus === undefined || typeof p.focus === 'boolean') &&
    (p.dock === undefined || p.dock === '' || p.dock === 'left' || p.dock === 'right') &&
    (p.quietUntil === undefined || (Number.isSafeInteger(p.quietUntil) && p.quietUntil >= 0 && p.quietUntil <= Date.now()+3600000)) &&
    Object.keys(p).every(k => ['scale','bubbles','sound','focus','dock','quietUntil'].includes(k))
  )
}
export type ActivityNoticeKind = 'searching-web' | 'running-command' | 'writing-file'
export type NoticeKind = ActivityNoticeKind | 'approval' | 'question' | 'completed' | 'failed' | 'blocked' | 'tool-error'
export interface WorkNotice {
  id: string
  kind: NoticeKind
}
export interface ActionSpec {
  id: string
  view: string
  frames: number
  fps: number
  durationsMs?: number[]
  loops: number
  story: string
  bubble: string
}
export const workshopSkill = 'whale-pet-skill-forge'
export const painting = {
  id: 'skill_paint', frames: 4, fps: 5, loops: 0, bubble: '绘制动作',
  origin: 'codex' as const, url: 'plugins/dsh-plugin-whale-pet/assets/skill-paint.png',
}
export interface Binding {
  pluginId: string
  tools: string[]
  skills: string[]
}
export interface Pack extends ActionSpec {
  url: string
  original?: boolean
  origin: 'placeholder' | 'codex' | 'api' | 'upload'
}
export type RenderPack = Pick<
  Pack,
  'id' | 'frames' | 'fps' | 'durationsMs' | 'loops' | 'url' | 'bubble' | 'origin' | 'original'
>
export const builtins: ActionSpec[] = actions
export const mailActions = [
  {id:'wait_approval',bubble:'等待审批'},
  {id:'wait_reply',bubble:'等待回复'},
].map(action=>({...action,frames:4,fps:4,loops:1,origin:'codex' as const,original:true,
  url:'plugins/dsh-plugin-whale-pet/assets/'+action.id+'-original-v2.png'}))
export const safeId = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(v) &&
  !/^(sk-|ghp_|github_pat_|AKIA|eyJ)/i.test(v)
export function checkBinding(input: unknown): Binding {
  const b = input as Binding
  if (
    !b ||
    !safeId(b.pluginId) ||
    ![b.tools, b.skills].every(
      (v) => Array.isArray(v) && v.length <= 128 && v.every(safeId),
    )
  )
    throw Error('绑定无效')
  return {
    pluginId: b.pluginId,
    tools: [...new Set(b.tools)],
    skills: [...new Set(b.skills)],
  }
}
export const uploadLimits = { frames: 48, fps: 30, width: 8192, pixels: 6 * 1024 * 1024, bytes: 8 * 1024 * 1024 }
export function uploadSide(frames: number) {
  return Math.floor(Math.min(1024, uploadLimits.width / frames, Math.sqrt(uploadLimits.pixels / frames)))
}
export function checkSpec(input: unknown, uploaded = false): ActionSpec {
  const a = input as ActionSpec
  if (
    !a ||
    !safeId(a.id) ||
    !['front', 'side'].includes(a.view) ||
    (uploaded
      ? !Number.isInteger(a.frames) || a.frames < 2 || a.frames > uploadLimits.frames ||
        !Array.isArray(a.durationsMs) || a.durationsMs.length !== a.frames ||
        !a.durationsMs.every(ms => Number.isInteger(ms) && ms >= 33 && ms <= 10000)
      : ![4, 6].includes(a.frames)) ||
    !Number.isInteger(a.fps) ||
    a.fps < (uploaded ? 1 : 2) ||
    a.fps > (uploaded ? uploadLimits.fps : 8) ||
    ![0, 1, 2].includes(a.loops) ||
    typeof a.story !== 'string' ||
    !a.story.trim() ||
    a.story.length > 1600 ||
    typeof a.bubble !== 'string' ||
    a.bubble.length > 64
  )
    throw Error('分镜无效')
  return {
    id: a.id,
    view: a.view,
    frames: a.frames,
    fps: a.fps,
    ...(uploaded && { durationsMs: a.durationsMs }),
    loops: a.loops,
    story: a.story,
    bubble: a.bubble,
  }
}
export function propose(
  id: string,
  tools: string[],
  description: string,
): ActionSpec {
  if (!safeId(id)) throw Error('无效扩展标识')
  const review = /review|audit|审阅|审查/i.test(
    [id, ...tools, description].join(' '),
  )
  return {
    id,
    view: review ? 'side' : 'front',
    frames: 4,
    fps: 6,
    loops: 0,
    bubble: review ? '逐项审阅' : '进行中',
    story: review
      ? '保持女仆服与双侧鲸鳍，戴红框眼镜。展开代码卷轴，红笔勾选，轻点下巴，收回红笔。'
      : '保持女仆服与鲸尾，根据职责「' +
        description.slice(0, 180) +
        '」，展示道具、开始操作、点亮结果、收回道具。',
  }
}
