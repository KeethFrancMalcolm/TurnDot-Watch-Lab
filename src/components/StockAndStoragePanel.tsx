import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderInput,
  FolderOpen,
  HardDrive,
  Play,
  RotateCcw,
  Save,
  Square,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type { StockCacheStatus, StockDownloadProgress } from '../../shared/types';
import type { StockEngineState } from '../emulator/stockAdapter';

interface StockAndStoragePanelProps {
  section: 'stock' | 'storage';
  stockStatus: StockCacheStatus | null;
  stockEngineState: StockEngineState;
  stockMessage: string;
  downloadProgress: StockDownloadProgress | null;
  downloading: boolean;
  onDownloadStock: () => void;
  onCancelDownload: () => void;
  onImportFolder: () => void;
  onBootStock: (snapshotId?: string) => void;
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
  stockEngineState,
  stockMessage,
  downloadProgress,
  downloading,
  onDownloadStock,
  onCancelDownload,
  onImportFolder,
  onBootStock,
  onStopStock,
  onSaveFlashSnapshot,
  onDeleteSnapshot,
  onClearCache,
  onResetSnapshots,
  onOpenUserData,
}) => {
  const [snapName, setSnapName] = useState('WP3 Stock Checkpoint');
  const isRunning = stockEngineState === 'running' || stockEngineState === 'booting' || stockEngineState === 'loading';
  const totalMb = stockStatus ? (stockStatus.totalBytes / (1024 * 1024)).toFixed(1) : '0.0';

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* Watch 3 Pro Stock Engine Controls */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
              Mode A · Stock Watch 3 Pro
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
            {!isRunning ? (
              <button
                type="button"
                data-testid="stock-boot-btn"
                onClick={() => onBootStock()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110"
              >
                <Play className="h-3.5 w-3.5" /> Boot Stock 1.0.1.77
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
                    onClick={() => onBootStock(snap.id)}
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
              No saved flash snapshots yet. Boot Stock Mode A and click Save to persist NOR/NAND state.
            </div>
          )}
        </div>
      </section>

      {/* Local Cache & Storage Breakdown (expanded on Storage tab or below Stock) */}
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
