'use strict'
// Loads the local game, opens the login form and captures login traffic.
const {chromium} = require('playwright')
const fs = require('node:fs')

const url = process.argv[2] || 'http://127.0.0.1:10000/'
const outDir = 'tools/shots'

async function main() {
  fs.mkdirSync(outDir, {recursive: true})
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 760}})
  const logs = []
  page.on('console', msg => {
    const text = msg.text()
    if (/probe|Login|login|error/i.test(text)) logs.push(`[console] ${msg.type()} ${text}`)
  })
  page.on('pageerror', error => logs.push(`[pageerror] ${error.message}`))
  page.on('request', request => {
    if (!/game-login|account-profile|bl_Login|servers|noop|country|Options/i.test(request.url())) return
    const body = request.postData() || ''
    const safe = /game-login|bl_Login/.test(request.url())
      ? body.replace(/password=[^&]*/g, 'password=***')
      : body
    logs.push(`[request] ${request.method()} ${request.url()} ${safe}`)
  })
  page.on('response', async response => {
    if (!/game-login|account-profile|bl_Login|Options/i.test(response.url())) return
    let body = ''
    try { body = (await response.text()).slice(0, 500) } catch {}
    logs.push(`[response] ${response.status()} ${response.url()} ${JSON.stringify(body)}`)
  })
  await page.goto(url, {waitUntil: 'domcontentloaded'})
  await page.waitForTimeout(60000)
  await page.screenshot({path: `${outDir}/lobby.png`})

  // LOGIN button in the lobby (canvas is 1031x600 centered under a 46px header).
  // LOGIN button in the lobby opens the account form.
  await page.mouse.click(281, 524)
  await page.waitForTimeout(2000)
  await page.screenshot({path: `${outDir}/form.png`})

  // Username field, password field and LOGIN button on the start screen.
  await page.mouse.click(728, 296)
  await page.waitForTimeout(500)
  await page.keyboard.type(process.env.PROBE_USER || 'probe_account_zz')
  await page.mouse.click(728, 335)
  await page.waitForTimeout(500)
  await page.keyboard.type(process.env.PROBE_PASSWORD || 'probe_password_zz')
  await page.screenshot({path: `${outDir}/filled.png`})
  await page.mouse.click(728, 376)
  await page.waitForTimeout(8000)
  await page.screenshot({path: `${outDir}/after.png`})

  // Pick the Europe server row and let the session connect.
  await page.mouse.click(581, 329)
  await page.waitForTimeout(25000)
  await page.screenshot({path: `${outDir}/connected.png`})

  console.log(logs.join('\n'))
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
