// Renders the PNG icons from the SVG sources with headless Chrome (ImageMagick's SVG renderer mangles them).
// Usage: node tools/render_icons.mjs   (CHROME=/path/to/chrome if not /usr/bin/google-chrome)
//   app/icons/icon.svg      -> icon-192.png, icon-512.png (rounded, transparent corners)
//   assets/icon-square.svg  -> icon-maskable-512.png, apple-touch-icon.png (full bleed)
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const jobs = [
  ["app/icons/icon.svg", "app/icons/icon-192.png", 192],
  ["app/icons/icon.svg", "app/icons/icon-512.png", 512],
  ["assets/icon-square.svg", "app/icons/icon-maskable-512.png", 512],
  ["assets/icon-square.svg", "app/icons/apple-touch-icon.png", 180],
];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
for (const [src, out, size] of jobs) {
  const svg = fs.readFileSync(src, "utf8").replace("<svg ", `<svg width="${size}" height="${size}" `);
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  console.log(out);
}
await browser.close();
