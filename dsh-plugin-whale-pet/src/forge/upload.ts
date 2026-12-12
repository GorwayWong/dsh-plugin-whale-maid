import { join } from 'node:path'
import { processStrip } from './image-worker'
import { checkSpec, uploadLimits, uploadSide } from '../core/model'
import { writePack, type Candidate } from './forge'

export class UploadError extends Error {}

// Only accept a bounded, single-row PNG. The browser never sends a source path or video.
export async function stageUpload(
  directory: string,
  row: { id: string; name: string },
  candidate: Candidate,
  input: Record<string, unknown>,
) {
  const { png_base64: encoded, durationsMs, fps } = input
  if (!Array.isArray(durationsMs) || typeof fps !== 'number') throw new UploadError('缺少播放参数')
  let spec
  try {
    spec = checkSpec(
      {
        id: row.id,
        frames: durationsMs.length,
        view: 'front',
        loops: 0,
        fps,
        durationsMs,
        story: '用户上传的动画',
        bubble: '进行中',
      },
      true,
    )
  } catch {
    throw new UploadError('需要 2–48 帧，每帧 33–10000 毫秒，帧率为 1–30 帧/秒')
  }
  if (typeof encoded !== 'string' || encoded.length > 4 * Math.ceil(uploadLimits.bytes / 3))
    throw new UploadError('动作条超过 8 MiB，请降低分辨率或减少帧数')
  if (encoded.length % 4 || /[^A-Za-z0-9+/=]/.test(encoded)) throw new UploadError('动画数据不完整')
  const bytes = Buffer.from(encoded, 'base64')
  const side = bytes.length >= 33 ? bytes.readUInt32BE(20) : 0
  if (
    bytes.length > uploadLimits.bytes ||
    side < 64 ||
    side > uploadSide(spec.frames) ||
    !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(16) !== side * spec.frames ||
    bytes[24] !== 8 ||
    bytes[28] !== 0
  )
    throw new UploadError('动画尺寸或格式不正确，请重新选择文件')
  // Do not allow an animated PNG to masquerade as a static strip in web previews.
  for (let p = 33; p + 12 <= bytes.length; p += bytes.readUInt32BE(p) + 12) {
    if (bytes.toString('ascii', p + 4, p + 8) === 'acTL') throw new UploadError('请先将动图转换为单行动作条')
  }
  const result = await processStrip(bytes, spec.frames).catch((error: Error) => {
    throw new UploadError(error.message)
  })
  if (result.empty) throw new UploadError('第 ' + result.empty + ' 帧缩小后不可见，请检查分格或放大主体')
  if (!result.png) throw new UploadError('无法生成备用动画')
  const small = Buffer.from(result.png)
  const binding = { pluginId: row.id, tools: [], skills: [row.name] }
  await writePack(join(directory, row.id), spec, small, 'upload', binding, bytes, undefined, candidate)
}
