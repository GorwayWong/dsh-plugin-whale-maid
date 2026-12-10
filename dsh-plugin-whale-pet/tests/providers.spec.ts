import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import jpeg from 'jpeg-js'
import { expect, it, vi } from 'vitest'
import { builtins } from '../src/core/model'
import { imageProviders } from '../src/core/image-providers'
import { anchors, forgeAction, imageKey, imageKeyHint, listImageModels } from '../src/forge/forge'

it.each(['gemini', 'doubao', 'qwen'] as const)('%s 使用双参考、独立密钥和原始动作模板并去除色键', async provider => {
  const action = builtins.find(a => a.id === 'write_docs')!
  const ref = ['ref_side.png', 'whale_pixel_master.png'].map(file =>
    readFileSync(join(anchors, file)).toString('base64'))
  const test = new PNG({ width: 64, height: 64 })
  for (let i = 0; i < test.data.length; i += 4) test.data.set([255, 0, 255, 255], i)
  const raw = provider === 'gemini' ? Buffer.from(jpeg.encode(test).data) : PNG.sync.write(test)
  const download = 'https://dashscope-result-sz.oss-cn-shenzhen.aliyuncs.com/test.png'
  vi.stubEnv('OPENAI_API_KEY', 'different')
  vi.stubEnv(imageProviders[provider].env, 'fixture')
  expect(imageKey({provider})).toBe('fixture')
  let downloads = 0
  const network = vi.fn(async (url: string | URL, init: RequestInit) => {
    if (String(url) === download) {
      expect(init.headers).toBeUndefined()
      if (++downloads === 1) return new Response(null, {status:503})
      return new Response(new Uint8Array(raw))
    }
    const body = JSON.parse(String(init.body))
    expect(JSON.stringify(body)).toContain(action.story)
    expect(JSON.stringify(body)).toContain('约三头身')
    expect(JSON.stringify(body)).toContain('chunky pixel clusters')
    const headers = new Headers(init.headers)
    if (provider === 'gemini') {
      expect(String(url)).toContain('/' + imageProviders.gemini.model + ':generateContent')
      expect(headers.get('x-goog-api-key')).toBe('fixture')
      expect(body.contents[0].parts.slice(0,2).map((p: {inlineData: {data:string}}) => p.inlineData.data)).toEqual(ref)
      return Response.json({ candidates: [{ content: { parts: [{inlineData: {mimeType:'image/jpeg', data:raw.toString('base64')}}] } }] })
    }
    expect(body.model).toBe(imageProviders[provider].model)
    expect(headers.get('authorization')).toBe('Bearer fixture')
    const urls = ref.map(s => 'data:image/png;base64,' + s)
    if (provider === 'doubao') {
      expect(body.image).toEqual(urls)
      expect(body.output_format).toBe('png')
      return Response.json({ data: [{b64_json:raw.toString('base64')}] })
    }
    expect(body.input.messages[0].content.slice(0,2)).toEqual(urls.map(image => ({image})))
    expect(body.parameters.prompt_extend).toBe(false)
    return Response.json({ output: { choices: [{ message: { content: [{image:download}] } }] } })
  })
  vi.stubGlobal('fetch', network)
  try {
    const result = await forgeAction(action, {provider})
    expect(result.source).toEqual(raw)
    expect(PNG.sync.read(result.bytes).data[3]).toBe(0)
    expect(network).toHaveBeenCalledTimes(provider === 'qwen' ? 3 : 1)
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it.each(['gemini','doubao','qwen'] as const)('兼容 %s 的不同模型参数或内嵌图片', async provider => {
  const png = PNG.sync.write(new PNG({width:1,height:1}))
  const model = {gemini:'models/gemini-2.5-flash-image',doubao:'doubao-seedream-4-5-251128',qwen:'qwen-image-2.0-pro'}[provider]
  const mock = vi.fn(async (url:string, init:RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (provider === 'gemini') {
      expect(url).toContain('models/gemini-2.5-flash-image:')
      expect(body.generationConfig.imageConfig).not.toHaveProperty('imageSize')
      return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png.toString('base64')}}]}}]})
    }
    if (provider === 'doubao') {
      expect(body).not.toHaveProperty('output_format')
      return Response.json({data:[{b64_json:png.toString('base64')}]})
    }
    return Response.json({output:{choices:[{message:{content:[{image:'data:image/png;base64,'+png.toString('base64')}]}}]}})
  })
  vi.stubGlobal('fetch',mock)
  try {
    expect((await forgeAction(builtins[0],{provider,model,key:'fixture'})).source).toEqual(png)
    expect(mock).toHaveBeenCalledTimes(1)
  } finally { vi.unstubAllGlobals() }
})

it('模型查询保留兼容地址前缀并去重，密钥提示仅显示首尾', async () => {
  const config = {baseURL:'https://example.test/gateway/v1/', key:'abcd-secrets-1234'}
  expect(imageKeyHint(config)).toBe('abcd****1234')
  expect(imageKeyHint({key:'123456789012345'})).toBe('****')
  const network = vi.fn().mockResolvedValue(Response.json({data:[{id:'sprite'}, null, {id:'sprite'}]}))
  vi.stubGlobal('fetch', network)
  try {
    expect(await listImageModels(config, new AbortController().signal)).toEqual(['sprite'])
    expect(network).toHaveBeenCalledWith('https://example.test/gateway/v1/models',
      expect.objectContaining({headers:{Authorization:'Bearer ' + config.key}, redirect:'error'}))
  } finally { vi.unstubAllGlobals() }
})

it('环境变量提供的凭据只显示来源', () => {
  vi.stubEnv('ARK_API_KEY','env-fixture-for-testing')
  try { expect(imageKeyHint({provider:'doubao'})).toBe('已通过环境变量配置') }
  finally { vi.unstubAllEnvs() }
})
