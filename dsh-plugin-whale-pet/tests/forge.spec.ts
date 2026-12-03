import { it, expect, afterAll } from 'vitest'
import {
  mkdtempSync,
  rmSync,
  readdirSync,
  copyFileSync,
  readFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assets,
  anchors,
  generatePlaceholders,
  forgeAction,
  digest,
  editImages,
} from '../src/forge/forge'
import {
  read,
  blank,
  pixelPostprocess,
  qaCheck,
  retryQA,
  sliceReferenceSheet,
} from '../src/forge/pixels'
import { builtins } from '../src/core/model'
import { vi } from 'vitest'
const dir = mkdtempSync(join(tmpdir(), 'whale-forge-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
it('从设定原图剥离三个朝向，保留内部白色、去除外侧背景', () => {
  copyFileSync(
    join(anchors, 'whale_sheet_ref.png'),
    join(dir, 'whale_sheet_ref.png'),
  )
  sliceReferenceSheet(dir)
  for (const v of ['front', 'side', 'back']) {
    const img = read(join(dir, 'ref_' + v + '.png'))
    expect(img.width).toBeGreaterThan(200)
    expect(img.height).toBeGreaterThan(400)
    expect(img.data[3]).toBe(0)
    expect(
      img.data.filter((x, i) => i % 4 === 3 && x === 255).length,
    ).toBeGreaterThan(42000)
  }
})
it('离线生成 13 张动作条，并独立校验正式资产的 54 帧', async () => {
  const local = join(dir, 'builtin')
  await generatePlaceholders(local)
  expect(builtins.length).toBe(13)
  expect(builtins.reduce((s, a) => s + a.frames, 0)).toBe(54)
  for (const a of builtins) {
    qaCheck(
      read(join(local, a.id, 'sheet.png')),
      read(join(local, 'whale_pixel_master.png')),
      a.frames,
    )
    qaCheck(
      read(join(assets, 'builtin', a.id, 'sheet.png')),
      read(join(anchors, 'whale_pixel_master.png')),
      a.frames,
    )
  }
})
it('切帧对齐，异常图、非二值 Alpha 和第四次 QA 失败被拦截', async () => {
  expect(() => pixelPostprocess(blank(64, 64), 4)).toThrow()
  const src = read(join(assets, 'builtin/idle/sheet.png')),
    m = read(join(anchors, 'whale_pixel_master.png'))
  const sheet = pixelPostprocess(src, 4)
  for (let f = 0; f < 4; f++) {
    let bottom = 0
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++)
        if (sheet.data[(y * 256 + 64 * f + x) * 4 + 3]) bottom = y
    expect(bottom).toBe(57)
  }
  src.data[3] = 12
  expect(() => qaCheck(src, m, 4)).toThrow()
  let count = 0
  const d = join(dir, 'diagnostics')
  await expect(
    retryQA(
      async () => {
        count++
        return src
      },
      d,
      (v) => qaCheck(v, m, 4),
    ),
  ).rejects.toThrow()
  expect(count).toBe(4)
  expect(readdirSync(d).filter((f) => f.endsWith('.png'))).toHaveLength(4)
})
it('Images Edit 发送两张真实参考 PNG，拒绝明文远端与重定向', async () => {
  const files = [
    join(anchors, 'ref_side.png'),
    join(anchors, 'whale_pixel_master.png'),
  ]
  const mock = vi.fn(async (_url: string, init: RequestInit) => {
    const form = init.body as FormData
    const parts = form.getAll('image[]') as File[]
    expect(parts).toHaveLength(2)
    for (let i = 0; i < 2; i++)
      expect(Buffer.from(await parts[i].arrayBuffer())).toEqual(
        readFileSync(files[i]),
      )
    expect(init.redirect).toBe('error')
    return Response.json({
      data: [{ b64_json: readFileSync(files[1]).toString('base64') }],
    })
  })
  vi.stubGlobal('fetch', mock)
  try {
    expect(
      (
        await editImages(files, '四帧', {
          key: 'fixture',
          baseURL: 'https://fixture.invalid/v1',
        })
      ).width,
    ).toBe(64)
    await expect(
      editImages(files, '', {
        key: 'fixture',
        baseURL: 'http://fixture.invalid/v1',
      }),
    ).rejects.toThrow()
    expect(mock).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('Skill 生图使用原始双参考、完整角色原文和本次分镜', async () => {
  const action = builtins.find(a => a.id === 'write_docs')!
  const fetchImage = vi.fn(async (_url: string, init: RequestInit) => {
    const form = init.body as FormData
    const images = await Promise.all((form.getAll('image[]') as File[]).map(async f =>
      Buffer.from(await f.arrayBuffer())))
    expect(images).toEqual(['ref_side.png', 'whale_pixel_master.png'].map(f => readFileSync(join(anchors, f))))
    expect(form.get('background')).toBe('transparent')
    const prompt = String(form.get('prompt'))
    expect(prompt).toContain(action.story)
    const character = prompt.split('Character details and proportions for this project: ')[1]
    expect(digest(Buffer.from(character))).toBe('1196b014a8c484cb5ee57299c513a3b314ee32ed58c815ffa35992859358014a')
    return Response.json({ data: [{ b64_json: readFileSync(join(assets, 'original/write_docs.png')).toString('base64') }] })
  })
  vi.stubGlobal('fetch', fetchImage)
  try {
    await forgeAction(action, { key: 'fixture', baseURL: 'https://fixture.invalid' })
    expect(fetchImage).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('兼容服务可返回同源签名地址，下载不带生成密钥，跨域地址不跟随', async () => {
  const data = readFileSync(join(anchors,'whale_pixel_master.png'))
  let external = false
  const mock = vi.fn(async (url:string|URL, init:RequestInit) => {
    if (init.method === 'POST') return Response.json({data:[{url:external ? 'https://other.invalid/file' : '/file'}]})
    expect(new Headers(init.headers).has('authorization')).toBe(false)
    expect(String(url)).toBe('https://fixture.invalid/file')
    return new Response(new Uint8Array(data))
  })
  vi.stubGlobal('fetch',mock)
  try {
    const cfg = {key:'fixture', baseURL:'https://fixture.invalid/v1'}
    expect((await editImages([], '图', cfg)).width).toBe(64)
    external = true
    await expect(editImages([], '图', cfg)).rejects.toThrow('其他站点')
    expect(mock).toHaveBeenCalledTimes(3)
  } finally { vi.unstubAllGlobals() }
})
