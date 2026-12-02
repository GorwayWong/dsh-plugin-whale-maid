import React, { useEffect, useState } from 'react'
import { ActionPreview, prefs, setPrefs } from './pet/Pet'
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
  built: boolean
  tools: string[]
}
export function Settings({ call }: { call: Call }) {
  const [packs, setPacks] = useState<Pack[]>([]),
    [id, select] = useState('idle'),
    [p, update] = useState(prefs)
  const [rows, setRows] = useState<Extension[]>([]),
    [row, setRow] = useState<Extension>(),
    [spec, setSpec] = useState<ActionSpec>(),
    [names, setNames] = useState('')
  const [key, setKey] = useState(''),
    [url, setUrl] = useState(''),
    [model, setModel] = useState(''),
    [offline, setOffline] = useState(true),
    [msg, status] = useState(''),
    [busy, setBusy] = useState(false),
    [version, bump] = useState(0)
  async function refresh() {
    const [list, scan] = await Promise.all([
      call('catalog'),
      call('extensions'),
    ])
    setPacks(list)
    setRows(scan.extensions)
  }
  useEffect(() => {
    void refresh().catch(() => status('无法读取桌宠配置'))
  }, [call, version])
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    status('处理中…')
    try {
      await fn()
      status('已完成')
    } catch {
      status('操作失败，请检查生图配置或动效包。')
    } finally {
      setBusy(false)
    }
  }
  const pack = packs.find((v) => v.id === id)
  const controls: React.CSSProperties = {
    display: 'flex',
    gap: 12,
    alignItems: 'center',
    flexWrap: 'wrap',
  }
  return (
    <section
      style={{
        maxWidth: 800,
        padding: 20,
        margin: '0 auto',
        font: 'inherit',
        display: 'grid',
        gap: 22,
      }}
    >
      <header>
        <h2>鲸鱼娘桌宠</h2>
        <div style={controls}>
          <label>
            像素倍率{' '}
            <select
              value={p.scale}
              onChange={(e) => {
                const v = { ...p, scale: Number(e.target.value) as 2 | 3 | 4 }
                setPrefs(v)
                update(v)
              }}
            >
              {[2, 3, 4].map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
          </label>
          {(['bubbles', 'sound'] as const).map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={p[k]}
                onChange={(e) => {
                  const v = { ...p, [k]: e.target.checked }
                  setPrefs(v)
                  update(v)
                }}
              />
              {k === 'bubbles' ? '工作提醒气泡' : '8-bit 音效'}
            </label>
          ))}
        </div>
      </header>
      <section>
        <h3>动作图鉴</h3>
        <div style={controls}>
          {pack && (
            <ActionPreview
              key={pack.id}
              pack={pack}
              idle={packs.find((p) => p.id === 'idle')}
              scale={2}
            />
          )}
          <select
            aria-label="预览动作"
            value={id}
            onChange={(e) => select(e.target.value)}
          >
            {packs.map((v) => (
              <option key={v.id} value={v.id}>
                {v.bubble} · {v.id}
              </option>
            ))}
          </select>
          <button
            disabled={busy}
            onClick={() => run(() => call('action', { op: 'preview', id }))}
          >
            在桌宠预览
          </button>
        </div>
      </section>
      <section>
        <h3>角色参考图</h3>
        <div style={controls}>
          {['ref_front', 'ref_side', 'ref_back', 'whale_pixel_master'].map(
            (n, i) => (
              <figure style={{ margin: 0, textAlign: 'center' }} key={n}>
                <img
                  src={'api/whale-pet/anchor?id=' + n + '&v=' + version}
                  height={80}
                  style={{ imageRendering: i === 3 ? 'pixelated' : 'auto' }}
                />
                <figcaption>
                  {['正面', '侧面', '背面', '像素母版'][i]}
                </figcaption>
              </figure>
            ),
          )}
        </div>
      </section>
      <section>
        <h3>已安装扩展</h3>
        {rows.length === 0 && <p>当前没有可定制的扩展。</p>}
        {rows.map((r) => (
          <div key={r.id} style={controls}>
            <strong>{r.name}</strong>
            <span>
              {r.kind} · {r.built ? '已有动效' : '未生成'}
            </span>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const draft = await call('action', {
                    op: 'propose',
                    id: r.id,
                  })
                  setRow(r)
                  setNames(r.tools.join(', '))
                  setSpec(draft)
                })
              }
            >
              编辑分镜
            </button>
          </div>
        ))}
        {spec && row && (
          <fieldset>
            <legend>{row.name}</legend>
            <label>
              分镜{' '}
              <textarea
                value={spec.story}
                onChange={(e) => setSpec({ ...spec, story: e.target.value })}
              />
            </label>
            <label>
              绑定工具（逗号分隔）{' '}
              <input value={names} onChange={(e) => setNames(e.target.value)} />
            </label>
            <label>
              <input
                type="checkbox"
                checked={offline}
                onChange={(e) => setOffline(e.target.checked)}
              />
              离线占位
            </label>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await call('action', {
                    op: 'build',
                    spec,
                    binding: {
                      pluginId: row.id,
                      tools: names
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                      skills: row.kind === 'skill' ? [row.name] : [],
                    },
                    placeholder: offline,
                  })
                  setTimeout(() => bump((n) => n + 1), 200)
                })
              }
            >
              编译动效
            </button>
          </fieldset>
        )}
      </section>
      <details>
        <summary>生图服务与桌面伴侣</summary>
        <p>密钥仅保存在当前 Host 进程。留空使用启动环境。</p>
        <div style={controls}>
          <input
            aria-label="API 地址"
            placeholder="API 地址"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <input
            aria-label="图片模型"
            placeholder="图片模型"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <input
            type="password"
            aria-label="API 密钥"
            value={key}
            autoComplete="off"
            onChange={(e) => setKey(e.target.value)}
          />
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await call('action', { op: 'config', key, model, baseURL: url })
                setKey('')
              })
            }
          >
            应用配置
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await call('action', { op: 'master' })
                bump((n) => n + 1)
              })
            }
          >
            重新生成母版
          </button>
          <button
            disabled={busy}
            onClick={() => run(() => call('action', { op: 'companion' }))}
          >
            启用本机伴侣事件流
          </button>
        </div>
      </details>
      <output aria-live="polite">{msg}</output>
    </section>
  )
}
