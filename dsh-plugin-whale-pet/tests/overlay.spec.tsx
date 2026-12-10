// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { apply } from '../src/client/dsh-client-adapter'

vi.mock('../src/client/pet/Pet', () => ({
  Pet: () => <span>桌面伙伴</span>,
  setPrefs: vi.fn(),
}))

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
