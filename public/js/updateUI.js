// The Updates drawer, update prompt, and Settings notification.
//
// Like `serverSettings.js`, all DOM lookups stay inside `createUpdateDrawer`
// so this module stays importable and unit-testable from Node without a browser.
import { installMethodLabel } from '../../shared/update.js';
import { desktopHost } from './desktopHost.js';
import { fetchUpdateStatus, restartOnboarderServer, streamSelfUpdate, updateServerSettings, waitForServerHealth, } from './api.js';
const UPDATE_RECEIPT = 'onboarder.updateNotice';
function $(id) {
    return document.getElementById(id);
}
function isFocusedInside(el) {
    return Boolean(document.activeElement && el.contains(document.activeElement));
}
export function summarizeUpdateView(status, options) {
    const opts = options || {};
    if (opts.busy) {
        return {
            badgeText: 'Updating…',
            badgeTone: 'available',
            buttonLabel: 'Updating…',
            buttonTitle: 'Installing Onboarder update…',
            dotClass: 'update-dot is-checking',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (opts.updatedVersion) {
        return {
            badgeText: `Updated to v${opts.updatedVersion}`,
            badgeTone: 'ok',
            buttonLabel: `Restart · v${opts.updatedVersion}`,
            buttonTitle: `Updated to v${opts.updatedVersion}. Restart the server to load it.`,
            dotClass: 'update-dot is-available',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (!status) {
        return {
            badgeText: 'Not checked',
            badgeTone: 'muted',
            buttonLabel: 'Updates',
            buttonTitle: 'Check for Onboarder updates',
            dotClass: 'update-dot',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (status.updateAvailable && status.latestVersion) {
        const dismissed = opts.dismissedVersion === status.latestVersion;
        return {
            badgeText: `v${status.latestVersion} available`,
            badgeTone: 'available',
            buttonLabel: `Update · v${status.latestVersion}`,
            buttonTitle: `Onboarder v${status.latestVersion} is available (installed: v${status.currentVersion})`,
            dotClass: 'update-dot is-available',
            bannerVisible: !dismissed,
            bannerTitle: `Onboarder v${status.latestVersion} is available`,
            bannerText: `You are running v${status.currentVersion}.`,
        };
    }
    if (status.error) {
        return {
            badgeText: 'Check failed',
            badgeTone: 'warn',
            buttonLabel: `v${status.currentVersion}`,
            buttonTitle: `Current version v${status.currentVersion} (${status.error})`,
            dotClass: 'update-dot is-error',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (status.checkDisabled && !status.latestVersion) {
        return {
            badgeText: 'Auto-check off',
            badgeTone: 'muted',
            buttonLabel: `v${status.currentVersion}`,
            buttonTitle: `Onboarder v${status.currentVersion} — automatic checks are disabled`,
            dotClass: 'update-dot',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    return {
        badgeText: 'Up to date',
        badgeTone: 'ok',
        buttonLabel: `v${status.currentVersion}`,
        buttonTitle: `Onboarder v${status.currentVersion} is up to date`,
        dotClass: 'update-dot is-current',
        bannerVisible: false,
        bannerTitle: '',
        bannerText: '',
    };
}
export function summarizeDesktopUpdateView(status, options) {
    const system = status?.platform === 'windows-app' ? 'Windows' : 'Mac';
    const opts = options || {};
    if (opts.busy) {
        const pct = opts.progress?.phase === 'downloading' && typeof opts.progress.percent === 'number'
            ? ` (${opts.progress.percent}%)`
            : '';
        return {
            badgeText: `Updating${pct}…`,
            badgeTone: 'available',
            buttonLabel: `Updating${pct}…`,
            buttonTitle: opts.progress?.message || 'Downloading and verifying desktop update…',
            dotClass: 'update-dot is-checking',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (status?.updateReadyToRestart && status.pendingVersion) {
        return {
            badgeText: `Restart for v${status.pendingVersion}`,
            badgeTone: 'ok',
            buttonLabel: `Restart · v${status.pendingVersion}`,
            buttonTitle: `Onboarder v${status.pendingVersion} is installed. Restart to launch the new version.`,
            dotClass: 'update-dot is-available',
            bannerVisible: true,
            bannerTitle: `Onboarder v${status.pendingVersion} is ready`,
            bannerText: 'Restart Onboarder for Mac to finish applying the update.',
        };
    }
    if (!status) {
        return {
            badgeText: 'Not checked',
            badgeTone: 'muted',
            buttonLabel: 'Updates',
            buttonTitle: 'Check for desktop updates',
            dotClass: 'update-dot',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (status.updateAvailable && status.latestVersion) {
        const dismissed = opts.dismissedVersion === status.latestVersion || status.dismissedVersion === status.latestVersion;
        const channelNote = status.channel === 'preview' ? ' (preview)' : '';
        return {
            badgeText: `v${status.latestVersion} available`,
            badgeTone: 'available',
            buttonLabel: `Update · v${status.latestVersion}`,
            buttonTitle: `Onboarder for ${system} v${status.latestVersion}${channelNote} is available (installed: v${status.currentVersion})`,
            dotClass: 'update-dot is-available',
            bannerVisible: !dismissed,
            bannerTitle: `Onboarder for ${system} v${status.latestVersion}${channelNote} is available`,
            bannerText: `Installed: v${status.currentVersion}${status.assetName ? ' · ' + status.assetName : ''}.`,
        };
    }
    if (status.error) {
        return {
            badgeText: 'Check failed',
            badgeTone: 'warn',
            buttonLabel: `v${status.currentVersion}`,
            buttonTitle: `Onboarder for ${system} v${status.currentVersion} (${status.error})`,
            dotClass: 'update-dot is-error',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    if (status.checkDisabled && !status.latestVersion) {
        return {
            badgeText: 'Auto-check off',
            badgeTone: 'muted',
            buttonLabel: `v${status.currentVersion}`,
            buttonTitle: `Onboarder for ${system} v${status.currentVersion} — automatic checks are disabled`,
            dotClass: 'update-dot',
            bannerVisible: false,
            bannerTitle: '',
            bannerText: '',
        };
    }
    return {
        badgeText: 'Up to date',
        badgeTone: 'ok',
        buttonLabel: `${system} v${status.currentVersion}`,
        buttonTitle: `Onboarder for ${system} v${status.currentVersion} is up to date`,
        dotClass: 'update-dot is-current',
        bannerVisible: false,
        bannerTitle: '',
        bannerText: '',
    };
}
function formatBytes(bytes) {
    if (!bytes || bytes <= 0)
        return '';
    if (bytes >= 1024 * 1024)
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024)
        return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
}
export function createUpdateDrawer(options) {
    const opts = options || {};
    const toast = typeof opts.toast === 'function' ? opts.toast : (..._args) => { };
    const onOpenOther = typeof opts.onBeforeOpen === 'function' ? opts.onBeforeOpen : () => { };
    const host = desktopHost();
    const dom = {};
    [
        'appearanceHeaderBtn', 'settingsUpdateDot', 'settingsUpdatesDetail', 'aboutOnboarderVersion',
        'updatePopup', 'updatePopupTitle', 'updatePopupText', 'updatePopupDetails', 'updatePopupLater',
        'updateDrawer', 'updateScrim', 'updateClose', 'updateDrawerNote',
        'updateBadge', 'updateCheckedAt', 'updateCurrentVer', 'updateLatestVer',
        'updateMethod', 'updateMethodLabel', 'updateNodeInfo', 'updateRuntimeLabel',
        'updateProgress', 'updateNotice',
        'updateCheckBtn', 'updateInstallBtn', 'updateRestartBtn',
        'updateManualBox', 'updateManualCmd', 'updateManualLabel', 'updateCopyCmd',
        'updateConsoleWrap', 'updateConsole', 'updateConsoleVerdict',
        'updateLinks', 'updateReleaseLink', 'updateNpmLink',
        'updateNotesWrap', 'updateNotesBody', 'updateAutoCheck', 'updatePrivacyNote',
    ].forEach((id) => (dom[id] = $(id)));
    let current = null;
    let desktopStatus = null;
    let desktopProgress = null;
    let lastLoggedPhase = '';
    let lastLoggedQuarter = -1;
    let busy = false;
    let restarting = false;
    let updatedVersion = null;
    let canRestartNow = false;
    let receipt = null;
    if (!host) {
        try {
            const saved = JSON.parse(localStorage.getItem(UPDATE_RECEIPT) || 'null');
            if (typeof saved?.version === 'string' && ['later', 'viewed'].includes(saved.action))
                receipt = saved;
        }
        catch { /* Storage can be disabled. */ }
    }
    let availableVersion = null;
    function receiptFor(version) {
        if (desktopStatus?.viewedVersion === version)
            return 'viewed';
        if (receipt?.version === version)
            return receipt.action;
        if (desktopStatus?.dismissedVersion === version)
            return 'later';
        return null;
    }
    function rememberUpdate(action) {
        if (!availableVersion || receiptFor(availableVersion) === action)
            return;
        receipt = { version: availableVersion, action };
        if (host) {
            void host.update('dismiss', { version: availableVersion, viewed: action === 'viewed' }).catch(() => { });
        }
        else {
            try {
                localStorage.setItem(UPDATE_RECEIPT, JSON.stringify(receipt));
            }
            catch { /* Storage can be disabled. */ }
        }
    }
    function presentUpdate() {
        const action = availableVersion ? receiptFor(availableVersion) : null;
        const postponed = action === 'later';
        const settingsLabel = postponed ? 'Settings, update available' : 'Settings';
        dom.settingsUpdateDot.hidden = !postponed;
        dom.appearanceHeaderBtn.setAttribute('aria-label', settingsLabel);
        dom.appearanceHeaderBtn.dataset.tooltip = settingsLabel;
        if (!availableVersion || action || !dom.updateDrawer.hidden) {
            if (dom.updatePopup.open)
                dom.updatePopup.close();
            return;
        }
        if (dom.updatePopup.open || document.body.dataset.ready !== 'true')
            return;
        if (document.querySelector('dialog[open], .drawer:not([hidden]), #projectLoading:not([hidden])'))
            return;
        dom.updatePopup.showModal();
    }
    function showUpdateStatus(view, version) {
        availableVersion = version;
        dom.settingsUpdatesDetail.textContent = view.buttonTitle;
        if (version) {
            dom.updatePopupTitle.textContent = view.bannerTitle;
            dom.updatePopupText.textContent = view.bannerText;
            if (!dom.updateDrawer.hidden)
                rememberUpdate('viewed');
        }
        presentUpdate();
    }
    const visibilityObserver = new window.MutationObserver(presentUpdate);
    visibilityObserver.observe(document.body, { attributeFilter: ['data-ready'] });
    document.querySelectorAll('.drawer, #projectLoading').forEach(element => {
        visibilityObserver.observe(element, { attributeFilter: ['hidden'] });
    });
    document.addEventListener('close', presentUpdate, true);
    if (host) {
        dom.updateDrawerNote.textContent = host.platform === 'win32' ? 'Check GitHub Releases for Windows installers. Open the verified installer to update.' : 'Check GitHub Releases for new Onboarder for Mac versions, verify checksums and code signatures, and install updates in place.';
        dom.updateMethodLabel.textContent = 'Distribution';
        dom.updateRuntimeLabel.textContent = 'Platform';
        dom.updatePrivacyNote.textContent = host.platform === 'win32' ? 'Windows installers are checked against the published SHA-256 before saving.' : 'Only reads public release metadata from github.com. Downloads are SHA-256 and code-signature verified before installation.';
    }
    function setNotice(text, cls = '') {
        dom.updateNotice.className = 'drawer-status' + (cls ? ' ' + cls : '');
        dom.updateNotice.textContent = text;
    }
    function appendLog(line) {
        dom.updateConsoleWrap.hidden = false;
        dom.updateConsole.textContent = dom.updateConsole.textContent
            ? `${dom.updateConsole.textContent}\n${line}`
            : line;
        dom.updateConsole.scrollTop = dom.updateConsole.scrollHeight;
    }
    function renderDesktop() {
        const view = summarizeDesktopUpdateView(desktopStatus, {
            busy: busy || restarting,
            progress: desktopProgress,
        });
        dom.updateBadge.textContent = view.badgeText;
        dom.updateBadge.className = `update-status-pill is-${view.badgeTone}`;
        if (desktopStatus?.currentVersion) {
            dom.aboutOnboarderVersion.textContent = `Version ${desktopStatus.currentVersion} · Core ${desktopStatus.coreVersion}`;
        }
        showUpdateStatus(view, !busy && !restarting && desktopStatus?.updateAvailable && !desktopStatus.updateReadyToRestart
            ? desktopStatus.latestVersion : null);
        if (desktopProgress && busy) {
            dom.updateProgress.hidden = false;
            if (typeof desktopProgress.percent === 'number') {
                dom.updateProgress.max = 100;
                dom.updateProgress.value = desktopProgress.percent;
            }
            else {
                dom.updateProgress.removeAttribute('value');
            }
        }
        else {
            dom.updateProgress.hidden = true;
        }
        if (!desktopStatus)
            return;
        dom.updateCurrentVer.textContent = `${host?.platform === 'win32' ? 'Windows' : 'Mac'} v${desktopStatus.currentVersion}`;
        dom.updateLatestVer.textContent = desktopStatus.latestVersion ? `v${desktopStatus.latestVersion}` : 'unavailable';
        const buildKind = desktopStatus.signedForDistribution ? 'Signed .app' : 'Preview build';
        const sizeText = formatBytes(desktopStatus.assetSize);
        dom.updateMethod.textContent = sizeText ? `${buildKind} · ${sizeText}` : buildKind;
        dom.updateNodeInfo.textContent = `${desktopStatus.arch} · core v${desktopStatus.coreVersion}`;
        dom.updateCheckedAt.textContent = desktopStatus.checkedAt
            ? `${desktopStatus.fromCache ? 'Cached · ' : ''}${new Date(desktopStatus.checkedAt).toLocaleString()}`
            : '';
        dom.updateAutoCheck.checked = desktopStatus.autoCheckEnabled && !desktopStatus.optedOutByEnv;
        dom.updateAutoCheck.disabled = desktopStatus.optedOutByEnv;
        dom.updateCheckBtn.disabled = busy || restarting;
        const canInstallOrDownload = Boolean(desktopStatus.updateAvailable
            && !desktopStatus.updateReadyToRestart
            && (desktopStatus.canAutoUpdate || desktopStatus.canDownloadInstaller));
        dom.updateInstallBtn.hidden = !canInstallOrDownload;
        dom.updateInstallBtn.disabled = busy || restarting;
        if (desktopStatus.latestVersion) {
            dom.updateInstallBtn.textContent = desktopStatus.canAutoUpdate
                ? `Download & update to v${desktopStatus.latestVersion}`
                : `Download v${desktopStatus.latestVersion} installer`;
        }
        dom.updateRestartBtn.hidden = !desktopStatus.updateReadyToRestart;
        dom.updateRestartBtn.disabled = restarting;
        dom.updateRestartBtn.textContent = 'Restart Onboarder';
        dom.updateManualBox.hidden = true;
        dom.updateLinks.hidden = !desktopStatus.releaseUrl;
        if (desktopStatus.releaseUrl) {
            dom.updateReleaseLink.href = desktopStatus.releaseUrl;
            dom.updateReleaseLink.textContent = 'Release notes on GitHub ↗';
            dom.updateReleaseLink.hidden = false;
        }
        dom.updateNpmLink.hidden = true;
        dom.updateNotesWrap.hidden = !desktopStatus.releaseNotes;
        if (desktopStatus.releaseNotes)
            dom.updateNotesBody.textContent = desktopStatus.releaseNotes;
        if (!busy && !restarting) {
            if (desktopStatus.error) {
                setNotice(desktopStatus.error, 'err');
            }
            else if (desktopStatus.updateReadyToRestart) {
                setNotice(`Onboarder v${desktopStatus.pendingVersion} is verified and installed. Restart Onboarder to load it.`, 'ok');
            }
            else if (desktopStatus.downloadedInstallerPath) {
                setNotice(`Verified installer saved to ${desktopStatus.downloadedInstallerPath}.`, 'ok');
            }
            else if (desktopStatus.updateAvailable && !desktopStatus.canAutoUpdate && desktopStatus.installReason) {
                setNotice(desktopStatus.installReason, '');
            }
            else if (desktopStatus.updateAvailable) {
                setNotice(`Ready to update from v${desktopStatus.currentVersion} to v${desktopStatus.latestVersion}.`, 'ok');
            }
            else if (desktopStatus.optedOutByEnv) {
                setNotice('Update checks are disabled via ONBOARDER_NO_UPDATE_CHECK. Click "Check now" to check manually.', '');
            }
            else if (desktopStatus.checkDisabled && !desktopStatus.latestVersion) {
                setNotice('Automatic update checks are disabled. Click "Check now" to check on demand.', '');
            }
            else {
                setNotice('');
            }
        }
    }
    function renderWeb() {
        const view = summarizeUpdateView(current, { busy: busy || restarting, updatedVersion });
        dom.updateBadge.textContent = view.badgeText;
        dom.updateBadge.className = `update-status-pill is-${view.badgeTone}`;
        if (current?.currentVersion)
            dom.aboutOnboarderVersion.textContent = `Version ${current.currentVersion}`;
        showUpdateStatus(view, !busy && !restarting && !updatedVersion && current?.updateAvailable ? current.latestVersion : null);
        if (!current)
            return;
        dom.updateCurrentVer.textContent = `v${current.currentVersion}`;
        dom.updateLatestVer.textContent = current.latestVersion ? `v${current.latestVersion}` : 'unavailable';
        dom.updateMethod.textContent = installMethodLabel(current.installMethod);
        dom.updateNodeInfo.textContent = current.nodeCompatible
            ? 'Compatible'
            : `Needs ${current.requiredNode || 'newer Node.js'}`;
        dom.updateCheckedAt.textContent = current.checkedAt
            ? `${current.fromCache ? 'Cached · ' : ''}${new Date(current.checkedAt).toLocaleString()}`
            : '';
        dom.updateAutoCheck.checked = !current.checkDisabled;
        dom.updateCheckBtn.disabled = busy || restarting;
        const showInstall = Boolean(current.updateAvailable && current.canAutoUpdate && !updatedVersion);
        dom.updateInstallBtn.hidden = !showInstall;
        dom.updateInstallBtn.disabled = busy || restarting;
        if (current.latestVersion) {
            dom.updateInstallBtn.textContent = `Update to v${current.latestVersion}`;
        }
        dom.updateRestartBtn.hidden = !(updatedVersion && canRestartNow);
        dom.updateRestartBtn.disabled = restarting;
        const showManual = Boolean(current.manualCommand && (current.updateAvailable || !current.canAutoUpdate));
        dom.updateManualBox.hidden = !showManual;
        if (showManual)
            dom.updateManualCmd.value = current.manualCommand;
        const hasLinks = Boolean(current.releaseUrl || current.npmUrl);
        dom.updateLinks.hidden = !hasLinks;
        if (current.releaseUrl) {
            dom.updateReleaseLink.href = current.releaseUrl;
            dom.updateReleaseLink.hidden = false;
        }
        else {
            dom.updateReleaseLink.hidden = true;
        }
        if (current.npmUrl) {
            dom.updateNpmLink.href = current.npmUrl;
            dom.updateNpmLink.hidden = false;
        }
        else {
            dom.updateNpmLink.hidden = true;
        }
        dom.updateNotesWrap.hidden = !current.releaseNotes;
        if (current.releaseNotes)
            dom.updateNotesBody.textContent = current.releaseNotes;
        if (!busy && !restarting && !updatedVersion) {
            if (current.error)
                setNotice(current.error, 'err');
            else if (current.updateAvailable && !current.canAutoUpdate && current.reason) {
                setNotice(`${current.reason} Use the manual command below.`, 'err');
            }
            else if (current.updateAvailable) {
                setNotice(`Ready to update from v${current.currentVersion} to v${current.latestVersion}.`, 'ok');
            }
            else if (current.checkDisabled && !current.latestVersion) {
                setNotice('Automatic update checks are disabled. Click "Check now" to check on demand.', '');
            }
            else {
                setNotice('');
            }
        }
    }
    function render() {
        if (host)
            renderDesktop();
        else
            renderWeb();
    }
    if (host) {
        host.subscribe((event) => {
            if (event.type === 'update-status' && event.status) {
                desktopStatus = event.status;
                if (!['downloading', 'verifying', 'installing'].includes(desktopStatus.state)) {
                    busy = false;
                }
                render();
            }
            if (event.type === 'update-progress' && event.progress) {
                const p = event.progress;
                desktopProgress = p;
                if (['downloading', 'verifying', 'extracting', 'replacing'].includes(p.phase)) {
                    busy = true;
                    setNotice(p.message);
                    if (p.phase !== lastLoggedPhase) {
                        lastLoggedPhase = p.phase;
                        lastLoggedQuarter = -1;
                        appendLog(p.message);
                    }
                    else if (p.phase === 'downloading' && typeof p.percent === 'number') {
                        const quarter = Math.floor(p.percent / 25);
                        if (quarter > lastLoggedQuarter && quarter > 0 && quarter < 4) {
                            lastLoggedQuarter = quarter;
                            appendLog(`${p.message} ${p.percent}%`);
                        }
                    }
                }
                else if (p.phase === 'complete') {
                    busy = false;
                    dom.updateConsoleVerdict.className = 'analysis-console-verdict is-ok';
                    dom.updateConsoleVerdict.textContent = p.message;
                    appendLog(p.message);
                    setNotice(p.message, 'ok');
                    toast(p.message);
                }
                else if (p.phase === 'error') {
                    busy = false;
                    dom.updateConsoleVerdict.className = 'analysis-console-verdict is-err';
                    dom.updateConsoleVerdict.textContent = p.message;
                    appendLog(p.message);
                    setNotice(p.message, 'err');
                }
                render();
            }
        });
    }
    async function check(checkOpts) {
        const o = checkOpts || {};
        if (busy || restarting)
            return host ? desktopStatus : current;
        if (!o.silent) {
            dom.updateCheckBtn.disabled = true;
            dom.updateBadge.textContent = 'Checking…';
            setNotice(host ? 'Checking GitHub Releases for desktop builds…' : 'Checking npm registry…');
        }
        try {
            if (host) {
                const status = await host.update(o.refresh ? 'check' : 'status', { force: Boolean(o.refresh) });
                desktopStatus = status;
                render();
                return status;
            }
            const status = await fetchUpdateStatus({ refresh: Boolean(o.refresh), notes: Boolean(o.refresh) });
            current = status;
            render();
            return status;
        }
        catch (err) {
            if (!o.silent)
                setNotice(err instanceof Error ? err.message : String(err), 'err');
            return null;
        }
        finally {
            dom.updateCheckBtn.disabled = busy || restarting;
        }
    }
    async function install() {
        if (busy || restarting)
            return;
        busy = true;
        desktopProgress = null;
        lastLoggedPhase = '';
        lastLoggedQuarter = -1;
        updatedVersion = null;
        canRestartNow = false;
        dom.updateConsole.textContent = '';
        dom.updateConsoleVerdict.textContent = '';
        dom.updateConsoleVerdict.className = 'analysis-console-verdict';
        dom.updateConsoleWrap.hidden = false;
        if (host) {
            setNotice('Preparing desktop update…');
            render();
            try {
                const mode = desktopStatus?.canAutoUpdate ? 'auto' : 'dmg';
                const status = await host.update('install', { mode });
                desktopStatus = status;
                if (status.error) {
                    dom.updateConsoleVerdict.className = 'analysis-console-verdict is-err';
                    dom.updateConsoleVerdict.textContent = status.error;
                    setNotice(status.error, 'err');
                }
            }
            catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                dom.updateConsoleVerdict.className = 'analysis-console-verdict is-err';
                dom.updateConsoleVerdict.textContent = message;
                setNotice(message, 'err');
            }
            finally {
                busy = false;
                render();
            }
            return;
        }
        setNotice('Downloading and installing update…');
        render();
        try {
            const done = await streamSelfUpdate({ version: current?.latestVersion || undefined }, (event) => {
                if (event.type === 'status') {
                    setNotice(event.message);
                }
                else if (event.type === 'log') {
                    appendLog(event.line);
                }
            });
            if (done?.ok) {
                updatedVersion = done.updatedTo || done.currentVersion;
                canRestartNow = Boolean(done.canRestart);
                if (current) {
                    current = {
                        ...current,
                        currentVersion: updatedVersion,
                        updateAvailable: false,
                        upToDate: true,
                        canRestart: canRestartNow,
                    };
                }
                dom.updateConsoleVerdict.className = 'analysis-console-verdict is-ok';
                dom.updateConsoleVerdict.textContent = canRestartNow
                    ? `Updated to v${updatedVersion}. Click "Restart & reload" to start the new version.`
                    : `Updated to v${updatedVersion}. Restart Onboarder in your terminal (\`onboarder restart\`) to load the new version.`;
                setNotice(dom.updateConsoleVerdict.textContent, 'ok');
                toast(`Updated Onboarder to v${updatedVersion}`);
            }
            else {
                const message = done?.error || 'Update failed.';
                dom.updateConsoleVerdict.className = 'analysis-console-verdict is-err';
                dom.updateConsoleVerdict.textContent = message;
                setNotice(message, 'err');
            }
        }
        catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            dom.updateConsoleVerdict.className = 'analysis-console-verdict is-err';
            dom.updateConsoleVerdict.textContent = message;
            setNotice(message, 'err');
        }
        finally {
            busy = false;
            render();
        }
    }
    async function restart() {
        if (restarting || busy)
            return;
        if (host) {
            restarting = true;
            setNotice('Restarting Onboarder…');
            render();
            try {
                await host.update('restart');
            }
            catch (err) {
                restarting = false;
                setNotice(err instanceof Error ? err.message : String(err), 'err');
                render();
            }
            return;
        }
        restarting = true;
        setNotice('Restarting Onboarder server…');
        render();
        try {
            await restartOnboarderServer();
            const ready = await waitForServerHealth(20000);
            if (ready) {
                location.reload();
                return;
            }
            setNotice('Server restart timed out. Run `onboarder status` in your terminal and reload this page.', 'err');
        }
        catch (err) {
            setNotice(err instanceof Error ? err.message : String(err), 'err');
        }
        finally {
            restarting = false;
            render();
        }
    }
    async function open(openOpts) {
        const o = openOpts || {};
        onOpenOther();
        dom.updateDrawer.hidden = false;
        dom.updateScrim.hidden = false;
        render();
        dom.updateClose.focus();
        if (host ? (!desktopStatus || (o.refresh && !desktopStatus.updateReadyToRestart && !busy)) : (!current || o.refresh)) {
            await check({ refresh: Boolean(o.refresh), silent: false });
        }
    }
    function close() {
        const returnFocus = !dom.updateDrawer.hidden && isFocusedInside(dom.updateDrawer);
        dom.updateDrawer.hidden = true;
        dom.updateScrim.hidden = true;
        if (returnFocus)
            dom.appearanceHeaderBtn.focus();
    }
    function syncAutoCheckPreference(enabled) {
        if (current)
            current = { ...current, checkDisabled: !enabled };
        if (dom.updateAutoCheck)
            dom.updateAutoCheck.checked = Boolean(enabled);
        render();
    }
    document.addEventListener('workspace-open-updates', ((event) => {
        void open({ refresh: Boolean(event.detail?.refresh) });
    }));
    dom.updateClose.addEventListener('click', close);
    dom.updateScrim.addEventListener('click', close);
    dom.updateCheckBtn.addEventListener('click', () => { void check({ refresh: true, silent: false }); });
    dom.updateInstallBtn.addEventListener('click', () => { void install(); });
    dom.updateRestartBtn.addEventListener('click', () => { void restart(); });
    dom.updateCopyCmd.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(dom.updateManualCmd.value);
            toast('Command copied');
        }
        catch {
            dom.updateManualCmd.select();
        }
    });
    dom.updateAutoCheck.addEventListener('change', async () => {
        const enabled = dom.updateAutoCheck.checked;
        try {
            if (host) {
                desktopStatus = await host.update('set-auto-check', { autoCheck: enabled });
                toast(enabled ? 'Automatic update checks enabled' : 'Automatic update checks paused');
                render();
                return;
            }
            await updateServerSettings({ updateCheck: enabled });
            if (current)
                current = { ...current, checkDisabled: !enabled };
            toast(enabled ? 'Automatic update checks enabled' : 'Automatic update checks paused');
            render();
        }
        catch (err) {
            dom.updateAutoCheck.checked = !enabled;
            setNotice(err instanceof Error ? err.message : String(err), 'err');
        }
    });
    function postponeUpdate() {
        rememberUpdate('later');
        presentUpdate();
    }
    dom.updatePopupDetails.addEventListener('click', () => { void open({ refresh: false }); });
    dom.updatePopupLater.addEventListener('click', postponeUpdate);
    dom.updatePopup.addEventListener('cancel', event => {
        event.preventDefault();
        postponeUpdate();
    });
    return {
        open,
        close,
        check,
        syncAutoCheckPreference,
        isOpen: () => !dom.updateDrawer.hidden,
    };
}
//# sourceMappingURL=updateUI.js.map