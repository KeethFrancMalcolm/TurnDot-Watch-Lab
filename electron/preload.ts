import { contextBridge, ipcRenderer } from 'electron';
import type {
  ArmStateResponse,
  ChannelReplayReport,
  LabSettings,
  PackageMetadata,
  StockCacheStatus,
  StockDownloadProgress,
} from '../shared/types';

export interface WatchLabApi {
  appInfo: () => Promise<{
    version: string;
    isPackaged: boolean;
    serverBaseUrl: string;
    authToken: string;
    bundledTurnDotPath: string;
    bundledPreviewUrl: string;
    userDataDir: string;
    platform: string;
    crossOriginIsolatedExpected: boolean;
  }>;
  settings: {
    get: () => Promise<LabSettings>;
    save: (next: LabSettings) => Promise<LabSettings>;
  };
  stock: {
    getStatus: () => Promise<StockCacheStatus>;
    downloadResources: () => Promise<StockCacheStatus>;
    cancelDownload: () => Promise<void>;
    importLocalFolder: () => Promise<StockCacheStatus | null>;
    deleteSnapshot: (id: string) => Promise<StockCacheStatus>;
    clearCache: () => Promise<StockCacheStatus>;
    resetAllSnapshots: () => Promise<StockCacheStatus>;
    onDownloadProgress: (cb: (progress: StockDownloadProgress) => void) => () => void;
  };
  arm: {
    inspectPackage: (pkgPath?: string) => Promise<PackageMetadata>;
    pickAndInspectPackage: () => Promise<PackageMetadata | null>;
    load: (pkgPath?: string, width?: number, minor?: number) => Promise<ArmStateResponse>;
    reset: (pkgPath?: string) => Promise<ArmStateResponse>;
    advanceTime: (deltaMs: number) => Promise<ArmStateResponse>;
    setTime: (nowMs: number) => Promise<ArmStateResponse>;
    crown: (delta: number, atMs?: number) => Promise<ArmStateResponse>;
    touch: (x: number, y: number, atMs?: number) => Promise<ArmStateResponse>;
    button: (atMs?: number) => Promise<ArmStateResponse>;
    pause: (atMs?: number) => Promise<ArmStateResponse>;
    resume: (atMs?: number) => Promise<ArmStateResponse>;
    sendMessage: (hex: string, atMs?: number) => Promise<ArmStateResponse>;
    exportSnapshot: () => Promise<Record<string, unknown>>;
    restoreSnapshot: (snapshot: Record<string, unknown>) => Promise<ArmStateResponse>;
    replayChannelFixture: () => Promise<ChannelReplayReport>;
    dispose: () => Promise<void>;
  };
  files: {
    savePng: (defaultName: string, base64Png: string) => Promise<string | null>;
    saveJson: (defaultName: string, jsonText: string) => Promise<string | null>;
    openTextFile: (filters: Array<{ name: string; extensions: string[] }>) => Promise<{ path: string; name: string; content: string } | null>;
    getSystemMetrics: () => Promise<{ memoryMb: number; heapUsedMb: number; cpuPercent: number; uptimeSec: number }>;
  };
  windowControls: {
    toggleFullscreen: () => Promise<boolean>;
    openUserDataFolder: () => Promise<void>;
  };
}

const api: WatchLabApi = {
  appInfo: () => ipcRenderer.invoke('lab:app-info'),
  settings: {
    get: () => ipcRenderer.invoke('lab:settings-get'),
    save: (next) => ipcRenderer.invoke('lab:settings-save', next),
  },
  stock: {
    getStatus: () => ipcRenderer.invoke('stock:status'),
    downloadResources: () => ipcRenderer.invoke('stock:download'),
    cancelDownload: () => ipcRenderer.invoke('stock:cancel-download'),
    importLocalFolder: () => ipcRenderer.invoke('stock:import-folder'),
    deleteSnapshot: (id) => ipcRenderer.invoke('stock:delete-snapshot', id),
    clearCache: () => ipcRenderer.invoke('stock:clear-cache'),
    resetAllSnapshots: () => ipcRenderer.invoke('stock:reset-snapshots'),
    onDownloadProgress: (cb) => {
      const listener = (_ev: Electron.IpcRendererEvent, data: StockDownloadProgress) => cb(data);
      ipcRenderer.on('stock:download-progress', listener);
      return () => ipcRenderer.removeListener('stock:download-progress', listener);
    },
  },
  arm: {
    inspectPackage: (pkgPath) => ipcRenderer.invoke('arm:inspect', pkgPath),
    pickAndInspectPackage: () => ipcRenderer.invoke('arm:pick-inspect'),
    load: (pkgPath, width, minor) => ipcRenderer.invoke('arm:load', pkgPath, width, minor),
    reset: (pkgPath) => ipcRenderer.invoke('arm:reset', pkgPath),
    advanceTime: (deltaMs) => ipcRenderer.invoke('arm:advance-time', deltaMs),
    setTime: (nowMs) => ipcRenderer.invoke('arm:set-time', nowMs),
    crown: (delta, atMs) => ipcRenderer.invoke('arm:crown', delta, atMs),
    touch: (x, y, atMs) => ipcRenderer.invoke('arm:touch', x, y, atMs),
    button: (atMs) => ipcRenderer.invoke('arm:button', atMs),
    pause: (atMs) => ipcRenderer.invoke('arm:pause', atMs),
    resume: (atMs) => ipcRenderer.invoke('arm:resume', atMs),
    sendMessage: (hex, atMs) => ipcRenderer.invoke('arm:message', hex, atMs),
    exportSnapshot: () => ipcRenderer.invoke('arm:snapshot'),
    restoreSnapshot: (snapshot) => ipcRenderer.invoke('arm:restore', snapshot),
    replayChannelFixture: () => ipcRenderer.invoke('arm:replay-channel'),
    dispose: () => ipcRenderer.invoke('arm:dispose'),
  },
  files: {
    savePng: (defaultName, base64Png) => ipcRenderer.invoke('files:save-png', defaultName, base64Png),
    saveJson: (defaultName, jsonText) => ipcRenderer.invoke('files:save-json', defaultName, jsonText),
    openTextFile: (filters) => ipcRenderer.invoke('files:open-text', filters),
    getSystemMetrics: () => ipcRenderer.invoke('files:metrics'),
  },
  windowControls: {
    toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
    openUserDataFolder: () => ipcRenderer.invoke('window:open-data-dir'),
  },
};

contextBridge.exposeInMainWorld('watchLab', api);
