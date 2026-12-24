import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { LabSettings, ProcessMetricBreakdown, SystemMetricsSnapshot } from '../shared/types';
import { ArmWorkerManager } from './armWorkerManager';
import { LoopbackAssetServer } from './loopbackServer';
import { StockResourceManager } from './stockManager';
import { Wp3AppsManager } from './wp3AppsManager';
import { SoundStudioManager } from './soundManager';

const DEFAULT_SETTINGS: LabSettings = {
  lowResourceMode: false,
  allowConcurrentEngines: false,
  pixelAccurateInspection: false,
  keepReflectionsOff: false,
  autoSaveStockFlash: true,
  firstRunCompleted: false,
  nativeQemuPath: '',
  nativeRuntimeDir: '',
  shortcuts: {
    crownUp: 'ArrowUp',
    crownDown: 'ArrowDown',
    crownPress: 'Space',
    back: 'Escape',
    restart: 'F5',
    fullscreen: 'F11',
    diagnostics: 'F12',
    saveSnapshot: 'Ctrl+S',
  },
};

const isDev = !app.isPackaged;
const devUrl = process.env.TURNDOT_DEV_URL;
const repoRoot = isDev ? path.resolve(__dirname, '..') : process.resourcesPath;

function resolveBundledAppsDir(): string {
  return isDev ? path.join(repoRoot, 'TurnDot', 'release') : path.join(process.resourcesPath, 'bundled-apps');
}

function resolveBundledChannelDir(): string {
  return isDev
    ? path.join(repoRoot, 'TurnDot', 'evidence', 'journeys', 'channel')
    : path.join(process.resourcesPath, 'bundled-fixtures', 'channel');
}

function resolveUpstreamWebDir(): string {
  return isDev
    ? path.join(repoRoot, 'upstream', 'cmf-watch-utils', 'emulator', 'web')
    : path.join(process.resourcesPath, 'upstream-web');
}

function resolveRendererDistDir(): string {
  return isDev ? path.join(repoRoot, 'dist') : path.join(__dirname, '..', 'dist');
}

