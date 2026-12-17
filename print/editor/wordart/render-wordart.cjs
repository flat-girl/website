// Render the pinned wordart-on-demand CSS with the project's browser tooling.
// Requests on stdin share one Chrome session when building a whole gallery.
const { chromium } = require('../../../web/node_modules/playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createInterface } = require('node:readline');

const css = path.resolve(__dirname, '../../../.local/wordart-on-demand/css/style.css');
const viewport = { width: 2048, height: 1536 };
async function main() {
  await fs.access(css).catch(() => { throw Error('Run print/editor/wordart/setup-wordart.sh from the repository root first.'); });
  const browser = await chromium.launch({channel: 'chrome'});
  try {
    const page = await browser.newPage({viewport});
    await page.goto(pathToFileURL(css).href);
    await page.setContent('<div class="stage"><div class="container"><div id="art"><span class="text"></span></div></div></div>');
    await page.addStyleTag({url: pathToFileURL(css).href});
    await page.addStyleTag({content: '.stage .container {position:absolute; left:50%; top:50%; padding:0; height:auto; width:max-content; transform:translate(-50%,-50%)}'});
    for await (const line of createInterface({input:process.stdin})) {
      const {style, text} = JSON.parse(line);
      const nominalSize = await page.evaluate(async ({style, text}) => {
        const el = document.querySelector('#art');
        el.className = 'wordart ' + style;
        el.firstChild.textContent = text;
        el.firstChild.dataset.text = text;
        el.style.fontSize = '300px';
        await document.fonts.ready;
        const rect = el.getBoundingClientRect();
        const size = Math.min(300, 300 * 1450 / Math.max(1, rect.width), 300 * 1000 / Math.max(1, rect.height));
        el.style.fontSize = size + 'px';
        return size;
      }, {style, text});
      const png = await page.screenshot({omitBackground:true});
      const result = await page.evaluate(async (base64) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + base64;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width; canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const {data} = ctx.getImageData(0, 0, img.width, img.height);
        let left = img.width, right = -1, top = img.height, bottom = -1;
        for (let y=0; y<img.height; y++) {
          for (let x=0; x<img.width; x++) {
            if (!data[(y*img.width+x)*4+3]) continue;
            left = Math.min(x,left); right = Math.max(x,right);
            top = Math.min(y,top); bottom = Math.max(y,bottom);
          }
        }
        if (right < left) throw Error('The headline contains no visible lettering.');
        if (!left || !top || right === img.width-1 || bottom === img.height-1) throw Error('The lettering falls outside the capture area.');
        canvas.width = right-left+1; canvas.height = bottom-top+1;
        ctx.drawImage(img, -left, -top);
        return {width:canvas.width, height:canvas.height, src:canvas.toDataURL('image/png')};
      }, png.toString('base64'));
      process.stdout.write(JSON.stringify({...result, nominalSize}) + '\n');
    }
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e.message); process.exitCode=1; });
