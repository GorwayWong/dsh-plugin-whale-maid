import { readFile, writeFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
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
import { imageProviders, type ImageProvider } from '../core/image-providers'
import { providerImage } from './provider-images'
import { imageJson, downloadImage, ImageServiceError } from './image-service'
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
export interface ImageConfig {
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
  const brief = await readFile(join(root, 'skills/whale-pet-skill-forge/SKILL.md'), 'utf8')
  const template = /```text\n([\s\S]*?)\n```/.exec(brief)?.[1]
  const character = brief.match(/## 冻结的角色提示词（逐字参考）\s+([\s\S]*?)\n\n来源：/)?.[1]
  if (!template || !character) throw Error('缺少角色或动作条提示词')
  const fields: Record<string, string> = { character, frames: String(a.frames), view: a.view, id: a.id, story: a.story }
  const prompt = template.replace(/{{(character|frames|view|id|story)}}/g, (_, field: string) => fields[field])
  const provider = config.provider ?? 'openai'
  if (provider === 'openai') return { bytes: await editImageBytes([ref, master], prompt, config, true), source: undefined }
  const key = imageKey(config)
  if (!key) throw new ImageServiceError('请先配置该服务商的 API Key。')
  return providerImage(provider, key, config.model || imageProviders[provider].model, [ref, master], prompt, networkDeadline(config.signal))
}
async function atomic(path: string, data: Buffer | string) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, data)
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}
export async function writePack(
  dir: string,
  spec: ActionSpec,
  img: PNG,
  origin: Pack['origin'],
  binding?: Binding,
  original?: Buffer,
  source?: Buffer,
) {
  checkSpec(spec)
  if (binding) checkBinding(binding)
  await mkdir(dir, { recursive: true })
  const lock = join(dir, '.building')
  const handle = await import('node:fs/promises')
    .then((fs) => fs.open(lock, 'wx'))
    .catch(() => {
      throw Error('动效包正在写入，请稍后重试')
    })
  try {
    const png = PNG.sync.write(img),
      bind = JSON.stringify(binding)
    const originalHash = original && digest(original)
    const sourceHash = source && digest(source)
    if (source) await atomic(join(dir, 'source-' + sourceHash + (source[0] === 0xff ? '.jpg' : '.png')), source)
    if (original) await atomic(join(dir, 'original-' + originalHash + '.png'), original)
    const versioned = binding?.skills.length === 1 && !binding.tools.length &&
      spec.id === skillPackId(binding.skills[0])
    await atomic(join(dir, versioned ? 'sheet-' + digest(png) + '.png' : 'sheet.png'), png)
    if (binding) await atomic(join(dir, versioned ? 'binding-' + digest(Buffer.from(bind)) + '.json' : 'binding.json'), bind)
    await atomic(
      join(dir, 'pack.json'),
      JSON.stringify(
        {
          ...spec,
          origin,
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
    await handle.close()
    await rm(lock, { force: true })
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
    const { bytes, source } = await forgeAction(spec, config)
    config.signal?.throwIfAborted()
    return importSkillStrip(spec, binding, bytes, dir, 'api', source)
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

export const skillPackId = (name: string) => 'skill-' + digest(Buffer.from(name)).slice(0, 24)

export async function importSkillStrip(spec: ActionSpec, binding: Binding, bytes: Buffer, directory: string, origin: 'codex' | 'api' = 'codex', source?: Buffer) {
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
  await writePack(join(directory, spec.id), spec, pixel, origin, binding, bytes, source)
  return spec.id
}
