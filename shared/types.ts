export type LabSection =
  | 'device'
  | 'stock'
  | 'turndot'
  | 'navigation'
  | 'sensors'
  | 'apps'
  | 'sound'
  | 'testing'
  | 'storage'
  | 'settings';

export type ActiveMode = 'stock' | 'turndot' | 'preview';

export type StockBootVariant = 'stock' | 'wp3-apps';

export type WatchViewMode = 'front' | 'perspective' | 'display-only' | '3d';

export type CompatibilityRating =
  | 'Emulated'
  | 'Simulated'
  | 'Approximate'
  | 'Unsupported'
  | 'Pending verification';

export interface PackageMetadata {
  valid: boolean;
  compatible_wp3: boolean;
  name?: string;
  version?: number;
  kind?: string;
  abi?: string;
  abi_major?: number;
  abi_minor?: number;
  models?: string[];
  features?: string[];
  entry?: number;
  relocations?: number;
  bytes: number;
  loaded_bytes?: number;
  limit_bytes?: number;
  sha256: string;
  icon?: string | null;
  icon_png_b64?: string | null;
  issues: string[];
  path?: string;
}

export interface ArmStateResponse {
  status: 'running' | 'paused' | 'exited' | 'crashed' | 'idle';
  now_ms: number;
  flips: number;
  rects: number;
  stack_written: number;
  stack_limit: number;
  exited: number | null;
  crashed: {
    message: string;
    slot?: number;
    pc?: number;
    errno?: number;
    regs?: Record<string, number>;
  } | null;
  next_deadline_ms: number | null;
  waiting_timeout_ms: number | null;
  acks: string[];
  frame_rgb565_z?: string | null;
  frame_rgba?: Uint8Array | null;
  frame_hash?: string | null;
  rejected?: boolean;
  reject_reason?: string;
  package?: PackageMetadata;
}

export interface ChannelReplayReport {
  total_messages: number;
  matched_acks: number;
  all_acks_matched: boolean;
  flips: number;
  stack_written: number;
  clean_exit_code: number | null;
  ack_details: Array<{
    label: string;
    at_ms: number;
    request_hex: string;
    expected_ack: string;
    actual_ack: string | null;
    status_code: number | null;
    matched: boolean;
  }>;
  png_checks: Array<{
    file: string;
    compared_label: string;
    diff_pixels: number;
    clock_zone_blank: boolean;
    passed: boolean;
  }>;
  all_pngs_matched: boolean;
}

export interface StockCacheStatus {
  ready: boolean;
  offlineCapable: boolean;
  cacheDir: string;
  assetHash: string | null;
  sourceUrl: string;
  totalBytes: number;
  missingFiles: string[];
  files: Array<{
    name: string;
    relativePath: string;
    exists: boolean;
    size: number;
    required: boolean;
  }>;
  snapshots: Array<{
    id: string;
    name: string;
    savedAt: string;
    norBytes: number;
    nandBytes: number;
  }>;
  serverBaseUrl: string;
}

export interface StockDownloadProgress {
  stage: 'discovering' | 'downloading' | 'verifying' | 'done' | 'error';
  currentFile?: string;
  fileIndex?: number;
  totalFiles?: number;
  receivedBytes?: number;
  totalBytes?: number;
  message: string;
}

export interface HardwareSimState {
  batteryPercent: number;
  charging: boolean;
  brightness: number;
  screenTimeoutSec: number;
  alwaysOnDisplay: boolean;
  screenAwake: boolean;
  accelX: number;
  accelY: number;
  accelZ: number;
  gyroX: number;
  gyroY: number;
  gyroZ: number;
  gyroFollowModel: boolean;
  pitchDeg: number;
  rollDeg: number;
  raiseToWake: boolean;
  wristWorn: boolean;
  rawOptical: boolean;
  healthOverrideEnabled: boolean;
  heartRateBpm: number;
  spo2Percent: number;
  ambientLux: number;
  gpsEnabled: boolean;
  gpsLat: number;
  gpsLon: number;
  gpsAltitudeM: number;
  gpsSpeedKmh: number;
  gpsHeadingDeg: number;
  gpsSignalState: 'locked' | 'searching' | 'lost';
  gpsUpdateIntervalMs: number;
  speakerEnabled: boolean;
  virtualConnected: boolean;
}

