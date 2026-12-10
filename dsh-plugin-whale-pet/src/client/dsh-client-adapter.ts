import React, { useEffect, useState } from 'react'
import { Pet, prefs, setPrefs } from './pet/Pet'
import { Settings, type Call } from './Settings'
import type { Pack, WorkNotice } from '../core/model'
const call: Call = async (path, data, signal) => {
  const carrier = (
    globalThis as { __DSH_TRANSPORT__?: { fetch?: typeof fetch } }
  ).__DSH_TRANSPORT__
  const response = await (carrier?.fetch?.bind(carrier) ?? fetch)(
    new URL('api/whale-pet/' + path, document.baseURI),
    {
      method: data ? 'POST' : 'GET',
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      signal,
    },
  )
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}))
    throw Error(detail.error || 'Host ' + response.status)
  }
  return response.json()
}
const wake = () => { void call('action', { op: 'wake' }).catch(console.warn) }
function isDesktopClient() {
  return '__DSH_HOST_PATHS__' in window || /Electron\//.test(navigator.userAgent)
}
function Overlay() {
  const [packs, setPacks] = useState<Pack[]>([]),
    [closed, setClosed] = useState(false),
    [external, setExternal] = useState(false),
    [windowsMode, setWindowsMode] = useState<'window' | 'fullscreen' | null>(null),
    [focused, setFocused] = useState(() => document.hasFocus()),
    [hostFullscreen, setHostFullscreen] = useState(
      () => document.documentElement.dataset.fullscreen === 'true',
    ),
    [action, setAction] = useState('idle'),
    [notice, setNotice] = useState<WorkNotice | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>,
      after = -1,
      last = ''
    const desktop = isDesktopClient()
    let syncPreferences = desktop
    const sync = (ev: Event) => {
      if (syncPreferences && !(ev as CustomEvent).detail?.remote)
        void call(
          'action',
          { op: 'preferences', value: prefs() },
          ctrl.signal,
        ).catch(console.warn)
    }
    const fullscreen = new MutationObserver(() =>
      setHostFullscreen(document.documentElement.dataset.fullscreen === 'true'),
    )
    const focus = () => setFocused(document.hasFocus())
    window.addEventListener('whale-pet-preferences', sync)
    if (desktop) {
      window.addEventListener('focus', focus)
      window.addEventListener('blur', focus)
      fullscreen.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-fullscreen'],
      })
    }
    async function poll() {
      try {
        const update = await call(
          'state?after=' + after,
          undefined,
          ctrl.signal,
        )
        if (ctrl.signal.aborted) return
        if (last !== update.catalog || after === -1) {
          setPacks(await call('catalog', undefined, ctrl.signal))
          last = update.catalog
        }
        setClosed(!!update.petClosed)
        if (desktop) {
          setExternal(!!update.desktopReady)
          setWindowsMode(update.windowsNative ? (update.windowsFullscreen ? 'fullscreen' : 'window') : null)
        }
        syncPreferences = desktop || !!update.desktopReady || !!update.companionConnected
        if (syncPreferences) {
          if (update.preferences) setPrefs(update.preferences, true)
          else if (update.desktopReady || update.companionConnected)
            await call(
              'action',
              { op: 'preferences', value: prefs() },
              ctrl.signal,
            )
        }
        after = update.revision
        setAction(update.action)
        setNotice(update.notice ?? null)
        if (!ctrl.signal.aborted) void poll()
      } catch {
        if (!ctrl.signal.aborted) timer = setTimeout(poll, 1600)
      }
    }
    void poll()
    return () => {
      fullscreen.disconnect()
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', focus)
      window.removeEventListener('whale-pet-preferences', sync)
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [])
  if (closed) return null
  if (external && !(hostFullscreen && (windowsMode === null || (windowsMode === 'fullscreen' && focused)))) return null
  return React.createElement(Pet, {
    packs,
    action,
    notice,
    onWake: wake,
    onClose: () => call('action', {op:'close-pet'}),
    onDismiss: (id: string) => call('action', { op: 'dismiss-notice', id }),
  })
}
interface Slots {
  inject(name: string, fn: () => unknown): void
  register(
    spec: Record<string, unknown>,
    component: React.ComponentType,
  ): unknown
}
export const inject = ['slots']
export function apply(ctx: { slots: Slots }) {
  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register({ name: 'shell.overlay', id: 'whale-pet' }, Overlay),
  )
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'whale-pet',
        order: 65,
        label: () => '鲸鱼娘桌面伙伴',
      },
      () => React.createElement(Settings, { call, macDesktop: isDesktopClient() && /Mac/i.test(navigator.platform) }),
    ),
  )
}
