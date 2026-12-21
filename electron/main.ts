import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { LabSettings } from '../shared/types';
import { ArmWorkerManager } from './armWorkerManager';
import { LoopbackAssetServer } from './loopbackServer';
import { StockResourceManager } from './stockManager';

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
let assetServer: LoopbackAssetServer;
let armWorker: ArmWorkerManager;
let activeDownloadAbort: AbortController | null = null;
let lastCpuUsage = process.cpuUsage();
let lastCpuTime = Date.now();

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
    <div style="font-size:11px;letter-spacing:4px;color:#A0A0A5;margin-top:6px;">WATCH LAB · 1.0.0 ALPHA</div>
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
    version: '1.0.0-alpha',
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

  ipcMain.handle('files:metrics', () => {
    const mem = process.memoryUsage();
    const now = Date.now();
    const elapsedMs = Math.max(1, now - lastCpuTime);
    const diff = process.cpuUsage(lastCpuUsage);
    lastCpuUsage = process.cpuUsage();
    lastCpuTime = now;
    const cpuPercent = Math.min(100, Math.round(((diff.user + diff.system) / 1000 / elapsedMs) * 100));
    return {
      memoryMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      cpuPercent,
      uptimeSec: Math.round(process.uptime()),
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
    if (level >= 2) console.error(`[renderer-console:${level}] ${message}`);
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
          setTimeout(() => btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })), 140);
        }
      })()
    `);
    await sleep(3000);
    await capture('07-stock-watch3pro-menu.png');
  }

  app.quit();
}

app.setName('TurnDot Watch Lab');

app.whenReady().then(async () => {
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
  assetServer = new LoopbackAssetServer({
    rendererDistDir: resolveRendererDistDir(),
    upstreamWebDir: resolveUpstreamWebDir(),
    bundledAppsDir: resolveBundledAppsDir(),
    stockManager,
    allowDevOrigin: devUrl ? new URL(devUrl).origin : undefined,
  });
  const baseUrl = await assetServer.start();
  stockManager.setServerBaseUrl(baseUrl);
  armWorker = new ArmWorkerManager(resolveWorkerCommand);

  registerIpcHandlers();

  if (!process.argv.some((a) => a.startsWith('--smoke-capture='))) {
    splashWindow = createSplash();
  }
  mainWindow = createMainWindow();
  void runSmokeCaptureIfRequested(mainWindow);
});

app.on('window-all-closed', async () => {
  activeDownloadAbort?.abort();
  await armWorker?.dispose();
  await assetServer?.stop();
  app.quit();
});
