import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { acquirePackLock } from '../src/forge/forge'

it('同一目录互斥，写入进程被终止后可继续，旧空锁不会阻塞升级', async () => {
  const dir = await mkdtemp(join(tmpdir(),'pack-lock-'))
  await writeFile(join(dir,'.building'),'')
  const proc = spawn(process.execPath,['--import','tsx','--input-type=module','-e',
    `import {acquirePackLock} from './src/forge/forge.ts';
     await acquirePackLock(process.argv[1]); process.stdout.write('locked'); setInterval(()=>{},10000)`,dir],
    {stdio:['ignore','pipe','pipe']})
  const exited = once(proc,'exit')
  try {
    await Promise.race([once(proc.stdout,'data'),exited.then(()=>{throw Error('持锁进程提前退出')})])
    let acquired = false
    const waiting = acquirePackLock(dir).then(unlock=>{acquired=true;return unlock})
    await new Promise(resolve=>setTimeout(resolve,80))
    expect(acquired).toBe(false)
    proc.kill('SIGKILL')
    await exited
    const unlock = await waiting
    unlock()
    const next = await acquirePackLock(dir)
    next()
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL')
    await exited
    await rm(dir,{recursive:true,force:true})
  }
})
