import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import jpeg from 'jpeg-js'
import { imageProviders, type ImageProvider } from '../core/image-providers'

import { imageJson, downloadImage, ImageServiceError } from './image-service'

export async function providerImage(provider: Exclude<ImageProvider, 'openai'>, key: string, model: string,
  refs: string[], prompt: string, signal = AbortSignal.timeout(240000)) {
  const data = await Promise.all(refs.map(async path => (await readFile(path)).toString('base64')))
  // These endpoints may return RGB. Reserve a key colour outside the whale palette.
  const text = prompt.replace(/Transparent background\./g, '').replace(/transparent gutters/gi, 'clear gutters') +
    '\nTransport background: render all empty space solid pure magenta #ff00ff, including gutters. No floor, shadow, gradient or magenta on the character. The plugin removes this backing.'
  const images = data.map(b => 'data:image/png;base64,' + b)
  const post = async (url: string, headers: Record<string, string>, body: unknown) =>
    imageJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }, signal)
  let bytes: Buffer
  if (provider === 'gemini') {
    const modelId = model.replace(/^models\//, '')
    const result = await post(imageProviders.gemini.endpoint + encodeURIComponent(modelId) + ':generateContent',
      { 'x-goog-api-key': key }, { contents: [{ role: 'user', parts: [...data.map(b => ({ inlineData: { mimeType: 'image/png', data: b } })), { text }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '21:9' } } })
    const part = result.candidates?.[0]?.content?.parts?.find((v: {inlineData?: {mimeType?: string}; thought?: boolean}) =>
      !v.thought && v.inlineData?.mimeType?.startsWith('image/'))
    bytes = Buffer.from(part?.inlineData?.data || '', 'base64')
  } else if (provider === 'doubao') {
    const result = await post(imageProviders.doubao.endpoint, { Authorization: 'Bearer ' + key },
      { model, prompt: text, image: images, size: '3840x1024', response_format: 'b64_json',
        ...(model.startsWith('doubao-seedream-5-') ? { output_format: 'png' } : {}), watermark: false })
    bytes = Buffer.from(result.data?.[0]?.b64_json || '', 'base64')
  } else {
    const result = await post(imageProviders.qwen.endpoint,
      { Authorization: 'Bearer ' + key }, { model, input: { messages: [{ role: 'user', content: [...images.map(image => ({ image })), { text }] }] },
        parameters: { n: 1, size: '3072*1024', watermark: false, prompt_extend: false } })
    const image = result.output?.choices?.[0]?.message?.content?.find((v: { image?: string }) => v.image)?.image
    if (!image) throw new ImageServiceError('千问未返回图片，请检查模型是否支持多图编辑。')
    const inline = typeof image === 'string' && /^data:image\/(?:png|jpeg);base64,/i.exec(image)
    if (inline) bytes = Buffer.from(image.slice(inline[0].length), 'base64')
    else {
      if (!URL.canParse(image)) throw new ImageServiceError('千问返回了无效的图片地址。')
      const url = new URL(image)
      if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.endsWith('.aliyuncs.com'))
        throw new ImageServiceError('千问返回了无法识别的图片下载地址。')
      bytes = await downloadImage(url, signal)
    }
  }
  if (!bytes.length || bytes.length > 16 * 1024 * 1024) throw new ImageServiceError(imageProviders[provider].name + ' 未返回有效大小的图片。')
  let png: PNG
  if (bytes.length >= 33 && bytes.readUInt32BE(0) === 0x89504e47) {
    if (bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 9_000_000) throw new ImageServiceError('图片尺寸过大。')
    png = PNG.sync.read(bytes)
  } else {
    const raw = jpeg.decode(bytes, { maxResolutionInMP: 9, maxMemoryUsageInMB: 192 })
    png = new PNG({ width: raw.width, height: raw.height })
    png.data = Buffer.from(raw.data)
  }
  for (let i = 0; i < png.data.length; i += 4) {
    const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2]
    if (r > 155 && b > 150 && g < Math.min(r,b)*0.55) png.data[i+3] = 0
  }
  return { bytes: PNG.sync.write(png), source: bytes, prompt:text }
}
