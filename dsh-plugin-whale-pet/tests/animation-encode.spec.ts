// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { prepare } from '../src/client/animation-import'

it('异步导出透明动作条，取消后停止转换并释放画布', async () => {
  const source = {
    width:128, height:64, files:[new File([], 'strip.png')], frames:[],
    format:'PNG', grid:{columns:2, rows:1, row:0},
  }
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', async () => ({width:128,height:64,close}))
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function (this:HTMLCanvasElement) {
    return {canvas:this, drawImage:vi.fn(), getImageData:()=>({data:[1,2,3,255]})} as unknown as CanvasRenderingContext2D
  })
  let ctrl = new AbortController()
  const encode = vi.spyOn(HTMLCanvasElement.prototype,'toBlob')
    .mockImplementation(callback => {
      queueMicrotask(()=>callback(new Blob(['png'],{type:'image/png'})))
    })
  try {
    const preview = await prepare(source, 10, false, ctrl.signal)
    expect(preview.url).toBe('data:image/png;base64,cG5n')
    expect(preview.durationsMs).toEqual([100,100])
    expect((encode.mock.contexts[0] as HTMLCanvasElement).width).toBe(0)
    ctrl = new AbortController()
    encode.mockImplementationOnce(callback=>{
      ctrl.abort()
      callback(new Blob(['cancelled']))
    })
    await expect(prepare(source, 10, false, ctrl.signal)).rejects.toMatchObject({name:'AbortError'})
    expect(close).toHaveBeenCalledTimes(2)
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
