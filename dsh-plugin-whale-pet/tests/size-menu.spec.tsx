// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Settings } from '../src/client/Settings'
import { Pet } from '../src/client/pet/Pet'
import { builtins } from '../src/core/model'

it('右键大小菜单和外观设置双向同步，实时调整桌面伙伴和预览', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const packs = [{ ...builtins.find(pack => pack.id === 'idle')!, origin: 'placeholder' as const, url: 'idle.png' }]
  const openMenu = (pet: HTMLCanvasElement) => act(() => {
    pet.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  })
  try {
    localStorage.setItem('whale-pet:preferences', JSON.stringify({ scale: 3, bubbles: false, sound: true }))
    await act(async () => root.render(<>
      <Pet packs={packs} action="idle" onWake={() => {}} onClose={async () => {}} onDismiss={async () => {}} />
      <Settings call={async () => packs} />
    </>))
    const pet = host.querySelector<HTMLCanvasElement>('canvas[role="button"]')!
    const preview = host.querySelector<HTMLCanvasElement>('.wp-stage canvas')!
    const setting = host.querySelector<HTMLSelectElement>('label select')!
    await openMenu(pet)
    const resize = host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!
    await act(() => resize.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
    const sizes = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')]
    expect(sizes.map(item => item.textContent?.replace('✓', ''))).toEqual(['小 · 2×', '标准 · 3×', '大 · 4×'])
    expect(sizes.filter(item => item.getAttribute('aria-checked') === 'true')).toEqual([sizes[1]])
    expect(document.activeElement).toBe(sizes[0])
    await act(() => sizes[2].click())
    expect(host.querySelector('[role="menu"]')).toBeNull()
    expect([setting.value, pet.style.width, preview.style.width]).toEqual(['4', '256px', '256px'])
    expect(JSON.parse(localStorage.getItem('whale-pet:preferences')!)).toEqual({ scale: 4, bubbles: false, sound: true })

    await act(() => {
      setting.value = '2'
      setting.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect([pet.style.width, preview.style.width]).toEqual(['128px', '128px'])
    await openMenu(pet)
    await act(() => host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click())
    expect(host.querySelector('[role="menuitemradio"][aria-checked="true"]')?.textContent).toContain('小 · 2×')
  } finally {
    await act(() => root.unmount())
    host.remove()
    localStorage.removeItem('whale-pet:preferences')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
