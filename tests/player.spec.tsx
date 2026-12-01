// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { it, expect, vi } from 'vitest'
import { Player } from '../src/client/pet/Pet'
import { builtins } from '../src/core/model'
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