export interface ShortcutMap {
  crownUp: string;
  crownDown: string;
  crownPress: string;
  back: string;
  restart: string;
  fullscreen: string;
  diagnostics: string;
  saveSnapshot: string;
}

export interface LabSettings {
  lowResourceMode: boolean;
  allowConcurrentEngines: boolean;
  pixelAccurateInspection: boolean;
  keepReflectionsOff: boolean;
  autoSaveStockFlash: boolean;
  firstRunCompleted: boolean;
  nativeQemuPath: string;
  nativeRuntimeDir: string;
  shortcuts: ShortcutMap;
}

export interface ConsoleLogEntry {
  id: number;
  timestamp: string;
  source: 'system' | 'stock' | 'arm' | 'wire' | 'crown' | 'touch' | 'sensor' | 'motor' | 'test';
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  detail?: string;
}

export interface WirePacketRecord {
  id: number;
  atMs: number;
  direction: 'tx' | 'rx' | 'drop';
  kind: 'TD2H' | 'TD2N' | 'TD2D' | 'TD1' | 'TA2';
  session: string;
  seq: number;
  stampMs?: number;
  ttlMs?: number;
  body?: string;
  ackCode?: number;
  ackLabel?: string;
  hex: string;
  note?: string;
}

export interface RecordedSessionEvent {
  tMs: number;
  kind: 'crown' | 'touch' | 'button' | 'pause' | 'resume' | 'message';
  payload: Record<string, unknown>;
}

export interface Wp3InstalledSlot {
  slot: number;
  name: string;
  version: number;
  abi: string;
  bytes: number;
  sha256: string;
  filePath: string;
  bundled: boolean;
}

export interface Wp3AppsCacheStatus {
  ready: boolean;
  offlineCapable: boolean;
  cacheDir: string;
  firmwareId: string;
  firmwareName: string;
  firmwareVersion: string;
  hasWp3Stub: boolean;
  appBytes: number;
  sdfsBytes: number;
  loaderId: string;
  loaderName: string;
  loaderVersion: string;
  loaderBytes: number;
  loaderSha256: string | null;
  source: 'fmc-catalog' | 'local-import' | null;
  cachedAt: string | null;
  slots: Wp3InstalledSlot[];
}

export interface Wp3AppsDownloadProgress {
  stage: 'resolving' | 'downloading' | 'unpacking' | 'done' | 'error';
  message: string;
  receivedBytes?: number;
  totalBytes?: number;
}

export interface SoundStudioSlotMeta {
  sourceName: string;
  updatedAt: string;
  durationSec: number;
  samples: number;
}

export interface SoundStudioStatus {
  stockAvailable: boolean;
  customExists: boolean;
  useCustomBank: boolean;
  activeBytes: number;
  maxBytes: number;
  customizedSlots: Record<number, SoundStudioSlotMeta>;
  updatedAt: string;
}

export interface ProcessMetricBreakdown {
  pid: number;
  type: string;
  cpuPercent: number;
  workingSetMb: number;
}

export interface SystemMetricsSnapshot {
  memoryMb: number;
  heapUsedMb: number;
  cpuPercent: number;
  cpuPercent1Core: number;
  logicalCores: number;
  uptimeSec: number;
  scope: 'electron-app-processes';
  scopeNote: string;
  mainMemoryMb: number;
  mainCpuPercent: number;
  rendererMemoryMb: number;
  rendererCpuPercent: number;
  gpuMemoryMb: number;
  gpuCpuPercent: number;
  otherMemoryMb: number;
  otherCpuPercent: number;
  processCount: number;
  armWorkerActive: boolean;
  armWorkerPid: number | null;
  processes: ProcessMetricBreakdown[];
}
