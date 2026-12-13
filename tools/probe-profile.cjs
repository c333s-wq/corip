'use strict'
// Logs in, opens the server list and sends a custom secure-login profile.
const {chromium} = require('playwright')
const fs = require('node:fs')

const outDir = 'tools/shots'
const profile = JSON.parse(process.env.PROFILE || '{}')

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
    logs.push(text)
  })
  page.on('pageerror', error => logs.push(`PAGEERROR ${error.message}`))
  await page.addInitScript(() => { window.__noAuto = true })
  await page.goto('http://127.0.0.1:10000/', {waitUntil: 'domcontentloaded'})
  for (let i = 0; i < 50 && !lobbyReady; i++) await page.waitForTimeout(2000)
  if (!lobbyReady) {
    console.log(logs.join('\n'))
    throw Error('Lobby did not load')
  }
  await page.waitForTimeout(3000)
  await page.mouse.click(281, 524)
  await page.waitForTimeout(4000)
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
  await page.mouse.click(728, 376)
  await page.waitForTimeout(10000)
  await page.screenshot({path: `${outDir}/profile-servers.png`})
  await page.mouse.click(581, 268)
  await page.waitForTimeout(6000)
  logs.push('--- sending profile ---')
  await page.evaluate(value => window.__profile(value), profile)
  await page.waitForTimeout(15000)
  await page.screenshot({path: `${outDir}/profile-end.png`})
  const interesting = logs.filter(line => /probe|Exception|Joined|Connection mode|PAGEERROR|sending/i.test(line))
  console.log(interesting.join('\n'))
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
