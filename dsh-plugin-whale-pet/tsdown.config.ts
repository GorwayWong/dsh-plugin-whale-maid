import { defineConfig } from 'tsdown'
export default defineConfig({
  entry: { host: 'src/host/dsh-adapter.ts', forge: 'src/forge/cli.ts' },
  outDir: 'lib',
  format: 'esm',
  platform: 'node',
  target: 'node22',
  dts: false,
  clean: true,
})
