'use strict'
// Logs in with the test account and saves the complete console output.
const {chromium} = require('playwright')
const fs = require('node:fs')

const outDir = 'tools/shots'
const all = []

async function main() {
  fs.mkdirSync(outDir, {recursive: true})
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 760}})
  let lobbyReady = false
  page.on('console', msg => {
    const text = msg.text()
    if (text.includes('Joined lobby..')) lobbyReady = true
    all.push(`${msg.type()} ${text}`)
  })
  page.on('pageerror', error => all.push(`PAGEERROR ${error.message}`))
  page.on('request', request => {
    if (/nadgames|\/servers|\/noop|\/country|\/api\//.test(request.url())) {
      all.push(`HTTP ${request.method()} ${request.url()}`)
    }
  })
  page.on('response', async response => {
    if (/\/servers$|\/api\/(game-login|account-profile)/.test(response.url())) {
      let body = ''
      try { body = (await response.text()).slice(0, 300) } catch {}
      all.push(`RESP ${response.status()} ${response.url()} ${JSON.stringify(body)}`)
    }
  })
  await page.addInitScript(() => { window.__noDiscover = true })
  await page.goto(process.argv[2] || 'http://127.0.0.1:10000/', {waitUntil: 'domcontentloaded'})
  for (let i = 0; i < 30 && !lobbyReady; i++) await page.waitForTimeout(2000)
  if (!lobbyReady) throw Error('Lobby did not load')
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
  await page.waitForTimeout(12000)
  await page.screenshot({path: `${outDir}/flow-servers.png`})

  await page.evaluate(() => console.log('PROBE_MARK_CLICK'))
  await page.mouse.click(581, 268)
  await page.waitForTimeout(10000)
  await page.mouse.click(581, 268)
  await page.waitForTimeout(25000)
  await page.evaluate(() => console.log('PROBE_MARK_END'))
  await page.screenshot({path: `${outDir}/flow-end.png`})
  fs.writeFileSync(`${outDir}/flow.log`, all.join('\n'))
  console.log('saved', all.length, 'lines')
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
