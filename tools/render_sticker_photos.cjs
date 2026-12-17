// Start the web dev server, then run: node tools/render_sticker_photos.cjs [base-url]
const { mkdir, writeFile } = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require(require.resolve('playwright', { paths: [path.join(__dirname, '../web')] }))

const baseUrl = process.argv[2] || 'http://127.0.0.1:3000'
const output = path.join(__dirname, '../images/raw')
const stickers = [
  { route: '/flat-girl-sticker', file: 'flat-girl-holographic-sticker.png', x: 7, y: 19.9, size: 'width:88%; height:88%' },
  { route: '/couch-sticker', file: 'couch-glitter-sticker.png', x: 22, y: 32, size: 'width:88.3%; height:auto; transform:none !important' },
]

async function render(page, sticker) {
  await page.goto(new URL(sticker.route, baseUrl).href, { waitUntil: 'networkidle' })
  await page.locator('#sticker-x').fill(String(sticker.x))
  await page.locator('#sticker-y').fill(String(sticker.y))
  const art = page.locator('.stage svg.sticker')
  await art.waitFor()
  // SVG <image> has no decode() of its own. Check each linked layer before capture.
  await art.evaluate(async svg => {
    const urls = new Set([...svg.querySelectorAll('image')].map(layer => layer.href.baseVal))
    await Promise.all([...urls].map(url => {
      const image = new Image()
      image.src = url
      return image.decode()
    }))
  })
  if (sticker.route === '/couch-sticker') {
    // The original photo put these translucent ink layers on white. Give only
    // the physical sticker that backing, inside its existing die-cut mask.
    await art.evaluate(svg => {
      const cutline = svg.querySelector('mask[id$="-cut"] image')
      // Composite the backing after the proof's color-burn blend resolves.
      svg.querySelector(':scope > g[mask]').before(cutline.cloneNode())
    })
  }
  await page.addStyleTag({ content: `
    html, body, #__nuxt, main.preview, .preview .stage { background: transparent !important }
    body { visibility: hidden }
    .preview .stage { visibility: visible }
    main.preview { margin: 0; width: 512px }
    .preview h1, .preview .controls { display: none }
    .preview .stage { position: fixed; inset: 0 auto auto 0; width: 512px; height: 512px; max-height: none }
    .preview .stage > .proof { width: 100%; height: 100%; display: grid; place-items: center }
    .stage svg.sticker { ${sticker.size}; filter: none !important }
  ` })
  const png = await page.locator('.stage').screenshot({ omitBackground: true, scale: 'device' })
  if (png.readUInt32BE(16) !== 2048 || png.readUInt32BE(20) !== 2048) {
    throw new Error(`Unexpected capture dimensions for ${sticker.file}`)
  }
  return png
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 820 }, deviceScaleFactor: 4 })
    const photos = []
    for (const sticker of stickers) photos.push(await render(page, sticker))
    await mkdir(output, { recursive: true })
    for (const [index, sticker] of stickers.entries()) {
      await writeFile(path.join(output, sticker.file), photos[index])
      console.log(sticker.file)
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