function resolveWorkerCommand(): { command: string; args: string[]; cwd: string } {
  if (!isDev) {
    const workerDir = path.join(process.resourcesPath, 'worker');
    return {
      command: path.join(workerDir, 'turndot-arm-worker.exe'),
      args: [],
      cwd: workerDir,
    };
  }
  const bundledExe = path.join(repoRoot, 'build-worker', 'turndot-arm-worker', 'turndot-arm-worker.exe');
  const venvPy = path.join(repoRoot, 'worker', '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvPy)) {
    return {
      command: venvPy,
      args: [path.join(repoRoot, 'worker', 'turndot_worker.py')],
      cwd: path.join(repoRoot, 'worker'),
    };
  }
  return {
    command: bundledExe,
    args: [],
    cwd: path.dirname(bundledExe),
  };
}

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let stockManager: StockResourceManager;
let wp3AppsManager: Wp3AppsManager;
let soundManager: SoundStudioManager;
let assetServer: LoopbackAssetServer;
let armWorker: ArmWorkerManager;
let activeDownloadAbort: AbortController | null = null;
let activeWp3AppsAbort: AbortController | null = null;

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings(): LabSettings {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) as Partial<LabSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...(parsed.shortcuts || {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(next: LabSettings): LabSettings {
  const merged: LabSettings = {
    ...DEFAULT_SETTINGS,
    ...next,
    shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...(next.shortcuts || {}) },
  };
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

function createSplash(): BrowserWindow {
  const splash = new BrowserWindow({
    width: 440,
    height: 240,
    frame: false,
    transparent: false,
    resizable: false,
    center: true,
    alwaysOnTop: true,
    backgroundColor: '#0D0E10',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const html = `<!doctype html><html><body style="margin:0;background:#0D0E10;color:#F5F5F2;font-family:'Cascadia Mono',monospace;display:flex;flex-direction:column;justify-content:center;align-items:center;height:100vh;border:1px solid #2C2E33;box-sizing:border-box;user-select:none;">
    <div style="font-size:26px;letter-spacing:5px;font-weight:600;">TURN<span style="color:#FF542E;">·</span>DOT</div>
    <div style="font-size:11px;letter-spacing:4px;color:#A0A0A5;margin-top:6px;">WATCH LAB · 1.1.0</div>
    <div style="margin-top:26px;width:220px;height:2px;background:#232528;overflow:hidden;border-radius:2px;">
      <div style="width:45%;height:100%;background:#FF542E;animation:s 1.1s ease-in-out infinite;"></div>
    </div>
    <div style="font-size:10px;color:#A0A0A5;margin-top:12px;letter-spacing:1.4px;">CMF WATCH 3 PRO · D399 · ATS3089C</div>
    <style>@keyframes s{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}</style>
  </body></html>`;
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return splash;
}

function createMainWindow(): BrowserWindow {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 700,
    show: false,
    backgroundColor: '#0D0E10',
    title: 'TurnDot Watch Lab — CMF Watch 3 Pro Development Environment',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Security: restrict navigation and block unexpected popups
  const allowedOrigin = devUrl ? new URL(devUrl).origin : new URL(assetServer.baseUrl).origin;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.origin !== allowedOrigin && parsed.origin !== new URL(assetServer.baseUrl).origin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[main] render-process-gone: reason=${details.reason} exitCode=${details.exitCode}`);
    if (process.argv.some((a) => a.startsWith('--smoke-capture='))) {
      app.exit(2);
      return;
    }
    if (details.reason !== 'clean-exit') {
      dialog.showErrorBox(
        'TurnDot Watch Lab — Renderer Recovery',
        `The interface process stopped (${details.reason}). TurnDot Watch Lab will reload cleanly.`
      );
      win.loadURL(devUrl || assetServer.baseUrl);
    }
  });

  win.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    win.show();
  });

  win.loadURL(devUrl || assetServer.baseUrl);
  return win;
}

function registerIpcHandlers(): void {
  const bundledTurnDot = path.join(resolveBundledAppsDir(), 'TurnDot-0.6.0.wp2app');

  ipcMain.handle('lab:app-info', () => ({
    version: '1.1.0',
    isPackaged: app.isPackaged,
    serverBaseUrl: assetServer.baseUrl,
    authToken: assetServer.authToken,
    bundledTurnDotPath: bundledTurnDot,
    bundledPreviewUrl: `${assetServer.baseUrl}/bundled-preview/TurnDot-0.6.0-preview.html`,
    userDataDir: app.getPath('userData'),
    platform: `${process.platform}-${process.arch}`,
    crossOriginIsolatedExpected: true,
  }));

  ipcMain.handle('lab:settings-get', () => loadSettings());
  ipcMain.handle('lab:settings-save', (_ev, next: LabSettings) => saveSettings(next));

  // Stock firmware cache & snapshot handlers
  ipcMain.handle('stock:status', () => stockManager.getStatus());
  ipcMain.handle('stock:download', async () => {
    if (activeDownloadAbort) activeDownloadAbort.abort();
    activeDownloadAbort = new AbortController();
    try {
      const status = await stockManager.downloadStockResources((progress) => {
        mainWindow?.webContents.send('stock:download-progress', progress);
      }, activeDownloadAbort.signal);
      return status;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      mainWindow?.webContents.send('stock:download-progress', { stage: 'error', message: msg });
      throw err;
    } finally {
      activeDownloadAbort = null;
    }
  });
  ipcMain.handle('stock:cancel-download', () => {
    activeDownloadAbort?.abort();
    activeDownloadAbort = null;
  });
  ipcMain.handle('stock:import-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Local CMF Watch 3 Pro (1.0.1.77) Fixtures / Runtime Folder',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return stockManager.importLocalFolder(res.filePaths[0]);
  });
  ipcMain.handle('stock:delete-snapshot', async (_ev, id: string) => {
    await stockManager.deleteSnapshot(String(id));
    return stockManager.getStatus();
  });
  ipcMain.handle('stock:clear-cache', async () => stockManager.clearCache());
  ipcMain.handle('stock:reset-snapshots', async () => {
    await stockManager.resetAllSnapshots();
    return stockManager.getStatus();
  });

  // WP3 Apps Mode (Patched 1.0.1.77-wp3.2 + WP3 App Loader + /WP2APPS/ slots)
  ipcMain.handle('wp3apps:status', () => wp3AppsManager.getStatus());
  ipcMain.handle('wp3apps:download', async () => {
    if (activeWp3AppsAbort) activeWp3AppsAbort.abort();
    activeWp3AppsAbort = new AbortController();
    try {
      return await wp3AppsManager.downloadAndPrepare((progress) => {
        mainWindow?.webContents.send('wp3apps:download-progress', progress);
      }, activeWp3AppsAbort.signal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      mainWindow?.webContents.send('wp3apps:download-progress', { stage: 'error', message: msg });
      throw err;
    } finally {
      activeWp3AppsAbort = null;
    }
  });
  ipcMain.handle('wp3apps:cancel-download', () => {
    activeWp3AppsAbort?.abort();
    activeWp3AppsAbort = null;
  });
  ipcMain.handle('wp3apps:import-firmware', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Patched Watch 3 Pro (jx402_08) AOTA Firmware (.bin)',
      filters: [{ name: 'Watch 3 Pro Firmware Package', extensions: ['bin'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return wp3AppsManager.importLocalFirmware(res.filePaths[0]);
  });
  ipcMain.handle('wp3apps:import-loader', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Watch 3 Pro App Loader (.wp2app)',
      filters: [{ name: 'WP3 App Loader Package', extensions: ['wp2app'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return wp3AppsManager.importLocalLoader(res.filePaths[0]);
  });
  ipcMain.handle('wp3apps:add-slot', async (_ev, pkgPath?: string) => {
    if (pkgPath) return wp3AppsManager.addAppSlot(pkgPath);
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Add Watch 3 Pro Application (.wp2app) to Virtual Storage',
      filters: [{ name: 'CMF Watch App Package', extensions: ['wp2app'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return wp3AppsManager.addAppSlot(res.filePaths[0]);
  });
  ipcMain.handle('wp3apps:remove-slot', (_ev, slotIndex: number) => wp3AppsManager.removeAppSlot(Number(slotIndex)));
  ipcMain.handle('wp3apps:reset-slots', () => wp3AppsManager.resetSlotsToTurnDot());
  ipcMain.handle('wp3apps:clear-cache', () => wp3AppsManager.clearCache());

  // Experimental Sound Studio (WP2ACT virtual ringtone bank, emulator-only)
  ipcMain.handle('sound:status', () => soundManager.getStatus());
  ipcMain.handle('sound:set-use-custom', (_ev, enabled: boolean) => soundManager.setUseCustomBank(Boolean(enabled)));
  ipcMain.handle('sound:restore-all', () => soundManager.restoreAllStockSounds());
  ipcMain.handle('sound:pick-audio', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Import Audio File for Emulator Ringtone Studio',
      filters: [{ name: 'Audio Files', extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac', 'webm'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const filePath = res.filePaths[0];
    const st = await fsp.stat(filePath);
    if (st.size > 32 * 1024 * 1024) {
      throw new Error('Selected audio file exceeds 32 MiB safety limit.');
    }
    const buf = await fsp.readFile(filePath);
    return {
      name: path.basename(filePath),
      bytesBase64: buf.toString('base64'),
    };
  });
  ipcMain.handle('sound:save-wav', async (_ev, defaultName: string, wavBase64: string) => {
    const safeName = path.basename(defaultName || 'wp3-ringtone-16k.wav');
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: safeName,
      filters: [{ name: 'WAV Audio (16 kHz Mono)', extensions: ['wav'] }],
    });
    if (res.canceled || !res.filePath) return null;
    await fsp.writeFile(res.filePath, Buffer.from(wavBase64, 'base64'));
    return res.filePath;
  });

  // Mode B TurnDot ARM Cortex-M4 worker handlers
  ipcMain.handle('arm:inspect', (_ev, pkgPath?: string) => armWorker.inspectPackage(pkgPath || bundledTurnDot));
  ipcMain.handle('arm:pick-inspect', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Compatible .wp2app Package (Watch 3 Pro)',
      filters: [{ name: 'CMF Watch App Package', extensions: ['wp2app'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return armWorker.inspectPackage(res.filePaths[0]);
  });
  ipcMain.handle('arm:load', (_ev, pkgPath?: string, width?: number, minor?: number) =>
    armWorker.load(pkgPath || bundledTurnDot, width ?? 466, minor ?? 3)
  );
  ipcMain.handle('arm:reset', (_ev, pkgPath?: string) => armWorker.reset(pkgPath || bundledTurnDot));
  ipcMain.handle('arm:advance-time', (_ev, deltaMs: number) => armWorker.advanceTime(deltaMs));
  ipcMain.handle('arm:set-time', (_ev, nowMs: number) => armWorker.setTime(nowMs));
  ipcMain.handle('arm:crown', (_ev, delta: number, atMs?: number) => armWorker.crown(delta, atMs));
  ipcMain.handle('arm:touch', (_ev, x: number, y: number, atMs?: number) => armWorker.touch(x, y, atMs));
  ipcMain.handle('arm:button', (_ev, atMs?: number) => armWorker.button(atMs));
  ipcMain.handle('arm:pause', (_ev, atMs?: number) => armWorker.pause(atMs));
  ipcMain.handle('arm:resume', (_ev, atMs?: number) => armWorker.resume(atMs));
  ipcMain.handle('arm:message', (_ev, hex: string, atMs?: number) => armWorker.sendMessage(hex, atMs));
  ipcMain.handle('arm:snapshot', () => armWorker.exportSnapshot());
  ipcMain.handle('arm:restore', (_ev, snapshot: Record<string, unknown>) => armWorker.restoreSnapshot(snapshot));
  ipcMain.handle('arm:replay-channel', () => {
    const channelDir = resolveBundledChannelDir();
    return armWorker.replayChannelFixture(bundledTurnDot, path.join(channelDir, 'wire.txt'), channelDir);
  });
  ipcMain.handle('arm:dispose', () => armWorker.dispose());

  // Validated file export / import handlers
  ipcMain.handle('files:save-png', async (_ev, defaultName: string, base64Png: string) => {
    const safeName = path.basename(defaultName || 'turndot-watch-466.png');
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: safeName,
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const raw = base64Png.replace(/^data:image\/png;base64,/, '');
    await fsp.writeFile(res.filePath, Buffer.from(raw, 'base64'));
    return res.filePath;
  });

  ipcMain.handle('files:save-json', async (_ev, defaultName: string, jsonText: string) => {
    const safeName = path.basename(defaultName || 'turndot-export.json');
    const res = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: safeName,
      filters: [{ name: 'JSON File', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    await fsp.writeFile(res.filePath, jsonText, 'utf8');
    return res.filePath;
  });

  ipcMain.handle('files:open-text', async (_ev, filters: Array<{ name: string; extensions: string[] }>) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      filters: filters?.length ? filters : [{ name: 'Route Files', extensions: ['json', 'gpx'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const p = res.filePaths[0];
    const stat = await fsp.stat(p);
    if (stat.size > 16 * 1024 * 1024) {
      throw new Error('Selected file exceeds 16 MiB limit');
    }
    const content = await fsp.readFile(p, 'utf8');
    return { path: p, name: path.basename(p), content };
  });

  ipcMain.handle('files:metrics', (): SystemMetricsSnapshot => {
    const mem = process.memoryUsage();
    const logicalCores = Math.max(1, os.cpus().length);
    const appMetrics = app.getAppMetrics();
    const armInfo = armWorker ? armWorker.getProcessInfo() : { active: false, pid: null };

    let totalWorkingSetKb = 0;
    let totalCpuSystem = 0;
    let mainWorkingSetKb = 0;
    let mainCpuSystem = 0;
    let rendererWorkingSetKb = 0;
    let rendererCpuSystem = 0;
    let gpuWorkingSetKb = 0;
    let gpuCpuSystem = 0;
    let otherWorkingSetKb = 0;
    let otherCpuSystem = 0;
    const seenPids = new Set<number>();
    const processes: ProcessMetricBreakdown[] = [];

    for (const pm of appMetrics) {
      if (seenPids.has(pm.pid)) continue;
      seenPids.add(pm.pid);
      const wsKb = pm.memory?.workingSetSize ?? 0;
      // Electron app.getAppMetrics() percentCPUUsage on Windows is already normalized to 0..100% total system CPU.
      const cpuSys = Number.isFinite(pm.cpu?.percentCPUUsage) ? Math.max(0, pm.cpu.percentCPUUsage) : 0;
      totalWorkingSetKb += wsKb;
      totalCpuSystem += cpuSys;

      if (pm.type === 'Browser') {
        mainWorkingSetKb += wsKb;
        mainCpuSystem += cpuSys;
      } else if (pm.type === 'Tab') {
        rendererWorkingSetKb += wsKb;
        rendererCpuSystem += cpuSys;
      } else if (pm.type === 'GPU') {
        gpuWorkingSetKb += wsKb;
        gpuCpuSystem += cpuSys;
      } else {
        otherWorkingSetKb += wsKb;
        otherCpuSystem += cpuSys;
      }

      processes.push({
        pid: pm.pid,
        type: pm.type,
        cpuPercent: Math.round(cpuSys * 10) / 10,
        workingSetMb: Math.round(wsKb / 1024),
      });
    }

    const totalCpuSystemPct = Math.min(100, Math.round(totalCpuSystem * 10) / 10);
    return {
      memoryMb: Math.round(totalWorkingSetKb / 1024),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      cpuPercent: Math.round(totalCpuSystemPct),
      cpuPercent1Core: Math.round(totalCpuSystem * logicalCores),
      logicalCores,
      uptimeSec: Math.round(process.uptime()),
      scope: 'electron-app-processes',
      scopeNote: armInfo.active
        ? `Electron processes (${processes.length}: Main + Renderer/WASM + GPU + Utility); external ARM worker PID ${armInfo.pid} active separately`
        : `Electron processes (${processes.length}: Main + Renderer/WASM + GPU + Utility); external ARM worker idle`,
      mainMemoryMb: Math.round(mainWorkingSetKb / 1024),
      mainCpuPercent: Math.round(mainCpuSystem),
      rendererMemoryMb: Math.round(rendererWorkingSetKb / 1024),
      rendererCpuPercent: Math.round(rendererCpuSystem),
      gpuMemoryMb: Math.round(gpuWorkingSetKb / 1024),
      gpuCpuPercent: Math.round(gpuCpuSystem),
      otherMemoryMb: Math.round(otherWorkingSetKb / 1024),
      otherCpuPercent: Math.round(otherCpuSystem),
      processCount: processes.length,
      armWorkerActive: armInfo.active,
      armWorkerPid: armInfo.pid,
      processes,
    };
  });

  ipcMain.handle('window:toggle-fullscreen', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('window:open-data-dir', async () => {
    await shell.openPath(app.getPath('userData'));
  });
}

// Optional automated verification mode for capturing real rendered screenshots of the live desktop UI
async function runSmokeCaptureIfRequested(win: BrowserWindow): Promise<void> {
  const outArg = process.argv.find((a) => a.startsWith('--smoke-capture='));
  if (!outArg) return;
  const outDir = path.resolve(outArg.slice('--smoke-capture='.length));
  await fsp.mkdir(outDir, { recursive: true });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  win.webContents.on('console-message', (_ev, level, message) => {
    if (level >= 1 || message.includes('QEMU') || message.includes('BLE') || message.includes('WP3')) {
      console.error(`[renderer-console:${level}] ${message}`);
    }
  });

  await new Promise<void>((resolve) => {
    if (!win.webContents.isLoading()) resolve();
    else win.webContents.once('did-finish-load', () => resolve());
  });
  await sleep(2500);

  const capture = async (name: string) => {
    const img = await win.webContents.capturePage();
    await fsp.writeFile(path.join(outDir, name), img.toPNG());
  };

  // Skip wizard if shown during automated smoke capture
  await win.webContents.executeJavaScript(`
    (function(){
      const skip = document.querySelector('[data-testid="wizard-skip"]');
      if (skip) skip.click();
    })()
  `);
  await sleep(1200);
  await capture('01-turndot-home.png');

  // Trigger TurnDot Navigation simulation cue + switch to navigation panel
  await win.webContents.executeJavaScript(`
    (function(){
      const nav = document.querySelector('[data-testid="nav-navigation"]');
      if (nav) nav.click();
    })()
  `);
  await sleep(900);
  await win.webContents.executeJavaScript(`
    (function(){
      const sendBtn = document.querySelector('[data-testid="sim-send-cue"]');
      if (sendBtn) sendBtn.click();
    })()
  `);
  await sleep(1200);
  await capture('02-navigation-driving.png');

  // Rotate crown clockwise to Arrival view
  await win.webContents.executeJavaScript(`
    (function(){
      const cw = document.querySelector('[data-testid="crown-cw"]');
      if (cw) cw.click();
    })()
  `);
  await sleep(800);
  await capture('03-turndot-arrival.png');

  // Switch to 3D view + Sensors view
  await win.webContents.executeJavaScript(`
    (function(){
      const s = document.querySelector('[data-testid="nav-sensors"]');
      if (s) s.click();
      const v3d = document.querySelector('[data-testid="view-3d"]');
      if (v3d) v3d.click();
    })()
  `);
  await sleep(1200);
  await capture('04-sensors-3d.png');

  // Switch back to front view + Testing panel & run 14-ACK replay
  await win.webContents.executeJavaScript(`
    (function(){
      const vf = document.querySelector('[data-testid="view-front"]');
      if (vf) vf.click();
      const t = document.querySelector('[data-testid="nav-testing"]');
      if (t) t.click();
    })()
  `);
  await sleep(600);
  await win.webContents.executeJavaScript(`
    (function(){
      const replay = document.querySelector('[data-testid="run-channel-replay"]');
      if (replay) replay.click();
    })()
  `);
  await sleep(2200);
  await capture('05-testing-14ack.png');

  // Check if stock emulator is cached & boot it if requested via --smoke-stock
  if (process.argv.includes('--smoke-stock')) {
    await win.webContents.executeJavaScript(`
      (function(){
        const st = document.querySelector('[data-testid="nav-stock"]');
        if (st) st.click();
      })()
    `);
    await sleep(800);
    await win.webContents.executeJavaScript(`
      (function(){
        const boot = document.querySelector('[data-testid="stock-boot-btn"]');
        if (boot) boot.click();
      })()
    `);
    // Wait up to 110s for real stock Watch 3 Pro firmware to reach the interactive watch face (view 16 painted)
    for (let i = 0; i < 55; i++) {
      await sleep(2000);
      const ready = await win.webContents.executeJavaScript(
        `Boolean(document.querySelector('[data-stock-rendered="true"]'))`
      );
      if (ready) {
        await sleep(2500);
        break;
      }
    }
    await capture('06-stock-watch3pro-face.png');
    // Press the physical rotary crown to open the real stock Watch 3 Pro app menu!
    await win.webContents.executeJavaScript(`
      (function(){
        const btn = document.querySelector('[data-testid="crown-press"]');
        if (btn) {
          btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
          setTimeout(() => btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })), 420);
        }
      })()
    `);
    await sleep(3000);
    await capture('07-stock-watch3pro-menu.png');
  }

  // Live v1.1.0 verification: genuine WP3 Apps (1.0.1.77-wp3.2 + WP3 App Loader + TurnDot + Virtual BLE + Sound Studio)
  if (process.argv.includes('--smoke-wp3-apps')) {
    const logStep = (msg: string) => console.log(`[smoke-wp3-apps] ${msg}`);
    const pressCrown = async (holdMs = 450) => {
      await win.webContents.executeJavaScript(`
        (function(){
          const btn = document.querySelector('[data-testid="crown-press"]');
          if (btn) {
            btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }));
            setTimeout(() => btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 })), ${holdMs});
          }
        })()
      `);
    };
    const tapWatch = async (guestX: number, guestY: number, holdMs = 260) => {
      await win.webContents.executeJavaScript(`
        (function(){
          const c = document.querySelector('canvas');
          if (!c) return;
          const r = c.getBoundingClientRect();
          const cx = r.left + (${guestX} / 466) * r.width;
          const cy = r.top + (${guestY} / 466) * r.height;
          c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 7, clientX: cx, clientY: cy }));
          setTimeout(() => {
            c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 7, clientX: cx, clientY: cy }));
          }, ${holdMs});
        })()
      `);
    };

    // Exercise Sound Studio UI + custom WP2ACT bank save & restore first
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="nav-sound"]')?.click()`);
    await sleep(1400);
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="sound-synth-glyph"]')?.click()`);
    await sleep(600);
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="sound-apply-slot-btn"]')?.click()`);
    await sleep(1200);
    await capture('10-sound-studio-custom.png');
    logStep('Sound Studio custom WP2ACT bank saved for slot #5 (ring1.act)');

    // Navigate to Stock Emulator tab & prepare WP3 Apps bundle if needed
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="nav-stock"]')?.click()`);
    await sleep(700);
    const needPrepare = await win.webContents.executeJavaScript(
      `Boolean(document.querySelector('[data-testid="wp3-apps-download-btn"]'))`
    );
    if (needPrepare) {
      logStep('Downloading & unpacking Watch 3 Pro patched firmware 1.0.1.77-wp3.2 + WP3 App Loader...');
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="wp3-apps-download-btn"]')?.click()`);
      for (let i = 0; i < 60; i++) {
        await sleep(2000);
        const readyBtn = await win.webContents.executeJavaScript(
          `Boolean(document.querySelector('[data-testid="wp3-apps-boot-btn"]'))`
        );
        if (readyBtn) break;
      }
    }

    logStep('Booting Watch 3 Pro 1.0.1.77-wp3.2 + WP3 App Loader + TurnDot-0.6.0 + Virtual BLE HCI...');
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="wp3-apps-boot-btn"]')?.click()`);

    // Wait up to 150s for BOTH watch face (view 16 painted) AND Virtual BLE stub ready
    let faceReady = false;
    let bleReady = false;
    for (let i = 0; i < 75; i++) {
      await sleep(2000);
      const state = (await win.webContents.executeJavaScript(`
        (function(){
          const face = Boolean(document.querySelector('[data-stock-rendered="true"]'));
          const bleCard = document.querySelector('[data-testid="virtual-ble-card"]');
          const ble = bleCard?.getAttribute('data-ble-ready') === 'true';
          const text = bleCard?.textContent || '';
          const headerText = document.querySelector('header')?.textContent || '';
          return { face, ble, text, headerText };
        })()
      `)) as { face: boolean; ble: boolean; text: string; headerText: string };
      faceReady = state.face;
      bleReady = state.ble;
      if (i <= 4 || i % 5 === 0 || (faceReady && bleReady)) {
        logStep(`wait t=${(i + 1) * 2}s face=${faceReady} ble=${bleReady} hdr=${state.headerText.slice(-26)} info=${state.text.slice(0, 110)}`);
      }
      if (faceReady && bleReady) {
        await sleep(3000);
        break;
      }
    }
    logStep(`Boot result: faceReady=${faceReady}, bleReady=${bleReady}`);
    await capture('11-wp3-apps-watchface.png');

    // Step 2: Press virtual crown -> open Watch 3 Pro app menu
    logStep('Step 2: Pressing virtual crown to open Watch 3 Pro app menu...');
    await pressCrown(500);
    await sleep(6000);
    await capture('12-wp3-apps-menu.png');

    // Step 3: Tap "Apps" entry at top of Watch 3 Pro app list (List View row 0 at x=220, y=118)
    logStep('Step 3: Tapping Apps entry (220, 118) to launch WP3 App Loader...');
    await tapWatch(220, 118, 350);
    await sleep(6000);
    await capture('13-wp3-app-loader.png');

    // Step 4: Tap TurnDot entry inside WP3 App Loader (row 0 centre from wp2-loader menu.rs: x=200, y=180)
    logStep('Step 4: Tapping TurnDot (200, 180) inside WP3 App Loader...');
    await tapWatch(200, 180, 350);
    await sleep(6000);
    const slotAfterTap = await win.webContents.executeJavaScript(
      `document.querySelector('[data-testid="virtual-ble-card"]')?.getAttribute('data-running-slot') || 'unknown'`
    );
    logStep(`After TurnDot tap: runningSlot=${slotAfterTap}`);
    await capture('14-wp3-turndot-launched.png');

    // Steps 5-6: Switch right sidebar to Virtual Phone Companion (Navigation) and send live cues over Virtual BLE!
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="nav-navigation"]')?.click()`);
    await sleep(1000);
    logStep('Step 5: Sending first TurnDot navigation cue (DRIVE LEFT 450m Duplication Rd ETA 19:05) over Virtual BLE...');
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="sim-send-cue"]')?.click()`);
    await sleep(3000);
    await capture('15-wp3-turndot-nav-cue1.png');

    logStep('Step 6: Advancing synthetic route to Step 5 (DRIVE RIGHT 160m Marine Drive ETA 19:07) over Virtual BLE...');
    for (let s = 0; s < 4; s++) {
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="route-next-btn"]')?.click()`);
      await sleep(1400);
    }
    await sleep(2200);
    await capture('16-wp3-turndot-nav-cue2.png');

    // Step 7-8: Press crown to exit TurnDot cleanly back to Watch 3 Pro UI without rebooting
    logStep('Step 7: Pressing virtual crown to exit TurnDot back to WP3 App Loader...');
    await pressCrown(500);
    await sleep(5000);
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="nav-stock"]')?.click()`);
    await sleep(1500);
    const slotAfterExit = await win.webContents.executeJavaScript(
      `document.querySelector('[data-testid="virtual-ble-card"]')?.getAttribute('data-running-slot') || 'unknown'`
    );
    logStep(`Step 7 complete: runningSlot=${slotAfterExit} (expected 255 = exited cleanly)`);

    logStep('Step 8: Pressing virtual crown again to return to original Watch 3 Pro watch face without rebooting...');
    await pressCrown(500);
    await sleep(5000);
    const bleAfterExit = await win.webContents.executeJavaScript(
      `document.querySelector('[data-testid="virtual-ble-card"]')?.textContent || ''`
    );
    logStep(`Step 8 complete: card=${bleAfterExit}`);
    await capture('17-wp3-after-crown-exit.png');

    // Step 9: Open Watch 3 Pro app menu and launch stock Exercise app (row 1 at x=233, y=215) to confirm stock OS remains intact
    logStep('Step 9: Opening Watch 3 Pro stock Exercise app to confirm stock OS works without reboot...');
    await pressCrown(500);
    await sleep(6500);
    await tapWatch(233, 215, 350);
    await sleep(6000);
    await capture('18-wp3-stock-app-working.png');
  }

  app.quit();
}

