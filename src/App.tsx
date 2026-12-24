import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Clock,
  Cpu,
  FlaskConical,
  HardDrive,
  Navigation,
  Package,
  Pause,
  Play,
  RotateCcw,
  Save,
  Settings,
  Sliders,
  Volume2,
  Watch,
  X,
} from 'lucide-react';
import type {
  ActiveMode,
  ArmStateResponse,
  ChannelReplayReport,
  ConsoleLogEntry,
  HardwareSimState,
  LabSection,
  LabSettings,
  PackageMetadata,
  RecordedSessionEvent,
  SoundStudioStatus,
  StockBootVariant,
  StockCacheStatus,
  StockDownloadProgress,
  WatchViewMode,
  WirePacketRecord,
  Wp3AppsCacheStatus,
  Wp3AppsDownloadProgress,
} from '../shared/types';
import { StockWatch3ProAdapter, type StockEngineState } from './emulator/stockAdapter';
import type { VirtualBleStatus } from './emulator/virtualBleHci';
import { LiveMetricsStore } from './utils/metricsTracker';
import {
  ACK_LABELS,
  DEFAULT_FAULT_CONFIG,
  TurnLinkController,
  bytesToHex,
  decodeTa2Ack,
  encodeTd2Frame,
  formatTd1Cue,
  type FrameSender,
  type NavigationCue,
  type NetworkFaultConfig,
  type TurnLinkStats,
} from './protocol/turnLink';
import { importGpxRoute, importJsonRoute, SAMPLE_ROUTES, stepToTd1, type SampleRoute } from './protocol/routes';
import { WatchChassis, type TouchEventInfo } from './components/WatchChassis';
import { VirtualPhonePanel } from './components/VirtualPhonePanel';
import { HardwarePanel } from './components/HardwarePanel';
import { AppManagerPanel } from './components/AppManagerPanel';
import { TestingPanel, type AutoCheckItem } from './components/TestingPanel';
import { StockAndStoragePanel } from './components/StockAndStoragePanel';
import { SoundStudioPanel } from './components/SoundStudioPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { BottomConsole } from './components/BottomConsole';
import { FirstRunWizard } from './components/FirstRunWizard';

const DEFAULT_HW: HardwareSimState = {
  batteryPercent: 78,
  charging: false,
  brightness: 100,
  screenTimeoutSec: 15,
  alwaysOnDisplay: false,
  screenAwake: true,
  accelX: 0,
  accelY: 0,
  accelZ: 1000,
  gyroX: 0,
  gyroY: 0,
  gyroZ: 0,
  gyroFollowModel: true,
  pitchDeg: 0,
  rollDeg: 0,
  raiseToWake: true,
  wristWorn: true,
  rawOptical: false,
  healthOverrideEnabled: false,
  heartRateBpm: 72,
  spo2Percent: 98,
  ambientLux: 350,
  gpsEnabled: false,
  gpsLat: 6.8935,
  gpsLon: 79.8558,
  gpsAltitudeM: 12,
  gpsSpeedKmh: 0,
  gpsHeadingDeg: 348,
  gpsSignalState: 'locked',
  gpsUpdateIntervalMs: 1000,
  speakerEnabled: true,
  virtualConnected: true,
};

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

function nowStamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function matchShortcut(e: KeyboardEvent, binding: string): boolean {
  const parts = binding.split('+').map((s) => s.trim().toLowerCase());
  const keyPart = parts[parts.length - 1];
  const needCtrl = parts.includes('ctrl');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  if (e.ctrlKey !== needCtrl || e.altKey !== needAlt || e.shiftKey !== needShift) return false;
  const pressed = e.code === 'Space' ? 'space' : e.key.toLowerCase();
  return pressed === keyPart;
}

const NAV_ITEMS: Array<{ id: LabSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'device', label: 'Device', icon: Watch },
  { id: 'stock', label: 'Stock Emulator', icon: Play },
  { id: 'turndot', label: 'TurnDot', icon: Cpu },
  { id: 'navigation', label: 'Navigation', icon: Navigation },
  { id: 'sensors', label: 'Sensors', icon: Sliders },
  { id: 'apps', label: 'Applications', icon: Package },
  { id: 'sound', label: 'Sound Studio', icon: Volume2 },
  { id: 'testing', label: 'Testing', icon: FlaskConical },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const DEFAULT_BLE_STATUS: VirtualBleStatus = {
  state: 'idle',
  message: 'Virtual BLE HCI standby',
  connected: false,
  channelReady: false,
  keyMode: 'none',
  runningSlot: 0xff,
  appFlags: 0,
  stubVersion: null,
  modelId: null,
  txFrames: 0,
  rxEvents: 0,
};

