import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { fitPet, watchDisplays } from '../companion/display.mjs'

const area = {x:-1920,y:-200,width:1920,height:1040}
const bounds = {x:700,y:1200,width:266,height:282}
it('fits negative coordinates and docked edges with actual window size',()=>{
  expect(fitPet(bounds,area)).toEqual({x:-266,y:558})
  expect(fitPet({...bounds,y:-500},area,'left')).toEqual({x:-1920,y:-200})
  expect(fitPet({...bounds,width:320},area,'right').x).toBe(-320)
  expect(fitPet(bounds,{...area,width:200,height:200})).toEqual({x:-1920,y:-200})
})
it('coalesces monitor events and releases pending callbacks on close',()=>{
  vi.useFakeTimers()
  try {
    const screen = Object.assign(new EventEmitter(), {getDisplayMatching:()=>({workArea:area})})
    const win = Object.assign(new EventEmitter(), {getBounds:()=>bounds,isDestroyed:()=>false,setPosition:vi.fn()})
    watchDisplays(screen,win,()=>'left')
    screen.emit('display-removed')
    screen.emit('display-metrics-changed')
    vi.advanceTimersByTime(250)
    expect(win.setPosition).toHaveBeenCalledExactlyOnceWith(-1920,558)
    screen.emit('display-added')
    win.emit('closed')
    vi.advanceTimersByTime(500)
    expect(win.setPosition).toHaveBeenCalledOnce()
    expect(screen.eventNames()).toEqual([])
  } finally {vi.useRealTimers()}
})
