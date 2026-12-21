import React from 'react';
import { CheckCircle2, Cpu, Download, FolderInput, ShieldCheck, Watch } from 'lucide-react';
import type { StockCacheStatus, StockDownloadProgress } from '../../shared/types';

interface FirstRunWizardProps {
  stockStatus: StockCacheStatus | null;
  downloading: boolean;
  downloadProgress: StockDownloadProgress | null;
  onDownloadStock: () => void;
  onImportFolder: () => void;
  onComplete: (initialMode: 'turndot' | 'stock') => void;
}

export const FirstRunWizard: React.FC<FirstRunWizardProps> = ({
  stockStatus,
  downloading,
  downloadProgress,
  onDownloadStock,
  onImportFolder,
  onComplete,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-lab-border bg-lab-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <div className="dot-brand text-lg font-semibold text-lab-text">
              TURN<span className="text-lab-accent">·</span>DOT WATCH LAB
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
              First-Run Setup · CMF Watch 3 Pro (D399 / ATS3089C)
            </div>
          </div>
          <span className="rounded-full border border-lab-success/40 bg-lab-success/15 px-2.5 py-0.5 font-mono text-[10px] text-lab-success">
            v1.0.0 ALPHA
          </span>
        </div>

        <div className="mt-4 rounded-xl border border-lab-border bg-lab-bg p-3 text-xs text-lab-muted">
          <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase text-lab-success">
            <ShieldCheck className="h-3.5 w-3.5" /> 100% Virtual Development Lab
          </div>
          This lab never flashes physical watches, never writes Bluetooth GATT characteristics, and never reads personal
          notifications or real GPS history.
        </div>

        <div className="mt-4 space-y-2.5">
          {/* Mode B Ready Status */}
          <div className="flex items-center justify-between rounded-xl border border-lab-success/40 bg-lab-bg p-3">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-5 w-5 text-lab-success" />
              <div>
                <div className="text-xs font-semibold text-lab-text">
                  Mode B · TurnDot 0.6.0 ARM Cortex-M4 Runtime
                </div>
                <div className="font-mono text-[10px] text-lab-muted">
                  Verified package (49,280 B · WP3 ABI 1.3) + Unicorn 2.1.4 ready offline
                </div>
              </div>
            </div>
            <CheckCircle2 className="h-4 w-4 text-lab-success" />
          </div>

          {/* Mode A Stock Setup */}
          <div className="rounded-xl border border-lab-border bg-lab-bg p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Watch className="h-5 w-5 text-lab-accent" />
                <div>
                  <div className="text-xs font-semibold text-lab-text">
                    Mode A · Stock CMF Watch 3 Pro (Firmware 1.0.1.77)
                  </div>
                  <div className="font-mono text-[10px] text-lab-muted">
                    {stockStatus?.ready
                      ? 'Cached locally — ready for 100% offline boot'
                      : 'Optional one-time setup (~52 MB cached locally for offline use)'}
                  </div>
                </div>
              </div>
              {stockStatus?.ready && <CheckCircle2 className="h-4 w-4 text-lab-success" />}
            </div>

            {!stockStatus?.ready && (
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={downloading}
                  onClick={onDownloadStock}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloading ? 'Caching Stock 1.0.1.77...' : 'Prepare Offline Stock Cache'}
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={onImportFolder}
                  className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-3 py-1.5 font-mono text-[10px] text-lab-text hover:border-lab-muted"
                >
                  <FolderInput className="h-3.5 w-3.5" /> Import Local
                </button>
              </div>
            )}

            {downloadProgress && downloading && (
              <div className="mt-2 font-mono text-[10px] text-lab-muted">
                <div>{downloadProgress.message}</div>
                {downloadProgress.totalBytes && downloadProgress.receivedBytes !== undefined && (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-lab-raised">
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
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          {stockStatus?.ready && (
            <button
              type="button"
              onClick={() => onComplete('stock')}
              className="rounded-full border border-lab-border bg-lab-raised px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-lab-text hover:border-lab-accent"
            >
              Start in Stock Watch
            </button>
          )}
          <button
            type="button"
            data-testid="wizard-skip"
            onClick={() => onComplete('turndot')}
            className="rounded-full bg-lab-text px-5 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg hover:bg-white"
          >
            {stockStatus?.ready ? 'Launch TurnDot Dev Lab' : 'Continue to TurnDot Dev Lab'}
          </button>
        </div>
      </div>
    </div>
  );
};
