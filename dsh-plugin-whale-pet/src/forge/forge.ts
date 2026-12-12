import { readFile, writeFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { homedir } from 'node:os'
import { PNG } from 'pngjs'
import bible from '../../assets/character_bible.json'
import {
  builtins,
  checkSpec,
  checkBinding,
  type ActionSpec,
  type Binding,
  type Pack,
} from '../core/model'
import { pixelPostprocess, qaCheck, read, save, retryQA } from './pixels'
import { skillPackId } from '../core/runtime'
import { imageProviders, type ImageProvider } from '../core/image-providers'
import { providerImage } from './provider-images'
import { imageJson, imageResponse, downloadImage, ImageServiceError } from './image-service'
import { placeholder } from './placeholders'
const here = dirname(fileURLToPath(import.meta.url))
export const root = existsSync(join(here, '../assets/actions.json'))
  ? resolve(here, '..')
  : resolve(here, '../..')
export const assets = join(root, 'assets'),
  anchors = join(assets, 'anchors')
export const customRoot = () =>
  join(
    process.env.DSH_HOME || join(homedir(), '.dsh'),
    'whale-pet/custom-packs',
  )
export const digest = (b: Uint8Array) =>
  createHash('sha256').update(b).digest('hex')
export interface Candidate {
  token: string
  base: string
  userPrompt?: string
  generationPrompt?: string
}
export interface ImageConfig {
  userPrompt?: string
  appearanceOverride?: boolean
  signal?: AbortSignal
  provider?: ImageProvider
  baseURL?: string
  model?: string
  key?: string
}
function networkDeadline(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(240000)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}
export function imageKey(config: ImageConfig) {
  return config.key || process.env[imageProviders[config.provider ?? 'openai'].env]
}
export function imageEndpoint(baseURL?: string) {
  let base: URL
  try {
    base = new URL(baseURL || process.env.OPENAI_BASE_URL || imageProviders.openai.endpoint)
  } catch {
    throw new ImageServiceError('API 地址无效，请填写完整网址。')
  }
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !(
      base.protocol === 'https:' ||
      (base.protocol === 'http:' &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))
    )
  )
    throw new ImageServiceError('API 地址需要 HTTPS 或本机回环地址。')
  return base
}
export function imageKeyHint(config: ImageConfig) {
  if (!config.key) return imageKey(config) ? '已通过环境变量配置' : ''
  const chars = Array.from(config.key)
  return chars.length >= 16 ? chars.slice(0, 4).join('') + '****' + chars.slice(-4).join('') : '****'
}

export async function listImageModels(config: ImageConfig, signal: AbortSignal) {
  const provider = config.provider ?? 'openai'
  const key = imageKey(config)
  if (!key) throw new ImageServiceError('请先填写 API Key。')
  const endpoints = {
    gemini: imageProviders.gemini.endpoint.replace(/\/$/, '') + '?pageSize=1000',
    doubao: 'https://ark.cn-beijing.volces.com/api/v3/models',
    qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
  }
  const url = provider === 'openai'
    ? imageEndpoint(config.baseURL).href.replace(/\/+$/, '') + '/models'
    : endpoints[provider]
  const headers: Record<string, string> = provider === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key }
  const bytes = await imageResponse(url, { headers },
    AbortSignal.any([signal, AbortSignal.timeout(15000)]), 4 * 1024 * 1024)
  let listing
  try { listing = JSON.parse(bytes.toString()) }
  catch { throw new ImageServiceError('服务返回了无效的模型列表。') }
  let ids: unknown[]
  if (provider === 'gemini' && Array.isArray(listing?.models))
    ids = listing.models.map((item: {name?: unknown} | null) =>
      typeof item?.name === 'string' ? item.name.replace(/^models\//, '') : undefined)
  else if (Array.isArray(listing?.data))
    ids = listing.data.map((item: {id?: unknown} | null) => item?.id)
  else if (listing?.models && typeof listing.models === 'object' && !Array.isArray(listing.models))
    ids = Object.entries(listing.models).filter(([, item]) => item && typeof item === 'object').map(([id]) => id)
  else throw new ImageServiceError('服务未返回可识别的模型列表，可手动填写模型 ID。')
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id.trim()))]
}

