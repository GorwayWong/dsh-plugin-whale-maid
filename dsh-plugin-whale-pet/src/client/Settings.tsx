import React, { useEffect, useRef, useState } from 'react'
import { ActionPreview, prefs, setPrefs } from './pet/Pet'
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
function encodePng(file: File): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw Error('PNG 超过 8 MiB')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
export function Settings({ call }: { call: Call }) {
  const [packs, setPacks] = useState<Pack[]>([]),
    [id, select] = useState('idle'),
    [p, update] = useState(prefs)
  const [rows, setRows] = useState<Extension[]>([]),
    [row, setRow] = useState<Extension>(),
    [spec, setSpec] = useState<ActionSpec>(),
    [file, setFile] = useState<File>()
  const [sessions, setSessions] = useState<string[]>([]), [session, setSession] = useState('')
  const [page, setPage] = useState<'桌宠外观' | '动作工坊' | '生图 API'>('桌宠外观')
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
  const [active, setActive] = useState({provider:'openai' as ImageProvider, model:'', baseURL:''})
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
      if (!ctrl.signal.aborted) setPacks(list)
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
  const invocation = (skill: string) => '请用 ' + workshopSkill + ' 为 ' + skill + ' 制作鲸鱼伙伴动画。'
  async function copyInvocation(skill: string) {
    try {
      await navigator.clipboard.writeText(invocation(skill))
      status('已复制，可粘贴到 DSH 对话中')
    } catch { status(invocation(skill)) }
  }
  async function run(fn: () => Promise<void | string>) {
    setBusy(true)
    status('处理中…')
    try {
      const message = await fn()
      status(typeof message === 'string' ? message : '已完成')
    } catch (error) {
      status(error instanceof Error ? error.message : '操作失败，请检查生图配置或动效包。')
    } finally {
      setBusy(false)
    }
  }
  const pack = packs.find((v) => v.id === id) ?? packs.find(v => v.id === 'idle')
  const selected = rows.find(r => r.id === selectedId) ?? rows[0]
  const changePrefs = (patch: Partial<typeof p>) => {
    const value = { ...p, ...patch }
    setPrefs(value)
    update(value)
  }
  function clearDraft() { setOffer(undefined); setRow(undefined); setSpec(undefined); setFile(undefined) }
  return (
    <section className="whale-settings">
      <style>{settingsStyle}</style>
      <h2>鲸鱼娘桌宠</h2>
      <nav aria-label="桌宠设置">
        {(['桌宠外观', '动作工坊', '生图 API'] as const).map(name =>
          <button key={name} aria-pressed={name === page} onClick={() => {
            setOffer(undefined); setPage(name); setReturnToWorkshop(false); if (!busy) status('')
          }}>{name}</button>)}
      </nav>
      {page === '桌宠外观' && <>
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
              onClick={() => run(async () => { await call('action', { op: 'preview', id:pack?.id }); return '已在桌宠播放' })}>在桌宠播放</button>
          </div>
        </div>
        <div className="wp-group">
          <label className="wp-row">桌宠大小<select value={p.scale} onChange={e => changePrefs({scale: Number(e.target.value) as 2 | 3 | 4})}>
            <option value={2}>小 · 2×</option><option value={3}>标准 · 3×</option><option value={4}>大 · 4×</option>
          </select></label>
          {(['bubbles', 'sound'] as const).map(k =>
            <label key={k} className="wp-row">{k === 'bubbles' ? '工作提醒气泡' : '互动音效'}
              <input type="checkbox" checked={p[k]} onChange={e => changePrefs({[k]: e.target.checked})} />
            </label>)}
        </div>
        <details><summary>桌面伴侣</summary>
          <button disabled={busy} onClick={() => run(async () => { await call('action', { op: 'companion' }); return '已启用本机伴侣事件流' })}>启用本机伴侣事件流</button>
        </details>
      </>}
      {page === '动作工坊' && <>
        <div className="wp-stack">
          <h3>为 Skill 制作动作</h3>
          {sessions.length > 1 && <label className="wp-field">目标会话<select value={session} disabled={busy} onChange={e => {
            setSession(e.target.value); clearDraft(); setRows([]); setSelectedId('')
          }}><option value="">选择会话</option>{sessions.map(v => <option key={v}>{v}</option>)}</select></label>}
          {scanState === 'loading' ? <p>正在读取可用 Skill…</p> : scanState === 'error' ? <button onClick={() => bump(v => v+1)}>重新读取 Skill</button> :
            !selected ? <p>{sessions.length > 1 && !session ? '选择会话以查看可用 Skill。' : '当前会话没有可定制的 Skill。'}</p> :
            <>
              <label className="wp-field">目标 Skill<select value={selected.id} disabled={busy} onChange={e => { setSelectedId(e.target.value); clearDraft() }}>
                {rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></label>
              <p>{selected.description} {selected.existingAction ? '已有专属动画。' : '尚未制作专属动画。'}</p>
              <small>将指令粘贴到 DSH 对话，优先用对话中的生图能力制作。</small>
              <div className="wp-actions">
                <button className="wp-primary" onClick={() => copyInvocation(selected.name)}>复制对话指令</button>
                <button disabled={busy} onClick={() => run(async () => {
                  setOffer(undefined)
                  const draft = await call('action', { op: 'propose', session, id: selected.id })
                  setRow(selected); setFile(undefined); setSpec(draft); return ''
                })}>手动制作</button>

                {selected.existingAction && <button disabled={busy} onClick={() => run(async () => {
                  await call('action', { op:'preview', id:selected.existingAction }); return '已在桌宠播放'
                })}>播放已有动作</button>}
              </div>
            </>}
        </div>
        {scanState === 'ready' && spec && row && selected?.id === row.id && (
          <fieldset><legend>{row.name} 的动作</legend>
            <div className="wp-stack">
              <label className="wp-field">分镜<textarea value={spec.story} disabled={busy} onChange={e => { setOffer(undefined); setSpec({ ...spec, story:e.target.value }) }} /></label>
              {offer ? <>
                <p>将角色朝向图、像素母版和上述分镜发送至 {offer.service}（{offer.host}），使用 {offer.model}，服务商可能计费。</p>
                <div className="wp-actions">
                  <button disabled={busy} onClick={() => setOffer(undefined)}>保留分镜</button>
                  <button disabled={busy || !spec.story.trim()} onClick={() => run(async () => {
                    setOffer(undefined)
                    const response = await call('action', { op:'build-api', session, spec, skill_name:row.name, destination:offer })
                    bump(n => n + 1); return response.result === row.id ? '新动作已生成' : response.result
                  })}>仅本次使用 API</button>
                </div>
              </> : configured ? <button disabled={busy || !spec.story.trim()} onClick={() => run(async () => {
                const c = await call('image-config')
                if (!c.configured || !c.destination) return '请检查生图配置后重试'
                setOffer(c.destination); return ''
              })}>使用备用生图 API…</button> : <button onClick={openConfig}>配置生图 API</button>}
              <label className="wp-field">从本地导入透明 PNG
                <small>单行 {spec.frames} 格，每格 64–1024 像素正方形，最大 8 MiB。</small>
                <input type="file" accept="image/png" key={row.id} onChange={e => setFile(e.target.files?.[0])} />
              </label>
              <button disabled={busy || !file} onClick={() => run(async () => {
                if (!file) return
                await call('action', { op:'build', session, spec, skill_name:row.name, png_base64:await encodePng(file) })
                bump(n => n + 1); return '动作条已导入'
              })}>导入动作条</button>
            </div>
          </fieldset>)}
        <details><summary>在 DSH 对话中制作</summary>
          <p>把目标 Skill 的调用语句粘贴到对话。找不到工坊时，请启用桌宠插件并打开新会话。</p>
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
            setProvider(next); setKey('')
            setModel(next === active.provider ? active.model : imageProviders[next].model)
            setUrl(next === active.provider ? active.baseURL : '')
          }}>{Object.entries(imageProviders).map(([v,item]) => <option key={v} value={v}>{item.name}</option>)}</select></label>
          <label className="wp-field">API Key<input type="password" value={key} onChange={e => setKey(e.target.value)} autoComplete="off"
            placeholder={configured && active.provider === provider ? '已配置，留空可沿用' : '粘贴服务商密钥'} /></label>
          <div className="wp-actions"><a href={preset.keys} target="_blank" rel="noreferrer">获取 API Key</a>
            <a href={preset.docs} target="_blank" rel="noreferrer">官方调用文档</a></div>
          <details key={provider}><summary>高级选项</summary><div className="wp-stack">
            <label className="wp-field">图像模型<input value={model} placeholder={preset.model} onChange={e => setModel(e.target.value)} /></label>
            {provider === 'openai' && <label className="wp-field">兼容 API 地址<input value={url} placeholder="默认使用 OpenAI 官方地址" onChange={e => setUrl(e.target.value)} /></label>}
            <small>长期使用可在启动 DSH 前设置 {preset.env} 和 WHALE_PET_IMAGE_PROVIDER={provider}。</small>
          </div></details>
          <small>密钥仅在当前 DSH 进程内保存。</small>
          <button className="wp-primary" disabled={busy} onClick={() => run(async () => {
            await call('action', { op:'config', provider, key, model, baseURL:url })
            setKey(''); setActive({provider, model, baseURL:url}); setConfigured(true)
            if (returnToWorkshop) { setPage('动作工坊'); setReturnToWorkshop(false) }
            return '生图配置已保存'
          })}>保存生图配置</button>
        </>}
      </div>}
      <output aria-live="polite">{msg}</output>
    </section>
  )
}
