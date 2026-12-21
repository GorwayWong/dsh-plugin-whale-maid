// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { apply } from '../src/client/dsh-client-adapter'

const renders = vi.hoisted(() => vi.fn())
vi.mock('../src/client/pet/Pet', () => ({
  Pet: ({inbox}:{inbox:{offline?:boolean}}) => {
    renders(inbox.offline)
    return <span>桌面伙伴</span>
  },
  setPrefs: vi.fn(),
}))

it('rc.4 客户端通过宿主通道长轮询，心跳不重绘，断线后同版本恢复并在卸载时取消请求', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  const slots = new Map<string,React.ComponentType>()
  let release!: (response:Response)=>void
  let pending!:AbortSignal
  const state = () => Response.json({
    revision:2,catalog:1,action:'idle',preferences:{scale:3},inbox:{pending:[],recent:[]},
  })
  const fetch = vi.fn(async (url: URL, init:RequestInit) => {
    if (url.pathname.endsWith('/catalog')) return Response.json([])
    if (url.searchParams.get('after') === '-1') return state()
    pending = init.signal!
    return new Promise<Response>(resolve => {release=resolve})
  })
  vi.stubGlobal('__DSH_TRANSPORT__',{ fetch })
  apply({ slots:{
    inject:(_,register)=>register(),
    register:(spec,component)=>slots.set(String(spec.name),component),
  } })
  const Overlay = slots.get('shell.overlay')!
  const root = createRoot(document.createElement('div'))
  try {
    expect(slots.has('settings.section')).toBe(true)
    await act(async()=>root.render(<Overlay/>))
    const before = renders.mock.calls.length
    await act(async()=>release(state()))
    expect(renders.mock.calls.length).toBe(before)
    await act(async()=>release(new Response(null,{status:503})))
    expect(renders).toHaveBeenLastCalledWith(true)
    await act(async()=>vi.advanceTimersByTimeAsync(1600))
    await act(async()=>release(state()))
    expect(renders).toHaveBeenLastCalledWith(undefined)
    expect(fetch.mock.calls.filter(([url])=>url.pathname.endsWith('/catalog'))).toHaveLength(1)
  } finally {
    await act(()=>root.unmount())
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
  expect(pending.aborted).toBe(true)
})

it('独立窗口就绪后接管普通桌面，DSH 自身全屏时切回应用内', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('__DSH_HOST_PATHS__', {})
  let closed = false
  let ready = false
  let resume: () => void = () => {}
  vi.stubGlobal('fetch', async (url: URL) => {
    if (url.pathname.endsWith('/catalog')) return Response.json([])
    if (url.searchParams.get('after') !== '-1')
      await new Promise<void>((resolve) => {
        resume = resolve
      })
    return Response.json({
      action: 'idle',
      revision: ready ? 2 : 1,
      catalog: 1,
      petClosed: closed,
      desktopReady: ready,
      preferences: { scale: 3, bubbles: true, sound: false },
    })
  })
  let Overlay!: React.ComponentType
  apply({
    slots: {
      inject: (name, register) => {
        if (name === 'shell.overlay') register()
      },
      register: (_, component) => {
        Overlay = component
      },
    },
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () => root.render(<Overlay />))
    expect(host.textContent).toBe('桌面伙伴')
    ready = true
    await act(async () => resume())
    expect(host.textContent).toBe('')
    await act(async () => {
      document.documentElement.dataset.fullscreen = 'true'
    })
    expect(host.textContent).toBe('桌面伙伴')
    await act(async () => {
      delete document.documentElement.dataset.fullscreen
    })
    expect(host.textContent).toBe('')
    ready = false
    await act(async () => resume())
    expect(host.textContent).toBe('桌面伙伴')
    closed = true
    await act(async () => resume())
    expect(host.textContent).toBe('')
    closed = false
    await act(async () => resume())
    expect(host.textContent).toBe('桌面伙伴')
  } finally {
    await act(async () => root.unmount())
    delete document.documentElement.dataset.fullscreen
    vi.unstubAllGlobals()
  }
})