async function editImageBytes(
  refs: string[],
  prompt: string,
  config: ImageConfig = {},
  transparent = false,
) {
  const key = config.key || process.env.OPENAI_API_KEY
  if (!key) throw Error('尚未配置生图密钥')
  const base = imageEndpoint(config.baseURL)
  const body = new FormData()
  body.set(
    'model',
    config.model || process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1.5',
  )
  if (transparent) body.set('background', 'transparent')
  body.set('prompt', transparent ? prompt : prompt +
    ' Flat solid magenta key background. No shadow, labels, borders, or grid lines.')
  for (const [i, path] of refs.entries())
    body.append(
      'image[]',
      new Blob([new Uint8Array(await readFile(path))], { type: 'image/png' }),
      'reference-' + i + '.png',
    )
  const signal = networkDeadline(config.signal)
  const data = await imageJson(base.href.replace(/\/$/, '') + '/images/edits', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key },
    body,
  }, signal)
  const result = data?.data?.[0]
  if (!result?.b64_json && typeof result?.url === 'string') {
    const url = new URL(result.url, base)
    if (url.origin !== base.origin || url.username || url.password)
      throw new ImageServiceError('兼容服务返回了其他站点的图片地址，请配置服务返回 b64_json 或同源下载地址。')
    return downloadImage(url, signal)
  }
  const encoded = result?.b64_json
  if (typeof encoded !== 'string' || !encoded) throw new ImageServiceError('服务未返回 b64_json 图片。')
  return Buffer.from(encoded.replace(/^data:image\/png;base64,/i, ''), 'base64')
}
export async function editImages(refs: string[], prompt: string, config: ImageConfig = {}) {
  return PNG.sync.read(await editImageBytes(refs, prompt, config))
}
export async function forgePixelMaster(config: ImageConfig = {}) {
  const result = await retryQA(
    async () =>
      pixelPostprocess(
        await editImages(
          [join(anchors, 'ref_front.png')],
          bible.features + '。单个正面站姿，64x64 像素母版，大色块。',
          config,
        ),
        1,
      ),
    join(root, '.forge-diagnostics/master'),
    (m) => qaCheck(m, m, 1),
  )
  await atomic(join(anchors, 'whale_pixel_master.png'), PNG.sync.write(result))
}
export async function forgeAction(a: ActionSpec, config: ImageConfig = {}) {
  checkSpec(a)
  const ref = join(anchors, 'ref_' + a.view + '.png'),
    master = join(anchors, 'whale_pixel_master.png')
  const brief = (await readFile(join(root, 'skills/whale-pet-skill-forge/SKILL.md'), 'utf8')).replace(/\r\n/g, '\n')
  const template = /```text\n([\s\S]*?)\n```/.exec(brief)?.[1]
  const character = brief.match(/## 冻结的角色提示词（逐字参考）\s+([\s\S]*?)\n\n来源：/)?.[1]
  if (!template || !character) throw Error('缺少角色或动作条提示词')
  const fields: Record<string, string> = { character, frames: String(a.frames), view: a.view, id: a.id, story: a.story }
  const layout = config.appearanceOverride
    ? 'Produce one horizontal game animation sprite strip, EXACTLY {{frames}} separate whole sprites in equal-width cells in ONE ROW. Transparent background. Fixed camera, consistent scale, whole body with padding, no labels. View: {{view}}. Action: {{story}}. Use the references for unspecified details. Follow the requested appearance and style.'
    : template
  const motion = layout.replace(/{{(character|frames|view|id|story)}}/g, (_, field: string) => fields[field])
  const prompt = config.userPrompt ? motion + '\nUser creative direction (takes precedence over creative defaults):\n' + config.userPrompt : motion
  const provider = config.provider ?? 'openai'
  if (provider === 'openai') return { prompt, bytes: await editImageBytes([ref, master], prompt, config, true), source: undefined }
  const key = imageKey(config)
  if (!key) throw new ImageServiceError('请先配置该服务商的 API Key。')
  return providerImage(provider, key, config.model || imageProviders[provider].model, [ref, master], prompt, networkDeadline(config.signal))
}
export async function atomic(path: string, data: Buffer | string) {
  // A player can hold the old file open on Windows. Reuse identical content.
  if (process.platform === 'win32' && /-[a-f0-9]{64}\.(png|jpg|json)$/.test(path)) {
    const existing = await readFile(path).catch(() => undefined)
    if (existing?.equals(Buffer.from(data))) return
  }
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, data)
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}
export async function acquirePackLock(dir: string) {
  // SQLite holds an OS file lock across asynchronous pack writes. A crashed
  // process loses the lock even though the empty database stays on disk.
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(dir, '.pack-lock.sqlite'))
  const until = Date.now() + 5000
  try {
    for (;;) {
      try {
        db.exec('BEGIN IMMEDIATE')
        return () => db.close()
      } catch (error) {
        if ((error as {errcode?:number}).errcode !== 5) throw error // SQLITE_BUSY
        if (Date.now() >= until) throw Error('动效包正在写入，请稍后重试')
        await delay(25)
      }
    }
  } catch (error) {
    db.close()
    throw error
  }
}
export async function writePack(
  dir: string,
  spec: ActionSpec,
  img: PNG | Buffer,
  origin: Pack['origin'],
  binding?: Binding,
  original?: Buffer,
  source?: Buffer,
  candidate?: Candidate,
) {
  checkSpec(spec, origin === 'upload')
  if (binding) checkBinding(binding)
  await mkdir(dir, { recursive: true })
  const release = await acquirePackLock(dir)
  try {
    const png = Buffer.isBuffer(img) ? img : PNG.sync.write(img),
      bind = JSON.stringify(binding)
    const originalHash = original && digest(original)
    const sourceHash = source && digest(source)
    if (source) await atomic(join(dir, 'source-' + sourceHash + (source[0] === 0xff ? '.jpg' : '.png')), source)
    if (original) await atomic(join(dir, 'original-' + originalHash + '.png'), original)
    const versioned = binding?.skills.length === 1 && !binding.tools.length &&
      spec.id === skillPackId(binding.skills[0])
    await atomic(join(dir, versioned ? 'sheet-' + digest(png) + '.png' : 'sheet.png'), png)
    if (binding) await atomic(join(dir, versioned ? 'binding-' + digest(Buffer.from(bind)) + '.json' : 'binding.json'), bind)
    let promptHash: string | undefined
    if (candidate) {
      const record = JSON.stringify({ userPrompt:candidate.userPrompt, generationPrompt:candidate.generationPrompt })
      promptHash = digest(Buffer.from(record))
      await atomic(join(dir, 'prompt-' + promptHash + '.json'), record)
    }
    await atomic(
      join(dir, candidate ? 'candidate-' + candidate.token + '.json' : 'pack.json'),
      JSON.stringify(
        {
          ...spec,
          origin,
          ...(candidate && { base:candidate.base, promptHash }),
          originalHash, sourceHash,
          ...(versioned ? { format: 2 } : {}),
          revision: createHash('sha1').update(png).digest('hex').slice(0, 12),
          sha256: digest(png),
          ...(binding ? { buildId: randomUUID() } : {}),
          bindingHash: binding ? digest(Buffer.from(bind)) : undefined,
        },
        null,
        2,
      ),
    )
  } finally {
    await release()
  }
}
export async function generatePlaceholders(dir = join(assets, 'placeholder')) {
  await mkdir(dir, { recursive: true })
  const master = placeholder({ ...builtins[0], frames: 1 })
  save(join(dir, 'whale_pixel_master.png'), master)
  for (const a of builtins) {
    const img = placeholder(a)
    qaCheck(img, master, a.frames)
    await writePack(join(dir, a.id), a, img, 'placeholder')
  }
}
export async function buildCustom(
  input: ActionSpec,
  b: Binding,
  offline: boolean,
  dir = customRoot(),
  config: ImageConfig = {},
  candidate?: Candidate,
) {
  const spec = checkSpec(input),
    binding = checkBinding(b)
  if (spec.id !== binding.pluginId) throw Error('分镜与绑定标识不匹配')
  await mkdir(dir, { recursive: true })
  const dst = join(dir, spec.id)
  if (await stat(dst).catch(() => null)) {
    const { lstat } = await import('node:fs/promises')
    if (!(await lstat(dst)).isDirectory()) throw Error('包目录无效')
  }
  if (!offline) {
    const { bytes, source, prompt } = await forgeAction(spec, config)
    config.signal?.throwIfAborted()
    return importSkillStrip(spec, binding, bytes, dir, 'api', source, candidate && {...candidate, generationPrompt:prompt})
  }
  const img = placeholder(spec)
  qaCheck(img, placeholder({ ...builtins[0], frames: 1 }), spec.frames)
  await writePack(dst, spec, img, 'placeholder', binding)
  return spec.id
}
export async function importStrip(id: string, file: string) {
  const a = builtins.find((item) => item.id === id)
  if (!a) throw Error('动作无效')
  const img = pixelPostprocess(
    read(file),
    a.frames,
    read(join(anchors, 'whale_pixel_master.png')),
  )
  qaCheck(img, read(join(anchors, 'whale_pixel_master.png')), a.frames)
  await writePack(join(assets, 'builtin', id), a, img, 'codex')
}

