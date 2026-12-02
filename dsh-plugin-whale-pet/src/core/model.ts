import actions from '../../assets/actions.json'
export type NoticeKind = 'approval' | 'question' | 'completed' | 'failed'
export interface WorkNotice {
  id: string
  kind: NoticeKind
}
export interface ActionSpec {
  id: string
  view: string
  frames: number
  fps: number
  loops: number
  story: string
  bubble: string
}
export interface Binding {
  pluginId: string
  tools: string[]
  skills: string[]
}
export interface Pack extends ActionSpec {
  url: string
  origin: 'placeholder' | 'codex' | 'api'
}
export type RenderPack = Pick<
  Pack,
  'id' | 'frames' | 'fps' | 'loops' | 'url' | 'bubble' | 'origin'
>
export const builtins: ActionSpec[] = actions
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
export function checkSpec(input: unknown): ActionSpec {
  const a = input as ActionSpec
  if (
    !a ||
    !safeId(a.id) ||
    !['front', 'side'].includes(a.view) ||
    ![4, 6].includes(a.frames) ||
    !Number.isInteger(a.fps) ||
    a.fps < 2 ||
    a.fps > 8 ||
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
