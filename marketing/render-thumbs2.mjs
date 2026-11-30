// Renders the thumbnails from thumbs2.html:
//   marketing/thumb-promo.png and thumb-demo.png (YouTube, 1280x720), thumb-devpost.png (1500x1000)
import { chromium } from "file:///C:/Users/johnk/Desktop/Projects/recon-promo/node_modules/playwright/index.mjs";

const here = new URL(".", import.meta.url);
const file = (name) => new URL(name, here).pathname.replace(/^\/(\w:)/, "$1");
const browser = await chromium.launch({ channel: "chrome", args: ["--hide-scrollbars", "--force-color-profile=srgb", "--allow-file-access-from-files"] });
const sizes = { promo: [1280, 720], demo: [1280, 720], devpost: [1500, 1000] };
for (const [v, [width, height]] of Object.entries(sizes)) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(new URL(`thumbs2.html?v=${v}`, here).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: file(`thumb-${v}.png`) });
  await page.close();
}
await browser.close();
console.log("thumbnails rendered");
