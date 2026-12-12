import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { mailStrip } from '../scripts/mail-actions'
import { mailActions } from '../src/core/model'

it.each(mailActions)('$id 采用高清无裁切条带，四帧落脚线与待机一致',action=>{
  const raw=readFileSync('assets/original/'+action.id+'.png')
  const sheet=PNG.sync.read(mailStrip(action.id,raw))
  expect(action.original).toBe(true)
  expect(sheet.height).toBeGreaterThanOrEqual(600)
  expect(sheet.width).toBe(sheet.height*action.frames)
  const size=sheet.height
  for(let i=0;i<action.frames;i++){
    let bottom=-1, left=size, right=0, top=size
    for(let y=0;y<size;y++) for(let x=0;x<size;x++){
      if(sheet.data[4*(y*sheet.width+i*size+x)+3]<128) continue
      bottom=y
      top=Math.min(top,y)
      left=Math.min(left,x)
      right=Math.max(right,x)
    }
    expect(Math.min(left,top,size-right-1,size-bottom-1)).toBeGreaterThan(10)
    expect(Math.round((bottom+1)*192/size)-1).toBe(172)
  }
})
