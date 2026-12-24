import React from 'react';
import { CheckCircle2, Cpu, Eye, FolderOpen, Layers, Package, ShieldAlert, XCircle } from 'lucide-react';
import type { PackageMetadata } from '../../shared/types';

const EXPECTED_TURNDOT_SHA = '37792b0d7fed9afa87b15b792bbda371efea10cead82dbf58bd5e6b2a2a73717';

interface AppManagerPanelProps {
  packages: PackageMetadata[];
  activePackagePath: string | null;
  wp3AppsReady: boolean;
  onInspectLocalPackage: () => void;
  onLaunchInArmRuntime: (pkg: PackageMetadata) => void;
  onInstallToWp3Apps: (pkg: PackageMetadata) => void;
  onOpenHtmlPreview: () => void;
}

export const AppManagerPanel: React.FC<AppManagerPanelProps> = ({
  packages,
  activePackagePath,
  wp3AppsReady,
  onInspectLocalPackage,
  onLaunchInArmRuntime,
  onInstallToWp3Apps,
  onOpenHtmlPreview,
}) => {
  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* Safety Isolation Notice */}
      <div className="rounded-xl border border-lab-accent/40 bg-lab-accent/10 p-2.5 font-mono text-[10px] text-lab-text">
        <div className="mb-1 flex items-center gap-1.5 font-semibold uppercase text-lab-accent">
          <ShieldAlert className="h-3.5 w-3.5" /> Genuine Watch 3 Pro Execution Paths
        </div>
        Compatible Watch 3 Pro <code className="text-lab-text">.wp2app</code> packages run either inside the emulated
        Watch 3 Pro firmware (<code className="text-lab-text">1.0.1.77-wp3.2</code> + WP3 App Loader via virtual NAND{' '}
        <code className="text-lab-text">/WP2APPS/</code>) or in the standalone Unicorn Cortex-M4 runtime (Mode B). Pure
        stock 1.0.1.77 remains strictly isolated.
      </div>

      {/* Actions */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onInspectLocalPackage}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-lab-border bg-lab-raised px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-lab-text hover:border-lab-accent"
        >
          <FolderOpen className="h-3.5 w-3.5 text-lab-accent" /> Inspect Local .wp2app
        </button>
      </div>

      {/* Package Cards */}
      {packages.map((pkg) => {
        const isExpectedTurnDot = pkg.sha256 === EXPECTED_TURNDOT_SHA;
        const isActive = activePackagePath && pkg.path === activePackagePath;
        const loadPct = pkg.loaded_bytes && pkg.limit_bytes ? Math.round((pkg.loaded_bytes / pkg.limit_bytes) * 100) : 0;

        return (
          <div
            key={pkg.sha256 + (pkg.path || '')}
            className={`rounded-xl border p-3 ${
              isActive ? 'border-lab-accent/60 bg-lab-surface' : 'border-lab-border bg-lab-surface'
            }`}
          >
            <div className="flex items-start gap-3">
              {/* Decoded 96x96 CF5 App Icon */}
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-lab-border bg-black">
                {pkg.icon_png_b64 ? (
                  <img
                    src={`data:image/png;base64,${pkg.icon_png_b64}`}
                    alt={pkg.name || 'App icon'}
                    className="h-12 w-12 object-contain"
                  />
                ) : (
                  <Package className="h-6 w-6 text-lab-muted" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-sm font-semibold text-lab-text">{pkg.name || 'Invalid Package'}</div>
                  {pkg.compatible_wp3 ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-lab-success/40 bg-lab-success/15 px-2 py-0.5 font-mono text-[9px] uppercase text-lab-success">
                      <CheckCircle2 className="h-3 w-3" /> WP3 OK
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-lab-danger/40 bg-lab-danger/15 px-2 py-0.5 font-mono text-[9px] uppercase text-lab-danger">
                      <XCircle className="h-3 w-3" /> Rejected
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-lab-muted">
                  <span>Ver: {pkg.version ?? '—'}</span>
                  <span>Target: {pkg.models?.join(', ').toUpperCase() || '—'}</span>
                  <span>ABI: {pkg.abi ?? '—'}</span>
                  <span>Icon: {pkg.icon ?? 'None'}</span>
                </div>
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
              <div className="rounded-lg bg-lab-bg px-2 py-1">
                <div className="text-[9px] text-lab-muted">PACKAGE SIZE</div>
                <div className="text-lab-text">{pkg.bytes.toLocaleString()} bytes</div>
              </div>
              <div className="rounded-lg bg-lab-bg px-2 py-1">
                <div className="text-[9px] text-lab-muted">LOADED IMAGE ({loadPct}%)</div>
                <div className="text-lab-text">
                  {pkg.loaded_bytes?.toLocaleString() ?? '—'} / {pkg.limit_bytes?.toLocaleString() ?? '131,072'} B
                </div>
              </div>
              <div className="rounded-lg bg-lab-bg px-2 py-1">
                <div className="text-[9px] text-lab-muted">ENTRY OFFSET</div>
                <div className="text-lab-text">
                  {pkg.entry !== undefined ? `0x${pkg.entry.toString(16).toUpperCase()}` : '—'}
                </div>
              </div>
              <div className="rounded-lg bg-lab-bg px-2 py-1">
                <div className="text-[9px] text-lab-muted">RELOCATIONS</div>
                <div className="text-lab-text">{pkg.relocations ?? '—'} (R_ARM_ABS32)</div>
              </div>
            </div>

            {/* SHA-256 Verification */}
            <div className="mt-2 rounded-lg border border-lab-border/70 bg-lab-bg p-2 font-mono text-[9px]">
              <div className="flex items-center justify-between text-lab-muted">
                <span>SHA-256 CHECKSUM</span>
                {isExpectedTurnDot && <span className="text-lab-success">VERIFIED TURNDOT 0.6.0</span>}
              </div>
              <div className="mt-0.5 break-all text-lab-text">{pkg.sha256}</div>
            </div>

            {pkg.issues.length > 0 && (
              <div className="mt-2 space-y-1 rounded-lg border border-lab-danger/40 bg-lab-danger/10 p-2 font-mono text-[10px] text-lab-danger">
                {pkg.issues.map((iss, i) => (
                  <div key={i}>• {iss}</div>
                ))}
              </div>
            )}

            <div className="mt-2.5 flex flex-col gap-1.5">
              <button
                type="button"
                disabled={!pkg.compatible_wp3}
                onClick={() => onLaunchInArmRuntime(pkg)}
                className="flex w-full items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Cpu className="h-3.5 w-3.5" />
                {isActive ? 'Restart in Mode B (ARM Cortex-M4)' : 'Run in Mode B (ARM Cortex-M4)'}
              </button>
              <button
                type="button"
                disabled={!pkg.compatible_wp3}
                onClick={() => onInstallToWp3Apps(pkg)}
                className="flex w-full items-center justify-center gap-1.5 rounded-full border border-lab-accent/60 bg-lab-accent/10 px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-lab-text transition hover:bg-lab-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Layers className="h-3.5 w-3.5 text-lab-accent" />
                {wp3AppsReady ? 'Stage in Watch 3 Pro /WP2APPS/ & Boot' : 'Add to Watch 3 Pro /WP2APPS/'}
              </button>
            </div>
          </div>
        );
      })}

      {/* Original Offline HTML Visual Preview (Separately Labelled) */}
      <div className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-1 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            Original Offline Visual Preview
          </span>
          <span className="rounded-full border border-lab-border bg-lab-raised px-2 py-0.5 font-mono text-[9px] text-lab-muted">
            WASM PREVIEW ONLY
          </span>
        </div>
        <p className="mb-2 text-[11px] text-lab-muted">
          Retained TurnDot-0.6.0-preview.html standalone visual preview. Uses older standalone TD1 format without TD2/TA2
          companion acknowledgements.
        </p>
        <button
          type="button"
          onClick={onOpenHtmlPreview}
          className="flex w-full items-center justify-center gap-1.5 rounded-full border border-lab-border bg-lab-raised px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-lab-text hover:border-lab-muted"
        >
          <Eye className="h-3.5 w-3.5" /> Open Labelled Visual Preview
        </button>
      </div>
    </div>
  );
};
