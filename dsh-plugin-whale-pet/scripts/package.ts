import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile, chmod } from 'node:fs/promises'
import { builtins } from '../src/core/model'
import originals from '../assets/original/manifest.json'
await mkdir('lib/assets', { recursive: true })
for (const [id, entry] of Object.entries(originals)) {
  await copyFile('assets/original/' + id + '.png', 'lib/assets/' + entry.original)
}
for (const a of builtins) {
  const dir = 'assets/builtin/' + a.id
  const meta = JSON.parse(await readFile(dir + '/pack.json', 'utf8'))
  await copyFile(
    dir + '/sheet.png',
    'lib/assets/' + a.id + '-' + meta.revision + '.png',
  )
}
await build({
  entryPoints: ['src/client/desktop.tsx'],
  bundle: true,
  outfile: 'lib/companion.js',
  platform: 'browser',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
await chmod('lib/forge.mjs', 0o755)

const catalog = await Promise.all(
  builtins.map(async (a) => {
    const m = JSON.parse(
      await readFile('assets/builtin/' + a.id + '/pack.json', 'utf8'),
    )
    return {
      ...a,
      origin: m.origin,
      url: 'assets/' + a.id + '-' + m.revision + '.png',
    }
  }),
)
await build({
  entryPoints: ['src/client/gallery.tsx'],
  bundle: true,
  outfile: 'lib/gallery.js',
  platform: 'browser',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const css =
  '*{box-sizing:border-box}body{margin:0;background:#f2f6fa;color:#172849;font:16px system-ui,sans-serif}main{max-width:850px;margin:40px auto;padding:0 20px}header,.stage{display:flex;align-items:center;gap:20px}header{justify-content:space-between}h1{font-size:clamp(22px,4vw,36px);letter-spacing:-.04em}header span,code{color:#486991;font:13px monospace}.stage{background:#fdfefe;border:1px solid #cdd7eb;border-radius:16px;margin:15px 0 24px;overflow:hidden}.sprite{display:grid;place-items:center;width:55%;height:275px;background-color:#dfedf9;background-image:radial-gradient(#a9c3da 1px,transparent 1px);background-size:12px 12px}.detail h2{font-size:30px;margin:0 0 4px}.detail p{color:#475d78;font-size:14px}button{font:inherit;color:inherit;cursor:pointer;border:1px solid #c9d7e8;border-radius:8px;background:white;padding:6px 10px}button[aria-pressed=true]{border-color:#3f6ed1;background:#dbe9ff;color:#193c7e}.detail button{margin-right:4px}nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));gap:8px}nav button{display:grid;justify-items:center;gap:3px;font-size:14px}nav span{display:block;width:64px;height:64px;image-rendering:pixelated;background-repeat:no-repeat}@media(max-width:520px){main{margin:12px auto}.stage{gap:7px}.sprite{width:58%;height:240px}.detail h2{font-size:23px}}'
await writeFile(
  'lib/preview.html',
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>鲸鱼娘动作图鉴</title><style>' +
    css +
    '</style><div id="gallery"></div><script type="application/json" id="catalog">' +
    JSON.stringify(catalog).replaceAll('<', '\\u003c') +
    '</script><script src="gallery.js"></script></html>',
)
