import { setTimeout as delay } from 'node:timers/promises'

// A generation POST may already have been billed when its reply is lost.
export class ImageServiceError extends Error {
  constructor(message: string, readonly transient = false, readonly retryAfterMs = 0) {
    super(message)
  }
}

// One gate per active Host configuration, shared by the settings page and Skill tool.
export class ImageCircuit {
  private failures = 0
  private until = 0
  private busy = false

  assertAvailable() {
    const remaining = this.until - Date.now()
    if (remaining > 0)
      throw new ImageServiceError('生图服务暂时停用，请在 ' + Math.ceil(remaining / 1000) + ' 秒后重试。')
    if (this.busy) throw new ImageServiceError('已有生图任务在进行，请等待结果。')
  }

  async run<T>(generate: () => Promise<T>): Promise<T> {
    this.assertAvailable()
    this.busy = true
    try {
      const result = await generate()
      this.failures = this.until = 0
      return result
    } catch (error) {
      if (error instanceof ImageServiceError && error.transient) {
        this.failures++
        const cooldown = Math.max(error.retryAfterMs, this.failures >= 3 || this.until ? 60_000 : 0)
        if (cooldown) {
          this.until = Date.now() + cooldown
          throw new ImageServiceError(error.message + ' 已暂停请求，' + Math.ceil(cooldown / 1000) + ' 秒后可重试。')
        }
      } else {
        this.failures = this.until = 0
      }
      throw error
    } finally {
      this.busy = false
    }
  }
}

function retryDelay(header: string | null) {
  if (!header) return 0
  const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()
  return Number.isFinite(delay) ? Math.max(0, delay) : 0
}

// Limit streamed as well as fixed-length responses, before decoding base64 or JSON.
export async function imageResponse(url: string | URL, init: RequestInit, signal: AbortSignal, limit: number) {
  try {
    const response = await fetch(url, { ...init, redirect: 'error', signal })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      const status = response.status
      const hint = status === 401 || status === 403 ? '请检查密钥、地域和模型权限。'
        : status === 429 ? '请检查额度，或稍后再试。'
        : status >= 500 ? '服务暂时不可用。' : '请检查模型和参考图要求。'
      throw new ImageServiceError('图像服务返回 HTTP ' + status + '。' + hint,
        status === 408 || status === 429 || status >= 500, retryDelay(response.headers.get('Retry-After')))
    }
    const reader = response.body?.getReader()
    if (!reader) throw new ImageServiceError('图像服务返回了空响应。', true)
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > limit) {
          await reader.cancel()
          throw new ImageServiceError('图像服务返回的数据过大。')
        }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    return Buffer.concat(chunks, size)
  } catch (error) {
    if (error instanceof ImageServiceError) throw error
    if (signal.aborted && signal.reason?.name !== 'TimeoutError')
      throw new ImageServiceError('生图请求已取消。')
    throw new ImageServiceError(signal.aborted ? '生图请求超时。' : '图像服务连接中断。', true)
  }
}

export async function imageJson(url: string, init: RequestInit, signal: AbortSignal) {
  const bytes = await imageResponse(url, init, signal, 24 * 1024 * 1024)
  try { return JSON.parse(bytes.toString()) }
  catch { throw new ImageServiceError('图像服务返回了无效的 JSON。', true) }
}

// Downloading the already-generated object is safe to repeat; creating it is not.
export async function downloadImage(url: URL, signal: AbortSignal) {
  const get = () => imageResponse(url, {}, signal, 16 * 1024 * 1024)
  try { return await get() }
  catch (error) {
    if (!(error instanceof ImageServiceError) || !error.transient || signal.aborted || error.retryAfterMs > 1500)
      throw error
    const wait = Math.max(error.retryAfterMs, 200 + Math.random() * 200)
    try { await delay(wait, undefined, { signal }) }
    catch {
      if (signal.reason?.name === 'TimeoutError') throw new ImageServiceError('生图请求超时。', true)
      throw new ImageServiceError('生图请求已取消。')
    }
    return get()
  }
}
