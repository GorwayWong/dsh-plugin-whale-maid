const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('whale', {
  onFrame(fn) {
    const cb = (_, v) => fn(v)
    ipcRenderer.on('whale:frame', cb)
    ipcRenderer.send('whale:ready')
    return () => ipcRenderer.removeListener('whale:frame', cb)
  },
  preferences: (p) => ipcRenderer.send('whale:preferences', p),
  menu: (p) => ipcRenderer.invoke('whale:menu', p),
  closePet: () => ipcRenderer.invoke('whale:close-pet'),
  wake: () => ipcRenderer.send('whale:wake'),
  dismiss: (id) => ipcRenderer.invoke('whale:dismiss', id),
  move: (x, y) => ipcRenderer.send('whale:move', x, y),
  pass: (v) => ipcRenderer.send('whale:pass', v),
})
