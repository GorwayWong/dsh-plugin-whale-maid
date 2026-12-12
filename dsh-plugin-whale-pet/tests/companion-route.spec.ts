import { expect,it } from 'vitest'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { Engine } from '../src/host/engine'
import { PackManager } from '../src/core/packs'
import { companionServer } from '../src/host/companion'

it('checks the companion token and sends only public state, including first-frame reports', async()=>{
  const engine=new Engine(new PackManager(tmpdir()))
  const token='test-token-not-in-state'
  const server=companionServer(engine,token)
  function request(url:string, method='GET', authorization='', body='') {
    const req=Object.assign(new PassThrough(),{url,method,headers:{authorization}})
    const res=Object.assign(new EventEmitter(),{
      status:0,data:'',
      writeHead(status:number){this.status=status;return this},
      write(data:string){this.data+=data;return true},
      end(data?:Buffer){if(data)this.data=data.toString('base64');res.emit('finish')},
    })
    server.emit('request',req,res)
    req.end(body)
    return res
  }
  try {
    const prefix='/native/'+token+'/'
    expect(request('/events').status).toBe(403)
    expect(request('/native/wrong/index.html').status).toBe(403)
    expect(request(prefix+'package.json').status).toBe(404)
    expect(request(prefix+'close-pet','POST').status).toBe(204)
    expect(engine.petClosed).toBe(true)
    engine.setPetClosed(false)
    const preferences = { scale: 2, bubbles: true, sound: false }
    const saved = request(prefix+'preferences', 'POST', '', JSON.stringify(preferences))
    if (!saved.status) await new Promise(resolve => saved.once('finish', resolve))
    expect(saved.status).toBe(204)
    expect(engine.preferences).toEqual(preferences)
    for (const panel of ['settings', 'workshop']) {
      expect(request(prefix+'navigate/'+panel, 'POST').status).toBe(204)
    }
    expect(engine.claimUI(engine.snapshot().uiRequest!)).toBe('settings')
    expect(engine.claimUI(engine.snapshot().uiRequest!)).toBe('workshop')
    const bytes=Buffer.alloc(512*1024, 42)
    const custom=engine.tryPlayback('', {bytes,pack:{
      id:'test',url:'draft',origin:'upload',frames:2,fps:10,loops:0,story:'',bubble:'',view:'front',
    }})
    const catalogStream=request('/events','GET','Bearer '+token)
    expect(catalogStream.data.length).toBeLessThan(16384)
    expect(catalogStream.data).not.toContain('data:image')
    const art=JSON.parse(catalogStream.data.slice(6)).packs.find((p:{id:string})=>p.id.startsWith('custom_plugin:'))
    expect(art.url).toMatch(/^custom-sheet\?/)
    expect(request('/'+art.url).status).toBe(403)
    for (const image of [request('/'+art.url,'GET','Bearer '+token),request(prefix+art.url)]) {
      if(!image.status) await new Promise(resolve=>image.once('finish',resolve))
      expect(image.status).toBe(200)
      expect(image.data).toBe(bytes.toString('base64'))
    }
    catalogStream.emit('close')
    const trial=engine.tryPlayback('idle')
    await custom
    const stale=request('/'+art.url,'GET','Bearer '+token)
    await new Promise(resolve=>stale.once('finish',resolve))
    expect(stale.status).toBe(404)
    const stream=request('/events','GET','Bearer '+token)
    expect(stream.status).toBe(200)
    expect(stream.data).not.toContain(token)
    expect(stream.data).not.toContain(tmpdir())
    const {trial:id}=JSON.parse(stream.data.slice(6))
    expect(request('/trial/'+id+'/failed','POST').status).toBe(403)
    expect(request(prefix+'trial/'+id+'/desktop','POST').status).toBe(204)
    expect(await trial).toContain('桌面伙伴已显示首帧')
    stream.emit('close')
    expect(engine.snapshot().companionConnected).toBe(false)
  } finally {engine.close()}
})
