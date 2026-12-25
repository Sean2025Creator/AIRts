import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {stampClient} from './release.js'
import {FAIR_PLAY,AI_RULE,STRATEGY_GOAL,BOUNTY_RULE} from './client/prompt.js'
const local=process.argv.includes('--local')
const offline=process.argv.includes('--offline')
const output=offline?'index.offline.html':local?'index.local.html':'index.html'

async function bundle(entry,define={}){
  const result=await build({
    entryPoints:['client/'+entry],loader:{'.webp':'dataurl'},bundle:true,write:false,
    format:'iife',target:'es2022',minify:true,define
  })
  return result.outputFiles[0].text
}

const worker=offline?await bundle('worker.js'):''
const script=await bundle('game.js',{
  LIVE_URL:JSON.stringify(local||offline?'':'wss://airts.seannashome.top/live'),
  OFFLINE:String(offline),OFFLINE_WORKER:JSON.stringify(worker)
})
const paper=JSON.parse(await readFile('client/render/paper.json','utf8'))
const sdk=await readFile('sdk/strategy.json')
let html=(await readFile('client/shell.html','utf8'))
  .replaceAll('{{FAIR_PLAY}}',FAIR_PLAY)
  .replaceAll('{{AI_RULE}}',AI_RULE)
  .replaceAll('{{BOUNTY_RULE}}',BOUNTY_RULE)
  .replaceAll('{{STRATEGY_GOAL}}',STRATEGY_GOAL)
  .replaceAll('PAPER_DATA',paper)
  .replaceAll('SDK_BASE64',sdk.toString('base64'))
if(offline){
  html=html.replace('data-client-version=""','data-client-version="4-offline"')
    .replace('<meta charset="utf-8">',`<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'">`)
    .replace('全局策略战场</title>','离线战场</title>')
    .replace('正在连接服务器','准备离线战场')
}else html=html.replace(/<nav id="offline".*?<\/nav>/,'')
const page=html.replace('/*BUNDLE*/',()=>script.replaceAll(/<\/script/gi,'<\\/script'))
if(offline&&/wss?:\/\/|new WebSocket|<script[^>]*\bsrc=/.test(page))throw Error('离线包包含外部连接或脚本')
await writeFile(output,offline?page:stampClient(page))
console.log('单文件客户端已构建 · '+output)
