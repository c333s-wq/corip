'use strict'
// Opens the official Combat Online build, joins the lobby and logs SFS frames.
const {chromium} = require('playwright')
const fs = require('node:fs')

const outDir = 'tools/shots'
const frames = []

async function main() {
  fs.mkdirSync(outDir, {recursive: true})
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 760}})
  page.on('console', msg => {
    const text = msg.text()
    if (!/AudioContext|syncfs|Shader|Filename|^\s*$/.test(text)) console.log('[console]', text.slice(0, 300))
  })
  page.on('pageerror', error => console.log('[pageerror]', error.message))
  page.on('websocket', socket => {
    console.log('[ws]', socket.url())
    socket.on('framesent', event => frames.push({dir: 'out', url: socket.url(), data: event.payload.toString('hex')}))
    socket.on('framereceived', event => frames.push({dir: 'in', url: socket.url(), data: event.payload.toString('hex')}))
  })
  page.on('request', request => {
    if (/Login|ServerList|Options|nadgames|combat/i.test(request.url()) && !/\.(js|css|png|jpg|unityweb)/.test(request.url())) {
      console.log('[http]', request.method(), request.url())
    }
  })
  await page.goto(process.argv[2] || 'https://nadgames.com/WebGL/Combat_Online/', {waitUntil: 'domcontentloaded'})
  await page.waitForTimeout(35000)
  await page.screenshot({path: `${outDir}/official-start.png`})
  await page.mouse.click(640, 293)
  await page.waitForTimeout(20000)
  await page.screenshot({path: `${outDir}/official-lobby.png`})
  fs.writeFileSync(`${outDir}/official-frames.json`, JSON.stringify(frames, null, 1))
  console.log('frames', frames.length)
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
