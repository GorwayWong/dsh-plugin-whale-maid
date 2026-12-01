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
  baseURL?: string
  model?: string
  key?: string
}
export async function editImages(
  refs: string[],
  prompt: string,
  config: ImageConfig = {},
) {
  const key = config.key || process.env.OPENAI_API_KEY
  if (!key) throw Error('尚未配置生图密钥')
  const base = new URL(
    config.baseURL ||
      process.env.OPENAI_BASE_URL ||
      'https://api.openai.com/v1',
  )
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
    throw Error('API 地址需要 HTTPS 或本机回环地址')
  const body = new FormData()
  body.set(
    'model',
    config.model || process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1.5',
  )
  body.set(
    'prompt',
    prompt +
      ' Flat solid magenta key background. No shadow, labels, borders, or grid lines.',
  )
  for (const [i, path] of refs.entries())
    body.append(
      'image[]',
      new Blob([new Uint8Array(await readFile(path))], { type: 'image/png' }),
      'reference-' + i + '.png',
    )
  const res = await fetch(base.href.replace(/\/$/, '') + '/images/edits', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key },
    body,
    signal: AbortSignal.timeout(240000),
  })
  if (!res.ok) throw Error('Images Edit 请求失败 HTTP ' + res.status)
  const data = (await res.json()) as { data?: { b64_json?: string }[] }
  const encoded = data.data?.[0]?.b64_json
  if (!encoded) throw Error('服务未返回 b64_json 图片')
  return PNG.sync.read(Buffer.from(encoded, 'base64'))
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
  const prompt = [
    bible.features,
    '第一张定朝向，第二张定像素造型。单行 ' +
      a.frames +
      ' 等宽单元，每格一个完整人物，统一尺寸。',
    a.story,
  ].join('\n')
  return retryQA(
    async () =>
      pixelPostprocess(
        await editImages([ref, master], prompt, config),
        a.frames,
        read(master),
      ),
    join(root, '.forge-diagnostics', a.id),
    (img) => qaCheck(img, read(master), a.frames),
  )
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
    await atomic(join(dir, 'sheet.png'), png)
    if (binding) await atomic(join(dir, 'binding.json'), bind)
    await atomic(
      join(dir, 'pack.json'),
      JSON.stringify(
        {
          ...spec,
          origin,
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
export async function generatePlaceholders(dir = join(assets, 'builtin')) {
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
  const img = offline ? placeholder(spec) : await forgeAction(spec, config)
  qaCheck(
    img,
    offline
      ? placeholder({ ...builtins[0], frames: 1 })
      : read(join(anchors, 'whale_pixel_master.png')),
    spec.frames,
  )
  await writePack(dst, spec, img, offline ? 'placeholder' : 'api', binding)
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