function hexToUint8(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export const App: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stockAdapterRef = useRef<StockWatch3ProAdapter | null>(null);
  const turnLinkRef = useRef<TurnLinkController>(new TurnLinkController(600n));
  const armNowRef = useRef<number>(0);
  const lastPacketSentRef = useRef<string | null>(null);
  const activeCueRef = useRef<{ td1: string; observedMs: number; demo: boolean } | null>(null);
  const tickBusyRef = useRef(false);
  const logIdRef = useRef(1);
  const wireIdRef = useRef(1);
  const frameVersionRef = useRef(0);
  const metricsStoreRef = useRef<LiveMetricsStore | null>(null);
  if (!metricsStoreRef.current) {
    metricsStoreRef.current = new LiveMetricsStore(1000);
  }
  const stockHasFirstFrameRef = useRef(false);

  const [section, setSection] = useState<LabSection>('turndot');
  const [activeMode, setActiveMode] = useState<ActiveMode>('turndot');
  const [viewMode, setViewMode] = useState<WatchViewMode>('front');
  const [zoom, setZoom] = useState(1.0);
  const [pixelAccurate, setPixelAccurate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(true);

  const [appInfo, setAppInfo] = useState<{
    version: string;
    serverBaseUrl: string;
    authToken: string;
    bundledTurnDotPath: string;
    bundledPreviewUrl: string;
    userDataDir: string;
  } | null>(null);
  const [settings, setSettings] = useState<LabSettings>(DEFAULT_SETTINGS);
  const [showWizard, setShowWizard] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);

  // Stock Mode A & WP3 Apps state
  const [stockStatus, setStockStatus] = useState<StockCacheStatus | null>(null);
  const [wp3AppsStatus, setWp3AppsStatus] = useState<Wp3AppsCacheStatus | null>(null);
  const [soundStatus, setSoundStatus] = useState<SoundStudioStatus | null>(null);
  const [stockBootVariant, setStockBootVariant] = useState<StockBootVariant>('stock');
  const [stockEngineState, setStockEngineState] = useState<StockEngineState>('idle');
  const [stockMessage, setStockMessage] = useState('Ready to boot CMF Watch 3 Pro stock firmware 1.0.1.77 locally.');
  const [stockHasFirstFrame, setStockHasFirstFrame] = useState(false);
  const [stockWatchFaceReady, setStockWatchFaceReady] = useState(false);
  const [stockReadinessMissing, setStockReadinessMissing] = useState<string | null>(null);
  const [bleStatus, setBleStatus] = useState<VirtualBleStatus>(DEFAULT_BLE_STATUS);
  const [downloadingStock, setDownloadingStock] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<StockDownloadProgress | null>(null);
  const [downloadingWp3Apps, setDownloadingWp3Apps] = useState(false);
  const [wp3AppsProgress, setWp3AppsProgress] = useState<Wp3AppsDownloadProgress | null>(null);
  const [uartLines, setUartLines] = useState<string[]>([]);
  const [motorLabel, setMotorLabel] = useState('Off');
  const [motorActive, setMotorActive] = useState(false);
  const [motorLog, setMotorLog] = useState('');
  const pendingWp3AckRef = useRef<Array<{ resolve: (hex: string) => void; timer: ReturnType<typeof setTimeout> }>>([]);
  const wp3ClockBaseRef = useRef<number>(Date.now());
  const wp3HeartbeatBusyRef = useRef<boolean>(false);

  // Mode B TurnDot ARM state
  const [packages, setPackages] = useState<PackageMetadata[]>([]);
  const [activePkgPath, setActivePkgPath] = useState<string | null>(null);
  const [armState, setArmState] = useState<ArmStateResponse>({
    status: 'idle',
    now_ms: 0,
    flips: 0,
    rects: 0,
    stack_written: 0,
    stack_limit: 8192,
    exited: null,
    crashed: null,
    next_deadline_ms: null,
    waiting_timeout_ms: null,
    acks: [],
  });
  const [armRealtimeClock, setArmRealtimeClock] = useState(true);
  const [armSnapshot, setArmSnapshot] = useState<Record<string, unknown> | null>(null);

  // Mode C Navigation & Virtual Phone state
  const [routes, setRoutes] = useState<SampleRoute[]>(SAMPLE_ROUTES);
  const [selectedRouteId, setSelectedRouteId] = useState<string>(SAMPLE_ROUTES[0].id);
  const [stepIndex, setStepIndex] = useState(0);
  const [isRoutePlaying, setIsRoutePlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [faults, setFaults] = useState<NetworkFaultConfig>(DEFAULT_FAULT_CONFIG);
  const [linkStats, setLinkStats] = useState<TurnLinkStats>(() => turnLinkRef.current.getStats());
  const [lastNotification, setLastNotification] = useState<{
    title: string;
    subtext: string;
    mode: string;
    td1: string;
  } | null>(null);

  // Hardware & Diagnostics state
  const [hw, setHw] = useState<HardwareSimState>(DEFAULT_HW);
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([]);
  const [wirePackets, setWirePackets] = useState<WirePacketRecord[]>([]);
  const [lastTouch, setLastTouch] = useState<TouchEventInfo | null>(null);
  const [lastCrownEvent, setLastCrownEvent] = useState<{ at: string; kind: string; delta?: number } | null>(null);
  const [hoverPixel, setHoverPixel] = useState<{ x: number; y: number; hex: string; rgb565: string } | null>(null);

  // Testing & Recording state
  const [channelReport, setChannelReport] = useState<ChannelReplayReport | null>(null);
  const [runningReplay, setRunningReplay] = useState(false);
  const [autoChecks, setAutoChecks] = useState<AutoCheckItem[]>([]);
  const [runningAutoChecks, setRunningAutoChecks] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedEvents, setRecordedEvents] = useState<RecordedSessionEvent[]>([]);

  const addLog = useCallback(
    (source: ConsoleLogEntry['source'], level: ConsoleLogEntry['level'], message: string, detail?: string) => {
      setLogs((prev) => {
        const next = [...prev, { id: logIdRef.current++, timestamp: nowStamp(), source, level, message, detail }];
        return next.length > 400 ? next.slice(-400) : next;
      });
    },
    []
  );

  const recordWire = useCallback((rec: Omit<WirePacketRecord, 'id'>) => {
    setWirePackets((prev) => {
      const next = [...prev, { ...rec, id: wireIdRef.current++ }];
      return next.length > 250 ? next.slice(-250) : next;
    });
  }, []);

  const imageDataRef = useRef<ImageData | null>(null);

  const paintRgba = useCallback((rgba: Uint8Array | Uint8ClampedArray) => {
    const canvas = canvasRef.current;
    if (!canvas || rgba.length !== 466 * 466 * 4) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    if (!imageDataRef.current) {
      imageDataRef.current = ctx.createImageData(466, 466);
    }
    imageDataRef.current.data.set(rgba);
    ctx.putImageData(imageDataRef.current, 0, 0);
    frameVersionRef.current += 1;
    metricsStoreRef.current?.recordCanvasPaint(performance.now());
  }, []);

  const applyArmResponse = useCallback(
    (resp: ArmStateResponse) => {
      armNowRef.current = resp.now_ms;
      setArmState(resp);
      if (resp.frame_rgba) {
        paintRgba(resp.frame_rgba);
      }
      if (resp.crashed) {
        addLog('arm', 'error', `ARM guest fault: ${resp.crashed.message}`);
      } else if (resp.exited !== null && resp.status === 'exited') {
        addLog('arm', 'warn', `TurnDot application exited cleanly (code ${resp.exited})`);
      }
    },
    [addLog, paintRgba]
  );

  const loadTurnDotApp = useCallback(
    async (pkgPath?: string) => {
      try {
        if (!settings.allowConcurrentEngines && stockAdapterRef.current?.isRunning) {
          stockAdapterRef.current.stop();
          setStockEngineState('idle');
          stockHasFirstFrameRef.current = false;
          setStockHasFirstFrame(false);
          setStockWatchFaceReady(false);
          setStockReadinessMissing(null);
          addLog('system', 'info', 'Released Stock Watch WASM engine before launching Mode B.');
        }
        metricsStoreRef.current?.resetDisplayCounters();
        setActiveMode('turndot');
        turnLinkRef.current.reset(600n);
        setLinkStats(turnLinkRef.current.getStats());
        activeCueRef.current = null;
        setIsRoutePlaying(false);

        const resp = await window.watchLab.arm.load(pkgPath);
        if (pkgPath) setActivePkgPath(pkgPath);
        applyArmResponse(resp);
        addLog(
          'arm',
          'success',
          `Loaded ${resp.package?.name || 'TurnDot'} (ABI ${resp.package?.abi || '1.3'}, WP3) on Unicorn Cortex-M4`,
          `flips=${resp.flips}, stack=${resp.stack_written}B`
        );
      } catch (err) {
        addLog('arm', 'error', `Failed to load ARM package: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [addLog, applyArmResponse, settings.allowConcurrentEngines]
  );

  // Initialize app info, settings, stock cache status, TurnDot package, and boot Mode B automatically
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const [info, savedSettings, stStatus, appsStatus, sndStatus] = await Promise.all([
        window.watchLab.appInfo(),
        window.watchLab.settings.get(),
        window.watchLab.stock.getStatus(),
        window.watchLab.wp3Apps.getStatus(),
        window.watchLab.sound.getStatus(),
      ]);
      if (!mounted) return;
      setAppInfo(info);
      setSettings(savedSettings);
      setPixelAccurate(savedSettings.pixelAccurateInspection);
      setStockStatus(stStatus);
      setWp3AppsStatus(appsStatus);
      setSoundStatus(sndStatus);
      if (!savedSettings.firstRunCompleted) {
        setShowWizard(true);
      }

      addLog(
        'system',
        'info',
        `TurnDot Watch Lab ${info.version} initialized (${window.crossOriginIsolated ? 'COOP/COEP Isolated' : 'Unisolated'})`,
        `Loopback: ${info.serverBaseUrl}`
      );

      // Inspect and load bundled TurnDot 0.6.0 WP3 package
      try {
        const meta = await window.watchLab.arm.inspectPackage(info.bundledTurnDotPath);
        if (!mounted) return;
        setPackages([meta]);
        setActivePkgPath(info.bundledTurnDotPath);
        const resp = await window.watchLab.arm.load(info.bundledTurnDotPath);
        if (!mounted) return;
        applyArmResponse(resp);
        addLog('arm', 'success', `Booted TurnDot 0.6.0 on Cortex-M4 (SHA-256 ${meta.sha256.slice(0, 12)}…)`);
      } catch (err) {
        addLog('arm', 'error', `Initial TurnDot load failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    };

    void init();
    const unsubProgress = window.watchLab.stock.onDownloadProgress((p) => {
      setDownloadProgress(p);
      if (p.stage === 'done') {
        setDownloadingStock(false);
        void window.watchLab.stock.getStatus().then(setStockStatus);
        void window.watchLab.sound.getStatus().then(setSoundStatus);
        addLog('stock', 'success', p.message);
      } else if (p.stage === 'error') {
        setDownloadingStock(false);
        addLog('stock', 'error', p.message);
      }
    });
    const unsubWp3AppsProgress = window.watchLab.wp3Apps.onDownloadProgress((p) => {
      setWp3AppsProgress(p);
      if (p.stage === 'done') {
        setDownloadingWp3Apps(false);
        void window.watchLab.wp3Apps.getStatus().then(setWp3AppsStatus);
        addLog('stock', 'success', p.message);
      } else if (p.stage === 'error') {
        setDownloadingWp3Apps(false);
        addLog('stock', 'error', p.message);
      }
    });

    const displayMetricsTimer = setInterval(() => {
      metricsStoreRef.current?.publishDisplayMetrics(performance.now());
    }, 500);

    const pollProcessMetrics = async () => {
      try {
        const m = await window.watchLab.files.getSystemMetrics();
        if (mounted) metricsStoreRef.current?.setProcessMetrics(m);
      } catch {
        // ignore
      }
    };
    void pollProcessMetrics();
    const metricsTimer = setInterval(() => {
      void pollProcessMetrics();
    }, 2500);

    return () => {
      mounted = false;
      unsubProgress();
      unsubWp3AppsProgress();
      clearInterval(displayMetricsTimer);
      clearInterval(metricsTimer);
      stockAdapterRef.current?.stop();
    };
  }, [addLog, applyArmResponse]);

  // Mode B real-time virtual clock & TurnLink heartbeat (event-driven: idles at 0% when no timers active)
  useEffect(() => {
    if (activeMode !== 'turndot' || !armRealtimeClock || armState.status !== 'running') return;
    const timer = setInterval(async () => {
      if (tickBusyRef.current) return;
      const hasDeadline = armState.next_deadline_ms !== null;
      const hasActiveCue = activeCueRef.current !== null && !faults.disconnected;
      if (!hasDeadline && !hasActiveCue) return;
      tickBusyRef.current = true;
      try {
        const nextResp = await window.watchLab.arm.advanceTime(250);
        applyArmResponse(nextResp);
        // Repeat latest valid cue every 4s (TurnLink heartbeat) if connected & not paused
        if (hasActiveCue && activeCueRef.current && nextResp.status === 'running') {
          const link = turnLinkRef.current;
          if (link.connected && nextResp.now_ms >= link.renewMs) {
            await sendTd2Payload(activeCueRef.current.td1, activeCueRef.current.observedMs, activeCueRef.current.demo, false);
          }
        }
      } catch {
        // ignore race on reset
      } finally {
        tickBusyRef.current = false;
      }
    }, 250);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, armRealtimeClock, armState.status, armState.next_deadline_ms, faults.disconnected]);

  // Mode C Virtual Phone -> Genuine Watch 3 Pro WP3 Apps BLE OR Mode B ARM Wire Exchange
  const sendTd2Payload = useCallback(
    async (td1: string, observedMs: number, demo: boolean, forceSend = true) => {
      const useWp3StockBle =
        activeMode === 'stock' &&
        stockBootVariant === 'wp3-apps' &&
        Boolean(stockAdapterRef.current?.isRunning);

      if (useWp3StockBle) {
        const adapter = stockAdapterRef.current!;
        const ble = adapter.bleStatus;
        if (!ble || !ble.channelReady) {
          addLog(
            'wire',
            'warn',
            'Watch 3 Pro Virtual BLE WP3 Stub channel is not ready yet. Wait for BLE handshake to complete.'
          );
          return;
        }
        const currentFaults = faults;
        const nowMs = Math.max(100, Date.now() - wp3ClockBaseRef.current);

        const waitForWp3Ack = (timeoutMs = 3500): Promise<string | null> =>
          new Promise((resolve) => {
            const entry = {
              resolve: (hex: string) => {
                clearTimeout(entry.timer);
                resolve(hex);
              },
              timer: setTimeout(() => {
                const idx = pendingWp3AckRef.current.indexOf(entry);
                if (idx >= 0) pendingWp3AckRef.current.splice(idx, 1);
                resolve(null);
              }, timeoutMs),
            };
            pendingWp3AckRef.current.push(entry);
          });

        const bleTransport: FrameSender = async (packetHex, atMs, meta) => {
          if (currentFaults.disconnected || currentFaults.dropNextPacket) {
            if (currentFaults.dropNextPacket) setFaults((f) => ({ ...f, dropNextPacket: false }));
            recordWire({
              atMs,
              direction: 'drop',
              kind: meta.kind,
              session: meta.session.toString(),
              seq: meta.seq,
              body: meta.body,
              hex: packetHex,
              note: currentFaults.disconnected ? 'Virtual BLE disconnected' : 'Injected packet drop',
            });
            return null;
          }
          if (currentFaults.enabled && currentFaults.latencyMs > 0) {
            await new Promise((r) => setTimeout(r, currentFaults.latencyMs));
          }
          recordWire({
            atMs,
            direction: 'tx',
            kind: meta.kind,
            session: meta.session.toString(),
            seq: meta.seq,
            stampMs: meta.stampMs,
            ttlMs: meta.ttlMs,
            body: meta.body,
            hex: packetHex,
            note: 'WP3 BLE 0x90A5',
          });

          const ackPromise = waitForWp3Ack(4000);
          const sent = await adapter.sendWp3AppMessage(hexToUint8(packetHex), 0xff);
          if (!sent.ok) {
            addLog(
              'wire',
              'warn',
              `Watch 3 Pro WP3 Stub returned ${sent.statusName} — launch Apps → TurnDot on the watch first.`
            );
            return null;
          }
          lastPacketSentRef.current = packetHex;
          // Nudge stub drain with a PING if unsolicited kick didn't arrive within 400ms
          const ackHex = await Promise.race([
            ackPromise,
            new Promise<string | null>((resolve) => {
              setTimeout(async () => {
                try {
                  await adapter.pingWp3Stub();
                } catch {
                  // ignore
                }
                resolve(await ackPromise);
              }, 450);
            }),
          ]);
          if (!ackHex) return null;
          const decoded = decodeTa2Ack(ackHex);
          if (currentFaults.dropAck) {
            recordWire({
              atMs: Date.now() - wp3ClockBaseRef.current,
              direction: 'drop',
              kind: 'TA2',
              session: decoded.session.toString(),
              seq: decoded.seq,
              ackCode: decoded.code,
              ackLabel: decoded.label,
              hex: decoded.hex,
              note: 'Missing ACK fault',
            });
            return null;
          }
          recordWire({
            atMs: Date.now() - wp3ClockBaseRef.current,
            direction: 'rx',
            kind: 'TA2',
            session: decoded.session.toString(),
            seq: decoded.seq,
            ackCode: decoded.code,
            ackLabel: decoded.label,
            hex: decoded.hex,
            note: 'WP3 BLE 0xB0A6',
          });
          return ackHex;
        };

        let res = await turnLinkRef.current.update(bleTransport, nowMs, td1, nowMs, demo, forceSend);
        // If host/TCI jitter caused a single LATE (4) skew rejection, immediately resync clock via fresh TD2H
        if (res.ackCode === 4 && !currentFaults.disconnected) {
          const retryNow = Math.max(nowMs + 50, Date.now() - wp3ClockBaseRef.current);
          res = await turnLinkRef.current.update(bleTransport, retryNow, td1, retryNow, demo, true);
        }
        setLinkStats(turnLinkRef.current.getStats());
        if (res.sent) {
          addLog(
            'wire',
            res.ackCode === 0 ? 'success' : res.ackCode === 1 ? 'info' : 'warn',
            `[WP3 BLE] Sent ${td1}`,
            res.ackCode !== null ? `TA2=${res.ackCode} (${ACK_LABELS[res.ackCode] || 'NO_ACK'})` : 'Queued via 0x90A5'
          );
        }
        return;
      }

      if (activeMode !== 'turndot') {
        await loadTurnDotApp(activePkgPath || undefined);
      } else if (armState.status === 'exited' || armState.status === 'crashed') {
        const r = await window.watchLab.arm.reset(activePkgPath || undefined);
        applyArmResponse(r);
      }

      const currentFaults = faults;
      const nowMs = Math.max(armNowRef.current + 40, 100);

      const transport: FrameSender = async (packetHex, atMs, meta) => {
        if (isRecording) {
          setRecordedEvents((ev) => [...ev, { tMs: atMs, kind: 'message', payload: { hex: packetHex } }]);
        }

        // Fault: Disconnected or Drop Next Packet
        if (currentFaults.disconnected || currentFaults.dropNextPacket) {
          if (currentFaults.dropNextPacket) {
            setFaults((f) => ({ ...f, dropNextPacket: false }));
          }
          recordWire({
            atMs,
            direction: 'drop',
            kind: meta.kind,
            session: meta.session.toString(),
            seq: meta.seq,
            stampMs: meta.stampMs,
            ttlMs: meta.ttlMs,
            body: meta.body,
            hex: packetHex,
            note: currentFaults.disconnected ? 'Link disconnected' : 'Injected packet drop',
          });
          addLog('wire', 'warn', `Dropped ${meta.kind} seq=${meta.seq} (${currentFaults.disconnected ? 'disconnected' : 'drop fault'})`);
          return null;
        }

        // Fault: Out-of-order replay injects previous packet right before current
        if (currentFaults.outOfOrderNext && lastPacketSentRef.current) {
          const oldHex = lastPacketSentRef.current;
          setFaults((f) => ({ ...f, outOfOrderNext: false }));
          const oldResp = await window.watchLab.arm.sendMessage(oldHex, atMs);
          applyArmResponse(oldResp);
          recordWire({
            atMs,
            direction: 'tx',
            kind: 'TD2N',
            session: meta.session.toString(),
            seq: Math.max(0, meta.seq - 1),
            body: '(out-of-order replay)',
            hex: oldHex,
            note: 'Out-of-order fault',
          });
          if (oldResp.acks[0]) {
            const dec = decodeTa2Ack(oldResp.acks[0]);
            recordWire({
              atMs,
              direction: 'rx',
              kind: 'TA2',
              session: dec.session.toString(),
              seq: dec.seq,
              ackCode: dec.code,
              ackLabel: dec.label,
              hex: dec.hex,
            });
          }
        }

        const deliveryMs = atMs + (currentFaults.enabled ? currentFaults.latencyMs : 0);
        recordWire({
          atMs: deliveryMs,
          direction: 'tx',
          kind: meta.kind,
          session: meta.session.toString(),
          seq: meta.seq,
          stampMs: meta.stampMs,
          ttlMs: meta.ttlMs,
          body: meta.body,
          hex: packetHex,
          note: currentFaults.latencyMs > 0 ? `+${currentFaults.latencyMs}ms delay` : undefined,
        });

        const resp = await window.watchLab.arm.sendMessage(packetHex, deliveryMs);
        applyArmResponse(resp);
        lastPacketSentRef.current = packetHex;

        // Fault: Duplicate packet sends identical frame a second time
        if (currentFaults.duplicatePacket) {
          setFaults((f) => ({ ...f, duplicatePacket: false }));
          const dupResp = await window.watchLab.arm.sendMessage(packetHex, deliveryMs + 120);
          applyArmResponse(dupResp);
          recordWire({
            atMs: deliveryMs + 120,
            direction: 'tx',
            kind: meta.kind,
            session: meta.session.toString(),
            seq: meta.seq,
            body: meta.body,
            hex: packetHex,
            note: 'Injected duplicate',
          });
          if (dupResp.acks[0]) {
            const dec = decodeTa2Ack(dupResp.acks[0]);
            recordWire({
              atMs: deliveryMs + 120,
              direction: 'rx',
              kind: 'TA2',
              session: dec.session.toString(),
              seq: dec.seq,
              ackCode: dec.code,
              ackLabel: dec.label,
              hex: dec.hex,
              note: 'Duplicate reply',
            });
          }
        }

        const ackHex = resp.acks[0] || null;
        if (!ackHex) return null;

        const decoded = decodeTa2Ack(ackHex);
        if (currentFaults.dropAck) {
          recordWire({
            atMs: deliveryMs,
            direction: 'drop',
            kind: 'TA2',
            session: decoded.session.toString(),
            seq: decoded.seq,
            ackCode: decoded.code,
            ackLabel: decoded.label,
            hex: decoded.hex,
            note: 'Missing ACK fault',
          });
          addLog('wire', 'warn', `Dropped TA2 receipt for seq=${decoded.seq} (missing ACK fault)`);
          return null;
        }

        recordWire({
          atMs: deliveryMs,
          direction: 'rx',
          kind: 'TA2',
          session: decoded.session.toString(),
          seq: decoded.seq,
          ackCode: decoded.code,
          ackLabel: decoded.label,
          hex: decoded.hex,
        });
        return ackHex;
      };

      const res = await turnLinkRef.current.update(transport, nowMs, td1, observedMs, demo, forceSend);
      setLinkStats(turnLinkRef.current.getStats());
      if (res.sent) {
        addLog(
          'wire',
          res.ackCode === 0 ? 'success' : res.ackCode === 1 ? 'info' : 'warn',
          `Sent ${td1}`,
          res.ackCode !== null ? `TA2=${res.ackCode} (${ACK_LABELS[res.ackCode] || 'NO_ACK'})` : undefined
        );
      }
    },
    [activeMode, activePkgPath, addLog, applyArmResponse, armState.status, faults, isRecording, loadTurnDotApp, recordWire, stockBootVariant]
  );

  // WP3 Apps Mode TurnLink 4s freshness renewal heartbeat (keeps TurnDot inside Watch 3 Pro fresh without switching engines)
  useEffect(() => {
    if (
      activeMode !== 'stock' ||
      stockBootVariant !== 'wp3-apps' ||
      !bleStatus.channelReady ||
      bleStatus.runningSlot === 0xff ||
      faults.disconnected
    ) {
      return;
    }
    const timer = setInterval(async () => {
      if (wp3HeartbeatBusyRef.current || !activeCueRef.current) return;
      const nowMs = Math.max(100, Date.now() - wp3ClockBaseRef.current);
      if (turnLinkRef.current.connected && nowMs >= turnLinkRef.current.renewMs) {
        wp3HeartbeatBusyRef.current = true;
        try {
          await sendTd2Payload(activeCueRef.current.td1, nowMs, activeCueRef.current.demo, false);
        } catch {
          // ignore transient poll overlap
        } finally {
          wp3HeartbeatBusyRef.current = false;
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeMode, stockBootVariant, bleStatus.channelReady, bleStatus.runningSlot, faults.disconnected, sendTd2Payload]);

  // Mode C Route Playback Timer
  const activeRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];

  const deliverRouteStep = useCallback(
    async (route: SampleRoute, idx: number) => {
      const step = route.steps[idx];
      if (!step) return;
      const td1 = stepToTd1(step);
      const observedMs = armNowRef.current;
      activeCueRef.current = { td1, observedMs, demo: false };
      setLastNotification({
        title: step.notificationTitle,
        subtext: step.notificationSubtext,
        mode: step.cue?.mode || route.mode,
        td1,
      });
      // Also update virtual GPS coordinates for unified telemetry!
      setHw((prev) => ({
        ...prev,
        gpsLat: step.lat,
        gpsLon: step.lon,
        gpsSpeedKmh: step.speedKmh,
        gpsHeadingDeg: step.headingDeg,
      }));
      if (activeMode === 'stock' && stockAdapterRef.current?.isRunning && hw.gpsEnabled) {
        stockAdapterRef.current.sendGps(true, step.lat, step.lon);
      }
      await sendTd2Payload(td1, observedMs, false, true);
    },
    [activeMode, hw.gpsEnabled, sendTd2Payload]
  );

  useEffect(() => {
    if (!isRoutePlaying) return;
    const step = activeRoute.steps[stepIndex];
    if (!step) {
      setIsRoutePlaying(false);
      return;
    }
    const delayMs = Math.max(250, Math.round(step.durationMs / playbackSpeed));
    const timer = setTimeout(() => {
      if (stepIndex + 1 < activeRoute.steps.length) {
        const nextIdx = stepIndex + 1;
        setStepIndex(nextIdx);
        void deliverRouteStep(activeRoute, nextIdx);
      } else {
        setIsRoutePlaying(false);
        addLog('wire', 'success', `Completed synthetic route: ${activeRoute.name}`);
      }
    }, delayMs);
    return () => clearTimeout(timer);
  }, [activeRoute, addLog, deliverRouteStep, isRoutePlaying, playbackSpeed, stepIndex]);

  // Mode A Stock Watch & WP3 Apps Boot / Stop
  const bootStockEmulator = useCallback(
    async (variant: StockBootVariant = stockBootVariant, snapshotId?: string) => {
      if (!stockStatus?.ready || !appInfo) {
        addLog('stock', 'warn', 'Stock Watch 3 Pro cache is not ready. Complete setup first.');
        setSection('stock');
        return;
      }
      if (variant === 'wp3-apps' && !wp3AppsStatus?.ready && !snapshotId) {
        addLog('stock', 'warn', 'WP3 Apps bundle (1.0.1.77-wp3.2 + WP3 Loader) is not prepared yet.');
        setSection('stock');
        return;
      }
      if (!settings.allowConcurrentEngines) {
        setIsRoutePlaying(false);
        await window.watchLab.arm.dispose();
        setArmState((s) => ({ ...s, status: 'idle' }));
        addLog('system', 'info', 'Released standalone Mode B ARM worker before Watch 3 Pro boot.');
      }
      setActiveMode('stock');
      setStockBootVariant(variant);
      stockHasFirstFrameRef.current = false;
      setStockHasFirstFrame(false);
      setStockWatchFaceReady(false);
      setStockReadinessMissing(null);
      metricsStoreRef.current?.resetDisplayCounters();
      setBleStatus(DEFAULT_BLE_STATUS);
      setUartLines([]);
      wp3ClockBaseRef.current = Date.now();
      turnLinkRef.current.reset(BigInt(Math.floor(Date.now() % 1000000) + 700));
      setLinkStats(turnLinkRef.current.getStats());

      if (!stockAdapterRef.current) {
        stockAdapterRef.current = new StockWatch3ProAdapter({
          onStatus: (state, msg) => {
            setStockEngineState(state);
            setStockMessage(msg);
            addLog('stock', state === 'error' || state === 'halted' ? 'error' : state === 'running' ? 'success' : 'info', msg);
          },
          onFrame: (rgba, count) => {
            metricsStoreRef.current?.setPendingStockFrames(count);
            if (!stockHasFirstFrameRef.current) {
              stockHasFirstFrameRef.current = true;
              setStockHasFirstFrame(true);
            }
            paintRgba(rgba);
          },
          onUart: (chunk) => {
            setUartLines((prev) => [...prev, ...chunk.split('\n')].slice(-250));
          },
          onMotor: (label, duty, _hz, rawLog) => {
            setMotorLabel(label);
            setMotorActive(duty > 0);
            setMotorLog(rawLog);
          },
          onError: (msg) => {
            addLog('stock', 'error', msg);
          },
          onWatchFaceReady: () => {
            setStockWatchFaceReady(true);
            setStockReadinessMissing(null);
            stockAdapterRef.current?.sendPower(hw.batteryPercent, hw.charging);
            addLog('stock', 'success', 'Watch 3 Pro watch face active (view 16 painted).');
          },
          onReadinessMissing: (reason) => {
            setStockReadinessMissing(reason);
            addLog('stock', 'warn', reason);
          },
          onBleStatus: (st) => {
            setBleStatus(st);
          },
          onBleLog: (lvl, msg, detail) => {
            addLog('wire', lvl, msg, detail);
          },
          onWp3AppEvent: (ev) => {
            // Check for TurnDot 16-byte TA2 receipt
            if (ev.data.length === 16 && ev.data[0] === 0x54 && ev.data[1] === 0x41 && ev.data[2] === 0x32) {
              const hex = bytesToHex(ev.data);
              const waiter = pendingWp3AckRef.current.shift();
              if (waiter) {
                waiter.resolve(hex);
              } else {
                const dec = decodeTa2Ack(hex);
                recordWire({
                  atMs: Date.now() - wp3ClockBaseRef.current,
                  direction: 'rx',
                  kind: 'TA2',
                  session: dec.session.toString(),
                  seq: dec.seq,
                  ackCode: dec.code,
                  ackLabel: dec.label,
                  hex: dec.hex,
                  note: 'Unsolicited WP3 BLE 0xB0A6',
                });
              }
            }
          },
        });
      }

      // Use current page origin so Emscripten Worker stays strictly same-origin in both dev & packaged modes!
      const localOrigin = window.location.origin;
      try {
        await stockAdapterRef.current.boot({
          baseUrl: localOrigin,
          bootVariant: variant,
          wp3Slots: wp3AppsStatus?.slots ?? [],
          enableVirtualBle: variant === 'wp3-apps',
          snapshotId,
          initialHardware: hw,
          lowResourceMode: settings.lowResourceMode,
        });
      } catch {
        // error already logged via callback
      }
    },
    [
      addLog,
      appInfo,
      hw,
      paintRgba,
      recordWire,
      settings.allowConcurrentEngines,
      settings.lowResourceMode,
      stockBootVariant,
      stockStatus,
      wp3AppsStatus,
    ]
  );

  const stopStockEmulator = useCallback(() => {
    stockAdapterRef.current?.stop();
    setStockEngineState('idle');
    stockHasFirstFrameRef.current = false;
    setStockHasFirstFrame(false);
    setStockWatchFaceReady(false);
    setStockReadinessMissing(null);
    metricsStoreRef.current?.resetDisplayCounters();
    setBleStatus(DEFAULT_BLE_STATUS);
    setMotorActive(false);
    setMotorLabel('Off');
  }, []);

  // Unified Crown & Touch Handlers routing to active backend (Mode A Stock or Mode B TurnDot ARM)
  const handleCrownRotate = useCallback(
    async (delta: number) => {
      setLastCrownEvent({ at: nowStamp(), kind: delta > 0 ? 'ROTATE_CW' : 'ROTATE_CCW', delta });
      if (activeMode === 'stock') {
        stockAdapterRef.current?.unlockSpeaker();
        stockAdapterRef.current?.sendCrownRotate(delta * 2);
        addLog('crown', 'info', `Stock crown rotate ${delta > 0 ? 'CW (+80)' : 'CCW (-80)'}`);
      } else if (activeMode === 'turndot') {
        if (isRecording) {
          setRecordedEvents((ev) => [...ev, { tMs: armNowRef.current, kind: 'crown', payload: { delta } }]);
        }
        try {
          const resp = await window.watchLab.arm.crown(delta);
          applyArmResponse(resp);
          addLog('crown', 'info', `TurnDot crown ${delta > 0 ? '+1 (Arrival view)' : '-1 (Turn view)'}`);
        } catch (err) {
          addLog('crown', 'error', String(err));
        }
      }
    },
    [activeMode, addLog, applyArmResponse, isRecording]
  );

  const handleCrownPressDown = useCallback(() => {
    setLastCrownEvent({ at: nowStamp(), kind: 'PRESS_DOWN' });
    if (!hw.screenAwake) {
      setHw((prev) => ({ ...prev, screenAwake: true }));
    }
    if (activeMode === 'stock') {
      stockAdapterRef.current?.unlockSpeaker();
      stockAdapterRef.current?.sendCrownPress(true);
    }
  }, [activeMode, hw.screenAwake]);

  const handleCrownPressUp = useCallback(async () => {
    setLastCrownEvent({ at: nowStamp(), kind: 'PRESS_RELEASE' });
    if (activeMode === 'stock') {
      stockAdapterRef.current?.sendCrownPress(false);
      addLog('crown', 'info', 'Stock crown pressed & released');
    } else if (activeMode === 'turndot') {
      if (isRecording) {
        setRecordedEvents((ev) => [...ev, { tMs: armNowRef.current, kind: 'button', payload: {} }]);
      }
      try {
        const resp = await window.watchLab.arm.button();
        applyArmResponse(resp);
      } catch (err) {
        addLog('crown', 'error', String(err));
      }
    }
  }, [activeMode, addLog, applyArmResponse, isRecording]);

  const handleTouchEvent = useCallback(
    async (info: TouchEventInfo) => {
      setLastTouch(info);
      if (info.phase === 'rejected') {
        addLog('touch', 'warn', `Touch rejected at (${info.x}, ${info.y}) r=${info.radius}px > 233px`);
        return;
      }
      if (activeMode === 'stock') {
        stockAdapterRef.current?.unlockSpeaker();
        if (info.phase === 'down' || info.phase === 'move') {
          stockAdapterRef.current?.sendTouch(true, info.x, info.y);
        } else if (info.phase === 'up') {
          stockAdapterRef.current?.sendTouch(false, info.x, info.y);
        } else if (info.phase === 'swipe') {
          addLog('touch', 'info', `Stock CST820 swipe ${info.direction}`);
        }
      } else if (activeMode === 'turndot') {
        if (info.phase === 'tap') {
          if (isRecording) {
            setRecordedEvents((ev) => [...ev, { tMs: armNowRef.current, kind: 'touch', payload: { x: info.x, y: info.y } }]);
          }
          try {
            const resp = await window.watchLab.arm.touch(info.x, info.y);
            applyArmResponse(resp);
            addLog('touch', 'info', `TurnDot TOUCH_DOWN (${info.x}, ${info.y}) — toggled view / demo`);
          } catch (err) {
            addLog('touch', 'error', String(err));
          }
        } else if (info.phase === 'swipe') {
          addLog('touch', 'warn', info.note || `Swipe ${info.direction} unsupported by TurnDot 0.6.0 guest`);
        }
      }
    },
    [activeMode, addLog, applyArmResponse, isRecording]
  );

  // Sync Hardware Sensor Changes to Stock Engine
  const handleHwChange = useCallback(
    (patch: Partial<HardwareSimState>) => {
      setHw((prev) => {
        const next = { ...prev, ...patch };
        const adapter = stockAdapterRef.current;
        if (adapter?.isRunning) {
          if ('batteryPercent' in patch || 'charging' in patch) adapter.sendPower(next.batteryPercent, next.charging);
          if ('brightness' in patch) adapter.sendBrightness(next.brightness);
          if ('accelX' in patch || 'accelY' in patch || 'accelZ' in patch)
            adapter.sendAccel(next.accelX, next.accelY, next.accelZ);
          if ('gyroX' in patch || 'gyroY' in patch || 'gyroZ' in patch)
            adapter.sendGyro(next.gyroX, next.gyroY, next.gyroZ);
          if ('ambientLux' in patch) adapter.sendAmbientLight(next.ambientLux);
          if ('rawOptical' in patch || 'wristWorn' in patch || 'healthOverrideEnabled' in patch || 'heartRateBpm' in patch || 'spo2Percent' in patch) {
            adapter.sendOptical(next.rawOptical, next.wristWorn, next.healthOverrideEnabled, next.heartRateBpm, next.spo2Percent);
          }
          if ('gpsEnabled' in patch || 'gpsLat' in patch || 'gpsLon' in patch) {
            adapter.sendGps(next.gpsEnabled, next.gpsLat, next.gpsLon);
          }
          if ('speakerEnabled' in patch) adapter.setSpeakerEnabled(next.speakerEnabled);
        }
        return next;
      });
    },
    []
  );

  const handleRaiseToWake = useCallback(() => {
    handleHwChange({ screenAwake: true, pitchDeg: 48, rollDeg: -10, accelX: 170, accelY: 730, accelZ: 660, gyroX: 240 });
    addLog('sensor', 'info', 'Injected Raise-to-Wake accelerometer/gyro impulse');
    setTimeout(() => {
      handleHwChange({ gyroX: 0, gyroY: 0, gyroZ: 0 });
    }, 350);
  }, [addLog, handleHwChange]);

  const handleCaptureScreenshot = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pngDataUrl = canvas.toDataURL('image/png');
    const saved = await window.watchLab.files.savePng(`turndot-wp3-${activeMode}-${Date.now()}.png`, pngDataUrl);
    if (saved) addLog('system', 'success', `Saved native 466×466 screenshot to ${saved}`);
  }, [activeMode, addLog]);

  const handleSaveSnapshotQuick = useCallback(async () => {
    if (activeMode === 'turndot') {
      try {
        const snap = await window.watchLab.arm.exportSnapshot();
        setArmSnapshot(snap);
        addLog('arm', 'success', `Saved TurnDot ARM CPU/RAM snapshot at t=${armNowRef.current}ms`);
      } catch (err) {
        addLog('arm', 'error', String(err));
      }
    } else if (activeMode === 'stock' && stockAdapterRef.current?.isRunning && appInfo) {
      try {
        const meta = await stockAdapterRef.current.captureFlashSnapshot(
          `Quick Snapshot ${nowStamp()}`,
          window.location.origin,
          appInfo.authToken
        );
        setStockStatus(await window.watchLab.stock.getStatus());
        addLog('stock', 'success', `Saved Watch 3 Pro flash snapshot: ${meta.name}`);
      } catch (err) {
        addLog('stock', 'error', String(err));
      }
    }
  }, [activeMode, addLog, appInfo]);

  const handleRestartActive = useCallback(async () => {
    if (activeMode === 'stock') {
      await bootStockEmulator();
    } else {
      await loadTurnDotApp(activePkgPath || undefined);
    }
  }, [activeMode, activePkgPath, bootStockEmulator, loadTurnDotApp]);

  // Global Remappable Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const sc = settings.shortcuts;
      if (matchShortcut(e, sc.crownUp)) {
        e.preventDefault();
        void handleCrownRotate(-1);
      } else if (matchShortcut(e, sc.crownDown)) {
        e.preventDefault();
        void handleCrownRotate(1);
      } else if (matchShortcut(e, sc.crownPress)) {
        e.preventDefault();
        if (!e.repeat) handleCrownPressDown();
      } else if (matchShortcut(e, sc.back)) {
        e.preventDefault();
        if (showPreviewModal) setShowPreviewModal(false);
        else if (isFullscreen) {
          setIsFullscreen(false);
          void window.watchLab.windowControls.toggleFullscreen();
        } else if (activeMode === 'turndot') {
          void handleCrownPressUp();
        }
      } else if (matchShortcut(e, sc.restart)) {
        e.preventDefault();
        void handleRestartActive();
      } else if (matchShortcut(e, sc.fullscreen)) {
        e.preventDefault();
        void window.watchLab.windowControls.toggleFullscreen().then(setIsFullscreen);
      } else if (matchShortcut(e, sc.diagnostics)) {
        e.preventDefault();
        setConsoleOpen((o) => !o);
      } else if (matchShortcut(e, sc.saveSnapshot)) {
        e.preventDefault();
        void handleSaveSnapshotQuick();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (matchShortcut(e, settings.shortcuts.crownPress)) {
        e.preventDefault();
        void handleCrownPressUp();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activeMode,
    handleCrownPressDown,
    handleCrownPressUp,
    handleCrownRotate,
    handleRestartActive,
    handleSaveSnapshotQuick,
    isFullscreen,
    settings.shortcuts,
    showPreviewModal,
  ]);

  // Run Live Behavioral Checks in Mode B
  const runAutomatedBehavioralChecks = async () => {
    setRunningAutoChecks(true);
    const results: AutoCheckItem[] = [];
    try {
      const r0 = await window.watchLab.arm.reset(activePkgPath || undefined);
      applyArmResponse(r0);
      results.push({
        id: 'boot',
        name: 'TurnDot 0.6.0 ARM Boot & 466×466 Frame',
        passed: r0.status === 'running' && Boolean(r0.frame_rgba) && r0.frame_rgba?.length === 466 * 466 * 4,
        detail: `flips=${r0.flips}, stack=${r0.stack_written}B`,
      });

      const rej = await window.watchLab.arm.touch(10, 10);
      results.push({
        id: 'bounds',
        name: 'Circular Display Boundary Rejection',
        passed: Boolean(rej.rejected),
        detail: rej.reject_reason || 'Touch (10,10) rejected outside radius 233',
      });

      const hello = bytesToHex(encodeTd2Frame('H', 901n, 0, 0, 0));
      const cue = bytesToHex(encodeTd2Frame('N', 901n, 1, 50, 12000, 'TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd'));
      const rh = await window.watchLab.arm.sendMessage(hello, 100);
      const rc = await window.watchLab.arm.sendMessage(cue, 150);
      applyArmResponse(rc);
      const turnHash = rc.frame_hash;
      results.push({
        id: 'td2-ack',
        name: 'TD2H Handshake + TD2N Cue TA2 Acceptance',
        passed: Boolean(rh.acks[0] && decodeTa2Ack(rh.acks[0]).code === 0 && rc.acks[0] && decodeTa2Ack(rc.acks[0]).code === 0),
        detail: `Turn frame hash=${turnHash}`,
      });

      const rcw = await window.watchLab.arm.crown(1, 250);
      applyArmResponse(rcw);
      const arrivalHash = rcw.frame_hash;
      results.push({
        id: 'crown-cw',
        name: 'Clockwise Crown (+1) -> Arrival View',
        passed: Boolean(arrivalHash && arrivalHash !== turnHash),
        detail: `Arrival frame hash=${arrivalHash}`,
      });

      const r6s = await window.watchLab.arm.advanceTime(6000);
      applyArmResponse(r6s);
      results.push({
        id: 'auto-6s',
        name: '6-Second Arrival Automatic Return',
        passed: r6s.frame_hash === turnHash,
        detail: `After +6000ms hash=${r6s.frame_hash} (expected ${turnHash})`,
      });

      const r12s = await window.watchLab.arm.advanceTime(12000);
      applyArmResponse(r12s);
      results.push({
        id: 'stale-12s',
        name: '12-Second Stale Instruction Timeout (UPDATE LOST)',
        passed: Boolean(r12s.frame_hash && r12s.frame_hash !== turnHash),
        detail: `After +12000ms hash=${r12s.frame_hash}`,
      });

      const rExit = await window.watchLab.arm.button(19000);
      results.push({
        id: 'exit',
        name: 'Crown Press Clean Exit (Code 0)',
        passed: rExit.status === 'exited' && rExit.exited === 0,
        detail: `status=${rExit.status}, code=${rExit.exited}`,
      });

      // Leave TurnDot cleanly restarted on a live cue for inspection
      const rEnd = await window.watchLab.arm.reset(activePkgPath || undefined);
      applyArmResponse(rEnd);
      addLog('test', 'success', `Behavioral suite finished: ${results.filter((x) => x.passed).length}/${results.length} passed`);
    } catch (err) {
      addLog('test', 'error', `Behavioral checks error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAutoChecks(results);
      setRunningAutoChecks(false);
    }
  };

  const runChannelFixtureReplay = async () => {
    setRunningReplay(true);
    try {
      const report = await window.watchLab.arm.replayChannelFixture();
      setChannelReport(report);
      addLog(
        'test',
        report.all_acks_matched && report.all_pngs_matched ? 'success' : 'error',
        `14-ACK Channel Replay: ${report.matched_acks}/${report.total_messages} ACKs matched, ${report.png_checks.filter((p) => p.passed).length}/${report.png_checks.length} PNGs pixel-exact`
      );
    } catch (err) {
      addLog('test', 'error', `Channel replay failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunningReplay(false);
    }
  };

  const renderRightSidebar = () => {
    switch (section) {
      case 'device':
        return (
          <div className="flex flex-col gap-3 p-3 text-xs">
            <div className="rounded-xl border border-lab-border bg-lab-surface p-3">
              <div className="font-mono text-[10px] uppercase tracking-widest text-lab-accent">
                Hardware Target Specification
              </div>
              <div className="mt-2 space-y-1.5 font-mono text-[11px]">
                {[
                  ['Device', 'CMF Watch 3 Pro'],
                  ['Model / Board', 'D399 · jx402_08'],
                  ['SoC Model', 'ATS3089C (Cortex-M)'],
                  ['Stock Firmware', '1.0.1.77 (wp3-stock)'],
                  ['Display', '466 × 466 Circular AMOLED'],
                  ['Finish', 'Silver Case · Light Grey Strap'],
                  ['Controls', 'Rotary + Clickable Crown · CST820 Touch'],
                  ['Isolation', window.crossOriginIsolated ? 'COOP/COEP + SharedArrayBuffer' : 'Standard'],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-lab-border/40 pb-1">
                    <span className="text-lab-muted">{k}</span>
                    <span className="text-right text-lab-text">{v}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-lab-border bg-lab-surface p-3">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
                Quick Operating Mode Switch
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setSection('turndot');
                    void loadTurnDotApp(activePkgPath || undefined);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    activeMode === 'turndot'
                      ? 'border-lab-accent bg-lab-accent/10'
                      : 'border-lab-border bg-lab-bg hover:border-lab-muted'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-lab-text">Mode B · TurnDot ARM Runtime</div>
                    <div className="font-mono text-[10px] text-lab-muted">Unicorn 2.1.4 · TurnDot-0.6.0.wp2app</div>
                  </div>
                  <Cpu className="h-4 w-4 text-lab-accent" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSection('stock');
                    if (stockStatus?.ready && wp3AppsStatus?.ready) void bootStockEmulator('wp3-apps');
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    activeMode === 'stock' && stockBootVariant === 'wp3-apps'
                      ? 'border-lab-accent bg-lab-accent/10'
                      : 'border-lab-border bg-lab-bg hover:border-lab-muted'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-lab-text">Watch 3 Pro · WP3 Apps + TurnDot</div>
                    <div className="font-mono text-[10px] text-lab-muted">
                      {wp3AppsStatus?.ready ? '1.0.1.77-wp3.2 + App Loader + Virtual BLE' : 'Prepare WP3 Apps bundle'}
                    </div>
                  </div>
                  <Watch className="h-4 w-4 text-lab-accent" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSection('stock');
                    if (stockStatus?.ready) void bootStockEmulator('stock');
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                    activeMode === 'stock' && stockBootVariant === 'stock'
                      ? 'border-lab-accent bg-lab-accent/10'
                      : 'border-lab-border bg-lab-bg hover:border-lab-muted'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-lab-text">Mode A · Pure Stock 1.0.1.77</div>
                    <div className="font-mono text-[10px] text-lab-muted">
                      {stockStatus?.ready ? 'Local offline ATS3089C WASM ready' : 'One-time setup required'}
                    </div>
                  </div>
                  <Watch className="h-4 w-4 text-lab-muted" />
                </button>
              </div>
            </div>
          </div>
        );

      case 'stock':
      case 'storage':
        return (
          <StockAndStoragePanel
            section={section}
            stockStatus={stockStatus}
            wp3AppsStatus={wp3AppsStatus}
            stockEngineState={stockEngineState}
            activeBootVariant={stockBootVariant}
            stockMessage={stockMessage}
            stockHasFirstFrame={stockHasFirstFrame}
            stockWatchFaceReady={stockWatchFaceReady}
            stockReadinessMissing={stockReadinessMissing}
            bleStatus={bleStatus}
            downloadProgress={downloadProgress}
            downloading={downloadingStock}
            wp3AppsProgress={wp3AppsProgress}
            downloadingWp3Apps={downloadingWp3Apps}
            onDownloadStock={async () => {
              setDownloadingStock(true);
              try {
                const st = await window.watchLab.stock.downloadResources();
                setStockStatus(st);
                setSoundStatus(await window.watchLab.sound.getStatus());
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              } finally {
                setDownloadingStock(false);
              }
            }}
            onCancelDownload={() => {
              void window.watchLab.stock.cancelDownload();
              setDownloadingStock(false);
            }}
            onImportFolder={async () => {
              try {
                const st = await window.watchLab.stock.importLocalFolder();
                if (st) {
                  setStockStatus(st);
                  setSoundStatus(await window.watchLab.sound.getStatus());
                  addLog('stock', 'success', 'Imported local Watch 3 Pro emulator files.');
                }
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              }
            }}
            onDownloadWp3Apps={async () => {
              setDownloadingWp3Apps(true);
              try {
                const st = await window.watchLab.wp3Apps.downloadAndPrepare();
                setWp3AppsStatus(st);
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              } finally {
                setDownloadingWp3Apps(false);
              }
            }}
            onCancelWp3AppsDownload={() => {
              void window.watchLab.wp3Apps.cancelDownload();
              setDownloadingWp3Apps(false);
            }}
            onImportWp3Firmware={async () => {
              try {
                const st = await window.watchLab.wp3Apps.importLocalFirmware();
                if (st) {
                  setWp3AppsStatus(st);
                  addLog('stock', 'success', 'Imported & verified patched Watch 3 Pro firmware.');
                }
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              }
            }}
            onImportWp3Loader={async () => {
              try {
                const st = await window.watchLab.wp3Apps.importLocalLoader();
                if (st) {
                  setWp3AppsStatus(st);
                  addLog('stock', 'success', 'Imported & verified Watch 3 Pro App Loader.');
                }
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              }
            }}
            onAddWp3Slot={async () => {
              try {
                const st = await window.watchLab.wp3Apps.addAppSlot();
                if (st) {
                  setWp3AppsStatus(st);
                  addLog('stock', 'success', `Updated Watch 3 Pro /WP2APPS/ slots (${st.slots.length}/8).`);
                }
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              }
            }}
            onRemoveWp3Slot={async (idx) => {
              setWp3AppsStatus(await window.watchLab.wp3Apps.removeAppSlot(idx));
            }}
            onResetWp3Slots={async () => {
              setWp3AppsStatus(await window.watchLab.wp3Apps.resetSlots());
              addLog('stock', 'info', 'Reset Watch 3 Pro /WP2APPS/ to TurnDot 0.6.0.');
            }}
            onBootStock={(variant, snapId) => void bootStockEmulator(variant, snapId)}
            onStopStock={stopStockEmulator}
            onSaveFlashSnapshot={async (name) => {
              if (!stockAdapterRef.current || !appInfo) return;
              try {
                const m = await stockAdapterRef.current.captureFlashSnapshot(
                  name,
                  window.location.origin,
                  appInfo.authToken
                );
                setStockStatus(await window.watchLab.stock.getStatus());
                addLog('stock', 'success', `Saved NOR/NAND flash snapshot "${m.name}"`);
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              }
            }}
            onDeleteSnapshot={async (id) => {
              setStockStatus(await window.watchLab.stock.deleteSnapshot(id));
              addLog('stock', 'info', `Deleted snapshot ${id}`);
            }}
            onClearCache={async () => {
              stopStockEmulator();
              setStockStatus(await window.watchLab.stock.clearCache());
              setWp3AppsStatus(await window.watchLab.wp3Apps.clearCache());
              addLog('stock', 'warn', 'Cleared local Watch 3 Pro stock & WP3 Apps caches.');
            }}
            onResetSnapshots={async () => {
              setStockStatus(await window.watchLab.stock.resetAllSnapshots());
              addLog('stock', 'warn', 'Deleted all saved Watch 3 Pro flash snapshots.');
            }}
            onOpenUserData={() => void window.watchLab.windowControls.openUserDataFolder()}
          />
        );

      case 'turndot':
        return (
          <div className="flex flex-col gap-3 p-3 text-xs">
            <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
                  Mode B · Interactive ARM Cortex-M4
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
                    armState.status === 'running'
                      ? 'bg-lab-success/20 text-lab-success'
                      : armState.status === 'crashed'
                        ? 'bg-lab-danger/20 text-lab-danger'
                        : 'bg-lab-warning/20 text-lab-warning'
                  }`}
                >
                  {armState.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                <div className="rounded-lg bg-lab-bg p-2">
                  <div className="text-[9px] text-lab-muted">VIRTUAL CLOCK</div>
                  <div className="text-sm text-lab-text">{(armState.now_ms / 1000).toFixed(2)}s</div>
                </div>
                <div className="rounded-lg bg-lab-bg p-2">
                  <div className="text-[9px] text-lab-muted">STACK WATERMARK</div>
                  <div className="text-sm text-lab-text">
                    {armState.stack_written} / {armState.stack_limit} B
                  </div>
                </div>
                <div className="rounded-lg bg-lab-bg p-2">
                  <div className="text-[9px] text-lab-muted">NEXT TIMER</div>
                  <div className="text-lab-text">
                    {armState.next_deadline_ms !== null
                      ? `${((armState.next_deadline_ms - armState.now_ms) / 1000).toFixed(1)}s`
                      : 'Idle (∞)'}
                  </div>
                </div>
                <div className="rounded-lg bg-lab-bg p-2">
                  <div className="text-[9px] text-lab-muted">PRESENT / RECTS</div>
                  <div className="text-lab-text">
                    {armState.flips} / {armState.rects}
                  </div>
                </div>
              </div>

              {armState.crashed && (
                <div className="mt-2 rounded-lg border border-lab-danger/50 bg-lab-danger/10 p-2 font-mono text-[10px] text-lab-danger">
                  CRASH: {armState.crashed.message}
                </div>
              )}

              <div className="mt-2.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void loadTurnDotApp(activePkgPath || undefined)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset ARM
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const resp =
                      armState.status === 'paused'
                        ? await window.watchLab.arm.resume()
                        : await window.watchLab.arm.pause();
                    applyArmResponse(resp);
                    addLog('arm', 'info', armState.status === 'paused' ? 'Sent SDK RESUME' : 'Sent SDK PAUSE');
                  }}
                  className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-3 py-1.5 font-mono text-[10px] text-lab-text"
                >
                  {armState.status === 'paused' ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  {armState.status === 'paused' ? 'Resume' : 'Pause'}
                </button>
              </div>
            </section>

            {/* Virtual Clock Controls */}
            <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
                  <Clock className="h-3.5 w-3.5 text-lab-accent" /> Virtual Time Stepping
                </span>
                <label className="flex cursor-pointer items-center gap-1 font-mono text-[10px]">
                  <input
                    type="checkbox"
                    checked={armRealtimeClock}
                    onChange={(e) => setArmRealtimeClock(e.target.checked)}
                    className="accent-lab-accent"
                  />
                  Live Tick
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {[
                  ['+1s', 1000],
                  ['+6s (ETA)', 6000],
                  ['+12s (Stale)', 12000],
                ].map(([label, ms]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={async () => {
                      const r = await window.watchLab.arm.advanceTime(Number(ms));
                      applyArmResponse(r);
                      addLog('arm', 'info', `Advanced ARM virtual clock by +${ms}ms (now=${r.now_ms}ms)`);
                    }}
                    className="rounded-full border border-lab-border bg-lab-raised px-2 py-1.5 font-mono text-[10px] text-lab-text hover:border-lab-accent"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            {/* Quick TurnDot Navigation Shortcuts */}
            <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
                Quick Compiled App Controls
              </div>
              <div className="space-y-1.5 text-[11px] text-lab-muted">
                <div>• Tap screen on Start: launches built-in 30-step TurnDot demo tour</div>
                <div>• Tap screen during guidance: toggles Turn ↔ Arrival ETA view</div>
                <div>• Crown CW (+1): Arrival view · returns automatically after 6s</div>
                <div>• Crown CCW (-1): Turn view · Crown Press: clean exit (code 0)</div>
              </div>
              <button
                type="button"
                onClick={() => setSection('navigation')}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-full border border-lab-accent/60 bg-lab-accent/15 px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-lab-text hover:bg-lab-accent/25"
              >
                <Navigation className="h-3.5 w-3.5 text-lab-accent" /> Open Virtual Phone Companion (Mode C)
              </button>
            </section>
          </div>
        );

      case 'navigation':
        return (
          <VirtualPhonePanel
            routes={routes}
            selectedRouteId={selectedRouteId}
            onSelectRoute={(id) => {
              setSelectedRouteId(id);
              setStepIndex(0);
              setIsRoutePlaying(false);
            }}
            stepIndex={stepIndex}
            isPlaying={isRoutePlaying}
            playbackSpeed={playbackSpeed}
            onPlaybackStart={() => {
              setIsRoutePlaying(true);
              void deliverRouteStep(activeRoute, stepIndex);
            }}
            onPlaybackPause={() => setIsRoutePlaying(false)}
            onPlaybackNext={() => {
              const nextIdx = (stepIndex + 1) % activeRoute.steps.length;
              setStepIndex(nextIdx);
              void deliverRouteStep(activeRoute, nextIdx);
            }}
            onPlaybackPrev={() => {
              const prevIdx = (stepIndex - 1 + activeRoute.steps.length) % activeRoute.steps.length;
              setStepIndex(prevIdx);
              void deliverRouteStep(activeRoute, prevIdx);
            }}
            onPlaybackRestart={() => {
              setStepIndex(0);
              void deliverRouteStep(activeRoute, 0);
            }}
            onSpeedChange={setPlaybackSpeed}
            onImportRoute={async () => {
              try {
                const f = await window.watchLab.files.openTextFile([
                  { name: 'Routes (JSON, GPX)', extensions: ['json', 'gpx'] },
                ]);
                if (!f) return;
                const imported = f.name.toLowerCase().endsWith('.gpx')
                  ? importGpxRoute(f.content, f.name)
                  : importJsonRoute(f.content, f.name);
                setRoutes((prev) => [imported, ...prev]);
                setSelectedRouteId(imported.id);
                setStepIndex(0);
                addLog('wire', 'success', `Imported route "${imported.name}" (${imported.steps.length} steps)`);
              } catch (err) {
                addLog('wire', 'error', `Route import failed: ${err instanceof Error ? err.message : String(err)}`);
              }
            }}
            onSendManualCue={(cue, demo) => {
              const td1 = formatTd1Cue(cue);
              const obs = armNowRef.current;
              activeCueRef.current = { td1, observedMs: obs, demo };
              setLastNotification({
                title: `${cue.action}${cue.amount ? ` · ${cue.amount} ${cue.unit}` : ''}`,
                subtext: `${cue.road || 'Continue'} · ETA ${cue.eta}`,
                mode: cue.mode,
                td1,
              });
              void sendTd2Payload(td1, obs, demo, true);
            }}
            onSendControl={(ctrl) => {
              const obs = armNowRef.current;
              activeCueRef.current = ctrl === 'TD1|STOP' || ctrl === 'TD1|LOST' ? null : { td1: ctrl, observedMs: obs, demo: false };
              setLastNotification({ title: ctrl.replace('TD1|', ''), subtext: 'Control signal', mode: 'CTRL', td1: ctrl });
              void sendTd2Payload(ctrl, obs, false, true);
            }}
            onSendMalformed={() => {
              void sendTd2Payload('TD1|DRIVE|FLY|XX|m|99:99|Invalid', armNowRef.current, false, true);
            }}
            onSimulateAppTermination={async () => {
              setIsRoutePlaying(false);
              const resp = await window.watchLab.arm.button();
              applyArmResponse(resp);
              turnLinkRef.current.disconnect();
              setLinkStats(turnLinkRef.current.getStats());
              addLog('arm', 'warn', 'Simulated unexpected TurnDot termination via BUTTON exit');
            }}
            onReconnectNow={async () => {
              setFaults((f) => ({ ...f, disconnected: false, dropAck: false }));
              if (faults.reconnectDelayMs > 0) {
                addLog('wire', 'info', `Reconnecting after ${faults.reconnectDelayMs}ms simulated delay...`);
                await new Promise((r) => setTimeout(r, faults.reconnectDelayMs));
              }
              turnLinkRef.current.disconnect();
              const cue = activeCueRef.current || {
                td1: 'TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd',
                observedMs: armNowRef.current,
                demo: false,
              };
              await sendTd2Payload(cue.td1, armNowRef.current, cue.demo, true);
            }}
            faults={faults}
            onFaultsChange={setFaults}
            linkStats={linkStats}
            lastNotification={lastNotification}
            armStatus={
              activeMode === 'stock' && stockBootVariant === 'wp3-apps' && bleStatus.runningSlot !== 0xff
                ? 'running'
                : armState.status
            }
          />
        );

      case 'sensors':
        return (
          <HardwarePanel
            activeMode={activeMode}
            stockRunning={stockEngineState === 'running'}
            hw={hw}
            onChange={handleHwChange}
            onRaiseToWake={handleRaiseToWake}
            onResetDefaults={() => {
              setHw(DEFAULT_HW);
              stockAdapterRef.current?.applyHardwareState(DEFAULT_HW);
              addLog('sensor', 'info', 'Reset all virtual sensors to Watch 3 Pro defaults.');
            }}
            motorLabel={motorLabel}
          />
        );

      case 'apps':
        return (
          <AppManagerPanel
            packages={packages}
            activePackagePath={activePkgPath}
            wp3AppsReady={Boolean(wp3AppsStatus?.ready && stockStatus?.ready)}
            onInspectLocalPackage={async () => {
              try {
                const meta = await window.watchLab.arm.pickAndInspectPackage();
                if (!meta) return;
                setPackages((prev) => [meta, ...prev.filter((p) => p.path !== meta.path)]);
                addLog(
                  'arm',
                  meta.compatible_wp3 ? 'success' : 'warn',
                  `Inspected ${meta.name || meta.path}: ${meta.compatible_wp3 ? 'WP3 compatible' : meta.issues.join('; ')}`
                );
              } catch (err) {
                addLog('arm', 'error', String(err));
              }
            }}
            onLaunchInArmRuntime={(pkg) => {
              if (pkg.path) {
                setSection('turndot');
                void loadTurnDotApp(pkg.path);
              }
            }}
            onInstallToWp3Apps={async (pkg) => {
              if (!pkg.path) return;
              try {
                const st = await window.watchLab.wp3Apps.addAppSlot(pkg.path);
                if (st) {
                  setWp3AppsStatus(st);
                  addLog('stock', 'success', `Staged ${pkg.name || 'app'} into Watch 3 Pro /WP2APPS/`);
                  setSection('stock');
                  if (st.ready && stockStatus?.ready) {
                    void bootStockEmulator('wp3-apps');
                  }
                }
              } catch (err) {
                addLog('stock', 'error', err instanceof Error ? err.message : String(err));
              }
            }}
            onOpenHtmlPreview={() => setShowPreviewModal(true)}
          />
        );

      case 'sound':
        return (
          <div className="p-3">
            <SoundStudioPanel
              serverBaseUrl={window.location.origin}
              authToken={appInfo?.authToken || ''}
              soundStatus={soundStatus}
              stockReady={Boolean(stockStatus?.ready)}
              onRefreshStatus={async () => {
                setSoundStatus(await window.watchLab.sound.getStatus());
              }}
              onTestInEmulator={() => {
                const targetVariant: StockBootVariant = wp3AppsStatus?.ready ? 'wp3-apps' : 'stock';
                setSection('stock');
                void bootStockEmulator(targetVariant);
              }}
              onLog={(lvl, msg) => addLog('stock', lvl, msg)}
            />
          </div>
        );

      case 'testing':
        return (
          <TestingPanel
            channelReport={channelReport}
            runningReplay={runningReplay}
            onRunChannelReplay={() => void runChannelFixtureReplay()}
            autoChecks={autoChecks}
            runningAutoChecks={runningAutoChecks}
            onRunAutoChecks={() => void runAutomatedBehavioralChecks()}
            onExportResults={async () => {
              const payload = JSON.stringify(
                {
                  exportedAt: new Date().toISOString(),
                  target: 'CMF Watch 3 Pro (D399 / jx402_08 / 1.0.1.77)',
                  channelReplay: channelReport,
                  behavioralChecks: autoChecks,
                  wirePacketCount: wirePackets.length,
                },
                null,
                2
              );
              const saved = await window.watchLab.files.saveJson('turndot-watch-lab-test-results.json', payload);
              if (saved) addLog('test', 'success', `Exported test report to ${saved}`);
            }}
            onSaveArmSnapshot={() => void handleSaveSnapshotQuick()}
            onRestoreArmSnapshot={async () => {
              if (!armSnapshot) return;
              const resp = await window.watchLab.arm.restoreSnapshot(armSnapshot);
              applyArmResponse(resp);
              addLog('arm', 'success', `Restored ARM CPU/RAM snapshot to t=${resp.now_ms}ms`);
            }}
            hasArmSnapshot={armSnapshot !== null}
            isRecording={isRecording}
            recordedEvents={recordedEvents}
            onToggleRecord={() => {
              if (!isRecording) setRecordedEvents([]);
              setIsRecording((r) => !r);
            }}
            onReplayRecorded={async () => {
              if (recordedEvents.length === 0) return;
              const r0 = await window.watchLab.arm.reset(activePkgPath || undefined);
              applyArmResponse(r0);
              for (const ev of recordedEvents) {
                if (ev.kind === 'crown') {
                  applyArmResponse(await window.watchLab.arm.crown(Number(ev.payload.delta), ev.tMs));
                } else if (ev.kind === 'touch') {
                  applyArmResponse(await window.watchLab.arm.touch(Number(ev.payload.x), Number(ev.payload.y), ev.tMs));
                } else if (ev.kind === 'button') {
                  applyArmResponse(await window.watchLab.arm.button(ev.tMs));
                } else if (ev.kind === 'message') {
                  applyArmResponse(await window.watchLab.arm.sendMessage(String(ev.payload.hex), ev.tMs));
                }
              }
              addLog('test', 'success', `Replayed ${recordedEvents.length} recorded session events.`);
            }}
            onExportRecorded={async () => {
              const saved = await window.watchLab.files.saveJson(
                'turndot-session-recording.json',
                JSON.stringify({ version: 1, events: recordedEvents }, null, 2)
              );
              if (saved) addLog('test', 'success', `Saved session recording to ${saved}`);
            }}
            onImportRecorded={async () => {
              const f = await window.watchLab.files.openTextFile([{ name: 'Session JSON', extensions: ['json'] }]);
              if (!f) return;
              const parsed = JSON.parse(f.content) as { events?: RecordedSessionEvent[] };
              if (Array.isArray(parsed.events)) {
                setRecordedEvents(parsed.events);
                addLog('test', 'success', `Loaded ${parsed.events.length} session events from ${f.name}`);
              }
            }}
            hoverPixel={hoverPixel}
            onCaptureNativePng={() => void handleCaptureScreenshot()}
            armStackWritten={armState.stack_written}
            armFlips={armState.flips}
            armRects={armState.rects}
            armNowMs={armState.now_ms}
          />
        );

      case 'settings':
        return (
          <SettingsPanel
            settings={settings}
            onChange={async (next) => {
              setSettings(next);
              setPixelAccurate(next.pixelAccurateInspection);
              stockAdapterRef.current?.setLowResource(next.lowResourceMode);
              await window.watchLab.settings.save(next);
            }}
            onResetFirstRun={() => setShowWizard(true)}
          />
        );
    }
  };

  const stockBadgePrefix = stockBootVariant === 'wp3-apps' ? 'WP3 APPS' : 'STOCK';
  const stockBadgeStateLabel =
    stockEngineState === 'running'
      ? stockBootVariant === 'wp3-apps'
        ? bleStatus.channelReady
          ? 'READY'
          : 'FACE READY'
        : 'FACE READY'
      : stockEngineState === 'booting'
        ? stockReadinessMissing && !stockWatchFaceReady
          ? 'NO FACE SIGNAL'
          : stockHasFirstFrame && !stockWatchFaceReady
            ? 'BOOT LOGO'
            : stockWatchFaceReady && !stockHasFirstFrame
              ? 'AWAITING PIXELS'
              : 'BOOTING'
        : stockEngineState.toUpperCase();

  const activeStatusBadge =
    activeMode === 'stock'
      ? {
          label: `${stockBadgePrefix} · ${stockBadgeStateLabel}`,
          color:
            stockEngineState === 'running'
              ? 'bg-lab-success/20 text-lab-success border-lab-success/40'
              : stockEngineState === 'error' || stockEngineState === 'halted'
                ? 'bg-lab-danger/20 text-lab-danger border-lab-danger/40'
                : 'bg-lab-warning/20 text-lab-warning border-lab-warning/40',
        }
      : {
          label: `ARM · ${armState.status.toUpperCase()}`,
          color:
            armState.status === 'running'
              ? 'bg-lab-success/20 text-lab-success border-lab-success/40'
              : armState.status === 'crashed'
                ? 'bg-lab-danger/20 text-lab-danger border-lab-danger/40'
                : 'bg-lab-warning/20 text-lab-warning border-lab-warning/40',
        };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-lab-bg text-lab-text">
      {/* TOP BAR */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-lab-border bg-lab-surface px-4">
        <div className="flex items-center gap-4">
          <div className="flex items-baseline gap-2">
            <span className="dot-brand text-sm font-bold tracking-[0.22em] text-lab-text">
              TURN<span className="text-lab-accent">·</span>DOT
            </span>
            <span className="font-mono text-[10px] tracking-[0.2em] text-lab-muted">WATCH LAB</span>
          </div>

          <div className="hidden h-4 w-px bg-lab-border md:block" />

          <div className="hidden items-center gap-2 font-mono text-[11px] text-lab-muted md:flex">
            <span className="text-lab-text">CMF Watch 3 Pro</span>
            <span>·</span>
            <span>D399</span>
            <span>·</span>
            <span>FW 1.0.1.77</span>
          </div>
        </div>

        {/* Mode Switcher Pills */}
        <div className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-bg p-0.5">
          <button
            type="button"
            data-testid="mode-turndot"
            onClick={() => {
              setSection('turndot');
              if (activeMode !== 'turndot') void loadTurnDotApp(activePkgPath || undefined);
            }}
            className={`rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition ${
              activeMode === 'turndot'
                ? 'bg-lab-accent font-semibold text-lab-bg'
                : 'text-lab-muted hover:text-lab-text'
            }`}
          >
            TurnDot ARM
          </button>
          <button
            type="button"
            data-testid="mode-wp3-apps"
            onClick={() => {
              setSection('stock');
              if (activeMode !== 'stock' || stockBootVariant !== 'wp3-apps') {
                setStockBootVariant('wp3-apps');
                if (stockStatus?.ready && wp3AppsStatus?.ready) {
                  void bootStockEmulator('wp3-apps');
                }
              }
            }}
            className={`rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition ${
              activeMode === 'stock' && stockBootVariant === 'wp3-apps'
                ? 'bg-lab-accent font-semibold text-lab-bg'
                : 'text-lab-muted hover:text-lab-text'
            }`}
          >
            WP3 Apps
          </button>
          <button
            type="button"
            data-testid="mode-stock"
            onClick={() => {
              setSection('stock');
              if (activeMode !== 'stock' || stockBootVariant !== 'stock') {
                setStockBootVariant('stock');
                if (stockStatus?.ready) void bootStockEmulator('stock');
              }
            }}
            className={`rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition ${
              activeMode === 'stock' && stockBootVariant === 'stock'
                ? 'bg-lab-accent font-semibold text-lab-bg'
                : 'text-lab-muted hover:text-lab-text'
            }`}
          >
            Stock 1.0.1.77
          </button>
        </div>

        {/* Session Status & Controls */}
        <div className="flex items-center gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] ${activeStatusBadge.color}`}>
            {activeStatusBadge.label}
          </span>
          <button
            type="button"
            onClick={() => void handleSaveSnapshotQuick()}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-muted hover:text-lab-text"
            title="Save Simulation Snapshot (Ctrl+S)"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleCaptureScreenshot()}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-muted hover:text-lab-text"
            title="Capture 466×466 PNG Screenshot"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleRestartActive()}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-muted hover:text-lab-text"
            title="Restart Active Session (F5)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* LEFT SIDEBAR */}
        {!isFullscreen && (
          <nav className="flex w-48 shrink-0 flex-col justify-between border-r border-lab-border bg-lab-surface p-2">
            <div className="space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-${item.id}`}
                    onClick={() => setSection(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'bg-lab-raised font-medium text-lab-text'
                        : 'text-lab-muted hover:bg-lab-raised/50 hover:text-lab-text'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-lab-accent' : 'text-lab-muted'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-lab-border/70 bg-lab-bg p-2.5 font-mono text-[9px] text-lab-muted">
              <div className="flex items-center gap-1 text-lab-success">
                <Activity className="h-3 w-3" /> VIRTUAL LAB ONLY
              </div>
              <div className="mt-1">No hardware flashing or real BLE.</div>
              <div className="mt-0.5 text-lab-text">v1.1.0</div>
            </div>
          </nav>
        )}

        {/* CENTRAL WATCH WORKSPACE */}
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-lab-bg">
          <WatchChassis
            canvasRef={canvasRef}
            activeMode={activeMode}
            frameVersionRef={frameVersionRef}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            zoom={zoom}
            onZoomChange={setZoom}
            pixelAccurate={pixelAccurate}
            onPixelAccurateChange={setPixelAccurate}
            brightness={hw.brightness}
            screenAwake={hw.screenAwake}
            motorActive={motorActive}
            motorLabel={motorLabel}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => {
              void window.watchLab.windowControls.toggleFullscreen().then(setIsFullscreen);
            }}
            onCaptureScreenshot={() => void handleCaptureScreenshot()}
            onRestart={() => void handleRestartActive()}
            onCrownRotate={(d) => void handleCrownRotate(d)}
            onCrownPressDown={handleCrownPressDown}
            onCrownPressUp={() => void handleCrownPressUp()}
            onTouchEvent={(info) => void handleTouchEvent(info)}
            onHoverPixel={setHoverPixel}
            statusBanner={
              activeMode === 'stock' && stockEngineState !== 'running'
                ? stockMessage
                : activeMode === 'turndot' && armState.status === 'exited'
                  ? `TurnDot exited cleanly (code ${armState.exited}) — Press F5 or Reset ARM to relaunch`
                  : null
            }
            stockRendered={activeMode === 'stock' && stockWatchFaceReady && stockHasFirstFrame}
          />
        </main>

        {/* RIGHT CONTEXT-SENSITIVE INSPECTOR SIDEBAR */}
        {!isFullscreen && (
          <aside className="w-[360px] shrink-0 overflow-y-auto border-l border-lab-border bg-[#121316]">
            {renderRightSidebar()}
          </aside>
        )}
      </div>

      {/* EXPANDABLE BOTTOM DEVELOPER CONSOLE */}
      {!isFullscreen && (
        <BottomConsole
          open={consoleOpen}
          onToggle={() => setConsoleOpen((o) => !o)}
          logs={logs}
          onClearLogs={() => setLogs([])}
          wirePackets={wirePackets}
          onClearWire={() => setWirePackets([])}
          uartLines={uartLines}
          motorLog={motorLog}
          lastTouch={lastTouch}
          lastCrownEvent={lastCrownEvent}
          metricsStore={metricsStoreRef.current}
          armMetrics={{
            armStatus: armState.status,
            armStackBytes: armState.stack_written,
            armFlips: armState.flips,
          }}
        />
      )}

      {/* GUIDED FIRST-RUN SETUP WIZARD */}
      {showWizard && (
        <FirstRunWizard
          stockStatus={stockStatus}
          downloading={downloadingStock}
          downloadProgress={downloadProgress}
          onDownloadStock={async () => {
            setDownloadingStock(true);
            try {
              setStockStatus(await window.watchLab.stock.downloadResources());
            } catch (err) {
              addLog('stock', 'error', err instanceof Error ? err.message : String(err));
            } finally {
              setDownloadingStock(false);
            }
          }}
          onImportFolder={async () => {
            const st = await window.watchLab.stock.importLocalFolder();
            if (st) setStockStatus(st);
          }}
          onComplete={async (initialMode) => {
            setShowWizard(false);
            const updated = { ...settings, firstRunCompleted: true };
            setSettings(updated);
            await window.watchLab.settings.save(updated);
            if (initialMode === 'stock' && stockStatus?.ready) {
              setSection('stock');
              void bootStockEmulator();
            }
          }}
        />
      )}

      {/* SEPARATELY LABELLED ORIGINAL TURNDOT HTML VISUAL PREVIEW MODAL */}
      {showPreviewModal && appInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm">
          <div className="flex h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-lab-border bg-lab-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-lab-border px-4 py-2.5">
              <div>
                <div className="font-mono text-xs font-semibold uppercase tracking-wider text-lab-text">
                  TurnDot 0.6.0 · Original Offline HTML Visual Preview
                </div>
                <div className="font-mono text-[10px] text-lab-warning">
                  LABELLED VISUAL PREVIEW ONLY — Standalone WASM demo (use Mode B for compiled ARM Cortex-M4 & TD2/TA2)
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-muted hover:text-lab-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <iframe
              title="TurnDot 0.6.0 Offline Visual Preview"
              src={`${window.location.origin}/bundled-preview/TurnDot-0.6.0-preview.html`}
              className="flex-1 border-0 bg-[#101112]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
