import {defineConfig} from 'tsdown'
export default defineConfig({
  entry:{client:'src/client/dsh-client-adapter.ts'},format:'cjs',platform:'browser',target:'es2022',outDir:'lib',clean:false,dts:false,
  tsconfig:'tsconfig.client.json',external:['react'],outExtensions:()=>({js:'.js'}),
  banner:"window.__ModuleLoader__.load({id:'dsh-plugin-whale-pet',factory(require){const module={exports:{}};const exports=module.exports;",
  footer:"return module.exports;}});"
})