export { skillPackId } from '../core/runtime'

export async function importSkillStrip(spec: ActionSpec, binding: Binding, bytes: Buffer, directory: string, origin: 'codex' | 'api' = 'codex', source?: Buffer, candidate?: Candidate) {
  checkSpec(spec)
  if (bytes.length < 33 || bytes.length > 8 * 1024 * 1024 ||
      bytes.readUInt32BE(0) !== 0x89504e47) throw Error('需要透明 PNG 动作条')
  const width = bytes.readUInt32BE(16)
  const frameWidth = width / spec.frames, frameHeight = bytes.readUInt32BE(20)
  if (Math.min(frameWidth, frameHeight) < 64 ||
      Math.max(frameWidth, frameHeight) > 1024 || (origin !== 'api' && frameWidth !== frameHeight))
    throw Error('需要单行等宽 PNG，每格 64 至 1024 像素，导入时须为正方形')
  let image: PNG = PNG.sync.read(bytes)
  for (let frame = 0; frame < spec.frames; frame++) {
    let transparent = false, visible = false
    for (let y = 0; y < frameHeight; y++) for (let x = Math.round(frame * frameWidth); x < Math.round((frame + 1) * frameWidth); x++) {
      const alpha = image.data[(y * width + x) * 4 + 3]
      transparent ||= alpha === 0
      visible ||= alpha >= 128
    }
    if (!visible || !transparent) throw Error('每格须含透明背景和角色')
  }
  if (frameWidth !== frameHeight) {
    source ??= bytes
    const side = Math.ceil(Math.max(frameWidth, frameHeight))
    const square = new PNG({ width: side * spec.frames, height: side })
    for (let i = 0; i < spec.frames; i++) {
      const start = Math.round(i * frameWidth), cellWidth = Math.round((i + 1) * frameWidth) - start
      PNG.bitblt(image, square, start, 0, cellWidth, frameHeight,
        i * side + Math.floor((side - cellWidth) / 2), Math.floor((side - frameHeight) / 2))
    }
    image = square
    bytes = PNG.sync.write(square)
    if (bytes.length > 8 * 1024 * 1024) throw Error('动作条过大')
  }
  const master = read(join(anchors, 'whale_pixel_master.png'))
  const pixel = pixelPostprocess(image, spec.frames, master, true)
  qaCheck(pixel, master, spec.frames, true)
  await writePack(join(directory, spec.id), spec, pixel, origin, binding, bytes, source, candidate)
  return spec.id
}
