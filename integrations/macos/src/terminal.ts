import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import type { DesktopHost, TerminalKind, TerminalProfileInfo } from '../../../src/public/js/desktopHost.js';
import '@xterm/xterm/css/xterm.css';

interface Session {
  id: string;
  kind: TerminalKind;
  term: Terminal;
  fit: FitAddon;
  container: HTMLDivElement;
  button: HTMLButtonElement;
  wrapper: HTMLDivElement;
  ended: boolean;
  dimensions: string;
}

const DEFAULT_LABELS: Record<string, string> = {
  chat: 'Onboarder Chat',
  shell: 'Shell',
  powershell: 'PowerShell',
  pwsh: 'PowerShell 7',
  winps: 'Windows PowerShell',
  cmd: 'Command Prompt',
  bash: 'Git Bash',
  devps: 'Developer PowerShell',
};

const DEFAULT_BADGES: Record<string, string> = {
  chat: 'Chat',
  shell: 'SH',
  powershell: 'PS',
  pwsh: 'PS',
  winps: 'PS',
  cmd: 'CMD',
  bash: 'Bash',
  devps: 'VS',
};

const MAX_OUTPUT_MATCH_LINE_SCAN = 4000;

export function mountTerminal(host: DesktopHost, getRoot: () => string) {
  if (!document.querySelector('link[href^="/desktop/terminal.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/desktop/terminal.css';
    document.head.append(link);
  }

  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const panel = el('terminalPanel'), surface = el('terminalSurface'), tabs = el('terminalTabs');
  const sessions = new Map<string, Session>(), counts: Record<string, number> = {};
  let active: string | null = null, frame = 0, creating: Promise<void> | null = null, retryKind: TerminalKind = 'shell';
  const isWindows = host.platform === 'win32';
  const shellButton = el<HTMLButtonElement>('newShellTerminal');

  const profileCatalog = new Map<string, TerminalProfileInfo>();
  const profiles = document.createElement('select');
  if (isWindows) {
    profiles.className = 'btn btn-ghost btn-sm';
    profiles.setAttribute('aria-label', 'Shell profile');
    for (const kind of ['powershell', 'cmd', 'bash'] as const) {
      profiles.add(new Option(DEFAULT_LABELS[kind], kind));
    }
    try {
      const saved = localStorage.getItem('onboarder.windows.shell');
      if (saved && Array.from(profiles.options).some(o => o.value === saved)) profiles.value = saved;
    } catch {}
    profiles.onchange = () => {
      try { localStorage.setItem('onboarder.windows.shell', profiles.value); } catch {}
      const info = profileCatalog.get(profiles.value);
      if (info && !info.available && info.hint) status(info.hint);
    };
    shellButton.before(profiles);
  }

  const clearBtn = document.createElement('button');
  clearBtn.id = 'terminalClear';
  clearBtn.type = 'button';
  clearBtn.className = 'btn btn-ghost btn-sm';
  clearBtn.textContent = 'Clear';
  clearBtn.title = 'Clear terminal scrollback';

  const restartBtn = document.createElement('button');
  restartBtn.id = 'terminalRestart';
  restartBtn.type = 'button';
  restartBtn.className = 'btn btn-ghost btn-sm';
  restartBtn.textContent = 'Restart';
  restartBtn.hidden = true;

  const searchToggleBtn = document.createElement('button');
  searchToggleBtn.id = 'terminalSearchToggle';
  searchToggleBtn.type = 'button';
  searchToggleBtn.className = 'btn btn-ghost btn-sm';
  searchToggleBtn.textContent = 'Find';
  searchToggleBtn.title = 'Find in terminal (Ctrl+Shift+F)';
  searchToggleBtn.setAttribute('aria-expanded', 'false');

  const externalBtn = document.createElement('button');
  externalBtn.id = 'openExternalTerminal';
  externalBtn.type = 'button';
  externalBtn.className = 'btn btn-ghost btn-sm';
  externalBtn.textContent = 'External ↗';
  externalBtn.title = 'Open project folder in external terminal';
  externalBtn.hidden = !isWindows;

  const closePanelBtn = el('terminalClose');
  closePanelBtn.before(searchToggleBtn, clearBtn, restartBtn);
  if (isWindows) closePanelBtn.before(externalBtn);

  const searchBar = document.createElement('div');
  searchBar.id = 'terminalSearchBar';
  searchBar.className = 'terminal-search-bar';
  searchBar.hidden = true;
  searchBar.innerHTML =
    '<input type="search" id="terminalSearchInput" class="text-input" placeholder="Find in terminal…" aria-label="Find in terminal" spellcheck="false">' +
    '<button type="button" class="btn btn-ghost btn-sm" id="terminalSearchPrev" aria-label="Previous match">↑</button>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="terminalSearchNext" aria-label="Next match">↓</button>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="terminalSearchCase" aria-pressed="false" title="Match case">Aa</button>' +
    '<span class="terminal-search-count" id="terminalSearchCount" role="status"></span>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="terminalSearchClose" aria-label="Close terminal search">×</button>';
  surface.before(searchBar);

  const searchInput = el<HTMLInputElement>('terminalSearchInput');
  const searchCount = el('terminalSearchCount');
  const searchCaseBtn = el<HTMLButtonElement>('terminalSearchCase');
  let caseSensitive = false;
  let searchMatchIndex = -1;

  function findMatches(session: Session, query: string): { row: number; col: number; len: number }[] {
    if (!query) return [];
    const buf = session.term.buffer.active;
    const total = buf.length;
    const start = Math.max(0, total - MAX_OUTPUT_MATCH_LINE_SCAN);
    const needle = caseSensitive ? query : query.toLowerCase();
    const matches: { row: number; col: number; len: number }[] = [];
    for (let row = start; row < total; row++) {
      const line = buf.getLine(row);
      if (!line) continue;
      const text = line.translateToString(true);
      const hay = caseSensitive ? text : text.toLowerCase();
      let offset = 0;
      while (offset <= hay.length - needle.length) {
        const hit = hay.indexOf(needle, offset);
        if (hit === -1) break;
        matches.push({ row, col: hit, len: query.length });
        offset = hit + Math.max(1, needle.length);
      }
    }
    return matches;
  }

  function runTerminalSearch(direction: 1 | -1 | 0) {
    const session = active ? sessions.get(active) : null;
    const query = searchInput.value;
    if (!session || !query) {
      searchCount.textContent = '';
      searchMatchIndex = -1;
      return;
    }
    const matches = findMatches(session, query);
    if (!matches.length) {
      searchCount.textContent = 'No matches';
      searchMatchIndex = -1;
      session.term.clearSelection();
      return;
    }
    if (direction === 0 || searchMatchIndex < 0 || searchMatchIndex >= matches.length) {
      searchMatchIndex = direction === -1 ? matches.length - 1 : 0;
    } else {
      searchMatchIndex = (searchMatchIndex + direction + matches.length) % matches.length;
    }
    const match = matches[searchMatchIndex];
    session.term.select(match.col, match.row, match.len);
    session.term.scrollToLine(Math.max(0, match.row - Math.floor(session.term.rows / 3)));
    searchCount.textContent = `${searchMatchIndex + 1} / ${matches.length}`;
  }

  function openSearch() {
    searchBar.hidden = false;
    searchToggleBtn.setAttribute('aria-expanded', 'true');
    const selected = active ? sessions.get(active)?.term.getSelection().trim() : '';
    if (selected && !selected.includes('\n')) searchInput.value = selected;
    searchInput.focus();
    searchInput.select();
    runTerminalSearch(0);
  }

  function closeSearch() {
    searchBar.hidden = true;
    searchToggleBtn.setAttribute('aria-expanded', 'false');
    if (active) sessions.get(active)?.term.focus();
  }

  searchToggleBtn.onclick = () => (searchBar.hidden ? openSearch() : closeSearch());
  el('terminalSearchClose').onclick = closeSearch;
  el('terminalSearchNext').onclick = () => runTerminalSearch(1);
  el('terminalSearchPrev').onclick = () => runTerminalSearch(-1);
  searchCaseBtn.onclick = () => {
    caseSensitive = !caseSensitive;
    searchCaseBtn.setAttribute('aria-pressed', String(caseSensitive));
    runTerminalSearch(0);
  };
  searchInput.addEventListener('input', () => runTerminalSearch(0));
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runTerminalSearch(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    }
  });

  if (isWindows) {
    void host.terminal('profiles').then(result => {
      const list = result?.profiles || [];
      if (!list.length) return;
      const previous = profiles.value;
      let saved = '';
      try { saved = localStorage.getItem('onboarder.windows.shell') || ''; } catch {}
      profileCatalog.clear();
      profiles.replaceChildren();
      for (const item of list) {
        profileCatalog.set(item.id, item);
        const text = item.available ? item.label : `${item.label} (not installed)`;
        profiles.add(new Option(text, item.id));
      }
      const preferred = [saved, previous].find(id => id && profileCatalog.has(id));
      if (preferred) profiles.value = preferred;
      if (result.windowsTerminal) {
        externalBtn.title = 'Open project folder in Windows Terminal';
      }
    }).catch(() => {});
  }

  const labelFor = (kind: string) => profileCatalog.get(kind)?.label || DEFAULT_LABELS[kind] || kind.replace(/^wsl:/, 'WSL · ');
  const badgeFor = (kind: string) => profileCatalog.get(kind)?.badge || DEFAULT_BADGES[kind] || (kind.startsWith('wsl:') ? 'WSL' : '');
  const defaultShell = (): TerminalKind => (isWindows ? (profiles.value as TerminalKind) : 'shell');
  const key = () => 'onboarder.terminal.height.' + getRoot();

  function setHeight(height: number) {
    const toolbar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--toolbar-height')) || 60;
    const size = Math.max(150, Math.min(Math.max(150, innerHeight - toolbar - 140), height));
    document.documentElement.style.setProperty('--terminal-height', size + 'px');
    el('terminalResizer').setAttribute('aria-valuenow', String(Math.round(size)));
  }
  function status(message = '') { el('terminalStatus').textContent = message; }
  function fail(error: unknown) { status(error instanceof Error ? error.message : String(error)); el('terminalRetry').hidden = false; }
  function syncActiveToolbar(session: Session | null) {
    restartBtn.hidden = !session?.ended;
    clearBtn.disabled = !session;
  }

  function layout() {
    frame = 0; const session = active ? sessions.get(active) : null;
    if (panel.hidden || !session || surface.clientWidth < 20 || surface.clientHeight < 20) return;
    session.fit.fit();
    const cols = Math.min(500, Math.max(2, session.term.cols)), rows = Math.min(200, Math.max(2, session.term.rows));
    const dimensions = cols + ':' + rows;
    if (!session.ended && dimensions !== session.dimensions) {
      session.dimensions = dimensions;
      void host.terminal('resize', { id: active!, cols, rows }).catch(error => { session.dimensions = ''; if (!session.ended) fail(error); });
    }
  }
  function resize() { if (!frame) frame = requestAnimationFrame(layout); }
  function show() {
    if (!getRoot()) return;
    if (panel.hidden) { let saved = 280; try { saved = Number(localStorage.getItem(key())) || 280; } catch {} setHeight(saved); }
    panel.hidden = false; document.body.dataset.terminal = 'true';
    el('terminalToggle').setAttribute('aria-expanded', 'true');
    el('terminalProject').textContent = getRoot().split(/[\\/]/).pop() || 'Terminal'; el('terminalProject').dataset.tooltip = getRoot();
    resize(); window.dispatchEvent(new Event('resize'));
  }
  function hide() {
    panel.hidden = true; document.body.dataset.terminal = 'false'; el('terminalToggle').setAttribute('aria-expanded', 'false');
    window.dispatchEvent(new Event('resize')); el('terminalToggle').focus();
  }
  function select(id: string) {
    active = id;
    for (const [sid, session] of sessions) {
      session.container.hidden = sid !== id;
      session.button.setAttribute('aria-selected', String(sid === id));
      session.button.tabIndex = sid === id ? 0 : -1;
    }
    syncActiveToolbar(sessions.get(id) || null);
    resize();
    sessions.get(id)?.term.focus();
  }

  function registerLinks(term: Terminal) {
    term.registerLinkProvider({
      provideLinks(bufferLineNumber, callback) {
        const line = term.buffer.active.getLine(bufferLineNumber - 1);
        if (!line) { callback(undefined); return; }
        const text = line.translateToString(true);
        const links: Array<{ range: { start: { x: number; y: number }; end: { x: number; y: number } }; text: string; activate: () => void }> = [];
        const urlRe = /https?:\/\/[^\s<>"')\]]+/g;
        let match: RegExpExecArray | null;
        while ((match = urlRe.exec(text)) !== null) {
          const target = match[0];
          links.push({
            range: {
              start: { x: match.index + 1, y: bufferLineNumber },
              end: { x: match.index + target.length, y: bufferLineNumber },
            },
            text: target,
            activate: () => { window.open(target, '_blank', 'noopener'); },
          });
        }
        const fileRe = /(?:^|[\s(["'])((?:[A-Za-z]:\\|\.{0,2}[\\/])?[A-Za-z0-9._-]+(?:[\\/][A-Za-z0-9._-]+)*\.[A-Za-z0-9]{1,10}):(\d+)(?::\d+)?/g;
        while ((match = fileRe.exec(text)) !== null) {
          const full = match[0];
          const pathPart = match[1];
          const lineNo = Number(match[2]);
          const offset = full.indexOf(pathPart);
          const linkText = full.slice(offset);
          const startCol = match.index + offset + 1;
          const endCol = startCol + linkText.length - 1;
          if (links.some(existing => startCol <= existing.range.end.x && endCol >= existing.range.start.x)) continue;
          links.push({
            range: {
              start: { x: startCol, y: bufferLineNumber },
              end: { x: endCol, y: bufferLineNumber },
            },
            text: linkText,
            activate: () => {
              document.dispatchEvent(new CustomEvent('terminal-open-file', { detail: { path: pathPart, line: lineNo } }));
            },
          });
        }
        callback(links.length ? links : undefined);
      },
    });
  }

  async function closeSession(sessionId: string, skipConfirm = false) {
    const session = sessions.get(sessionId); if (!session) return;
    if (!skipConfirm && !session.ended && !confirm('Close this terminal and stop its running command?')) return;
    try { await host.terminal('close', { id: sessionId }); } catch (error) { fail(error); return; }
    session.term.dispose(); session.container.remove(); session.wrapper.remove(); sessions.delete(sessionId);
    if (active === sessionId) {
      active = null;
      const next = [...sessions.keys()].at(-1);
      if (next) select(next);
      else {
        syncActiveToolbar(null);
        status('No terminals open. Start a shell or Onboarder Chat.');
        el('newShellTerminal').focus();
      }
    }
  }

  async function create(kind: TerminalKind) {
    if (creating) return creating;
    if (!getRoot()) return;
    const label = labelFor(kind);
    show(); retryKind = kind; status('Starting ' + label + '…'); el('terminalRetry').hidden = true;
    for (const id of ['newChatTerminal', 'newShellTerminal']) el<HTMLButtonElement>(id).disabled = true;
    creating = (async () => {
      let id: string | undefined;
      try {
        const result = await host.terminal('create', { kind, cols: 100, rows: 24 }); id = result.id;
        if (!id) throw new Error('The terminal could not be started.');
        const container = document.createElement('div'); container.id = 'terminal-' + id; container.setAttribute('role', 'tabpanel'); surface.append(container);
        const term = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, Menlo, monospace', fontSize: 12, scrollback: 4000, allowProposedApi: false, theme: { background: '#211e19', foreground: '#ece7db', cursor: '#8fbd9f' } });
        const fit = new FitAddon(); term.loadAddon(fit); term.open(container); term.parser.registerOscHandler(52, () => true);
        registerLinks(term);
        term.attachCustomKeyEventHandler(event => {
          if (event.type !== 'keydown') return true;
          const lower = event.key.toLowerCase();
          if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey) {
            if (lower === 'f') { event.preventDefault(); openSearch(); return false; }
            if (lower === 'c' && term.hasSelection()) {
              event.preventDefault();
              void navigator.clipboard.writeText(term.getSelection()).catch(() => {});
              return false;
            }
            if (lower === 'v') {
              event.preventDefault();
              void navigator.clipboard.readText().then(text => { if (text) term.paste(text); }).catch(() => {});
              return false;
            }
          }
          if (isWindows && event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && lower === 'c' && term.hasSelection()) {
            event.preventDefault();
            void navigator.clipboard.writeText(term.getSelection()).catch(() => {});
            term.clearSelection();
            return false;
          }
          return true;
        });
        container.addEventListener('contextmenu', event => {
          event.preventDefault();
          if (term.hasSelection()) {
            void navigator.clipboard.writeText(term.getSelection()).catch(() => {});
            term.clearSelection();
          } else {
            void navigator.clipboard.readText().then(text => { if (text) term.paste(text); }).catch(() => {});
          }
        });

        const wrapper = document.createElement('div'); wrapper.className = 'terminal-tab';
        if (isWindows) {
          const badgeText = badgeFor(kind);
          if (badgeText) {
            const badge = document.createElement('span');
            badge.className = 'terminal-badge';
            badge.setAttribute('aria-hidden', 'true');
            badge.textContent = badgeText;
            wrapper.append(badge);
          }
        }
        const button = document.createElement('button'); button.className = 'btn btn-ghost btn-sm'; button.id = 'terminal-tab-' + id;
        button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', container.id); container.setAttribute('aria-labelledby', button.id);
        const number = counts[kind] = (counts[kind] || 0) + 1;
        button.textContent = label + (number > 1 ? ' ' + number : '');
        const sessionId = id; button.onclick = () => select(sessionId);
        const close = document.createElement('button'); close.className = 'btn btn-ghost btn-sm'; close.textContent = '×'; close.setAttribute('aria-label', 'Close ' + button.textContent);
        close.onclick = () => { void closeSession(sessionId); };
        wrapper.append(button, close); tabs.append(wrapper);
        const session: Session = { id, kind, term, fit, container, button, wrapper, ended: false, dimensions: '' }; sessions.set(id, session);
        term.onData(data => { if (!session.ended) void host.terminal('write', { id: sessionId, data }).catch(fail); });
        status(); select(id);
      } catch (error) { if (id) await host.terminal('close', { id }).catch(() => {}); fail(error); }
      finally { creating = null; for (const id of ['newChatTerminal', 'newShellTerminal']) el<HTMLButtonElement>(id).disabled = false; }
    })();
    return creating;
  }

  clearBtn.onclick = () => {
    const session = active ? sessions.get(active) : null;
    if (session) { session.term.clear(); session.term.focus(); }
  };
  restartBtn.onclick = async () => {
    const session = active ? sessions.get(active) : null;
    if (!session || !session.ended) return;
    const kind = session.kind;
    await closeSession(session.id, true);
    await create(kind);
  };
  externalBtn.onclick = () => { void host.terminal('open-external').catch(fail); };

  host.subscribe(event => {
    const session = sessions.get(event.id);
    if (event.type === 'terminal-data') session?.term.write(event.data);
    if (event.type === 'terminal-exit' && session) {
      session.ended = true;
      session.button.dataset.ended = 'true';
      session.term.write(`\r\n[Process exited: ${event.exitCode}. Click Restart or open a new terminal.]\r\n`);
      if (active === session.id) syncActiveToolbar(session);
    }
    if (event.type === 'backend-down') {
      for (const s of sessions.values()) {
        s.ended = true;
        s.button.dataset.ended = 'true';
        s.term.write('\r\n[Service stopped. Commands will not restart automatically.]\r\n');
      }
      if (active) syncActiveToolbar(sessions.get(active) || null);
    }
  });

  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Terminal sessions');
  tabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !(event.target as Element).matches('[role=tab]')) return;
    event.preventDefault(); const ids = [...sessions.keys()], index = active ? ids.indexOf(active) : 0;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + ids.length) % ids.length;
    if (ids[next]) { select(ids[next]); sessions.get(ids[next])!.button.focus(); }
  });
  el('terminalClose').onclick = hide;
  el('newChatTerminal').onclick = () => { void create('chat'); };
  el('newShellTerminal').onclick = () => { void create(defaultShell()); };
  el('terminalRetry').onclick = () => { void create(retryKind); };

  // Ctrl+` belongs to the native menu; a second renderer listener toggles twice.
  const resizer = el('terminalResizer');
  resizer.onpointerdown = event => {
    if (event.button !== 0) return; event.preventDefault(); resizer.setPointerCapture(event.pointerId);
    const initial = panel.getBoundingClientRect().height, y = event.clientY;
    const move = (e: PointerEvent) => { setHeight(initial + y - e.clientY); resize(); };
    const done = () => { resizer.removeEventListener('pointermove', move); resizer.removeEventListener('pointerup', done); resizer.removeEventListener('pointercancel', done); resizer.removeEventListener('lostpointercapture', done); try { localStorage.setItem(key(), String(panel.getBoundingClientRect().height)); } catch {} window.dispatchEvent(new Event('resize')); };
    resizer.addEventListener('pointermove', move); resizer.addEventListener('pointerup', done); resizer.addEventListener('pointercancel', done); resizer.addEventListener('lostpointercapture', done);
  };
  resizer.onkeydown = event => { if (['ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault(); setHeight(panel.getBoundingClientRect().height + (event.key === 'ArrowUp' ? 20 : -20)); resize(); try { localStorage.setItem(key(), String(panel.getBoundingClientRect().height)); } catch {} window.dispatchEvent(new Event('resize')); } };
  new ResizeObserver(resize).observe(surface);
  window.addEventListener('resize', () => { if (!panel.hidden) setHeight(panel.getBoundingClientRect().height); resize(); });
  return { hide, async toggle() { if (!panel.hidden) hide(); else { show(); if (!sessions.size) await create(defaultShell()); else if (active) select(active); } } };
}
