import { afterEach, expect, it, vi } from 'vitest'
import { ImageCircuit, imageJson, imageResponse } from '../src/forge/image-service'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
const request = () => imageJson('https://fixture.invalid', { method: 'POST' }, new AbortController().signal)

it('三次瞬时故障后停止发单，冷却结束只允许一次探测，成功后恢复', async () => {
  vi.useFakeTimers()
  const circuit = new ImageCircuit()
  const upstream = vi.fn().mockImplementation(() => Promise.resolve(new Response(null, {status:503})))
  vi.stubGlobal('fetch', upstream)
  for (let i = 0; i < 3; i++) await expect(circuit.run(request)).rejects.toThrow('503')
  await expect(circuit.run(request)).rejects.toThrow('60 秒')
  expect(upstream).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(60_000)
  let complete!: (r:Response) => void
  upstream.mockImplementationOnce(() => new Promise<Response>(resolve => { complete = resolve }))
  const probe = circuit.run(request)
  await expect(circuit.run(request)).rejects.toThrow('已有生图任务')
  complete(Response.json({ok:true}))
  await expect(probe).resolves.toEqual({ok:true})
  upstream.mockResolvedValueOnce(Response.json({ok:true}))
  await expect(circuit.run(request)).resolves.toEqual({ok:true})
})

it.each(['90', new Date(90_000).toUTCString()])('遵守 Retry-After %s，探测断连时再次暂停', async header => {
  vi.useFakeTimers({ now:0 })
  const circuit = new ImageCircuit()
  const upstream = vi.fn().mockResolvedValueOnce(new Response(null, {status:429,headers:{'Retry-After':header}}))
  vi.stubGlobal('fetch', upstream)
  await expect(circuit.run(request)).rejects.toThrow('90 秒')
  vi.advanceTimersByTime(89_000)
  await expect(circuit.run(request)).rejects.toThrow('1 秒')
  upstream.mockRejectedValueOnce(Error('network error'))
  vi.advanceTimersByTime(1000)
  await expect(circuit.run(request)).rejects.toThrow('60 秒')
  expect(upstream).toHaveBeenCalledTimes(2)
})

it('密钥错误可立即修正，过大的响应和超时有独立提示', async () => {
  const circuit = new ImageCircuit()
  const upstream = vi.fn().mockImplementation(() => Promise.resolve(new Response(null, {status:401})))
  vi.stubGlobal('fetch', upstream)
  for (let i=0; i<4; i++) await expect(circuit.run(request)).rejects.toThrow('检查密钥')
  upstream.mockResolvedValueOnce(new Response(new Uint8Array(9)))
  await expect(imageResponse('https://fixture.invalid', {}, new AbortController().signal, 8)).rejects.toThrow('过大')
  upstream.mockRejectedValueOnce(Error('aborted'))
  await expect(imageResponse('https://fixture.invalid', {}, AbortSignal.abort(new DOMException('expired','TimeoutError')), 8)).rejects.toThrow('超时')
  upstream.mockRejectedValueOnce(Error('aborted'))
  await expect(imageResponse('https://fixture.invalid', {}, AbortSignal.abort(), 8)).rejects.toThrow('取消')
})
