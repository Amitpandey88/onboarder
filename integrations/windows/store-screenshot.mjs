import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged } from '../macos/scripts/packagedHarness.mjs';

const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarder-store-'));
const project = path.join(fixture, 'Atlas Notes');
const files = {
  'src/app.ts': "import { createNotebook } from './notebooks';\nimport { renderNotes } from './view';\nrenderNotes(createNotebook());\n",
  'src/notebooks.ts': "import { readNotes } from './storage';\nimport { findNotes } from './search';\nexport function createNotebook() { return findNotes(readNotes(), 'atlas'); }\n",
  'src/storage.ts': "export const readNotes = () => [{ title: 'Atlas', body: 'Plan the next field trip' }];\n",
  'src/search.ts': "export function findNotes(notes: {title: string}[], query: string) { return notes.filter(n => n.title.toLowerCase().includes(query)); }\n",
  'src/view.ts': "export const renderNotes = (notes: unknown[]) => console.log(notes);\n",
  'README.md': '# Atlas Notes\n\nA small local notebook for the Onboarder Store screenshot.\n',
};
await fs.mkdir(path.join(project, 'src'), { recursive: true });
for (const [name, source] of Object.entries(files)) await fs.writeFile(path.join(project, name), source);

const app = await launchPackaged(path.join(process.argv[2], 'runtime/Onboarder.exe'), [`--project=${project}`], {
  ...process.env, ONBOARDER_DESKTOP_TEST_HOME: path.join(fixture, 'profile'),
});
try {
  const page = await app.firstWindow();
  await page.locator('#workspaceNav:not([hidden])').waitFor();
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await page.waitForFunction(() => Boolean(document.querySelector('#canvasContent svg, #canvasContent .mm-cell')));
  // Capture composited renderer pixels without waiting for CSS animations.
  const { data } = await devtools.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const image = Buffer.from(data, 'base64');
  assert.ok(image.readUInt32BE(16) >= 1366 && image.readUInt32BE(20) >= 768, 'Store screenshot is too small');
  const output = 'integrations/windows/dist/qa/store';
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'onboarder-windows.png'), image);
} finally {
  await app.close();
  await fs.rm(fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
