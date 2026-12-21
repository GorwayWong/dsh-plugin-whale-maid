// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { Settings } from '../src/client/Settings'
import * as importer from '../src/client/animation-import'

vi.mock('../src/client/pet/Pet', () => ({ Player: () => null, prefs: () => ({scale:3}) }))

const file = new File([], 'example.webp')
const blob = new Blob(['demo'], {type:'image/png'})
const atlas = {
  files:[file], format:'WebP', frames:[], width:1536, height:2288, grid:{columns:8,rows:11,row:1},
}
const sheet = {blob, width:192, height:208, side:208, count:6, opaque:false}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(200) })
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:preview')
    static revokeObjectURL = vi.fn()
  })
})
afterEach(async () => {
  await act(() => root?.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function workshop(source: Awaited<ReturnType<typeof importer.inspectFiles>> = atlas, candidates:unknown[] = []) {
  vi.spyOn(importer, 'inspectFiles').mockResolvedValue(source)
  const host = document.createElement('div')
  root = createRoot(host)
  const action = vi.fn(async (_data:unknown):Promise<unknown> => ({token:'uploaded'}))
  const call = async (path:string,data?:unknown) => {
    if (path === 'catalog') return []
    if (path === 'extensions') return {extensions:[{id:'sample',name:'example'}]}
    if ((data as {op:string}).op === 'versions') return {revision:'v1',candidates}
    return action(data)
  }
  const button = (label:string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!
  const toggle = (open:boolean) => act(() => {
    const details = host.querySelector<HTMLDetailsElement>('.wp-upload')!
    details.open = open
    details.dispatchEvent(new Event('toggle'))
  })
  const changeRate = (rate:string) => act(() => {
    const field = host.querySelector('.wp-upload input[max="30"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,rate)
    field.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await act(async () => root.render(<Settings initial="workshop" call={call}/>))
  await toggle(true)
  const picker = host.querySelector('input[type=file]')!
  Object.defineProperty(picker,'files',{value:[file]})
  await act(async () => { picker.dispatchEvent(new Event('change',{bubbles:true})) })
  await settle()
  return {host, button, action, toggle, changeRate}
}

it('换有效帧数、收起和卸载会释放预览，取消编码后不提交过期画面并恢复操作', async () => {
  vi.spyOn(importer, 'prepare').mockResolvedValue(sheet)
  vi.mocked(URL.createObjectURL).mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
    .mockReturnValueOnce('blob:third')
  let finish!: (data:string)=>void
  const encode = vi.spyOn(importer, 'uploadBase64').mockImplementation(
    () => new Promise(resolve => { finish=resolve }),
  )
  const {host, button, action, toggle} = await workshop()
  expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
  expect(encode).not.toHaveBeenCalled()
  const count = host.querySelector<HTMLSelectElement>('.wp-upload select')!
  await act(() => {
    count.value = '7'
    count.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await settle()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:first')
  await act(() => button('上传为候选动画').click())
  expect(encode).toHaveBeenCalledOnce()
  await toggle(false)
  expect(encode.mock.calls[0][1].aborted).toBe(true)
  await act(async () => finish('old'))
  expect(action).not.toHaveBeenCalled()
  expect(button('手动制作').disabled).toBe(false)
  await toggle(true)
  await settle()
  await act(() => root.render(null))
  expect(vi.mocked(URL.revokeObjectURL).mock.calls.flat()).toEqual(['blob:first','blob:second','blob:third'])
})

it('图片调速复用画布输出，编码至提交结束前不能启动另一项工坊操作', async () => {
  const decode = vi.fn(async () => ({width:1536,height:2288,close:vi.fn()}))
  vi.stubGlobal('createImageBitmap', decode)
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement) {
    return {canvas:this,drawImage:vi.fn(),getImageData:()=>({data:[0,0,0,255]})} as unknown as CanvasRenderingContext2D
  })
  const encodeSheet = vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(cb=>cb(blob))
  const {host, button, action, changeRate} = await workshop()
  await changeRate('')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('帧率')
  expect(button('上传为候选动画')).toBeUndefined()
  await changeRate('12')
  await settle()
  expect(host.textContent).toContain('每轮 0.50 秒')
  expect(decode).toHaveBeenCalledOnce()
  expect(encodeSheet).toHaveBeenCalledOnce()
  expect(URL.createObjectURL).toHaveBeenCalledOnce()
  let finishRead!: (data:string)=>void
  let finishUpload!: (data:unknown)=>void
  const encode = vi.spyOn(importer,'uploadBase64').mockImplementationOnce(
    () => new Promise(resolve => {finishRead=resolve}),
  )
  action.mockImplementationOnce(() => new Promise(resolve => {finishUpload=resolve}))
  await act(() => {
    button('上传为候选动画').click()
    button('手动制作').click()
    button('上传为候选动画').click()
  })
  expect(encode).toHaveBeenCalledOnce()
  expect(action).not.toHaveBeenCalled()
  expect(button('手动制作').disabled).toBe(true)
  expect(button('刷新动画').disabled).toBe(true)
  await act(async () => finishRead('demo'))
  expect(action).toHaveBeenCalledExactlyOnceWith({
    op:'upload-animation',session:'',id:'sample',fps:12,durationsMs:[83,84,83,83,84,83],png_base64:'demo',
  })
  expect(button('手动制作').disabled).toBe(true)
  await act(async () => finishUpload({token:'uploaded'}))
  expect(button('手动制作').disabled).toBe(false)
})

it('处理候选版本时也不能开始编码，操作失败后恢复上传', async () => {
  vi.spyOn(importer,'prepare').mockResolvedValue(sheet)
  const encode = vi.spyOn(importer,'uploadBase64').mockResolvedValue('demo')
  const {host, button, action} = await workshop(atlas,[{
    token:'candidate',pack:{url:'draft.png',origin:'upload'},
  }])
  let reject!: (error:Error)=>void
  action.mockImplementationOnce(() => new Promise((_,fail)=>{reject=fail}))
  const dialog = host.querySelector('dialog')!
  dialog.showModal = () => { dialog.open=true }
  dialog.close = () => { dialog.open=false }
  await act(() => button('放弃这次上传').click())
  await act(() => {
    button('确认放弃').click()
    button('上传为候选动画').click()
  })
  expect(action).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({op:'discard',token:'candidate'}))
  expect(encode).not.toHaveBeenCalled()
  expect(button('上传为候选动画').disabled).toBe(true)
  await act(async () => reject(Error('offline')))
  expect(button('上传为候选动画').disabled).toBe(false)
})

it('原时长与自定义速度可以切换，编码失败后可再次提交', async () => {
  const prepare = vi.spyOn(importer,'prepare').mockResolvedValue({...sheet,count:2})
  const frames = [50,150].map(ms=>({blob,ms,x:0,y:0,width:64,height:64,replace:true,dispose:'keep' as const}))
  const {host, button, action, changeRate} = await workshop({files:[file],format:'APNG',width:64,height:64,frames})
  const original = host.querySelector<HTMLInputElement>('.wp-upload input[type=checkbox]')!
  await act(() => original.click())
  await changeRate('4')
  await settle()
  expect(host.textContent).toContain('每轮 0.50 秒')
  await act(() => original.click())
  await settle()
  expect(host.textContent).toContain('每轮 0.20 秒')
  expect(prepare).toHaveBeenCalledOnce()
  vi.spyOn(importer,'uploadBase64').mockRejectedValueOnce(Error('读取失败')).mockResolvedValueOnce('ok')
  await act(async () => button('上传为候选动画').click())
  expect(host.textContent).toContain('读取失败')
  expect(button('手动制作').disabled).toBe(false)
  await act(async () => button('上传为候选动画').click())
  expect(action).toHaveBeenCalledWith(expect.objectContaining({fps:10,durationsMs:[50,150]}))
})

it('视频更改采样帧率后重新提取画面并保留总时长', async () => {
  const prepare = vi.spyOn(importer,'prepare').mockResolvedValueOnce({...sheet,count:12})
    .mockResolvedValueOnce({...sheet,count:8})
  const {host, changeRate} = await workshop({files:[file],format:'短视频',width:64,height:64,frames:[],duration:1})
  await changeRate('8')
  await settle()
  expect(prepare.mock.calls.map(args=>args[3])).toEqual([12,8])
  expect(URL.revokeObjectURL).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('8 帧 · 每轮 1.00 秒')
})
