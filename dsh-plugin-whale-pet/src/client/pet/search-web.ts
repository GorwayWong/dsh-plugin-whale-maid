// The outlines and wrist pivot are in the 615px source frame's coordinates.
// A regenerated strip has its own storyboard and must use the normal player.
export function isWebSearchArtwork(id: string, url: string) {
  return (
    id === 'search_web' &&
    url.slice(url.lastIndexOf('/') + 1) ===
      'search_web-original-04f4b85da27a.png'
  )
}

export function prepareWebSearch(img: HTMLImageElement) {
  const side = img.naturalHeight
  const bubble = new Path2D(
    'M477 62 H555 V68 H561 V96 H555 V102 H493 L481 111 V102 H477 V96 H471 V68 H477 Z',
  )
  return (ctx: CanvasRenderingContext2D, frame: number) => {
    const pose = frame % 4
    // The hand, handle and lens always come from the same exposure.
    ctx.drawImage(img, pose * side, 0, side, side, 0, 0, side, side)
    ctx.save()
    ctx.fillStyle = '#EEF3FA'
    ctx.strokeStyle = '#2E3E75'
    ctx.lineWidth = 4
    ctx.fill(bubble)
    ctx.stroke(bubble)
    ctx.fillStyle = '#3F6ED1'
    for (let dot = 0; dot < Math.min(pose + 1, 3); dot++)
      ctx.fillRect(489 + dot * 21, 78, 9, 8)
    ctx.restore()
  }
}
