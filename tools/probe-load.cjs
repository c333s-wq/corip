'use strict'
const {chromium} = require('playwright')

async function main() {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  })
  const page = await browser.newPage({viewport: {width: 1280, height: 760}})
  page.on('console', msg => console.log('[console]', msg.type(), msg.text().slice(0, 300)))
  page.on('pageerror', error => console.log('[pageerror]', error.message))
  page.on('requestfailed', request => console.log('[failed]', request.url(), request.failure()?.errorText))
  await page.goto(process.argv[2] || 'http://127.0.0.1:10000/', {waitUntil: 'domcontentloaded'})
  await page.waitForTimeout(60000)
  await page.screenshot({path: 'tools/shots/load.png'})
  console.log('[status]', await page.evaluate(() => document.querySelector('#status')?.textContent))
  await browser.close()
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
