import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Pet } from './pet/Pet'
import type { Pack, WorkNotice } from '../core/model'
interface Frame {
  action: string
  packs: Pack[]
  notice?: WorkNotice | null
}
declare global {
  interface Window {
    whale: {
      onFrame: (fn: (v: Frame) => void) => () => void
      dismiss: (id: string) => Promise<void>
      move: (x: number, y: number) => void
      pass: (enabled: boolean) => void
    }
  }
}
function Desktop() {
  const [frame, set] = useState<Frame>({ action: 'idle', packs: [] })
  useEffect(() => window.whale.onFrame(set), [])
  useEffect(() => {
    const moved = (e: MouseEvent) => {
      if (!e.buttons)
        window.whale.pass(
          !(
            e.target instanceof HTMLCanvasElement ||
            e.target instanceof HTMLButtonElement
          ),
        )
    }
    window.addEventListener('mousemove', moved)
    return () => window.removeEventListener('mousemove', moved)
  }, [])
  return (
    <Pet
      packs={frame.packs}
      action={frame.action}
      notice={frame.notice}
      onDismiss={window.whale.dismiss}
      desktop
      onMove={window.whale.move}
    />
  )
}
createRoot(document.getElementById('pet')!).render(<Desktop />)
