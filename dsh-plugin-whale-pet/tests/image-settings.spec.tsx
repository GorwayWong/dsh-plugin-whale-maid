// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Settings } from '../src/client/Settings'

it('用户可复制准确 Skill 名并从提示直接打开服务商配置', async () => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true})
  const copy = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{writeText:copy} })
  const call = vi.fn(async (path: string, _data?: unknown) => {
    if (path === 'image-config') return {provider:'openai', configured:true, keyHint:'abcd****1234', profiles:{}, model:'gpt-image-1.5', baseURL:''}
    if (path === 'extensions') return {extensions:[{id:'sample',name:'paper-review',description:'审阅'}],sessions:[]}
    if (path === 'catalog') return []
    if (path === 'action' && (_data as {op?:string}).op === 'propose') return {story:'打开卷轴',frames:4}
    if (path === 'action' && (_data as {op?:string}).op === 'list-models') return {models:['custom-image']}
    return {profiles:{}, baseURL:''}
  })
  const host = document.createElement('div'), root = createRoot(host)
  try {
    await act(async () => root.render(<Settings call={call} />))
    const button = (text: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === text)!
    expect(call.mock.calls.some(([path]) => path === 'extensions')).toBe(false)
    expect(host.querySelector('input[type=password]')).toBeNull()
    await act(async () => button('动作工坊').click())
    await act(async () => button('复制对话指令').click())
    expect(copy).toHaveBeenCalledWith('请用 whale-pet-skill-forge 为 paper-review 制作桌面伙伴动画。')
    await act(async () => button('手动制作').click())
    await act(async () => button('配置生图 API').click())
    expect(button('生图 API').getAttribute('aria-pressed')).toBe('true')
    const panel = host
    expect(panel.querySelector<HTMLInputElement>('input[type=password]')?.placeholder).toBe('abcd****1234')
    const provider = panel.querySelector('select')!
    await act(async () => { provider.value='qwen'; provider.dispatchEvent(new Event('change',{bubbles:true})) })
    expect(panel.textContent).toContain('DASHSCOPE_API_KEY')
    expect(panel.querySelector('a')?.href).toContain('bailian.console.aliyun.com')
    expect(panel.querySelector<HTMLInputElement>('input[type=password]')?.placeholder).toBe('粘贴服务商密钥')
    await act(async () => button('获取可用模型').click())
    expect(call.mock.calls).toContainEqual(['action',{op:'list-models',provider:'qwen',key:'',baseURL:''}])
    const choices = panel.querySelectorAll('select')[1]
    expect(choices.value).toBe('')
    await act(async () => { choices.value='custom-image'; choices.dispatchEvent(new Event('change',{bubbles:true})) })
    await act(async () => button('保存生图配置').click())
    expect(host.querySelector('textarea')?.value).toBe('打开卷轴')
    expect(button('动作工坊').getAttribute('aria-pressed')).toBe('true')
    expect(call.mock.calls).toContainEqual(['action',{op:'config',provider:'qwen',model:'custom-image',key:'',baseURL:''}])
  } finally {
    await act(async () => root.unmount())
    Reflect.deleteProperty(navigator,'clipboard')
  }
})

it('手动制作先展示实际接收方；取消和修改分镜都不会提交付费请求', async () => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true})
  const destination = {service:'测试服务', model:'sprite', host:'images.example', revision:2}
  const calls: Record<string, unknown>[] = []
  const call = async (path:string, data?:unknown) => {
    if (path === 'catalog') return []
    if (path === 'extensions') return {extensions:[{id:'sample',name:'review'}],imagesEditConfigured:true}
    if (path === 'image-config') return {configured:true,destination}
    const action = data as Record<string, unknown>
    if (action.op === 'versions') return {candidates:[]}
    calls.push(action)
    return action.op === 'propose' ? {story:'挥手',frames:4} : {result:'sample'}
  }
  const host = document.createElement('div'), root = createRoot(host)
  const click = async (label:string) => {
    const control = Array.from(host.querySelectorAll('button')).find(b=>b.textContent === label)
    expect(control).toBeTruthy()
    await act(async () => control!.click())
  }
  try {
    await act(async () => root.render(<Settings call={call} />))
    await click('动作工坊'); await click('手动制作')
    await click('使用备用生图 API…')
    expect(host.textContent).toContain('images.example')
    await click('保留分镜')
    expect(calls.map(c=>c.op)).toEqual(['propose'])
    await click('使用备用生图 API…')
    const field = host.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(field,'挥手两次')
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })
    expect(host.textContent).not.toContain('仅本次使用 API')
    await click('使用备用生图 API…'); await click('仅本次使用 API')
    expect(calls.map(c=>c.op)).toEqual(['propose','build-api'])
    expect(calls[1]).toMatchObject({destination,spec:{story:'挥手两次'}})
  } finally { await act(async () => root.unmount()) }
})


it('旧宿主显示重启提示并保留草稿', async () => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true})
  const call = vi.fn(async (path: string) => path === 'image-config'
    ? {provider:'openai', configured:true, model:'existing', baseURL:''} : [])
  const host = document.createElement('div'), root = createRoot(host)
  const button = (name: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === name)!
  try {
    await act(async () => root.render(<Settings call={call} />))
    await act(async () => button('生图 API').click())
    await act(async () => button('获取可用模型').click())
    expect(host.querySelector('output')?.textContent).toContain('请完全退出并重新打开 DSH')
    expect(call.mock.calls.some(([path]) => path === 'action')).toBe(false)
  } finally { await act(async () => root.unmount()) }
})
