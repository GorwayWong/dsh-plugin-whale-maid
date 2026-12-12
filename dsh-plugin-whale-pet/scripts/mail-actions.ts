import { PNG } from 'pngjs'

// Original strips have 543 × 724 cells. Keep the artwork at native resolution,
// align the shoe midpoint with idle and pin the baseline near 58/64.
export function mailStrip(id:string, source:Buffer) {
  const raw=PNG.sync.read(source)
  if(raw.width!==2172 || raw.height!==724) throw Error('请重新标定提醒动作 '+id)
  const approval=id==='wait_approval'
  const side=approval?648:684
  const shoes=approval?[272,815,1359,1902]:[271,816,1358,1899]
  const bottom=approval?628:652
  const out=new PNG({width:4*side,height:side})
  const top=bottom+1-Math.round(side*0.9)
  for(let i=0;i<4;i++){
    const offset=Math.round(side*0.486)-(shoes[i]-543*i)
    PNG.bitblt(raw,out,i*543,top,543,Math.min(side,raw.height-top),i*side+offset,0)
  }
  return PNG.sync.write(out)
}
