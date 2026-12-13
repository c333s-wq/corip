'use strict'
// Logs in with the test account and probes the stuck server screen.
const {chromium} = require('playwright')
const fs = require('node:fs')

const outDir = 'tools/shots'

async function main() {
  fs.mkdirSync(outDir, {recursive: true})
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 760}})
  const logs = []
  let lobbyReady = false
  page.on('console', msg => {
    const text = msg.text()
    if (text.includes('Joined lobby..')) lobbyReady = true
    if (/probe|error|Connection|connect|Login|login|Joined|Disconnected/i.test(text) && !/AudioContext|Shader/.test(text)) {
      logs.push(`[console] ${text}`)
    }
  })
  page.on('pageerror', error => logs.push(`[pageerror] ${error.message}`))
  page.on('websocket', socket => logs.push(`[ws] ${socket.url()}`))
  page.on('request', request => {
    if (/nadgames|localhost|\/servers|\/noop|\/country|\/api\//.test(request.url())) {
      logs.push(`[http] ${request.method()} ${request.url()}`)
    }
  })
  page.on('requestfailed', request => {
    if (/ws|socket|nadgames|localhost/.test(request.url())) logs.push(`[failed] ${request.url()} ${request.failure()?.errorText}`)
  })
  await page.goto(process.argv[2] || 'http://127.0.0.1:10000/', {waitUntil: 'domcontentloaded'})
  for (let i = 0; i < 30 && !lobbyReady; i++) await page.waitForTimeout(2000)
  if (!lobbyReady) throw Error('Lobby did not load')
  await page.waitForTimeout(3000)
  await page.screenshot({path: `${outDir}/acc-lobby.png`})

  await page.mouse.click(281, 524)
  await page.waitForTimeout(4000)
  await page.screenshot({path: `${outDir}/acc-form.png`})
  await page.mouse.click(728, 296)
  await page.waitForTimeout(400)
  await page.keyboard.type('x')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
  await page.keyboard.type(process.env.PROBE_USER || '', {delay: 80})
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
  await page.keyboard.type(process.env.PROBE_USER || '', {delay: 80})
  await page.mouse.click(728, 335)
  await page.waitForTimeout(400)
  await page.keyboard.type('x')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
  await page.keyboard.type(process.env.PROBE_PASSWORD || '', {delay: 80})
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
  await page.keyboard.type(process.env.PROBE_PASSWORD || '', {delay: 80})
  await page.screenshot({path: `${outDir}/acc-filled.png`})
  await page.mouse.click(728, 376)
  await page.waitForTimeout(15000)
  await page.screenshot({path: `${outDir}/acc-servers.png`})

  await page.mouse.click(581, 329)
  await page.waitForTimeout(1500)
  await page.mouse.click(581, 329)
  await page.waitForTimeout(5000)
  await page.screenshot({path: `${outDir}/acc-click1.png`})
  await page.mouse.move(581, 329)
  await page.mouse.down()
  await page.waitForTimeout(200)
  await page.mouse.up()
  await page.waitForTimeout(30000)
  await page.screenshot({path: `${outDir}/acc-click2.png`})
  console.log(logs.join('\n'))
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
