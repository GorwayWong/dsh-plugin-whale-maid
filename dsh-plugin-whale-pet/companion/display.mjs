// Electron provides bounds and work areas in the same logical coordinate space.
export function fitPet(bounds, area, side) {
  const right = area.x + area.width - bounds.width
  const bottom = area.y + area.height - bounds.height
  const wanted = side === 'left' ? area.x : side === 'right' ? right : bounds.x
  return {
    x: Math.max(area.x, Math.min(Math.round(wanted), right)),
    y: Math.max(area.y, Math.min(Math.round(bounds.y), bottom)),
  }
}

export function watchDisplays(screen, win, dock) {
  const events = ['display-added', 'display-removed', 'display-metrics-changed']
  let pending
  const refit = () => {
    if (win.isDestroyed()) return
    const bounds = win.getBounds()
    const area = screen.getDisplayMatching(bounds).workArea
    const {x,y} = fitPet(bounds,area,dock())
    if (bounds.x !== x || bounds.y !== y) win.setPosition(x,y)
  }
  const schedule = () => {
    clearTimeout(pending)
    pending = setTimeout(refit, 250)
  }
  for (const event of events) screen.on(event, schedule)
  win.once('closed', () => {
    clearTimeout(pending)
    for (const event of events) screen.off(event, schedule)
  })
}
