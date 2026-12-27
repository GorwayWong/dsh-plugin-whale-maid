import React, { useEffect, useRef, useState } from 'react'
import { VersionReview } from './VersionReview'
import { AnimationUpload } from './AnimationUpload'
import { uploadBase64 } from './animation-import'
import { ActionPreview, petSizes, prefs, setPrefs } from './pet/Pet'
import { Mailbox, Signal, emptyInbox, type Navigate } from './pet/Mailbox'
import { quiet, type Inbox } from '../core/model'
import { imageProviders, type ImageDestination, type ImageProvider } from '../core/image-providers'
import { settingsStyle } from './settings-style'
import { workshopSkill } from '../core/model'
import type { ActionSpec, Pack } from '../core/model'
export type Call = (
  path: string,
  data?: unknown,
  signal?: AbortSignal,
) => Promise<any>
type Extension = {
  id: string
  name: string
  description: string
  kind: string
  existingAction?: string
  built: boolean
  tools: string[]
}
export function Settings({ call, macDesktop = false, inbox=emptyInbox, navigate, initial }: {
  call: Call; macDesktop?: boolean; inbox?:Inbox; navigate?:Navigate; initial?:string
}) {
  const [packs, setPacks] = useState<Pack[]>([]),
    [id, select] = useState('idle'),
    [p, update] = useState(prefs)
  const [rows, setRows] = useState<Extension[]>([]),
    [row, setRow] = useState<Extension>(),
    [spec, setSpec] = useState<ActionSpec>()
  const [uploaded, setUploaded] = useState<string>()
  const [sessions, setSessions] = useState<string[]>([]), [session, setSession] = useState('')
  const [dialogNames,setDialogNames] = useState(new Map<string,string>())
  const pages=['桌面伙伴外观','陪伴与提醒','鲸鱼信箱','动作工坊','生图 API'] as const
  const [page, setPage] = useState<typeof pages[number]>(initial==='workshop'?'动作工坊':initial==='inbox'?'鲸鱼信箱':'桌面伙伴外观')
  const [demo,setDemo]=useState(false)
  const [showRefs, setShowRefs] = useState(false)
  const [scanState, setScanState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [selectedId, setSelectedId] = useState('')
  const [offer, setOffer] = useState<ImageDestination>()
  const [returnToWorkshop, setReturnToWorkshop] = useState(false)
  const [configState, setConfigState] = useState<'loading' | 'ready' | 'error'>('loading')
  const configReady = configState === 'ready'
  const [configAttempt, retryConfig] = useState(0)
  const configSelect = useRef<HTMLSelectElement>(null)
  const [provider, setProvider] = useState<ImageProvider>('openai')
  const [makeDefault, setMakeDefault] = useState(true)
  const [creative,setCreative] = useState(''), [changeAppearance,setChangeAppearance] = useState(false)
  const [active, setActive] = useState({provider:'openai' as ImageProvider, model:'', baseURL:''})
  const [keyHint, setKeyHint] = useState('')
  const [profiles, setProfiles] = useState<Partial<Record<ImageProvider, {baseURL:string; model:string; keyHint:string}>>>({})
  const [models, setModels] = useState<string[]>([])
  const preset = imageProviders[provider]
  const [key, setKey] = useState(''),
    [url, setUrl] = useState(''),
    [model, setModel] = useState(''),
    [configured, setConfigured] = useState(false),
    [msg, status] = useState(''),
    [busy, setBusy] = useState(false),
    [version, bump] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    void call('catalog', undefined, ctrl.signal).then(list => {
      if (!ctrl.signal.aborted) setPacks(list.filter((entry:Pack) => !entry.id.startsWith('custom_plugin:trial:')))
    }).catch(() => { if (!ctrl.signal.aborted) status('无法读取动作图鉴，请重新加载。') })
    return () => ctrl.abort()
  }, [call, version])
  useEffect(() => {
    if (page !== '动作工坊') return
    const ctrl = new AbortController()
    setScanState('loading')
    void call('extensions' + (session ? '?session=' + encodeURIComponent(session) : ''), undefined, ctrl.signal).then(scan => {
      if (ctrl.signal.aborted) return
      setSessions(scan.sessions ?? [])
      setDialogNames(new Map((scan.dialogs ?? []).map((d:{id:string;project?:string;createdAt?:number}, i:number) => {
        const date = d.createdAt && new Date(d.createdAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
        return [d.id, ['对话 '+(i+1), d.project, date].filter(Boolean).join(' · ')]
      })))
      setRows(scan.extensions)
      setConfigured(scan.imagesEditConfigured === true)
      setScanState('ready')
    }).catch(() => { if (!ctrl.signal.aborted) setScanState('error') })
    return () => ctrl.abort()
  }, [call, version, session, page])
  useEffect(() => {
    const sync = () => update(prefs())
    window.addEventListener('whale-pet-preferences', sync)
    return () => window.removeEventListener('whale-pet-preferences', sync)
  }, [])
  useEffect(() => {
    const ctrl = new AbortController()
    if (page !== '生图 API' || configReady) return
    setConfigState('loading')
    void call('image-config', undefined, ctrl.signal).then(c => {
      if (!ctrl.signal.aborted) {
        setConfigState('ready')
        setConfigured(!!c.configured)
        setProfiles(c.profiles ?? {})
        setKeyHint(c.keyHint)
        setActive({ provider:c.provider, model:c.model, baseURL:c.baseURL })
        setProvider(c.provider); setUrl(c.baseURL); setModel(c.model)
      }
    }).catch(() => { if (!ctrl.signal.aborted) setConfigState('error') })
    return () => ctrl.abort()
  }, [call, configAttempt, page, configReady])
  function openConfig() {
    setReturnToWorkshop(true)
    setPage('生图 API')
  }
  useEffect(() => {
    if (page === '生图 API' && returnToWorkshop) configSelect.current?.focus()
  }, [page, returnToWorkshop, configReady])
  const invocation = (skill: string) => '请用 ' + workshopSkill + ' 为 ' + skill + ' 制作桌面伙伴动画。'
  async function copyInvocation(skill: string) {
    try {
      await navigator.clipboard.writeText(invocation(skill))
      status('已复制，可粘贴到 DSH 对话中')
    } catch { status(invocation(skill)) }
  }
  async function preview(id?:string) {
    status('正在等待鲸鱼显示第一帧…')
    const result = await call('action', {op:'preview',id})
    return result.message ?? '未收到试播确认'
  }
  // A second event can arrive before React has disabled the controls.
  const running = useRef(false)
  async function runExclusive(fn: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      await fn()
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function run(fn: () => Promise<void | string>) {
    return runExclusive(async () => {
      status('处理中…')
      try {
        const message = await fn()
        status(typeof message === 'string' ? message : '已完成')
      } catch (error) {
        status(error instanceof Error ? error.message : '操作失败，请检查生图配置或动效包。')
      }
    })
  }
  const pack = packs.find((v) => v.id === id) ?? packs.find(v => v.id === 'idle')
  const selected = rows.find(r => r.id === selectedId) ?? rows[0]
  const changePrefs = (patch: Partial<typeof p>) => {
    const value = { ...prefs(), ...patch }
    setPrefs(value)
    update(value)
  }
  function clearDraft() { setOffer(undefined); setRow(undefined); setSpec(undefined); setUploaded(undefined) }
  return (
    <section className="whale-settings">
      <style>{settingsStyle}</style>
      <h2>鲸鱼娘桌面伙伴</h2>
      <nav aria-label="桌面伙伴设置">
        {pages.map(name =>
          <button key={name} aria-pressed={name === page} onClick={() => {
            setOffer(undefined); setPage(name); setReturnToWorkshop(false); if (!busy) status('')
          }}>{name}{name==='鲸鱼信箱' && inbox.pending.length>0?' · '+inbox.pending.length:''}</button>)}
      </nav>
      {page==='鲸鱼信箱' && navigate && <Mailbox inbox={inbox} navigate={navigate}/>}
      {page==='陪伴与提醒' && <div className="wp-stack">
        <h3>什么时候叫我</h3>
        {([['focus','专注模式','只提示审批、回复和最终失败或受阻。'],['all','日常陪伴','显示进度、结果和待处理事项。'],['off','只看角色','不显示气泡和信封，仍可从鲸鱼信箱查看。']] as const).map(([mode,label,help])=>
          <label key={mode} className="wp-row"><span>{label}<br/><small>{help}</small></span>
            <input type="radio" name="whale-mode" checked={(!p.bubbles?'off':p.focus?'focus':'all')===mode}
              onChange={()=>changePrefs({bubbles:mode!=='off',focus:mode==='focus'})}/></label>)}
        <button onClick={()=>changePrefs({quietUntil:quiet(p)?0:Date.now()+1800000})}>{quiet(p)?'结束休息':'安静 30 分钟'}</button>
        <small>休息期间暂停气泡、角标与音效，结束时恢复原设置。</small>
        <button onClick={()=>changePrefs({dock:p.dock?'':'right'})}>{p.dock?'恢复显示':'收在屏幕右侧'}</button>
      </div>}
      {page === '桌面伙伴外观' && <>
        <div className="wp-stage">
          <div className="wp-water">
            {pack && <ActionPreview key={pack.id} pack={pack} idle={packs.find(v => v.id === 'idle')} scale={p.scale} />}
          </div>
          <div className="wp-preview">
            <h3>动作预览</h3>
            <select disabled={!packs.length} aria-label="预览动作" value={pack?.id ?? id} onChange={e => select(e.target.value)}>
              {packs.map(v => <option key={v.id} value={v.id}>{v.bubble}</option>)}
            </select>
            <button disabled={busy || !pack} className="wp-primary"
              onClick={() => run(() => preview(pack?.id))}>在桌面伙伴播放</button>
          </div>
        </div>
        <div className="wp-group">
          <label className="wp-row">桌面伙伴大小
            <select value={p.scale} onChange={e => {
              const size = petSizes.find(({scale}) => String(scale) === e.target.value)
              if (size) changePrefs({ scale: size.scale })
            }}>
              {petSizes.map(({scale, label}) => <option key={scale} value={scale}>{label}</option>)}
            </select>
          </label>
          {(['bubbles', 'sound'] as const).map(k =>
            <label key={k} className="wp-row">{k === 'bubbles' ? '工作提醒气泡' : '互动音效'}
              <input type="checkbox" checked={p[k]} onChange={e => changePrefs({[k]: e.target.checked})} />
            </label>)}
        </div>
        <div className="wp-group">
          <p>点人物摸头，拖到屏幕边缘收起。点信封查看等你处理的会话。内置动作无需生图账户。</p>
          <button onClick={()=>{setDemo(!demo);if(!demo)select('wait_approval')}}>{demo?'收起演示':'体验一次提醒'}</button>
          {demo && <div className="wp-row" role="status"><Signal approval/>模拟审批 · 不会操作真实会话
            <button onClick={()=>setDemo(false)}>模拟处理</button></div>}
          <button disabled={busy} onClick={()=>run(async()=>{
            changePrefs({dock:''})
            await call('action',{op:'reset-position'})
            const result=await call('action',{op:macDesktop?'reopen-mac-pet':'companion'})
            return result?.status==='fullscreen'?'已移回主屏，退出全屏后显示。':'已显示并移回主屏'
          })}>显示并移回主屏</button>
          <button disabled={busy} onClick={() => run(async () => {
            if (macDesktop) {
              const result = await call('action', { op: 'reopen-mac-pet' })
              if (result.status === 'fullscreen') return '桌面伙伴已就绪，退出全屏后显示。'
              return result.status === 'already-open' ? '桌面伙伴已经开着了' : '桌面伙伴已重新打开'
            }
            const result = await call('action', { op: 'companion' })
            if (result.status === 'fullscreen') return '桌面伙伴已就绪，退出全屏后显示。'
            return '已打开桌面伙伴'
          })}>打开桌面伙伴</button>
        </div>
      </>}
      {page === '动作工坊' && <>
        <div className="wp-stack">
          <h3>选择 Skill 动画</h3>
          {sessions.length > 1 && <label className="wp-field">在哪个对话里使用 Skill？<select value={session} disabled={busy} onChange={e => {
            setSession(e.target.value); clearDraft(); setRows([]); setSelectedId('')
          }}><option value="">请选择对话</option>{sessions.map((v,i) => <option key={v} value={v}>{dialogNames.get(v) ?? '对话 '+(i+1)}</option>)}</select></label>}
          {scanState === 'loading' ? <p>正在读取可用 Skill…</p> : scanState === 'error' ? <div role="status">暂时无法读取 Skill 列表。<button onClick={() => bump(v => v+1)}>重新读取 Skill</button></div> :
            !selected ? <p>{sessions.length > 1 && !session ? '不同对话可用的 Skill 可能不同。选择对话后，就能看到其中的 Skill。同名 Skill 共用一套动画。' : '这里还没有可设置动画的 Skill。安装 Skill 后，重新打开动作工坊即可查看。'}</p> :
            <>
              <label className="wp-field">选择 Skill<select value={selected.id} disabled={busy} onChange={e => { setSelectedId(e.target.value); clearDraft() }}>
                {rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></label>
              <p>{selected.description}</p>
              <small>将指令粘贴到 DSH 对话，优先用对话中的生图能力制作。</small>
              <div className="wp-actions">
                <button className="wp-primary" onClick={() => copyInvocation(selected.name)}>复制对话指令</button>
                <button disabled={busy} onClick={() => run(async () => {
                  setOffer(undefined)
                  const draft = await call('action', { op: 'propose', session, id: selected.id })
                  setRow(selected); setCreative(''); setChangeAppearance(false); setSpec(draft); return ''
                })}>手动制作</button>

                {selected.existingAction && <button disabled={busy} onClick={() => run(async () => {
                  return preview(selected.existingAction)
                })}>播放已有动作</button>}
              </div>
            </>}
        </div>
        {scanState === 'ready' && selected && <>
          <AnimationUpload key={selected.id} busy={busy} submit={({blob,signal,fps,durationsMs})=>run(async ()=>{
            let png_base64: string
            try {
              png_base64 = await uploadBase64(blob, signal)
            } catch (error) {
              if (signal.aborted) return ''
              throw error
            }
            if (signal.aborted) return ''
            const result = await call('action', {op:'upload-animation',session,id:selected.id,fps,durationsMs,png_base64})
            setUploaded(result.token)
            bump(n=>n+1)
            return '已上传，请在「待保存的新动画」中确认。'
          })}/>
          <VersionReview key={[session, selected.id, version].join('/')} preferred={uploaded}
            busy={busy} runExclusive={runExclusive}
            call={call} session={session} id={selected.id} changed={message => {setUploaded(undefined); status(message ?? ''); bump(n => n + 1)}} />
        </>}
        {scanState === 'ready' && spec && row && selected?.id === row.id && (
          <fieldset><legend>{row.name} 的动作</legend>
            <div className="wp-stack">
              <label className="wp-field">分镜<textarea value={spec.story} disabled={busy} onChange={e => { setOffer(undefined); setSpec({ ...spec, story:e.target.value }) }} /></label>
              <label className="wp-field">补充创作要求<textarea value={creative} disabled={busy} onChange={e => {setOffer(undefined);setCreative(e.target.value)}} /></label>
              <label><input type="checkbox" checked={changeAppearance} disabled={busy} onChange={e => {setOffer(undefined);setChangeAppearance(e.target.checked)}}/>按创作要求更改外观或画风</label>
              {offer ? <>
                <p>将角色朝向图、像素母版和上述分镜发送至 {offer.service}（{offer.host}），使用 {offer.model}，服务商可能计费。</p>
                <div className="wp-actions">
                  <button disabled={busy} onClick={() => setOffer(undefined)}>保留分镜</button>
                  <button disabled={busy || !spec.story.trim()} onClick={() => run(async () => {
                    setOffer(undefined)
                    const response = await call('action', { op:'build-api', session, spec, skill_name:row.name, user_prompt:creative || undefined, appearance_override:changeAppearance, destination:offer })
                    bump(n => n + 1); return response.result === row.id ? '新动作已生成' : response.result
                  })}>仅本次使用 API</button>
                </div>
              </> : configured ? <button disabled={busy || !spec.story.trim()} onClick={() => run(async () => {
                const c = await call('image-config')
                if (!c.configured || !c.destination) return '请检查生图配置后重试'
                setOffer(c.destination); return ''
              })}>使用备用生图 API…</button> : <button onClick={openConfig}>配置生图 API</button>}
            </div>
          </fieldset>)}
        <details><summary>在 DSH 对话中制作</summary>
          <p>把目标 Skill 的调用语句粘贴到对话。找不到工坊时，请启用桌面伙伴插件并打开新会话。</p>
          <button onClick={() => copyInvocation(selected?.name ?? 'code-review')}>复制示例</button>
        </details>
        <details open={showRefs} onToggle={e => setShowRefs(e.currentTarget.open)}><summary>角色参考图</summary>
          {showRefs && <div className="wp-refs">{['ref_front','ref_side','ref_back','whale_pixel_master'].map((n,i) =>
            <figure key={n}><img src={'api/whale-pet/anchor?id='+n} alt="" style={{imageRendering:i === 3 ? 'pixelated' : 'auto'}} />
              <figcaption>{['正面','侧面','背面','像素母版'][i]}</figcaption></figure>)}</div>}
        </details>
      </>}
      {page === '生图 API' && <div className="wp-stack">
        <h3>{configReady && configured ? '当前服务 · ' + imageProviders[active.provider].name : '连接生图服务'}</h3>
        <p>生成新动作时由所选服务商计费。导入 PNG 可直接使用。</p>
        {configState === 'loading' ? <p>正在读取服务配置…</p> : configState === 'error' ? <button onClick={() => retryConfig(n => n+1)}>重新读取配置</button> : <>
          <label className="wp-field">服务商<select ref={configSelect} disabled={busy} value={provider} onChange={e => {
            const next = e.target.value as ImageProvider
            setProvider(next); setKey(''); setModels([])
            setModel(profiles[next]?.model || (next === active.provider ? active.model : imageProviders[next].model))
            setUrl(profiles[next]?.baseURL ?? (next === active.provider ? active.baseURL : ''))
          }}>{Object.entries(imageProviders).map(([v,item]) => <option key={v} value={v}>{item.name}</option>)}</select></label>
          <label className="wp-field">API Key<input type="password" disabled={busy} value={key} onChange={e => { setKey(e.target.value); setModels([]) }} autoComplete="off"
            placeholder={(profiles[provider]?.baseURL === url && profiles[provider]?.keyHint) || (configured && active.provider === provider && active.baseURL === url ? keyHint || '已配置，留空可沿用' : '粘贴服务商密钥')} /></label>
          <div className="wp-actions"><a href={preset.keys} target="_blank" rel="noreferrer">获取 API Key</a>
            <a href={preset.docs} target="_blank" rel="noreferrer">官方调用文档</a></div>
          <button disabled={busy} onClick={() => run(async () => {
            setModels([])
            const hostConfig = await call('image-config')
            if (hostConfig.canListModels !== true && typeof hostConfig.keyHint !== 'string')
              return '当前 DSH 宿主仍在使用旧版插件。请完全退出并重新打开 DSH，再填写密钥获取模型。'
            const answer = await call('action', { op:'list-models', provider, key, baseURL:url })
            setModels(answer.models)
            return answer.models.length ? '请选择支持参考图生图的模型。' : '服务未列出模型，可手动填写模型 ID。'
          })}>获取可用模型</button>
          {models.length > 0 && <label className="wp-field">可用模型<select disabled={busy} value={models.includes(model) ? model : ''} onChange={e => setModel(e.target.value)}>
            <option value="" disabled>选择模型</option>
            {models.map(id => <option key={id} value={id}>{id}</option>)}
          </select></label>}
          <details key={provider}><summary>高级选项</summary><div className="wp-stack">
            <label className="wp-field">图像模型<input disabled={busy} value={model} placeholder={preset.model} onChange={e => setModel(e.target.value)} /></label>
            {provider === 'openai' && <label className="wp-field">兼容 API 地址<input disabled={busy} value={url} placeholder="默认使用 OpenAI 官方地址" onChange={e => { setUrl(e.target.value); setModels([]) }} /></label>}
            <small>长期使用可在启动 DSH 前设置 {preset.env} 和 WHALE_PET_IMAGE_PROVIDER={provider}。</small>
          </div></details>
          {provider !== active.provider && <label><input type="checkbox" checked={makeDefault} onChange={e => setMakeDefault(e.target.checked)}/>设为默认生图厂商</label>}
          <small>保存后，DSH 本地凭据库会分别记住每个服务商的密钥。</small>
          <button className="wp-primary" disabled={busy} onClick={() => run(async () => {
            if (!(await call('image-config')).profiles)
              return '当前宿主尚未支持长期保存。请重启 DSH 后重新保存。'
            const saved = await call('action', { op:'config', provider, key, model, baseURL:url, ...(!makeDefault && provider !== active.provider && {activate:false}) })
            setProfiles(saved.profiles); setUrl(saved.baseURL)
            setKey('')
            if (makeDefault || provider === active.provider) {
              setActive({provider, model, baseURL:saved.baseURL}); setKeyHint(saved.keyHint); setConfigured(true)
            }
            if (returnToWorkshop) { setPage('动作工坊'); setReturnToWorkshop(false) }
            return '生图配置已保存'
          })}>保存生图配置</button>
          {profiles[provider] && <button disabled={busy} onClick={() => {
            if (!window.confirm('移除' + preset.name + '已保存的密钥、地址和模型？')) return
            void run(async () => {
              await call('action', {op:'forget-image-config', provider})
              setKey(''); setModels([]); setProfiles({}); setKeyHint('')
              setConfigState('loading'); retryConfig(n => n + 1)
              return '已移除该服务商的本地配置。启动环境中的密钥仍可使用。'
            })
          }}>移除已保存配置</button>}
        </>}
      </div>}
      <output aria-live="polite">{msg}</output>
    </section>
  )
}
