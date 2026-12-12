import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Pet, prefs, setPrefs, type PetMenuChoice } from './pet/Pet'
import type { Preferences, Pack, WorkNotice, Inbox } from '../core/model'
interface Frame {
  trial?:string
  inbox?:Inbox
  petClosed?: boolean
  preferences?: Preferences
  action: string
  packs?: Pack[]
  notice?: WorkNotice | null
}
declare global {
  interface Window {
    whale: {
      reportTrial:(id:string,failed:boolean)=>void
      onFrame: (fn: (v: Frame) => void) => () => void
      preferences: (p: Preferences) => void
      navigate:(id:string)=>Promise<void>
      dock:(side:string,reset:boolean)=>void
      drop:()=>Promise<string>
      foot?: (fromTop: number) => void
      menu: (p: Preferences) => Promise<PetMenuChoice | null>
      closePet: () => Promise<void>
      wake: () => void
      dismiss: (id: string) => Promise<void>
      move: (x: number, y: number) => void
      pass: (enabled: boolean) => void
    }
  }
}
function Desktop() {
  const [frame, set] = useState<Frame>({ action: 'idle', packs: [] })
  useEffect(() => {
    const sync = (ev: Event) => {
      if (!(ev as CustomEvent).detail?.remote) window.whale.preferences(prefs())
    }
    window.addEventListener('whale-pet-preferences', sync)
    const unsubscribe = window.whale.onFrame((next) => {
      if (next.preferences) setPrefs(next.preferences, true)
      set(previous => ({...next, packs: next.packs ?? previous.packs}))
    })
    return () => {
      window.removeEventListener('whale-pet-preferences', sync)
      unsubscribe()
    }
  }, [])
  useEffect(() => {
    const moved = (e: MouseEvent) => {
      if (!e.buttons)
        window.whale.pass(
          !(
            (e.target instanceof HTMLCanvasElement && e.target.getAttribute('role') === 'button') ||
            e.target instanceof HTMLButtonElement
          ),
        )
    }
    window.addEventListener('mousemove', moved)
    return () => window.removeEventListener('mousemove', moved)
  }, [])
  if (frame.petClosed) return null
  return (
    <Pet
      packs={frame.packs ?? []}
      action={frame.action}
      trial={frame.trial} reportTrial={window.whale.reportTrial}
      notice={frame.notice}
      inbox={frame.inbox}
      navigate={window.whale.navigate}
      onDock={window.whale.dock}
      onDrop={window.whale.drop}
      onDismiss={window.whale.dismiss}
      onWake={window.whale.wake}
      onClose={window.whale.closePet}
      desktop
      onMove={window.whale.move}
    />
  )
}
createRoot(document.getElementById('pet')!).render(<Desktop />)
