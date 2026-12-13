'use strict'
// Compares the server-list screen for a guest and a logged-in account.
const {chromium} = require('playwright')
const fs = require('node:fs')

const outDir = 'tools/shots'
const url = process.argv[2] || 'http://127.0.0.1:10000/'
const mode = process.argv[3] || 'guest'

async function openPage(browser) {
  const page = await browser.newPage({viewport: {width: 1280, height: 760}})
  const logs = []
  page.on('console', msg => {
    const text = msg.text()
    if (/probe|error|Login|login|connect|Connect/i.test(text)) logs.push(`[console] ${text}`)
  })
  page.on('websocket', socket => {
    logs.push(`[ws] ${socket.url()}`)
    socket.on('socketerror', error => logs.push(`[ws-error] ${socket.url()} ${error}`))
    socket.on('close', () => logs.push(`[ws-close] ${socket.url()}`))
  })
  page.on('requestfailed', request => {
    if (/nadgames|websocket|servers/.test(request.url())) logs.push(`[failed] ${request.url()} ${request.failure()?.errorText}`)
  })
  await page.goto(url, {waitUntil: 'domcontentloaded'})
  await page.waitForTimeout(60000)
  await page.screenshot({path: `${outDir}/${mode}-start.png`})
  return {page, logs}
}

async function main() {
  fs.mkdirSync(outDir, {recursive: true})
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  const {page, logs} = await openPage(browser)
  if (mode === 'account') {
    await page.mouse.click(281, 524)
    await page.waitForTimeout(2000)
    await page.mouse.click(728, 296)
    await page.keyboard.type(process.env.PROBE_USER || '')
    await page.mouse.click(728, 335)
    await page.keyboard.type(process.env.PROBE_PASSWORD || '')
    await page.mouse.click(728, 376)
  } else {
    await page.mouse.click(476, 323)
  }
  await page.waitForTimeout(8000)
  await page.screenshot({path: `${outDir}/${mode}-servers.png`})

  // Refresh button on the server window.
  await page.mouse.click(765, 188)
  await page.waitForTimeout(5000)
  await page.screenshot({path: `${outDir}/${mode}-refresh.png`})

  // Europe row.
  await page.mouse.click(581, 329)
  await page.waitForTimeout(12000)
  await page.screenshot({path: `${outDir}/${mode}-clicked.png`})

  // Double click, then Enter as fallbacks.
  await page.mouse.dblclick(581, 329)
  await page.waitForTimeout(8000)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(15000)
  await page.screenshot({path: `${outDir}/${mode}-end.png`})
  console.log(logs.join('\n'))
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
