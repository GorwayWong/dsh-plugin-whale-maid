// Only invoked by an explicit dispatch on main. Never install or run the artifact.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const repo = 'GorwayWong/dsh-plugin-whale-maid'
const name = 'dsh-plugin-whale-pet'
const run = process.env.BUILD_RUN
assert.match(run ?? '', /^\d+$/)
const tmp = mkdtempSync(join(tmpdir(), 'whale-publish-'))
const exec = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8' }).trim()
const git = (...args) => exec('git', ...args)
const gh = (...args) => exec('gh', ...args)
const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path))
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const pkg = json(name + '/package.json')
const version = pkg.version
assert.equal(pkg.name, name)
assert.match(version, /^\d+\.\d+\.\d+$/)
const tag = 'v' + version
const branch = 'release/whale-pet-' + version
const file = name + '-' + version + '.tgz'
const index = json('dsh-index.json')
const plugin = index.plugins.find(p => p.name === name)
assert.equal(plugin.repository.url, 'https://github.com/' + repo)
assert.equal(plugin.repository.directory, name)
const build = api('actions/runs/' + run)
assert.equal(build.head_repository.full_name, repo)
assert.equal(build.path, '.github/workflows/whale-pet-package.yml')
assert.equal(build.event, 'workflow_dispatch')
assert.equal(build.conclusion, 'success')
assert.equal(build.head_branch, branch)
const source = build.head_sha
assert.match(source, /^[0-9a-f]{40}$/)
git('merge-base', '--is-ancestor', source, 'HEAD')
git('diff', '--exit-code', source, 'HEAD', '--', name)
const ref = 'refs/remotes/origin/' + branch
const current = git('rev-parse', ref)
const artifact = api('actions/runs/' + run + '/artifacts').artifacts.find(a => a.name === 'whale-pet-dual')
assert.ok(artifact && !artifact.expired)
assert.equal(artifact.workflow_run.head_sha, source)
const zip = execFileSync('gh', ['api', 'repos/' + repo + '/actions/artifacts/' + artifact.id + '/zip'],
  { maxBuffer: 128 * 1024 * 1024 })
assert.equal('sha256:' + createHash('sha256').update(zip).digest('hex'), artifact.digest)
writeFileSync(join(tmp,'build.zip'), zip)
exec('unzip', '-q', join(tmp,'build.zip'), file, '-d', tmp)
const tar = join(tmp, file)
const digest = 'sha256:' + createHash('sha256').update(readFileSync(tar)).digest('hex')
const tree = join(tmp, 'release')
git('worktree', 'add', '--detach', tree, source)
const target = join(tree, name)
exec('tar', 'xzf', tar, '-C', tmp)
const packed = join(tmp, 'package')
assert.deepEqual(json(join(packed,'package.json')), pkg)
for (const path of ['lib/host.mjs','lib/client.js','lib/companion.js','lib/whale-pet-mac',
  'lib/whale-pet-win.exe','companion/image-worker.cjs','cordis.patch.yml','LICENSE']) {
  assert.ok(statSync(join(packed,path)).size > 0, path)
}
assert.ok(statSync(join(packed,'lib/whale-pet-mac')).mode & 0o111)
assert.ok(!existsSync(join(target,'lib')))
exec('cp', '-R', join(packed,'lib'), target)
git('config','user.name','github-actions[bot]')
git('config','user.email','41898282+github-actions[bot]@users.noreply.github.com')
git('-C',tree,'add','-f','--',name + '/lib')
const expected = git('-C',tree,'write-tree')
let commit = current
if (current === source) {
  git('-C',tree,'commit','-m','Package Whale Desktop Pal ' + version + ' for Windows and macOS')
  commit = git('-C',tree,'rev-parse','HEAD')
  git('push','origin',commit + ':refs/heads/' + branch)
} else {
  // Safe retry after an interrupted upload. Never move a release pin.
  assert.equal(git('rev-parse',current + '^'),source)
  assert.equal(git('rev-parse',current + '^{tree}'),expected)
}
if (!git('ls-remote','--tags','origin','refs/tags/' + tag)) {
  gh('release','create',tag,tar,'--repo',repo,'--target',commit,'--title','鲸鱼娘桌面伙伴 ' + version,
    '--notes','Windows 和 macOS 双平台安装包。请在 DSH 发现页添加仓库的 dsh-index.json，或下载下方 tgz 文件。')
}
const release = api('releases/tags/' + tag)
assert.ok(!release.draft && !release.prerelease)
assert.equal(api('git/ref/tags/' + tag).object.sha, commit)
const asset = release.assets.find(a => a.name === file)
assert.equal(asset?.digest, digest)
const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + file
assert.equal(asset.browser_download_url, url)
const old = plugin.versions.find(v => v.version === version)
if (old) assert.equal(old.source.commit, commit)
else plugin.versions.unshift({
  version,
  publishTimestamp: Math.floor(Date.parse(release.published_at) / 1000),
  source:{ type:'git', url:plugin.repository.url, commit, path:name }
})
plugin.icon = 'https://raw.githubusercontent.com/' + repo + '/' + commit + '/' + name + '/assets/anchors/whale_pixel_master.png'
const readme = readFileSync('README.md','utf8')
const marker = /<!-- whale-install -->[\s\S]*?<!-- \/whale-install -->/
assert.match(readme,marker)
const block = [
  '<!-- whale-install -->',
  '当前版本为 **' + version + '**，包含 Windows 和 macOS 桌宠程序。内置动画无需配置生图服务。',
  '',
  '使用 DSH Web 的用户也可以直接安装发布包。请使用下方完整地址，npm 同名包来自另一仓库。',
  '',
  '```sh',
  'dsh plugin --profile web add ' + url,
  '```',
  '<!-- /whale-install -->',
].join('\n')
writeFileSync('README.md',readme.replace(marker, block))
writeFileSync('dsh-index.json',JSON.stringify(index,null,2) + '\n')
git('add','--','README.md','dsh-index.json')
if (git('diff','--cached','--name-only')) {
  git('commit','-m','Update Whale Desktop Pal ' + version + ' in the DSH index and market install instructions')
  git('push','origin','HEAD:refs/heads/main')
}
console.log({version,commit,url,digest})
