// Render crisp Inno Setup light/dark wizard artwork and MSIX Store icons from onboarder-mark.svg.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '../..');
const requireDesktop = createRequire(path.join(project, 'integrations/macos/package.json'));
const { chromium } = requireDesktop('playwright');

const svgPath = path.join(project, 'public/assets/onboarder-mark.svg');
const svg = await fs.readFile(svgPath, 'utf8');

const assetsDir = path.join(here, 'dist/assets');
const msixAssetsDir = path.join(here, 'dist/msix-assets');
await fs.mkdir(assetsDir, { recursive: true });
await fs.mkdir(msixAssetsDir, { recursive: true });

async function launchBrowser() {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
    } catch {}
  }
  throw new Error('Could not launch Edge or Chromium to render Windows assets.');
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  async function renderPng(outPath, width, height, html, omitBackground = false) {
    await page.setViewportSize({ width, height });
    await page.setContent(html);
    await page.screenshot({ path: outPath, omitBackground });
  }

  for (const [theme, bg, fg, muted, border, accent] of [
    ['light', '#f7f4ed', '#2a2721', '#57503f', '#cfc6b4', '#2e5d43'],
    ['dark', '#211e19', '#ece7db', '#c9c2b2', '#3a352d', '#8fbd9f'],
  ]) {
    await renderPng(
      path.join(assetsDir, `wizard-${theme}.png`),
      328,
      628,
      `<style>
        *{box-sizing:border-box}
        html,body{margin:0;width:328px;height:628px;background:${bg};color:${fg};font-family:"Segoe UI",sans-serif;overflow:hidden}
        .wrap{height:100%;padding:42px 30px;display:flex;flex-direction:column;justify-content:space-between;border-right:1px solid ${border}}
        .mark{width:84px;height:84px;border-radius:16px;display:grid;place-items:center;border:1px solid ${border};background:${theme === 'dark' ? '#2b2721' : '#fffdf7'}}
        .mark svg{width:58px;height:58px;display:block}
        .kicker{margin:26px 0 8px;font:600 11px/1.3 Consolas,monospace;letter-spacing:1.4px;color:${accent}}
        h1{margin:0;font:600 32px/1.15 Georgia,serif;letter-spacing:-0.6px}
        p{margin:12px 0 0;font:13px/1.55 "Segoe UI",sans-serif;color:${muted}}
        .foot{font:11px/1.5 Consolas,monospace;color:${muted};border-top:1px solid ${border};padding-top:14px}
      </style>
      <div class="wrap">
        <div>
          <div class="mark">${svg}</div>
          <div class="kicker">ONBOARDER</div>
          <h1>Understand<br>your code.</h1>
          <p>Repository maps, change review, AI workflows, and integrated Windows terminals.</p>
        </div>
        <div class="foot">Runs locally · MIT licensed</div>
      </div>`,
    );

    await renderPng(
      path.join(assetsDir, `wizard-small-${theme}.png`),
      110,
      116,
      `<style>
        html,body{margin:0;width:110px;height:116px;background:transparent;display:grid;place-items:center}
        .badge{width:92px;height:92px;border-radius:18px;border:1px solid ${border};background:${theme === 'dark' ? '#2b2721' : '#fffdf7'};display:grid;place-items:center}
        svg{width:64px;height:64px;display:block}
      </style><div class="badge">${svg}</div>`,
      true,
    );
  }

  for (const [name, w, h, pad] of [
    ['StoreLogo.png', 50, 50, 4],
    ['Square44x44Logo.png', 44, 44, 3],
    ['Square150x150Logo.png', 150, 150, 22],
  ]) {
    await renderPng(
      path.join(msixAssetsDir, name),
      w,
      h,
      `<style>
        html,body{margin:0;width:${w}px;height:${h}px;background:transparent;display:grid;place-items:center}
        svg{width:${w - pad * 2}px;height:${h - pad * 2}px;display:block}
      </style>${svg}`,
      true,
    );
  }

  await renderPng(
    path.join(msixAssetsDir, 'Wide310x150Logo.png'),
    310,
    150,
    `<style>
      html,body{margin:0;width:310px;height:150px;background:#f7f4ed;color:#2a2721;font-family:"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;gap:18px}
      svg{width:76px;height:76px;display:block;flex:none}
      strong{display:block;font:600 28px/1.1 Georgia,serif}
      span{display:block;margin-top:4px;font:11px Consolas,monospace;color:#57503f}
    </style>${svg}<div><strong>Onboarder</strong><span>Understand code · Review changes</span></div>`,
  );
  console.log('Generated Windows installer and MSIX assets.');
} finally {
  await browser.close();
}
