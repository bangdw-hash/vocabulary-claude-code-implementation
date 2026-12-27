// 아이콘 PNG 생성 (Playwright Chromium 사용)
import { chromium } from "playwright";
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, pad, radius] of [["icon-192", 192, 0, 0.18], ["icon-512", 512, 0, 0.18], ["maskable-512", 512, 0.12, 0], ["apple-touch-icon", 180, 0, 0]]) {
  await page.setViewportSize({ width: size, height: size });
  const s = size * (1 - pad * 2);
  await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;${pad ? "background:#4b3fbf" : ""}">
  <div style="width:${s}px;height:${s}px;background:#4b3fbf;border-radius:${s * radius}px;display:flex;flex-direction:column;align-items:center;justify-content:center;font:700 ${s * 0.34}px sans-serif;color:#fff;gap:${s * 0.04}px">
  <span style="line-height:1">Aa</span><span style="width:${s * 0.56}px;height:${s * 0.1}px;background:#fff176;border-radius:${s * 0.05}px"></span></div></body>`);
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true });
}
await browser.close();
