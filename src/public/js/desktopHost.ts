export type SidebarLayout = 'vertical' | 'horizontal';

export type TerminalKind = 'chat' | 'shell' | 'powershell' | 'pwsh' | 'winps' | 'cmd' | 'bash' | 'devps' | `wsl:${string}`;

export interface TerminalProfileInfo {
  id: string;
  label: string;
  badge: string;
  available: boolean;
  path?: string | null;
  detail?: string | null;
  hint?: string | null;
}

/** The browser has no native privileges. Only the packaged preload supplies this API. */
export interface DesktopUpdateStatus {
  platform: 'macos-app' | 'windows-app';
  currentVersion: string;
  coreVersion: string;
  arch: string;
  channel: 'release' | 'preview';
  latestVersion: string | null;
  updateAvailable: boolean;
  updateReadyToRestart: boolean;
  pendingVersion: string | null;
  state: 'up-to-date' | 'available' | 'downloading' | 'verifying' | 'installing' | 'restart-required' | 'unsupported' | 'error';
  canAutoUpdate: boolean;
  canDownloadInstaller: boolean;
  managedByStore?: boolean;
  storeProductId?: string | null;
  storeUrl?: string | null;
  installPath: string;
  installReason?: string;
  autoCheckEnabled: boolean;
  checkDisabled: boolean;
  optedOutByEnv: boolean;
  checkedAt: string | null;
  fromCache: boolean;
  assetName: string | null;
  assetSize: number | null;
  assetSha256: string | null;
  signedForDistribution: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  dismissedVersion: string | null;
  viewedVersion?: string | null;
  downloadedInstallerPath: string | null;
  error?: string;
}

export interface DesktopUpdateProgress {
  phase: 'downloading' | 'verifying' | 'extracting' | 'replacing' | 'complete' | 'error';
  percent: number | null;
  message: string;
  receivedBytes?: number;
  totalBytes?: number;
}

export interface DesktopHost {
  platform?: string;
  initial(): Promise<{ root: string | null; temporary: boolean; version: string; appearance: AppearanceState; cloneStorage: 'permanent' | 'temporary'; recents: { path: string; name: string; openedAt: number }[] }>;
  home(): Promise<void>;
  preferences(patch?: { motion?: 'system' | 'reduced'; cloneStorage?: 'permanent' | 'temporary'; sidebarLayout?: SidebarLayout }): Promise<{ appearance: AppearanceState; cloneStorage: 'permanent' | 'temporary' }>;
  openProject(path?: string): Promise<void>;
  openDemo(): Promise<void>;
  cloneProject(url: string, options?: { storage: 'permanent' | 'temporary' }): Promise<void>;
  cancelClone(): Promise<void>;
  clearRecents(): Promise<void>;
  reveal(): Promise<void>;
  credential(action: 'get' | 'set' | 'delete', endpoint: string, secret?: string): Promise<string | null>;
  terminal(action: 'create' | 'write' | 'resize' | 'close' | 'profiles' | 'open-external', input?: { id?: string; kind?: TerminalKind; data?: string; cols?: number; rows?: number }): Promise<{ id?: string; profiles?: TerminalProfileInfo[]; windowsTerminal?: string | null; launched?: string }>;
  update(action: 'status' | 'check' | 'install' | 'restart' | 'dismiss' | 'set-auto-check' | 'open-release' | 'open-store', input?: { force?: boolean; mode?: 'auto' | 'dmg'; version?: string; viewed?: boolean; autoCheck?: boolean }): Promise<DesktopUpdateStatus>;
  setWindowTheme?(theme: 'light' | 'dark'): void;
  subscribe(listener: (event: { type: string; [key: string]: any }) => void): () => void;
  dropped(files: File[]): Promise<void>;
}
export interface AppearanceState { reducedMotion: boolean; motion: 'system' | 'reduced'; sidebarLayout: SidebarLayout }
declare global { interface Window { onboarderDesktop?: DesktopHost } }
export function desktopHost(): DesktopHost | null { return typeof window === 'undefined' ? null : (window.onboarderDesktop || null); }
