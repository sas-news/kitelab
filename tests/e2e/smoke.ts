import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { chromium, type Page } from 'playwright'

const url = process.env.KITELAB_URL ?? 'http://127.0.0.1:7180/'
const executablePath = process.env.CHROME_PATH
const screenshotPath = resolve(process.env.SCREENSHOT_PATH ?? 'test-results/kitelab-preview.png')
if (!executablePath) {
  throw new Error('Set CHROME_PATH to an existing Chromium executable for the local smoke test')
}

const errors: string[] = []
const watch = (page: Page, prefix: string): void => {
  page.on('pageerror', (error) => errors.push(`${prefix} pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`${prefix} console: ${message.text()} (${message.location().url ?? 'unknown'})`)
    }
  })
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${prefix} http ${response.status()}: ${response.url()}`)
  })
}

const canvasDetails = (page: Page) => page.evaluate(() => {
  const canvas = document.querySelector('canvas')
  return {
    title: document.title,
    canvasCount: document.querySelectorAll('canvas').length,
    canvasWidth: canvas?.width ?? 0,
    canvasHeight: canvas?.height ?? 0,
    bodyText: document.body.innerText.slice(0, 1000),
  }
})

const measureFps = (page: Page, duration = 1500) => page.evaluate(`new Promise((resolve) => {
  let frames = 0
  const start = performance.now()
  const tick = (now) => {
    frames += 1
    if (now - start >= ${duration}) resolve(frames * 1000 / (now - start))
    else requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})`)

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!
}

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
  watch(page, 'desktop')
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('canvas', { timeout: 30_000 })
  await page.waitForTimeout(6000)
  const details = await canvasDetails(page)
  await mkdir(dirname(screenshotPath), { recursive: true })
  await page.screenshot({ path: screenshotPath, fullPage: true })

  // Warm every mode before comparing them, then alternate to reduce warmup/order bias.
  await page.keyboard.press('f')
  await page.waitForTimeout(200)
  await page.keyboard.press('f')
  await page.keyboard.press('m')
  await page.waitForTimeout(200)
  await page.keyboard.press('m')
  await page.waitForTimeout(1000)
  const defaultSamples = [await measureFps(page)]

  const flowPath = join(dirname(screenshotPath), 'kitelab-flow.png')
  await page.keyboard.press('f')
  await page.waitForTimeout(300)
  const flowSamples = [await measureFps(page)]
  await page.screenshot({ path: flowPath, fullPage: true })
  await page.keyboard.press('f')

  const windTogglePath = join(dirname(screenshotPath), 'kitelab-wind-toggle.png')
  await page.keyboard.press('m')
  await page.waitForTimeout(300)
  const windOffSamples = [await measureFps(page)]
  await page.screenshot({ path: windTogglePath, fullPage: true })
  await page.keyboard.press('m')

  defaultSamples.push(await measureFps(page))
  await page.keyboard.press('f')
  flowSamples.push(await measureFps(page))
  await page.keyboard.press('f')
  await page.keyboard.press('m')
  windOffSamples.push(await measureFps(page))
  await page.keyboard.press('m')

  const helpPath = join(dirname(screenshotPath), 'kitelab-help.png')
  const selfTestPath = join(dirname(screenshotPath), 'kitelab-selftest.png')
  await page.keyboard.press('c')
  await page.waitForTimeout(400)
  await page.screenshot({ path: helpPath, fullPage: true })
  await page.keyboard.press('c')
  await page.keyboard.press('u')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: selfTestPath, fullPage: true })

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  watch(mobile, 'mobile')
  const mobileResponse = await mobile.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await mobile.waitForSelector('canvas', { timeout: 30_000 })
  await mobile.waitForTimeout(6000)
  const mobileDetails = await canvasDetails(mobile)
  const mobileMainPath = join(dirname(screenshotPath), 'kitelab-mobile.png')
  const mobileHelpPath = join(dirname(screenshotPath), 'kitelab-mobile-help.png')
  await mobile.screenshot({ path: mobileMainPath, fullPage: true })
  await mobile.keyboard.press('c')
  await mobile.waitForTimeout(400)
  await mobile.screenshot({ path: mobileHelpPath, fullPage: true })

  console.log(JSON.stringify({
    url,
    httpStatus: response?.status() ?? 0,
    ...details,
    approximateFps: Number(median(defaultSamples).toFixed(1)),
    approximateFpsFlow: Number(median(flowSamples).toFixed(1)),
    approximateFpsWindOff: Number(median(windOffSamples).toFixed(1)),
    fpsSamples: {
      default: defaultSamples.map((value) => Number(value.toFixed(1))),
      flow: flowSamples.map((value) => Number(value.toFixed(1))),
      windOff: windOffSamples.map((value) => Number(value.toFixed(1))),
    },
    screenshotPath,
    flowPath,
    windTogglePath,
    helpPath,
    selfTestPath,
    mobile: {
      httpStatus: mobileResponse?.status() ?? 0,
      ...mobileDetails,
      mobileMainPath,
      mobileHelpPath,
    },
    errors,
  }, null, 2))
  if (details.canvasCount < 1 || details.canvasWidth === 0 || details.canvasHeight === 0) {
    throw new Error('No sized desktop WebGL canvas was rendered')
  }
  if (mobileDetails.canvasCount < 1 || mobileDetails.canvasWidth === 0 || mobileDetails.canvasHeight === 0) {
    throw new Error('No sized mobile WebGL canvas was rendered')
  }
  if (errors.length > 0) process.exitCode = 1
} finally {
  await browser.close()
}
