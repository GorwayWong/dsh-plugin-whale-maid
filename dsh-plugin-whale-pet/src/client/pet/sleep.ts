// Coordinates belong to the original 608px sleep strip. Other versions keep
// their own authored frames, including independently installed sprite packs.
export function isSleepArtwork(id: string, url: string) {
  return (
    id === 'sleep' &&
    url.slice(url.lastIndexOf('/') + 1) === 'sleep-original-5cc170be861a.png'
  )
}

// The middle two frames already have grounded fins. Repair only the two
// raised silhouettes with the relaxed fin from the second exposure.
const raisedFins: Record<
  number,
  { outline: string; foreground: string; tipOffset: number }
> = {
  0: {
    outline:
      'M430 439 Q424 402 446 398 Q466 395 485 431 L530 420 V556 H397 V504 L377 498 Q426 494 435 463 Z',
    foreground:
      'M420 415 L432 434 L433 450 L437 453 Q440 463 427 478 Q410 491 379 502 Q401 504 403 520 V556',
    tipOffset: 3,
  },
  3: {
    outline:
      'M420 433 Q415 386 437 378 Q459 373 479 413 L524 408 V556 H397 V504 L377 498 Q422 483 434 453 Z',
    foreground:
      'M413 395 L424 421 L425 445 L436 454 Q436 467 420 480 Q400 496 379 501 Q400 503 403 518 V556',
    tipOffset: -6,
  },
}

export function prepareSleep(img: HTMLImageElement) {
  const side = img.naturalHeight
  const poses = Array.from({ length: 4 }, (_, pose) => {
    const repair = raisedFins[pose]
    if (!repair) return undefined
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = side
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, pose * side, 0, side, side, 0, 0, side, side)

    const left = 375,
      top = 378,
      width = 160,
      height = 178
    const mask = document.createElement('canvas')
    mask.width = width
    mask.height = height
    const m = mask.getContext('2d')!
    m.translate(-left, -top)
    m.clip(new Path2D(repair.foreground + ' H535 V378 H375 Z'))
    m.filter = 'blur(4px)'
    m.lineWidth = 10
    const fin = new Path2D(repair.outline)
    m.fill(fin)
    m.stroke(fin)

    const patch = document.createElement('canvas')
    patch.width = width
    patch.height = height
    const ink = patch.getContext('2d')!
    for (let row = 0; row < height; row++) {
      const y = top + row
      const bend = Math.max(0, Math.min(1, (y - 488) / 60))
      const dx = Math.round(repair.tipOffset * bend * bend)
      ink.drawImage(img, side + left - dx, y, width, 1, 0, row, width, 1)
    }
    ink.globalCompositeOperation = 'destination-in'
    ink.drawImage(mask, 0, 0)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.drawImage(mask, left, top)
    ctx.globalCompositeOperation = 'lighter'
    ctx.drawImage(patch, left, top)
    return canvas
  })
  return (ctx: CanvasRenderingContext2D, frame: number) => {
    const pose = frame % poses.length
    const repaired = poses[pose]
    if (repaired) ctx.drawImage(repaired, 0, 0)
    else ctx.drawImage(img, pose * side, 0, side, side, 0, 0, side, side)
  }
}
