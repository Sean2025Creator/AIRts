import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {stampClient} from './release.js'
import {FAIR_PLAY,AI_RULE,STRATEGY_GOAL,BOUNTY_RULE} from './client/prompt.js'
const local=process.argv.includes('--local')
const output=local?'index.local.html':'index.html'
const bundle=await build({
  entryPoints:['client/game.js'],bundle:true,write:false,format:'iife',target:'es2022',minify:true,
  define:{LIVE_URL:JSON.stringify(local?'':'wss://airts.seannashome.top/live')}
})
const html=(await readFile('client/shell.html','utf8'))
  .replaceAll('{{FAIR_PLAY}}',FAIR_PLAY)
  .replaceAll('{{AI_RULE}}',AI_RULE)
  .replaceAll('{{BOUNTY_RULE}}',BOUNTY_RULE)
  .replaceAll('{{STRATEGY_GOAL}}',STRATEGY_GOAL)
const sdk=await readFile('sdk/strategy.json')
const script=bundle.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')
const page=html.replaceAll('SDK_BASE64',sdk.toString('base64')).replace('/*BUNDLE*/',()=>script)
await writeFile(output,stampClient(page))
console.log('单文件客户端已构建 · '+output)
