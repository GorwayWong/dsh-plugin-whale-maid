// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { it, expect, vi } from 'vitest'
import { Player } from '../src/client/pet/Pet'
import { builtins } from '../src/core/model'
import originals from '../assets/original/manifest.json'
import { prepareWebSearch } from '../src/client/pet/search-web'
import { isSleepArtwork, prepareSleep } from '../src/client/pet/sleep'
it('播放器按动作 FPS 更新，隐藏页面暂停，单次动作结束停止', async () => {
  vi.useFakeTimers()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const draw = vi.fn(),
    context = {
      drawImage: draw,
      clearRect: vi.fn(),
      imageSmoothingEnabled: true,
    }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => context as unknown as CanvasRenderingContext2D,
  )
  class ReadyImage {
    onload?: () => void
    set src(_: string) {
      this.onload?.()
    }
  }
  vi.stubGlobal('Image', ReadyImage)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const root = createRoot(document.createElement('div')),
    pack = {
      ...builtins.find((a) => a.id === 'success')!,
      url: 'dummy',
      origin: 'codex' as const,
    }
  try {
    await act(() => root.render(<Player pack={pack} scale={2} />))
    expect(context.imageSmoothingEnabled).toBe(false)
    expect(draw).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(124)
    expect(draw).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(draw).toHaveBeenCalledTimes(2)
    hidden.mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(draw).toHaveBeenCalledTimes(2)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(draw).toHaveBeenCalledTimes(6)
  } finally {
    await act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('原画按完整源帧绘制，同时沿用 192px 的默认显示尺寸', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: false }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => context as unknown as CanvasRenderingContext2D,
  )
  const requests: string[] = []
  class ReadyImage {
    naturalWidth = 3200
    naturalHeight = 800
    onload?: () => void
    set src(url: string) { requests.push(url); this.onload?.() }
  }
  vi.stubGlobal('Image', ReadyImage)
  const element = document.createElement('div')
  const root = createRoot(element)
  const pack = {
    ...builtins.find((item) => item.id === 'search_files')!,
    url: 'assets/' + originals.search_files.pixel,
    origin: 'codex' as const,
  }
  try {
    await act(() => root.render(<Player pack={pack} scale={3} />))
    const canvas = element.querySelector('canvas')!
    expect(requests).toEqual(['assets/' + originals.search_files.original])
    expect([canvas.width, canvas.height, canvas.style.width, canvas.style.height])
      .toEqual([800, 800, '192px', '192px'])
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 800, 800, 0, 0, 800, 800)
  } finally {
    await act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it.each([
  ['interact_pet', [0, 1, 1, 0], 1],
  ['interact_drag', [2], 0],
] as const)('%s 的原画使用连续姿势', async (id, frames, completions) => {
  vi.useFakeTimers()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const draw = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ drawImage: draw, clearRect: vi.fn() }) as unknown as CanvasRenderingContext2D,
  )
  class ImageStrip {
    naturalWidth = 400
    naturalHeight = 100
    onload?: () => void
    set src(_: string) { this.onload?.() }
  }
  vi.stubGlobal('Image', ImageStrip)
  const root = createRoot(document.createElement('div'))
  const pack = {
    ...builtins.find(a => a.id === id)!,
    url: 'assets/' + originals[id].pixel,
    origin: 'codex' as const,
  }
  const complete = vi.fn()
  try {
    await act(() => root.render(<Player pack={pack} scale={3} onComplete={complete} />))
    await vi.advanceTimersByTimeAsync(2000)
    expect(draw.mock.calls.map(call => call[1] / 100)).toEqual(frames)
    expect(complete).toHaveBeenCalledTimes(completions)
  } finally {
    await act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('搜索四拍中手与镜片取自同一完整原帧', () => {
  vi.stubGlobal('Path2D', class {})
  try {
    const img = new Image()
    Object.defineProperty(img, 'naturalHeight', { value: 615 })
    const draw = prepareWebSearch(img)
    const ctx = { drawImage: vi.fn(), save() {}, restore() {}, fill() {}, stroke() {}, fillRect: vi.fn() }
    for (let i = 0; i < 5; i++) {
      ctx.drawImage.mockClear()
      ctx.fillRect.mockClear()
      draw(ctx as unknown as CanvasRenderingContext2D, i)
      expect(ctx.drawImage.mock.calls).toEqual([[img, i % 4 * 615, 0, 615, 615, 0, 0, 615, 615]])
      expect(ctx.fillRect).toHaveBeenCalledTimes(Math.min(i % 4 + 1, 3))
    }
  } finally { vi.unstubAllGlobals() }
})

it('四个睡姿各自修整尾尖，再按原顺序循环', () => {
  expect(isSleepArtwork('sleep', 'custom.png')).toBe(false)
  vi.stubGlobal('Path2D', class {})
  const layer = { drawImage: vi.fn(), translate() {}, clip() {}, fill() {}, stroke() {} }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => layer as unknown as CanvasRenderingContext2D)
  try {
    const img = new Image()
    Object.defineProperty(img, 'naturalHeight', { value: 608 })
    const draw = prepareSleep(img)
    expect(layer.drawImage.mock.calls.filter(c => c[3] === 608).map(c => c[1])).toEqual([0,608,1216,1824])
    const ctx = { drawImage: vi.fn() }
    for (let i=0; i<5; i++) draw(ctx as unknown as CanvasRenderingContext2D,i)
    const poses = ctx.drawImage.mock.calls.map(c=>c[0])
    expect(new Set(poses).size).toBe(4)
    expect(poses[4]).toBe(poses[0])
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals() }
})
