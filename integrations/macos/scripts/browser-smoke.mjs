import { checkAboutPages } from './check-about-ui.mjs';
import { checkSystemSettings } from './check-system-ui.mjs';
import { chromium } from 'playwright';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { root } from './setup.mjs';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = { views: [], errors: [] };
async function checkWebServerSettings(page, closeWithEscape = false) {
  await page.locator('#appearanceHeaderBtn').click();
  const settingsResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/settings' && response.request().method() === 'GET');
  await page.locator('#uiSettingsDialog #settingsServerBtn').click();
  assert.ok((await settingsResponse).ok());
  await page.getByRole('dialog', { name: 'Web server settings' }).waitFor();
  await page.locator('#serverDrawer #serverModeNote').filter({ hasText: /Local mode|Self-hosted/ }).waitFor();
  assert.equal(await page.locator('#uiSettingsDialog').isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'serverClose');
  if (closeWithEscape) {
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.closest('#serverDrawer')?.id), 'serverDrawer');
    await page.keyboard.press('Escape');
  } else {
    await page.locator('#serverClose').click();
  }
  await page.locator('#serverDrawer').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'appearanceHeaderBtn');
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto(process.env.ONBOARDER_BROWSER_SMOKE_URL || 'http://127.0.0.1:4329/');
  await page.locator('#homeDropzone').waitFor();
  report.systemSettings = await checkSystemSettings(page);
  assert.equal(await page.locator('#liquidGlassSetting').count(), 0);
  await page.locator('#motionSetting').selectOption('reduced');
  assert.equal(await page.evaluate(() => document.body.dataset.motion), 'reduced');
  await page.keyboard.press('Escape');
  report.browserAppearanceSettings = true;
  assert.equal(await page.locator('.topbar #serverBtn, #workspaceNav #serverNav').count(), 0);
  await checkWebServerSettings(page);

  const regression = new Function('return (' + await fs.readFile(path.resolve(root, '../../scripts/verify-mermaid-browser.mjs'), 'utf8') + ')')();
  report.diagrams = await regression(page);
  await page.locator('#pathInput').fill(path.resolve(root, '../../src'));
  await page.locator('#pathForm').evaluate(form => form.requestSubmit());
  await page.locator('#workspaceNav:not([hidden])').waitFor({ timeout: 60000 });
  await page.locator('#projectLoading[hidden]').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    window.__tooltipEvents = [];
    for (const name of ['pointerover', 'pointerout', 'focusin', 'focusout', 'scroll', 'resize']) document.addEventListener(name, event => { window.__tooltipEvents.push({ name, target: event.target.id || event.target.className || event.target.nodeName, related: event.relatedTarget?.id || event.relatedTarget?.className, hidden: document.querySelector('#workspaceTooltip').hidden }); if (window.__tooltipEvents.length > 60) window.__tooltipEvents.shift(); }, true);
  });
  await page.locator('#repoChip').hover(); await page.locator('#workspaceTooltip:not([hidden])').waitFor();
  assert.ok((await page.locator('#workspaceTooltip').textContent()).includes(path.resolve(root, '../../src')));
  await page.locator('#canvasContent').evaluate(el => el.dispatchEvent(new Event('scroll')));
  assert.equal(await page.locator('#workspaceTooltip').isVisible(), true);
  await page.locator('#pathInput').evaluate(el => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  assert.equal(await page.locator('#workspaceTooltip').isVisible(), true);
  await page.keyboard.press('Escape'); report.pathTooltip = true;
  await fs.mkdir(path.join(root, 'dist/qa'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'dist/qa/browser-light.png') });
  for (const view of ['explorer', 'graph', 'code', 'docs', 'intelligence', 'analysis', 'heatmap', 'insights', 'sbom', 'review', 'triage', 'diff', 'workflows', 'about']) {
    await page.locator(`#viewTabs [data-view="${view}"]`).click();
    await page.waitForFunction(v => document.querySelector(`#viewTabs [data-view="${v}"]`).classList.contains('is-active'), view);
    report.views.push(view);
  }
  report.about = await checkAboutPages(page);
  await page.locator('#viewTabs [data-view="explorer"]').click();
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#themeDark').check();
  await page.locator('#uiSettingsClose').click();
  await page.screenshot({ path: path.join(root, 'dist/qa/browser-dark.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#sidebarLayoutSetting').selectOption('horizontal');
  await page.locator('#uiSettingsClose').click();
  await page.locator('#navScrollRight').click();
  await page.waitForFunction(() => document.getElementById('workspaceNavItems').scrollLeft > 0);
  const scrollBeforeWheel = await page.locator('#workspaceNavItems').evaluate(el => el.scrollLeft);
  await page.locator('#workspaceNavItems').hover({ position: { x: 40, y: 20 } });
  await page.mouse.wheel(0, 500);
  await page.waitForFunction(previous => document.getElementById('workspaceNavItems').scrollLeft > previous, scrollBeforeWheel);
  await page.locator('#viewTabs [data-view="workflows"]').click();
  assert.equal(await page.locator('#viewTabs [data-view="workflows"]').getAttribute('aria-current'), 'page');
  await page.locator('#navScrollLeft').click();
  await checkWebServerSettings(page, true);
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#sidebarLayoutSetting').selectOption('vertical');
  await page.locator('#uiSettingsClose').click();
  assert.equal(await page.locator('#navScrollControls').isVisible(), false);
  report.horizontalNavOverflow = true;
  await page.locator('#navToggle').click();
  await page.screenshot({ path: path.join(root, 'dist/qa/browser-mobile-nav.png') });
  await page.locator('#viewTabs [data-view="review"]').click();
  await page.screenshot({ path: path.join(root, 'dist/qa/browser-mobile.png') });
  report.mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  report.navigationDrawerClosed = await page.evaluate(() => document.body.dataset.navOpen !== 'true');
  await checkWebServerSettings(page);
  report.webServerSettings = { home: true, horizontal: true, vertical: true };

  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#uiSettingsDialog[open]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.locator('#themeLight').check();
  assert.equal(await page.locator('#themeOptions svg').count(), 3);
  await page.locator('#settingsBtn').click(); await page.locator('#settingsDrawer:not([hidden])').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 700 });
  const brandControls = await page.locator('.brand').boundingBox();
  const toolbarControls = await page.locator('.topbar-right').boundingBox();
  const homeControl = await page.locator('.brand #projectHomeBtn').boundingBox();
  assert.ok(homeControl.x >= brandControls.x && homeControl.x + homeControl.width <= toolbarControls.x);
  await page.locator('#projectHomeBtn').click(); await page.locator('#homeDropzone').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: path.join(root, 'dist/qa/browser-home-mobile-0.1.1.png') });
  await page.locator('#aboutOnboarderBtn').click(); await page.locator('#aboutOnboarderDialog[open]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: path.join(root, 'dist/qa/about-mobile-0.1.5.png') });
  await page.locator('#aboutOnboarderClose').click(); report.mobileHomeAndSettings = true;
  await page.setViewportSize({ width: 320, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.locator('#aboutOnboarderBtn').click();
  await page.waitForFunction(() => /^Version \d/.test(document.getElementById('aboutOnboarderVersion').textContent));
  await page.locator('#aboutOnboarderClose').click();

  const currentUpdate = await page.evaluate(async () => (await fetch('/api/update')).json());
  let latestVersion = '9.9.9';
  let releaseStatus;
  const fixture = new Promise(resolve => { releaseStatus = resolve; });
  await page.route('**/api/update*', async route => {
    await fixture;
    await route.fulfill({ json: { ...currentUpdate, latestVersion, updateAvailable: true, upToDate: false } });
  });
  await page.reload();
  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#uiSettingsDialog[open]').waitFor();
  releaseStatus();
  await page.waitForFunction(() => document.getElementById('settingsUpdatesDetail').textContent.includes('9.9.9'));
  assert.equal(await page.locator('#updatePopup').isVisible(), false);
  assert.equal(await page.locator('#settingsUpdateDot').isVisible(), false);
  await page.locator('#uiSettingsClose').click();

  await page.locator('#updatePopup[open]').waitFor();
  assert.match(await page.locator('#updatePopupTitle').textContent(), /9\.9\.9/);
  assert.equal(await page.locator('#settingsUpdateDot').isVisible(), false);
  await page.locator('#updatePopupLater').click();
  await page.locator('#settingsUpdateDot').waitFor();
  await page.reload();
  await page.locator('#settingsUpdateDot').waitFor();
  assert.equal(await page.locator('#updatePopup').isVisible(), false);

  await page.locator('#appearanceHeaderBtn').click();
  await page.locator('#settingsUpdatesBtn').click();
  await page.locator('#updateDrawer:not([hidden])').waitFor();
  assert.equal(await page.locator('#settingsUpdateDot').isVisible(), false);
  assert.equal(await page.locator('#updateLatestVer').textContent(), 'v9.9.9');
  await page.locator('#updateClose').click();
  await page.reload();
  await page.waitForFunction(() => document.getElementById('settingsUpdatesDetail').textContent.includes('9.9.9'));
  assert.equal(await page.locator('#updatePopup').isVisible(), false);

  latestVersion = '9.9.10';
  await page.reload();
  await page.locator('#updatePopup[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#settingsUpdateDot').waitFor();

  latestVersion = '9.9.11';
  await page.reload();
  await page.locator('#updatePopup[open]').waitFor();
  await page.locator('#updatePopupDetails').click();
  await page.locator('#updateDrawer:not([hidden])').waitFor();
  assert.equal(await page.locator('#settingsUpdateDot').isVisible(), false);
  assert.equal(await page.locator('#updateLatestVer').textContent(), 'v9.9.11');
  report.updatePromptAndNotification = true;
  await fs.writeFile(path.join(root, 'dist/qa/browser-smoke.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length || report.mobileOverflow || !report.navigationDrawerClosed) throw new Error('Browser QA failed.');
} catch (error) {
  const page = browser.contexts()[0]?.pages()[0];
  if (page) { console.error(await page.evaluate(() => ({ active: document.activeElement?.id, hovered: [...document.querySelectorAll(':hover')].map(el => el.id || el.className), tip: document.querySelector('#workspaceTooltip')?.outerHTML, chip: document.querySelector('#repoChip')?.outerHTML, events: window.__tooltipEvents }))); await page.screenshot({ path: path.join(root, 'dist/qa/browser-ui-failure.png') }); }
  throw error;
} finally { await browser.close(); }
