// @vitest-environment jsdom
import React,{ act } from 'react'
import {createRoot} from 'react-dom/client'
import {expect,it,vi} from 'vitest'
import {Mailbox} from '../src/client/pet/Mailbox'
import {navigateMail} from '../src/client/dsh-client-adapter'
import type {Inbox} from '../src/core/model'

it('从第二条跳到对应会话，过期和离线不触发跳转',async()=>{
  Object.assign(globalThis,{ IS_REACT_ACT_ENVIRONMENT:true })
  const host=document.createElement('div')
  const root=createRoot(host)
  const inbox:Inbox={pending:[
    {alias:'会话 1',kind:'approval',at:1,id:'first'},
    {alias:'会话 2',kind:'question',at:2,id:'second'},
  ],recent:[]}
  const workspace={openSession:vi.fn()}
  const close=vi.fn()
  vi.stubGlobal('fetch',vi.fn(async(_url,init)=>Response.json(
    JSON.parse(init.body).id==='second'?{session:'session-b'}:{expired:true}
  )))
  const focus=vi.spyOn(window,'focus').mockImplementation(()=>{})
  try{
    const render=async()=>act(()=>root.render(<Mailbox inbox={inbox} close={close}
      navigate={id=>navigateMail(workspace,{id},vi.fn())}/>))
    await render()
    const buttons=host.querySelectorAll('button')
    await act(async()=>buttons[2].click())
    expect(workspace.openSession).toHaveBeenCalledWith('session-b')
    expect(close).toHaveBeenCalledOnce()
    await act(async()=>buttons[1].click())
    expect(host.textContent).toContain('已处理')
    inbox.offline=true
    await render()
    expect(buttons[1].disabled).toBe(true)
    expect(workspace.openSession).toHaveBeenCalledOnce()
  }finally{
    focus.mockRestore()
    vi.unstubAllGlobals()
    await act(()=>root.unmount())
  }
})
