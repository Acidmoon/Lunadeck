import { build as bundle } from 'esbuild'
import { build as ui } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const version = readFileSync('VERSION','utf8').trim()
if (!/^\d{2}\.\d{2}\.\d{2}\.[1-9]\d{0,2}$/.test(version)) throw Error('Invalid VERSION')
const define = { __VERSION__: JSON.stringify(version) }
rmSync('dist', { force:true, recursive:true })
await ui({root:'web', plugins:[vue()], define, build: { outDir:resolve('dist/web'), target:'es2022', emptyOutDir:true }})
await bundle({
  entryPoints:{server:'server/main.ts',admin:'server/admin.ts'}, platform:'node', format:'esm', outdir:'dist',
  bundle:true, target:'node24', outExtension:{'.js':'.mjs'}, define,
  banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"}
})
writeFileSync('dist/VERSION', version + '\n')
