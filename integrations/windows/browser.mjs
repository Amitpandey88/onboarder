// Start-menu entry for the standalone browser workspace. Honor the user's
// server configuration and reuse an existing instance when it is running.
import { browserUrl, configPath, readSettings } from './core/server/config.js';
import { openInBrowser, startServer } from './core/server/index.js';
import { pidIsAlive, readPidFile } from './core/server/pidfile.js';

const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
const configIdx = args.indexOf('--config');
const configFile = configIdx !== -1 && args[configIdx + 1] ? args[configIdx + 1] : configPath();

const pid = readPidFile(configFile);
if (pid && pidIsAlive(pid)) {
  const url = browserUrl(await readSettings(configFile));
  if (!noOpen) openInBrowser(url);
  if (process.env.ONBOARDER_WEB_TRAY === '1') {
    process.stdout.write(`ONBOARDER_WEB_EXTERNAL ${url}\n`);
  }
} else {
  const started = await startServer({ configFile, openBrowser: !noOpen });
  const url = browserUrl(started.settings);
  process.stdout.write(`ONBOARDER_WEB_READY ${url}\n`);
}
