// @vitest-environment jsdom
import React, {act} from 'react'
import {createRoot} from 'react-dom/client'
import {expect, it, vi} from 'vitest'
import {VersionReview} from '../src/client/VersionReview'
import {propose} from '../src/core/model'

const unlocked = {busy:false, runExclusive:(fn:()=>Promise<void>)=>fn()}

it('当前版和候选都画出首帧后才能替换，版本冲突后重新预览', async () => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true})
  const loads: (() => void)[] = []
  class PendingImage {
    naturalWidth = 256
    naturalHeight = 64
    onload?: () => void
    set src(_url:string) { loads.push(() => this.onload?.()) }
  }
  vi.stubGlobal('Image',PendingImage)
  vi.spyOn(document,'hidden','get').mockReturnValue(false)
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(
    {clearRect:vi.fn(),drawImage:vi.fn()} as unknown as CanvasRenderingContext2D)
  const pack = {...propose('sample',[],'动作'),origin:'codex',url:'A.png'}
  let revision = 'A'
  const call = vi.fn(async (_path:string, data:{op:string}) => {
    if (data.op === 'apply') { revision='C'; return {done:false} }
    return {revision,current:{token:'current',pack:{...pack,url:revision+'.png'}},
      candidates:[{token:'B',base:'A',pack:{...pack,url:'B.png'}}]}
  })
  const host = document.createElement('div'), root = createRoot(host)
  const apply = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '保存并使用')!
  try {
    await act(async () => root.render(<VersionReview {...unlocked} call={call as never} id="sample" session="s" changed={vi.fn()}/>))
    expect(apply().disabled).toBe(true)
    await act(() => loads[0]())
    expect(apply().disabled).toBe(true)
    await act(() => loads[1]())
    expect(apply().disabled).toBe(false)
    await act(async () => apply().click())
    expect(call.mock.calls.find(([,d]) => d.op === 'apply')?.[1]).toMatchObject({revision:'A',token:'B'})
    expect(host.textContent).toContain('当前动画已变化')
    expect(apply().disabled).toBe(true)
  } finally { await act(() => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals() }
})

it('首次打开某个 Skill 时分别解释三种动画的空状态', async () => {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
  const host = document.createElement('div'), root = createRoot(host)
  const call = vi.fn(async () => ({revision:'',candidates:[]}))
  try {
    await act(async () => root.render(<VersionReview {...unlocked} call={call} id="sample" session="" changed={vi.fn()}/>))
    expect(host.querySelector('[aria-label="官方默认动画"]')?.textContent).toContain('暂时没有官方动画')
    expect(host.querySelector('[aria-label="我的动画"]')?.textContent).toContain('复制对话指令')
    expect(host.querySelector('[aria-label="我的上一版"]')?.textContent).toContain('下次替换')
    expect(host.querySelectorAll('button')).toHaveLength(1)
  } finally { await act(() => root.unmount()) }
})

it('打开确认框和保留作品都不会删除；确认放弃只删除选中的新动画', async () => {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
  const host = document.createElement('div'), root = createRoot(host)
  const pack = {...propose('sample',[],'动作'),origin:'codex',url:'draft.png'}
  const call = vi.fn(async (_path:string,data?:unknown) => (data as {op:string}).op === 'versions'
    ? {revision:'v1',candidates:[{token:'first',pack},{token:'second',pack}]} : {done:true})
  const changed = vi.fn()
  const button = (text:string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text)!
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null)
  try {
    await act(async () => root.render(<VersionReview {...unlocked} call={call} id="sample" session="s" changed={changed}/>))
    const select = host.querySelector('select')!
    await act(() => {select.value='1'; select.dispatchEvent(new Event('change',{bubbles:true}))})
    const dialog = host.querySelector('dialog')!
    dialog.showModal = () => {dialog.open=true}
    dialog.close = () => {dialog.open=false}
    await act(() => button('放弃这次生成').click())
    expect(dialog.open).toBe(true)
    expect(dialog.textContent).toContain('放弃新动画 2')
    await act(() => button('保留作品').click())
    expect(dialog.open).toBe(false)
    expect(call.mock.calls.map(([,d]) => (d as {op:string}).op)).toEqual(['versions'])
    await act(() => button('放弃这次生成').click())
    await act(async () => button('确认放弃').click())
    expect(call.mock.calls.map(([,d]) => (d as {op:string}).op)).toEqual(['versions','discard'])
    expect(call.mock.calls[1][1]).toMatchObject({token:'second',revision:'v1'})
    expect(changed).toHaveBeenCalledWith('已放弃这次生成的动画。')
  } finally { await act(() => root.unmount()); vi.restoreAllMocks() }
})
