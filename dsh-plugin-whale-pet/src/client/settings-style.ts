// Scoped because the DSH settings slot shares its document with other plugins.
export const settingsStyle = `
.whale-settings {
  --ink:#203957; --muted:#506783; --line:#cddce8; --panel:#ffffff; --wash:#e9f4fb;
  --sea:#235b89; --grid:#bdd6e7; --on-sea:#fff;
  box-sizing:border-box; color:var(--ink); background:var(--panel); max-width:760px; margin:12px auto;
  padding:clamp(16px,4%,32px); border:1px solid var(--line); border-radius:16px;
  font:15px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  container-type:inline-size; overflow-wrap:anywhere;
}
@media (prefers-color-scheme:dark) {
  .whale-settings { --ink:#e2edf6; --muted:#afc5d6; --line:#3f556a; --panel:#1d2b39; --wash:#253c4e; --sea:#9ed4fb; --grid:#375369; --on-sea:#14354e; color-scheme:dark }
}
.whale-settings * { box-sizing:border-box }
.whale-settings h2,.whale-settings h3,.whale-settings p,.whale-settings figure { margin:0 }
.whale-settings h2 { font-size:26px; letter-spacing:-.035em; line-height:1.3 }
.whale-settings h4 { margin:0 0 4px; font-size:15px; color:var(--ink) }
.whale-settings h3 { font-size:17px; color:var(--ink) }
.whale-settings p,.whale-settings small,.whale-settings figcaption { color:var(--muted) }
.whale-settings small { font-size:13px }
.whale-settings nav { display:flex; flex-wrap:wrap; gap:4px clamp(12px,4%,32px); margin:16px 0 22px; border-bottom:1px solid var(--line) }
dialog.whale-sheet::backdrop { background:#15284952 }
dialog.whale-sheet .whale-settings { border:0; margin:0; padding:24px }
dialog.whale-sheet > button { position:absolute; right:20px; top:20px; z-index:1; width:32px; height:32px; border:0; border-radius:50%; font-size:20px; cursor:pointer; background:#e6f0fb; color:#23416b }
.whale-settings .wp-stack label.wp-row { width:100%; padding:12px; cursor:pointer; border:1px solid var(--line); border-radius:10px }
.whale-settings .wp-stack label.wp-row:has(input:checked) { background:var(--wash); border-color:var(--sea) }
.whale-settings .wp-stack input[type=radio] { width:18px; height:18px; accent-color:var(--sea) }
.whale-settings button,.whale-settings input,.whale-settings select,.whale-settings textarea { font:inherit; color:inherit }
.whale-settings button,.whale-settings select,.whale-settings input:not([type=checkbox]),.whale-settings textarea {
  max-width:100%; min-width:0; border-radius:7px; border:1px solid var(--line); background:var(--panel); padding:7px 12px
}
.whale-settings button,.whale-settings summary,.whale-settings select { cursor:pointer }
.whale-settings button:hover:not(:disabled) { border-color:var(--sea) }
.whale-settings button:disabled { opacity:.55; cursor:default }
.whale-settings :focus-visible { outline:2px solid var(--sea); outline-offset:3px }
.whale-settings nav button { padding:7px 1px 9px; border:0; border-bottom:3px solid transparent; border-radius:0; background:none; color:var(--muted) }
.whale-settings nav button[aria-pressed=true] { color:var(--sea); font-weight:650; border-color:var(--sea) }
.whale-settings .wp-primary { background:var(--sea); border-color:var(--sea); color:var(--on-sea) }
.whale-settings .wp-stage { display:grid; grid-template-columns:minmax(0,1fr) minmax(175px,1fr); border:1px solid var(--line); border-radius:12px; overflow:hidden }
.whale-settings .wp-water { display:grid; place-items:center; min-height:190px; overflow:hidden; background-color:var(--wash); background-image:radial-gradient(var(--grid) 1px,transparent 1px); background-size:12px 12px }
.whale-settings .wp-preview,.whale-settings .wp-stack { display:grid; gap:12px; align-content:center; justify-items:start }
.whale-settings .wp-preview { padding:20px }
.whale-settings .wp-confirm { width:min(25rem,calc(100% - 32px)); padding:20px; border:1px solid var(--line); border-radius:12px; background:var(--panel); color:var(--ink) }
.whale-settings .wp-confirm::backdrop { background:rgba(10,24,39,.48) }
.whale-settings .wp-confirm p { margin:8px 0 18px }
.whale-settings .wp-confirm .wp-actions { justify-content:flex-end }
.whale-settings .wp-group { margin-top:22px }
.whale-settings .wp-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:11px 0; border-bottom:1px solid var(--line) }
.whale-settings input[type=checkbox] { accent-color:var(--sea); width:19px; height:19px; cursor:pointer }
.whale-settings details { margin-top:14px }
.whale-settings .wp-upload { padding:12px 14px; border:1px solid var(--line); border-radius:10px; margin-bottom:16px }
.whale-settings .wp-upload input[type=number] { width:5em; padding:5px 8px }
.whale-settings .wp-upload .wp-stage { width:100% }
.whale-settings .wp-upload .wp-water { min-height:200px }
.whale-settings .wp-upload [role=alert] { color:var(--ink); border-left:3px solid #d98931; padding-left:10px }
.whale-settings summary { font-weight:600; color:var(--sea) }
.whale-settings details[open]>summary { margin-bottom:10px }
.whale-settings .wp-actions,.whale-settings .wp-refs { display:flex; flex-wrap:wrap; align-items:center; gap:10px }
.whale-settings .wp-refs figure { text-align:center; font-size:13px }
.whale-settings .wp-refs img { width:76px; height:80px; object-fit:contain }
.whale-settings .wp-field { width:100%; display:grid; gap:5px }
.whale-settings .wp-stack { max-width:560px }
.whale-settings textarea { min-height:80px; resize:vertical }
.whale-settings fieldset { min-width:0; margin:16px 0; border:1px solid var(--line); padding:14px; border-radius:9px }
.whale-settings a { color:var(--sea); text-decoration:underline; text-underline-offset:3px }
.whale-settings output:not(:empty) { display:block; margin-top:14px; padding:9px 12px; background:var(--wash); border-left:3px solid var(--sea) }
@container (max-width:430px) {
  .whale-settings .wp-stage { grid-template-columns:1fr }
  .whale-settings .wp-water { min-height:144px }
  .whale-settings .wp-preview { padding:14px }
}
`
