// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { playbackTiming, prepare, uploadBase64 } from '../src/client/animation-import'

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
    const read = vi.spyOn(FileReader.prototype, 'readAsDataURL')
    const preview = await prepare(source, ctrl.signal)
    expect(preview.blob.size).toBe(3)
    expect(read).not.toHaveBeenCalled()
    expect(await uploadBase64(preview.blob, ctrl.signal)).toBe('cG5n')
    expect(playbackTiming(source,preview.count,10,false).durationsMs).toEqual([100,100])
    expect((encode.mock.contexts[0] as HTMLCanvasElement).width).toBe(0)
    ctrl = new AbortController()
    encode.mockImplementationOnce(callback=>{
      ctrl.abort()
      callback(new Blob(['cancelled']))
    })
    await expect(prepare(source, ctrl.signal)).rejects.toMatchObject({name:'AbortError'})
    await expect(uploadBase64(preview.blob, ctrl.signal)).rejects.toMatchObject({name:'AbortError'})
    expect(read).toHaveBeenCalledOnce()
    expect((encode.mock.contexts[1] as HTMLCanvasElement).width).toBe(0)
    expect(close).toHaveBeenCalledTimes(2)
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('只跳过 Codex 预留格，空白有效帧仍报错并释放画布', async () => {
  const source = {
    width:1536, height:2288, files:[new File([], 'pet.webp')], frames:[],
    format:'WebP', grid:{columns:8, rows:11, row:1},
  }
  const draw = vi.fn(), close = vi.fn()
  let blank = 7
  vi.stubGlobal('createImageBitmap', async () => ({width:1536,height:2288,close}))
  const contexts = vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement) {
    return {canvas:this, drawImage:draw, getImageData:()=>({data:[0,0,0,draw.mock.calls.length===blank?0:255]})} as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(cb=>cb(new Blob(['png'])))
  const signal = new AbortController().signal
  try {
    expect((await prepare(source,signal)).count).toBe(6)
    expect(draw.mock.calls.map(args=>args[1])).toEqual([0,192,384,576,768,960])
    draw.mockClear()
    blank = 3
    await expect(prepare(source,signal)).rejects.toThrow('第 3 帧为空')
    expect(close).toHaveBeenCalledTimes(2)
    expect(contexts.mock.contexts.map(c=>(c as HTMLCanvasElement).width)).toEqual([0,0])
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals() }
})

it('独立整帧只分配输出画布，局部帧解码失败后也释放合成画布', async () => {
  const patch = {blob:new Blob(), x:0,y:0,width:64,height:64,ms:80,replace:true,dispose:'keep' as const}
  const source = {width:64,height:64,files:[],frames:[patch,patch],format:'APNG'}
  const close = vi.fn(), read = vi.fn(()=>({data:[1,2,3,255]}))
  const decode = vi.fn(async () => ({width:64,height:64,close}))
  vi.stubGlobal('createImageBitmap', decode)
  const contexts = vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement) {
    return {canvas:this,drawImage:vi.fn(),clearRect:vi.fn(),getImageData:read} as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(cb=>cb(new Blob(['png'])))
  const signal = new AbortController().signal
  try {
    await prepare(source,signal)
    expect(contexts).toHaveBeenCalledOnce()
    const partial = {...patch, width:32, replace:false}
    decode.mockResolvedValueOnce({width:64,height:64,close}).mockRejectedValueOnce(Error('invalid'))
    await expect(prepare({...source,frames:[patch,partial]},signal)).rejects.toThrow('解码失败')
    expect(contexts.mock.contexts.map(c=>(c as HTMLCanvasElement).width)).toEqual([0,0,0])
    expect(close).toHaveBeenCalledTimes(3)
  } finally { vi.restoreAllMocks(); vi.unstubAllGlobals() }
})
