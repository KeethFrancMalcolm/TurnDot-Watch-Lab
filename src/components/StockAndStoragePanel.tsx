import React, { useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Download,
  FolderInput,
  FolderOpen,
  HardDrive,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Save,
  Square,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type {
  StockBootVariant,
  StockCacheStatus,
  StockDownloadProgress,
  Wp3AppsCacheStatus,
  Wp3AppsDownloadProgress,
} from '../../shared/types';
import type { StockEngineState } from '../emulator/stockAdapter';
import type { VirtualBleStatus } from '../emulator/virtualBleHci';

interface StockAndStoragePanelProps {
  section: 'stock' | 'storage';
  stockStatus: StockCacheStatus | null;
  wp3AppsStatus: Wp3AppsCacheStatus | null;
  stockEngineState: StockEngineState;
  activeBootVariant: StockBootVariant;
  stockMessage: string;
  stockHasFirstFrame: boolean;
  stockWatchFaceReady: boolean;
  stockReadinessMissing: string | null;
  bleStatus: VirtualBleStatus;
  downloadProgress: StockDownloadProgress | null;
  downloading: boolean;
  wp3AppsProgress: Wp3AppsDownloadProgress | null;
  downloadingWp3Apps: boolean;
  onDownloadStock: () => void;
  onCancelDownload: () => void;
  onImportFolder: () => void;
  onDownloadWp3Apps: () => void;
  onCancelWp3AppsDownload: () => void;
  onImportWp3Firmware: () => void;
  onImportWp3Loader: () => void;
  onAddWp3Slot: () => void;
  onRemoveWp3Slot: (slotIndex: number) => void;
  onResetWp3Slots: () => void;
  onBootStock: (variant: StockBootVariant, snapshotId?: string) => void;
  onStopStock: () => void;
  onSaveFlashSnapshot: (name: string) => void;
  onDeleteSnapshot: (id: string) => void;
  onClearCache: () => void;
  onResetSnapshots: () => void;
  onOpenUserData: () => void;
}

export const StockAndStoragePanel: React.FC<StockAndStoragePanelProps> = ({
  section,
  stockStatus,
  wp3AppsStatus,
  stockEngineState,
  activeBootVariant,
  stockMessage,
  stockHasFirstFrame,
  stockWatchFaceReady,
  stockReadinessMissing,
  bleStatus,
  downloadProgress,
  downloading,
  wp3AppsProgress,
  downloadingWp3Apps,
  onDownloadStock,
  onCancelDownload,
  onImportFolder,
  onDownloadWp3Apps,
  onCancelWp3AppsDownload,
  onImportWp3Firmware,
  onImportWp3Loader,
  onAddWp3Slot,
  onRemoveWp3Slot,
  onResetWp3Slots,
  onBootStock,
  onStopStock,
  onSaveFlashSnapshot,
  onDeleteSnapshot,
  onClearCache,
  onResetSnapshots,
  onOpenUserData,
}) => {
  const [snapName, setSnapName] = useState('WP3 Checkpoint');
  const isRunning = stockEngineState === 'running' || stockEngineState === 'booting' || stockEngineState === 'loading';
  const totalMb = stockStatus ? (stockStatus.totalBytes / (1024 * 1024)).toFixed(1) : '0.0';

  const runningAppName =
    bleStatus.runningSlot !== 0xff
      ? wp3AppsStatus?.slots.find((s) => s.slot === bleStatus.runningSlot)?.name || `Slot ${bleStatus.runningSlot}`
      : 'None (Watch UI)';

  const renderReadinessStrip = (variant: StockBootVariant) => {
    if (!isRunning || activeBootVariant !== variant) return null;
    const isWp3 = variant === 'wp3-apps';
    return (
      <div
        className="mt-2 rounded-lg border border-lab-border bg-lab-bg p-2 font-mono text-[9px]"
        data-testid={`readiness-strip-${variant}`}
        data-first-pixels={stockHasFirstFrame ? 'true' : 'false'}
        data-face-ready={stockWatchFaceReady ? 'true' : 'false'}
        data-virtual-link={isWp3 ? (bleStatus.channelReady ? 'ready' : bleStatus.state) : 'not-required'}
      >
        <div className={`grid ${isWp3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1`}>
          <div className="rounded bg-lab-surface px-1.5 py-1">
            <div className="text-lab-muted">FIRST PIXELS</div>
            <div className={stockHasFirstFrame ? 'text-lab-success' : 'text-lab-warning'}>
              {stockHasFirstFrame ? 'RECEIVED' : 'WAITING'}
            </div>
          </div>
          <div className="rounded bg-lab-surface px-1.5 py-1">
            <div className="text-lab-muted">WATCH FACE</div>
            <div
              className={
                stockWatchFaceReady
                  ? 'text-lab-success'
                  : stockReadinessMissing
                    ? 'text-lab-danger'
                    : 'text-lab-warning'
              }
            >
              {stockWatchFaceReady ? 'READY (V16)' : stockReadinessMissing ? 'SIGNAL MISSING' : 'WAITING'}
            </div>
          </div>
          {isWp3 && (
            <div className="rounded bg-lab-surface px-1.5 py-1">
              <div className="text-lab-muted">VIRTUAL LINK</div>
              <div className={bleStatus.channelReady ? 'text-lab-success' : 'text-lab-warning'}>
                {bleStatus.channelReady ? 'BLE READY' : 'WAITING'}
              </div>
            </div>
          )}
        </div>
        {stockReadinessMissing && !stockWatchFaceReady && (
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded border border-lab-warning/40 bg-lab-warning/10 px-2 py-1 text-[9px] text-lab-warning">
            <span>{stockReadinessMissing}</span>
            <button
              type="button"
              data-testid="stock-retry-boot-btn"
              onClick={() => onBootStock(variant)}
              className="shrink-0 rounded-full border border-lab-warning/60 px-2 py-0.5 text-[9px] font-semibold uppercase text-lab-text hover:bg-lab-warning/20"
            >
              Retry Boot
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* Watch 3 Pro WP3 Apps Mode (v1.1.0 Primary Objective) */}
      <section className="rounded-xl border border-lab-accent/40 bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-lab-accent">
              Watch 3 Pro · WP3 Apps Mode
            </div>
            <div className="text-xs font-semibold text-lab-text">
              1.0.1.77-wp3.2 + WP3 App Loader + TurnDot
            </div>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
              wp3AppsStatus?.ready && stockStatus?.ready
                ? 'bg-lab-success/20 text-lab-success'
                : 'bg-lab-warning/20 text-lab-warning'
            }`}
          >
            {wp3AppsStatus?.ready ? 'Offline Ready' : 'Setup Needed'}
          </span>
        </div>

        <p className="mb-2 text-[11px] text-lab-muted">
          Boots genuine Watch 3 Pro 1.0.1.77-wp3.2 firmware with the WP3 App Loader and{' '}
          <code className="text-lab-text">TurnDot-0.6.0.wp2app</code> installed in virtual NAND{' '}
          <code className="text-lab-text">/WP2APPS/</code>. Press the crown → Apps → TurnDot to run natively inside the
          watch OS.
        </p>

        {wp3AppsStatus?.ready && stockStatus?.ready ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              {!(isRunning && activeBootVariant === 'wp3-apps') ? (
                <button
                  type="button"
                  data-testid="wp3-apps-boot-btn"
                  onClick={() => onBootStock('wp3-apps')}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110"
                >
                  <Play className="h-3.5 w-3.5" /> Boot WP3 Apps + TurnDot
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStopStock}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-lab-danger/60 bg-lab-danger/15 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-danger hover:bg-lab-danger/25"
                >
                  <Square className="h-3.5 w-3.5" /> Stop WP3 Apps Emulator
                </button>
              )}
            </div>

            {/* Virtual NAND /WP2APPS/ Slots */}
            <div className="rounded-lg border border-lab-border bg-lab-bg p-2">
              <div className="mb-1.5 flex items-center justify-between font-mono text-[9px] uppercase text-lab-muted">
                <span className="flex items-center gap-1">
                  <Layers className="h-3 w-3 text-lab-accent" /> Virtual NAND /WP2APPS/ ({wp3AppsStatus.slots.length}/8)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onAddWp3Slot}
                    className="flex items-center gap-0.5 text-lab-text hover:text-lab-accent"
                  >
                    <Plus className="h-3 w-3" /> Add
                  </button>
                  <button
                    type="button"
                    onClick={onResetWp3Slots}
                    className="text-lab-muted hover:text-lab-text"
                    title="Reset slots to TurnDot 0.6.0"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <div className="space-y-1 font-mono text-[10px]">
                <div className="flex items-center justify-between rounded bg-lab-surface px-2 py-1 text-lab-muted">
                  <span>L.pkg · {wp3AppsStatus.loaderName}</span>
                  <span>{(wp3AppsStatus.loaderBytes / 1024).toFixed(1)} KB</span>
                </div>
                {wp3AppsStatus.slots.map((s) => (
                  <div
                    key={s.slot}
                    className="flex items-center justify-between rounded bg-lab-surface px-2 py-1 text-lab-text"
                  >
                    <span className="truncate">
                      {s.slot}.pkg · {s.name} (v{s.version})
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[9px] text-lab-muted">{(s.bytes / 1024).toFixed(1)} KB</span>
                      {wp3AppsStatus.slots.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveWp3Slot(s.slot)}
                          className="text-lab-muted hover:text-lab-danger"
                          title="Remove slot"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="rounded-lg border border-lab-border bg-lab-bg p-2 font-mono text-[10px] text-lab-muted">
              Downloads Watch 3 Pro patched firmware (<code className="text-lab-text">1.0.1.77-wp3.2</code>) and WP3 App
              Loader from <code className="text-lab-text">fmc.tools</code>, verifies AOTA CRCs offline in Python, and
              caches locally.
            </div>
            <div className="flex gap-1.5">
              {!downloadingWp3Apps ? (
                <button
                  type="button"
                  data-testid="wp3-apps-download-btn"
                  disabled={!stockStatus?.ready}
                  onClick={onDownloadWp3Apps}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110 disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" /> Prepare WP3 Apps Bundle
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onCancelWp3AppsDownload}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-lab-danger bg-lab-danger/15 px-3 py-1.5 font-mono text-[10px] uppercase text-lab-danger"
                >
                  Cancel Prepare
                </button>
              )}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={downloadingWp3Apps}
                onClick={onImportWp3Firmware}
                className="flex flex-1 items-center justify-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[9px] text-lab-text hover:border-lab-accent"
              >
                <FolderInput className="h-3 w-3" /> Import Patched .bin
              </button>
              <button
                type="button"
                disabled={downloadingWp3Apps}
                onClick={onImportWp3Loader}
                className="flex flex-1 items-center justify-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[9px] text-lab-text hover:border-lab-accent"
              >
                <FolderInput className="h-3 w-3" /> Import WP3 Loader
              </button>
            </div>
          </div>
        )}

        {wp3AppsProgress && downloadingWp3Apps && (
          <div className="mt-2 rounded-lg border border-lab-border bg-lab-bg p-2 font-mono text-[10px]">
            <div className="text-lab-text">{wp3AppsProgress.message}</div>
            {wp3AppsProgress.totalBytes && wp3AppsProgress.receivedBytes !== undefined && (
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-lab-raised">
                <div
                  className="h-full bg-lab-accent transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((wp3AppsProgress.receivedBytes / wp3AppsProgress.totalBytes) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}

        {renderReadinessStrip('wp3-apps')}

        {/* Live Virtual BLE HCI Bridge Telemetry */}
        {isRunning && activeBootVariant === 'wp3-apps' && (
          <div
            className="mt-2.5 rounded-lg border border-lab-border bg-lab-bg p-2 font-mono text-[10px]"
            data-testid="virtual-ble-card"
            data-ble-ready={bleStatus.channelReady ? 'true' : 'false'}
            data-running-slot={String(bleStatus.runningSlot)}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="flex items-center gap-1 text-lab-text font-semibold">
                <Bluetooth className="h-3 w-3 text-lab-accent" /> VIRTUAL BLE HCI BRIDGE
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[8px] uppercase ${
                  bleStatus.channelReady
                    ? 'bg-lab-success/20 text-lab-success'
                    : bleStatus.state === 'error'
                      ? 'bg-lab-danger/20 text-lab-danger'
                      : 'bg-lab-warning/20 text-lab-warning'
                }`}
              >
                {bleStatus.channelReady ? `STUB v${bleStatus.stubVersion ?? '?'} · ${bleStatus.keyMode.toUpperCase()}` : bleStatus.state}
              </span>
            </div>
            <div className="text-[9px] text-lab-muted">{bleStatus.message}</div>
            <div className="mt-1.5 grid grid-cols-3 gap-1 text-[9px]">
              <div className="rounded bg-lab-surface px-1.5 py-1">
                <div className="text-lab-muted">ACTIVE APP</div>
                <div className="text-lab-text truncate">{runningAppName}</div>
              </div>
              <div className="rounded bg-lab-surface px-1.5 py-1">
                <div className="text-lab-muted">TX MSG</div>
                <div className="text-lab-text">{bleStatus.txFrames}</div>
              </div>
              <div className="rounded bg-lab-surface px-1.5 py-1">
                <div className="text-lab-muted">RX TA2</div>
                <div className="text-lab-text">{bleStatus.rxEvents}</div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Pure Stock Watch 3 Pro 1.0.1.77 Mode A */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
              Mode A · Pure Stock Watch 3 Pro
            </div>
            <div className="text-xs font-semibold text-lab-text">
              D399 · jx402_08 · Firmware 1.0.1.77
            </div>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
              stockStatus?.ready
                ? 'bg-lab-success/20 text-lab-success'
                : 'bg-lab-warning/20 text-lab-warning'
            }`}
          >
            {stockStatus?.ready ? 'Offline Ready' : 'Setup Needed'}
          </span>
        </div>

        <p className="mb-2.5 text-[11px] text-lab-muted">{stockMessage}</p>

        {stockStatus?.ready ? (
          <div className="flex gap-2">
            {!(isRunning && activeBootVariant === 'stock') ? (
              <button
                type="button"
                data-testid="stock-boot-btn"
                onClick={() => onBootStock('stock')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-lab-border bg-lab-raised px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-text hover:border-lab-accent"
              >
                <Play className="h-3.5 w-3.5 text-lab-accent" /> Boot Stock 1.0.1.77
              </button>
            ) : (
              <button
                type="button"
                onClick={onStopStock}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-lab-danger/60 bg-lab-danger/15 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-danger hover:bg-lab-danger/25"
              >
                <Square className="h-3.5 w-3.5" /> Stop Stock Emulator
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="rounded-lg border border-lab-border bg-lab-bg p-2 font-mono text-[10px] text-lab-muted">
              Proprietary Watch 3 Pro 1.0.1.77 firmware is not bundled in the installer. Download or import local files
              once to run 100% offline from your local loopback server.
            </div>
            <div className="flex gap-1.5">
              {!downloading ? (
                <button
                  type="button"
                  onClick={onDownloadStock}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110"
                >
                  <Download className="h-3.5 w-3.5" /> Fetch WP3 Bundle (~52 MB)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onCancelDownload}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-lab-danger bg-lab-danger/15 px-3 py-1.5 font-mono text-[10px] uppercase text-lab-danger"
                >
                  Cancel Download
                </button>
              )}
              <button
                type="button"
                disabled={downloading}
                onClick={onImportFolder}
                className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-1.5 font-mono text-[10px] text-lab-text hover:border-lab-accent"
                title="Import pre-staged local folder offline"
              >
                <FolderInput className="h-3.5 w-3.5" /> Import
              </button>
            </div>
          </div>
        )}

        {renderReadinessStrip('stock')}

        {downloadProgress && downloading && (
          <div className="mt-2.5 rounded-lg border border-lab-border bg-lab-bg p-2 font-mono text-[10px]">
            <div className="text-lab-text">{downloadProgress.message}</div>
            {downloadProgress.totalBytes && downloadProgress.receivedBytes !== undefined && (
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-lab-raised">
                <div
                  className="h-full bg-lab-accent transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((downloadProgress.receivedBytes / downloadProgress.totalBytes) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Virtual NOR / NAND Flash Snapshots */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <HardDrive className="h-3.5 w-3.5 text-lab-accent" /> Virtual NOR/NAND Snapshots
          </span>
          <span className="font-mono text-[9px] text-lab-muted">
            {stockStatus?.snapshots.length ?? 0} saved
          </span>
        </div>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={snapName}
            onChange={(e) => setSnapName(e.target.value)}
            placeholder="Snapshot name"
            className="flex-1 rounded-lg border border-lab-border bg-lab-bg px-2 py-1 text-xs text-lab-text"
          />
          <button
            type="button"
            disabled={stockEngineState !== 'running'}
            onClick={() => onSaveFlashSnapshot(snapName)}
            className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-3 py-1 font-mono text-[10px] text-lab-text hover:border-lab-accent disabled:opacity-40"
          >
            <Save className="h-3 w-3" /> Save
          </button>
        </div>

        <div className="mt-2 space-y-1.5">
          {stockStatus?.snapshots.length ? (
            stockStatus.snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center justify-between rounded-lg border border-lab-border/70 bg-lab-bg px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium text-lab-text">{snap.name}</div>
                  <div className="font-mono text-[9px] text-lab-muted">
                    {new Date(snap.savedAt).toLocaleString()} · NOR 4M + NAND 264M
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onBootStock(activeBootVariant, snap.id)}
                    className="rounded-full border border-lab-accent/60 bg-lab-accent/15 px-2 py-0.5 font-mono text-[9px] text-lab-text hover:bg-lab-accent/25"
                  >
                    Boot
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSnapshot(snap.id)}
                    className="rounded-full p-1 text-lab-muted hover:text-lab-danger"
                    title="Delete snapshot"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-lg bg-lab-bg p-2 font-mono text-[10px] text-lab-muted">
              No saved flash snapshots yet. Boot Watch 3 Pro and click Save to persist NOR/NAND state.
            </div>
          )}
        </div>
      </section>

      {/* Local Cache & Storage Breakdown */}
      {(section === 'storage' || !stockStatus?.ready) && (
        <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
              Simulator-Owned Cache ({totalMb} MB)
            </span>
            <span className="flex items-center gap-1 font-mono text-[9px] text-lab-success">
              <WifiOff className="h-3 w-3" /> Loopback Local
            </span>
          </div>

          <div className="mb-2 truncate rounded bg-lab-bg px-2 py-1 font-mono text-[9px] text-lab-muted" title={stockStatus?.cacheDir}>
            {stockStatus?.cacheDir || 'Loading...'}
          </div>

          <div className="max-h-44 space-y-1 overflow-y-auto pr-1 font-mono text-[10px]">
            {stockStatus?.files.map((f) => (
              <div key={f.relativePath} className="flex items-center justify-between rounded bg-lab-bg px-2 py-1">
                <span className="flex items-center gap-1.5 truncate text-lab-text">
                  <CheckCircle2 className={`h-3 w-3 shrink-0 ${f.exists ? 'text-lab-success' : 'text-lab-border'}`} />
                  {f.name}
                </span>
                <span className="text-[9px] text-lab-muted">
                  {f.exists ? `${(f.size / 1024).toFixed(0)} KB` : f.required ? 'Missing' : 'Optional'}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onOpenUserData}
              className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-1 font-mono text-[10px] text-lab-text hover:border-lab-muted"
            >
              <FolderOpen className="h-3 w-3" /> AppData Folder
            </button>
            <button
              type="button"
              onClick={onResetSnapshots}
              className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-1 font-mono text-[10px] text-lab-warning hover:border-lab-warning"
            >
              <RotateCcw className="h-3 w-3" /> Reset Snapshots
            </button>
            <button
              type="button"
              onClick={onClearCache}
              className="flex items-center gap-1 rounded-full border border-lab-danger/40 bg-lab-danger/10 px-2.5 py-1 font-mono text-[10px] text-lab-danger hover:bg-lab-danger/20"
            >
              <Trash2 className="h-3 w-3" /> Clear Cache
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
