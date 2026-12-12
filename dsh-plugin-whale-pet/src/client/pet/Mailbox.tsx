import React, {useEffect, useRef, useState} from 'react'
import type { Inbox, Mail } from '../../core/model'

export type Navigate = (target:string)=>Promise<void>
export const emptyInbox:Inbox={pending:[],recent:[]}
const names:Partial<Record<Mail['kind'],string>>={
  approval:'需要审批',question:'等待回复',completed:'已完成',blocked:'工作受阻',failed:'执行失败',
}
export function Signal({approval=false, size=32}:{approval?:boolean;size?:number}) {
  return <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden style={{pointerEvents:'none'}}>
    <g stroke="#243d72" strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="round">
      {approval ? <>
        <rect x="7" y="6" width="22" height="27" rx="3" fill="#ffdfa0"/>
        <path fill="#f9fdff" d="M10 10h16v20H10z"/>
        <rect x="13" y="3" width="10" height="7" rx="2" fill="#81cfff"/>
        <path d="M14 19l3 3 6-7" fill="none"/>
        <circle cx="26" cy="27" r="6" fill="#ff9976"/>
      </> : <>
        <path fill="#b5dcff" d="M2 15L18 4l16 11v16H2z"/>
        <path fill="#fff" d="M8 3h20v23H8z"/>
        <path fill="none" d="M15 9c0-4 7-4 7 0 0 3-4 2-4 5m0 3v.4"/>
        <path fill="#80c4fa" d="M2 15l16 10 16-10v16H2z"/>
        <path fill="#d5efff" d="M2 31l16-10 16 10z"/>
      </>}
    </g>
  </svg>
}
export function Tail() {
  return <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden style={{pointerEvents:'none'}}>
    <path d="M19 34C20 16 2 28 2 6Q15 4 20 16Q26 4 38 6C37 25 23 17 25 34Z" fill="#78bbef" stroke="#253e74" strokeWidth="2.5"/>
    <path d="M7 10l5 2m18-1l-5 4" stroke="white" strokeWidth="3" strokeLinecap="round"/>
    <path d="M5 32q6-5 13 0t16 0" fill="none" stroke="#3b70be" strokeWidth="3"/>
  </svg>
}

export function Mailbox({inbox, navigate, close, position}:{
  inbox:Inbox; navigate:Navigate; close?:()=>void; position?:React.CSSProperties
}) {
  const ref=useRef<HTMLDivElement>(null)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [showRecent,setShowRecent]=useState(!inbox.pending.length)
  useEffect(()=>{
    if(!close)return
    const outside=(e:Event)=>{if(!e.composedPath().includes(ref.current!)) close()}
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
    document.addEventListener('pointerdown',outside,true)
    window.addEventListener('keydown',escape)
    ref.current?.querySelector('button')?.focus({preventScroll:true})
    return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape)}
  },[close])
  const row=(m:Mail)=><button type="button" key={m.id} disabled={busy||inbox.offline}
    onClick={async()=>{
      setBusy(true)
      try { await navigate(m.id); close?.() }
      catch(e){setError(e instanceof Error?e.message:'无法打开会话，请到 DSH 查看')}
      finally{setBusy(false)}
    }}>
    <span>{m.alias} · {names[m.kind]}</span>
    <small>{new Date(m.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}　›</small>
  </button>
  return <div className="whale-inbox" role={close?'dialog':'region'} aria-label="鲸鱼信箱" ref={ref} style={position}>
    <style>{`
    .whale-inbox{font:13px/1.55 system-ui;color:#243c65;background:#f7fbff;border:1px solid #a9c9eb;border-radius:14px;box-sizing:border-box;pointer-events:auto;overflow:auto;padding:10px;box-shadow:0 6px 22px #16396920}
    .whale-inbox header{display:flex;align-items:center;justify-content:space-between;padding:0 4px 6px}
    .whale-inbox button{font:inherit;color:inherit;background:white;cursor:pointer;border:1px solid #d7e5f5;border-radius:8px;display:flex;align-items:center;justify-content:space-between;width:100%;padding:7px;margin:3px 0}
    .whale-inbox button:hover,.whale-inbox button:focus-visible{background:#deeeff}
    .whale-inbox small{color:#526a8a}.whale-inbox header button{width:auto;padding:0 7px}
    .whale-settings .whale-inbox button{color:#243c65;background:white}
    .whale-settings .whale-inbox summary,.whale-settings .whale-inbox small{color:#526a8a}
    .whale-inbox summary{padding:7px 3px;cursor:pointer}.whale-inbox button>*{pointer-events:none}
    `}</style>
    <header><strong>鲸鱼信箱 · {inbox.pending.length} 件等你</strong>
      {close&&<button type="button" aria-label="收起信箱" onClick={close}>×</button>}</header>
    {inbox.offline?<div role="status">正在重新连接，暂时无法跳转</div>:error&&<div role="alert">{error}</div>}
    {inbox.pending.map(row)}
    {!inbox.pending.length && !inbox.offline && <div>目前没有需要你处理的事</div>}
    {!!inbox.recent.length&&<><button type="button" aria-expanded={showRecent} onClick={()=>setShowRecent(!showRecent)}>
      最近结束 · {inbox.recent.length}<span>{showRecent?'收起':'展开'}</span></button>{showRecent&&inbox.recent.map(row)}</>}
  </div>
}
