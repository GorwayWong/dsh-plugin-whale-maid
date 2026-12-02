import React, { useEffect, useState } from 'react'
import { Pet } from './pet/Pet'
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
  if (!response.ok) throw Error('Host ' + response.status)
  return response.json()
}
function Overlay() {
  const [packs, setPacks] = useState<Pack[]>([]),
    [action, setAction] = useState('idle'),
    [notice, setNotice] = useState<WorkNotice | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>,
      after = -1,
      last = ''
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
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [])
  return React.createElement(Pet, {
    packs,
    action,
    notice,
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
        label: () => '鲸鱼娘桌宠',
      },
      () => React.createElement(Settings, { call }),
    ),
  )
}
