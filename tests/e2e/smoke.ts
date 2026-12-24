import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.KITELAB_URL ?? 'http://127.0.0.1:7180/'
const executablePath = process.env.CHROME_PATH
const screenshotPath = resolve(process.env.SCREENSHOT_PATH ?? 'test-results/kitelab-preview.png')
if (!executablePath) {
  throw new Error('Set CHROME_PATH to an existing Chromium executable for the local smoke test')
}

const errors: string[] = []
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
})

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()} (${message.location().url ?? 'unknown'})`)
    }
  })
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`http ${response.status()}: ${response.url()}`)
  })
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('canvas', { timeout: 30_000 })
  // Allow Suspense config/font loads, Rapier initialization, and several physics frames.
  await page.waitForTimeout(6000)
  const details = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')
    return {
      title: document.title,
      canvasCount: document.querySelectorAll('canvas').length,
      canvasWidth: canvas?.width ?? 0,
      canvasHeight: canvas?.height ?? 0,
      bodyText: document.body.innerText.slice(0, 1000),
    }
  })
  await mkdir(dirname(screenshotPath), { recursive: true })
  await page.screenshot({ path: screenshotPath, fullPage: true })
  console.log(JSON.stringify({
    url,
    httpStatus: response?.status() ?? 0,
    ...details,
    screenshotPath,
    errors,
  }, null, 2))
  if (details.canvasCount < 1 || details.canvasWidth === 0 || details.canvasHeight === 0) {
    throw new Error('No sized WebGL canvas was rendered')
  }
  if (errors.length > 0) process.exitCode = 1
} finally {
  await browser.close()
}
