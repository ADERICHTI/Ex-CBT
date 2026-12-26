// Checks a candidate's HTML and CSS in a real browser (Chromium), with
// scripts and the network off.
import puppeteer from 'puppeteer-core'
import { runWebChecks } from './webChecks.js'
import { webDoc } from './webDoc.js'

let browser
async function open() {
  if (!browser?.connected) {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-first-run'],
    })
  }
  return browser
}

export async function runWeb({ source, checks }) {
  const context = await (await open()).createBrowserContext()
  try {
    const page = await context.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    await page.setJavaScriptEnabled(false)
    await page.setRequestInterception(true)
    page.on('request', (r) => (/^(data|about):/.test(r.url()) ? r.continue() : r.abort()))
    await page.goto('about:blank')
    await page.setContent(webDoc(source), { waitUntil: 'domcontentloaded', timeout: 10_000 })
    return { compile: null, runs: await page.evaluate(runWebChecks, checks) }
  } finally {
    await context.close().catch(() => {})
  }
}

export const closeBrowser = () => browser?.close()
