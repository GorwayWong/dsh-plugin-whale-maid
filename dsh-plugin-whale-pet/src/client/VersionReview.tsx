import React, {useCallback, useEffect, useId, useRef, useState} from 'react'
import type { Pack } from '../core/model'
import type { Call } from './Settings'
import { Player } from './pet/Pet'

interface Version {token:string; pack:Pack; userPrompt?:string; generationPrompt?:string; base?:string}
interface Versions {revision:string; current?:Version; repository?:Version; usingDefault?:boolean; user?:Version; previous?:Version; candidates:Version[]}
function Preview({version,onReady}: {version:Version; onReady:(url:string)=>void}) {
  const [failed, setFailed] = useState(false)
  const loaded = useCallback(() => onReady(version.pack.url), [onReady,version.pack.url])
  const failedPreview = useCallback(() => setFailed(true), [])
  return <div><div><Player pack={{...version.pack, loops:0}} scale={3} onFrameReady={loaded} onFailure={failedPreview}/></div>
    {failed && <p role="status">动画预览未能加载，请刷新动画重试。</p>}
    {version.pack.origin === 'upload' ? <small>我的上传 · {version.pack.frames} 帧 · 每轮 {((version.pack.durationsMs ?? []).reduce((a,b)=>a+b,0)/1000).toFixed(2)} 秒</small>
      : version.token !== 'default' && <details><summary>查看提示词</summary>
      <p>用户创作要求</p><pre style={{whiteSpace:'pre-wrap'}}>{version.userPrompt ?? '未记录'}</pre>
      <p>实际生图提示词</p><pre style={{whiteSpace:'pre-wrap'}}>{version.generationPrompt ?? '未记录'}</pre>
    </details>}</div>
}
function AnimationChoices({versions, decide, busy, preferred}: {versions:Versions; decide:(op:string,token:string)=>void; busy:boolean; preferred?:string}) {
  const discardDialog = useRef<HTMLDialogElement>(null)
  const dialogId = useId()
  const [index, setIndex] = useState(()=>Math.max(0,versions.candidates?.findIndex(v=>v.token===preferred) ?? 0))
  const [loaded, setLoaded] = useState<string[]>([])
  const candidates = versions.candidates ?? []
  const draft = candidates[index] ?? candidates[0]
  const pending = useRef<HTMLElement>(null)
  useEffect(()=>{
    if (preferred) pending.current?.scrollIntoView?.({block:'nearest'})
  },[preferred])
  const user = versions.user ?? (!versions.usingDefault ? versions.current : undefined)
  const ready = useCallback((url:string) => setLoaded(urls => urls.includes(url) ? urls : [...urls,url]), [])
  const currentReady = !versions.current || loaded.includes(versions.current.pack.url)
  function choice(label:string, version:Version|undefined, empty:string, op:string, action:string, active=false) {
    return <section aria-label={label}>
      <h4>{label}{active && ' · 使用中'}</h4>
      {version ? <>
        <Preview key={version.pack.url} version={version} onReady={ready}/>
        {!active && <button disabled={busy || !loaded.includes(version.pack.url) || (op === 'restore' && !currentReady)}
          onClick={() => decide(op,version.token)}>{action}</button>}
      </> : <p>{empty}</p>}
    </section>
  }
  return <>
    {choice('官方默认动画',versions.repository,'这个 Skill 暂时没有官方动画。你可以自己做一个。','use-default','使用官方动画',!!versions.usingDefault)}
    {choice('我的动画',user,'你还没有为这个 Skill 保存动画。可以上传本地文件、复制对话指令或手动制作。','use-user','使用我的动画',!!user && !versions.usingDefault)}
    {choice('我的上一版',versions.previous,'还没有上一版。下次替换「我的动画」时，原来的动画会保存在这里。','restore','恢复这一版')}
    {draft && <section ref={pending} aria-label="待保存的新动画"><h4>待保存的新动画</h4>
      {candidates.length > 1 && <label>选择要预览的动画<select disabled={busy} value={index} onChange={e => setIndex(Number(e.target.value))}>
        {candidates.map((v,i) => <option key={v.token} value={i}>新动画 {i+1}</option>)}</select></label>}
      {draft.base !== undefined && draft.base !== versions.revision && <p>生成期间使用中的动画已改变，请重新比较后再保存。</p>}
      <Preview key={draft.pack.url} version={draft} onReady={ready}/>
      {user && <small>{versions.previous ? '保存后，现在的「我的动画」会成为上一版，替换更早的记录。' : '保存后，现在的「我的动画」会保留为上一版。'}</small>}
      <div className="wp-actions"><button className="wp-primary" disabled={busy || !currentReady || !loaded.includes(draft.pack.url)}
        onClick={() => decide('apply', draft.token)}>保存并使用</button>
        <button disabled={busy || !loaded.includes(draft.pack.url)}
          onClick={() => decide('trial-draft', draft.token)}>在鲸鱼上试播</button>
        <button disabled={busy} aria-haspopup="dialog" onClick={() => discardDialog.current?.showModal()}>{draft.pack.origin==='upload'?'放弃这次上传':'放弃这次生成'}</button></div>
      <dialog key={draft.token} ref={discardDialog} className="wp-confirm"
        aria-labelledby={dialogId+'-title'} aria-describedby={dialogId+'-detail'}>
        <h3 id={dialogId+'-title'}>放弃{candidates.length > 1 ? '新动画 '+(index+1) : draft.pack.origin==='upload'?'这次上传的动画':'这次生成的动画'}？</h3>
        <p id={dialogId+'-detail'}>这份待保存的作品会被删除，之后无法恢复。已保存的动画会保留。</p>
        <div className="wp-actions">
          <button type="button" className="wp-primary" onClick={() => discardDialog.current?.close()}>保留作品</button>
          <button type="button" disabled={busy} onClick={() => {
            discardDialog.current?.close()
            decide('discard',draft.token)
          }}>确认放弃</button>
        </div>
      </dialog>
    </section>}
  </>
}
export function VersionReview({call, session, id, changed, preferred, busy, runExclusive}: {
  call:Call; session:string; id:string; changed:(message?:string)=>void; preferred?:string
  busy:boolean; runExclusive:(fn:()=>Promise<void>)=>Promise<void>
}) {
  const [versions,setVersions] = useState<Versions>()
  const [attempt,refresh] = useState(0), [message,status] = useState('')
  useEffect(() => {
    const ctrl = new AbortController()
    void call('action',{op:'versions', session,id},ctrl.signal).then(value => {
      if (!ctrl.signal.aborted) setVersions(value)
    }).catch(() => { if (!ctrl.signal.aborted) status('版本读取失败，请刷新。') })
    return () => ctrl.abort()
  },[call,session,id,attempt])
  async function decide(op:string, selected:string) {
    if (!versions) return
    try {
      if (op === 'trial-draft') {
        status('正在等待鲸鱼显示第一帧…')
        const url = versions.candidates.find(v => v.token === selected)?.pack.url
        const result = await call('action',{op,session,id,token:selected,url})
        status(result.message ?? '未收到试播确认')
        return
      }
      const result = await call('action',{op,session,id,token:selected,revision:versions.revision})
      const uploaded = versions.candidates?.find(v=>v.token===selected)?.pack.origin === 'upload'
      if (result.done) changed(op === 'discard' ? (uploaded ? '已放弃这次上传的动画。' : '已放弃这次生成的动画。') : undefined)
      else { setVersions(undefined); refresh(n => n+1); status('当前动画已变化，请重新查看预览。') }
    } catch { status('操作失败，请刷新版本后重试。') }
  }
  return <div className="wp-stack">
    {message && <small role="status">{message}</small>}
    {versions ? <AnimationChoices key={versions.revision} preferred={preferred} versions={versions}
      decide={(op, token) => runExclusive(() => decide(op, token))} busy={busy}/>
      : !message && <p role="status">正在读取动画…</p>}
    <button disabled={busy} onClick={() => {status('');setVersions(undefined);refresh(n => n+1)}}>刷新动画</button>
  </div>
}