app.setName('TurnDot Watch Lab');

app.whenReady().then(async () => {
  // Prime Chromium per-process CPU usage baseline so the first files:metrics poll has valid deltas
  try {
    app.getAppMetrics();
  } catch {
    // ignore
  }
  // Enforce strict permissions (deny geolocation, camera, bluetooth, notifications, etc.)
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  // Strict Content Security Policy + COOP/COEP enforcement on all local document responses
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    if (details.url.startsWith('http://127.0.0.1:') || details.url.startsWith('http://localhost:')) {
      headers['Cross-Origin-Opener-Policy'] = ['same-origin'];
      headers['Cross-Origin-Embedder-Policy'] = ['require-corp'];
      if (details.resourceType === 'mainFrame') {
        const origin = new URL(details.url).origin;
        const loopbackOrigin = assetServer ? assetServer.baseUrl : origin;
        const connectSrc = devUrl ? `'self' ${origin} ${loopbackOrigin} ws://127.0.0.1:5173` : `'self' ${loopbackOrigin}`;
        const scriptSrc = devUrl
          ? `'self' 'unsafe-inline' 'wasm-unsafe-eval' ${origin} ${loopbackOrigin}`
          : `'self' 'wasm-unsafe-eval' ${loopbackOrigin}`;
        headers['Content-Security-Policy'] = [
          `default-src 'self' ${loopbackOrigin}; script-src ${scriptSrc}; worker-src 'self' blob: ${loopbackOrigin}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${loopbackOrigin}; connect-src ${connectSrc}; frame-src 'self' ${loopbackOrigin}; object-src 'none'; base-uri 'self';`,
        ];
      }
    }
    callback({ responseHeaders: headers });
  });

  stockManager = new StockResourceManager(app.getPath('userData'));
  armWorker = new ArmWorkerManager(resolveWorkerCommand);
  const bundledTurnDot = path.join(resolveBundledAppsDir(), 'TurnDot-0.6.0.wp2app');
  wp3AppsManager = new Wp3AppsManager(app.getPath('userData'), bundledTurnDot, armWorker);
  soundManager = new SoundStudioManager(
    app.getPath('userData'),
    path.join(stockManager.baseDir, 'fixtures', 'stock-audio.bin')
  );
  assetServer = new LoopbackAssetServer({
    rendererDistDir: resolveRendererDistDir(),
    upstreamWebDir: resolveUpstreamWebDir(),
    bundledAppsDir: resolveBundledAppsDir(),
    stockManager,
    wp3AppsManager,
    soundManager,
    allowDevOrigin: devUrl ? new URL(devUrl).origin : undefined,
  });
  const baseUrl = await assetServer.start();
  stockManager.setServerBaseUrl(baseUrl);

  registerIpcHandlers();

  if (!process.argv.some((a) => a.startsWith('--smoke-capture='))) {
    splashWindow = createSplash();
  }
  mainWindow = createMainWindow();
  void runSmokeCaptureIfRequested(mainWindow);
});

app.on('window-all-closed', async () => {
  activeDownloadAbort?.abort();
  activeWp3AppsAbort?.abort();
  await armWorker?.dispose();
  await assetServer?.stop();
  app.quit();
});
