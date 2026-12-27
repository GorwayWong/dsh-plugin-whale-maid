// Loaded only by the native companion on the Host's loopback origin.
const post = (type, data) =>
  window.webkit.messageHandlers.pet.postMessage({ type, data })
async function send(path, data) {
  const response = await fetch(path, {
    method: 'POST',
    body: data && JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  })
  if (!response.ok) throw Error('桌面伙伴请求失败')
}
window.whale = {
  onFrame(fn) {
    const stream = new EventSource('events')
    const visibility = () => post('page-hidden', document.hidden)
    document.addEventListener('visibilitychange', visibility)
    visibility()
    let reconnecting = false
    let packs = [],
      closed = false,
      ready = false
    stream.onmessage = ({ data }) => {
      if (reconnecting) {
        reconnecting = false
        post('connected')
      }
      const frame = JSON.parse(data)
      if (frame.packs)
        packs = frame.packs.map((p) => ({
          ...p,
          url: p.url.replace(
            /^plugins\/dsh-plugin-whale-pet\/assets\//,
            'assets/',
          ),
        }))
      if (closed !== !!frame.petClosed) {
        closed = !!frame.petClosed
        post('closed', closed)
      }
      fn({ ...frame, packs })
      if (!ready) {
        ready = true
        post('ready')
      }
    }
    stream.onerror = () => {
      if (stream.readyState === EventSource.CLOSED) post('quit')
      else if (!reconnecting) {
        reconnecting = true
        post('disconnected')
      }
    }
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      stream.close()
    }
  },
  foot: (fromTop) => post('foot', fromTop),
  menu: (p) => new Promise(resolve => {
    window.addEventListener('whale-menu-result', e => resolve(e.detail), {once:true})
    post('menu', p)
  }),
  closePet: () => send('close-pet'),
  navigate: id => send('navigate/' + encodeURIComponent(id)),
  dock: (side,reset) => post('dock',{side,reset}),
  drop: () => new Promise(resolve=>{
    window.addEventListener('whale-edge',e=>resolve(e.detail),{once:true})
    post('drop')
  }),
  reportTrial: (id, failed) => send('trial/' + encodeURIComponent(id) + '/' + (failed ? 'failed' : 'desktop')).catch(console.warn),
  wake: () => send('wake').catch(console.warn),
  dismiss: (id) => send('dismiss/' + encodeURIComponent(id)),
  preferences: (p) => send('preferences', p).catch(console.warn),
  move: (x, y) => post('move', [x, y]),
  pass: (enabled) => post('pass', enabled),
}
