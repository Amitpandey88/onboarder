// Start-menu entry for the standalone browser workspace. Honor the user's
// server configuration and reuse an existing instance when it is running.
import { browserUrl, configPath, readSettings } from './core/server/config.js';
import { openInBrowser, startServer } from './core/server/index.js';
import { pidIsAlive, readPidFile } from './core/server/pidfile.js';
const configFile = configPath();
const pid = readPidFile(configFile);
if (pid && pidIsAlive(pid)) {
  openInBrowser(browserUrl(await readSettings(configFile)));
} else {
  await startServer({ configFile, openBrowser: true });
}
