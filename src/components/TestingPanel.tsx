import React from 'react';
import {
  Camera,
  CheckCircle2,
  Circle,
  Download,
  FlaskConical,
  Play,
  RotateCcw,
  Save,
  Square,
  Upload,
  XCircle,
} from 'lucide-react';
import type { ChannelReplayReport, RecordedSessionEvent } from '../../shared/types';

export interface AutoCheckItem {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

interface TestingPanelProps {
  channelReport: ChannelReplayReport | null;
  runningReplay: boolean;
  onRunChannelReplay: () => void;
  autoChecks: AutoCheckItem[];
  runningAutoChecks: boolean;
  onRunAutoChecks: () => void;
  onExportResults: () => void;
  onSaveArmSnapshot: () => void;
  onRestoreArmSnapshot: () => void;
  hasArmSnapshot: boolean;
  isRecording: boolean;
  recordedEvents: RecordedSessionEvent[];
  onToggleRecord: () => void;
  onReplayRecorded: () => void;
  onExportRecorded: () => void;
  onImportRecorded: () => void;
  hoverPixel: { x: number; y: number; hex: string; rgb565: string } | null;
  onCaptureNativePng: () => void;
  armStackWritten: number;
  armFlips: number;
  armRects: number;
  armNowMs: number;
}

export const TestingPanel: React.FC<TestingPanelProps> = ({
  channelReport,
  runningReplay,
  onRunChannelReplay,
  autoChecks,
  runningAutoChecks,
  onRunAutoChecks,
  onExportResults,
  onSaveArmSnapshot,
  onRestoreArmSnapshot,
  hasArmSnapshot,
  isRecording,
  recordedEvents,
  onToggleRecord,
  onReplayRecorded,
  onExportRecorded,
  onImportRecorded,
  hoverPixel,
  onCaptureNativePng,
  armStackWritten,
  armFlips,
  armRects,
  armNowMs,
}) => {
  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* 14-ACK Channel Fixture Replay */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <FlaskConical className="h-3.5 w-3.5 text-lab-accent" /> 14-ACK Channel Fixture Replay
          </span>
          {channelReport && (
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
                channelReport.all_acks_matched && channelReport.all_pngs_matched
                  ? 'bg-lab-success/20 text-lab-success'
                  : 'bg-lab-danger/20 text-lab-danger'
              }`}
            >
              {channelReport.matched_acks}/{channelReport.total_messages} ACKS
            </span>
          )}
        </div>
        <p className="mb-2 text-[11px] text-lab-muted">
          Replays <code className="font-mono text-[10px] text-lab-text">TurnDot/evidence/journeys/channel/wire.txt</code>{' '}
          against the live Unicorn Cortex-M4 ARM binary and compares output against reference PNGs.
        </p>

        <button
          type="button"
          data-testid="run-channel-replay"
          disabled={runningReplay}
          onClick={onRunChannelReplay}
          className="flex w-full items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" />
          {runningReplay ? 'Replaying ARM Binary...' : 'Replay 14-ACK Fixtures'}
        </button>

        {channelReport && (
          <div className="mt-2.5 space-y-2">
            <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
              <div className="rounded-lg bg-lab-bg p-1.5">
                <div className="text-[9px] text-lab-muted">RECEIPTS</div>
                <div className="text-lab-success">
                  {channelReport.matched_acks}/{channelReport.total_messages} OK
                </div>
              </div>
              <div className="rounded-lg bg-lab-bg p-1.5">
                <div className="text-[9px] text-lab-muted">STACK MAX</div>
                <div className="text-lab-text">{channelReport.stack_written} B</div>
              </div>
              <div className="rounded-lg bg-lab-bg p-1.5">
                <div className="text-[9px] text-lab-muted">EXIT CODE</div>
                <div className="text-lab-success">{channelReport.clean_exit_code}</div>
              </div>
            </div>

            {channelReport.png_checks.length > 0 && (
              <div className="space-y-1 rounded-lg border border-lab-border/70 bg-lab-bg p-2 font-mono text-[10px]">
                <div className="text-[9px] uppercase text-lab-muted">Reference PNG Pixel Diffs</div>
                {channelReport.png_checks.map((p) => (
                  <div key={p.file} className="flex items-center justify-between">
                    <span className="text-lab-text">{p.file}</span>
                    <span className={p.passed ? 'text-lab-success' : 'text-lab-danger'}>
                      {p.diff_pixels} diff px · clock {p.clock_zone_blank ? 'clean' : 'dirty'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="max-h-36 overflow-y-auto rounded-lg border border-lab-border/70 bg-lab-bg p-1.5 font-mono text-[9px]">
              {channelReport.ack_details.map((d) => (
                <div key={d.label} className="flex items-center justify-between border-b border-lab-border/30 py-0.5">
                  <span className="text-lab-muted">
                    {d.label} @{d.at_ms}ms
                  </span>
                  <span className={d.matched ? 'text-lab-success' : 'text-lab-danger'}>
                    TA2={d.status_code} {d.matched ? '✓' : '✗'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Automated Behavioral Regression Suite */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            Interactive ARM Regression Suite
          </span>
          <button
            type="button"
            onClick={onExportResults}
            className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2 py-0.5 font-mono text-[9px] text-lab-text hover:border-lab-accent"
          >
            <Download className="h-3 w-3" /> Export JSON
          </button>
        </div>
        <button
          type="button"
          disabled={runningAutoChecks}
          onClick={onRunAutoChecks}
          className="flex w-full items-center justify-center gap-1.5 rounded-full border border-lab-border bg-lab-raised px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-lab-text hover:border-lab-accent disabled:opacity-50"
        >
          <Play className="h-3 w-3 text-lab-accent" />
          {runningAutoChecks ? 'Running Live Checks...' : 'Run Behavioral Checks (Crown/6s/12s/Bounds)'}
        </button>

        {autoChecks.length > 0 && (
          <div className="mt-2 space-y-1">
            {autoChecks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start gap-1.5 rounded-lg border border-lab-border/60 bg-lab-bg px-2 py-1.5 font-mono text-[10px]"
              >
                {chk.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lab-success" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lab-danger" />
                )}
                <div className="min-w-0">
                  <div className="text-lab-text">{chk.name}</div>
                  <div className="text-[9px] text-lab-muted">{chk.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Mode B CPU/RAM Snapshot & Session Recording */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
          ARM Snapshot & Session Replay
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onSaveArmSnapshot}
            className="flex items-center justify-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-1.5 font-mono text-[10px] text-lab-text hover:border-lab-accent"
          >
            <Save className="h-3 w-3" /> Save State
          </button>
          <button
            type="button"
            disabled={!hasArmSnapshot}
            onClick={onRestoreArmSnapshot}
            className="flex items-center justify-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-1.5 font-mono text-[10px] text-lab-text hover:border-lab-accent disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" /> Restore State
          </button>
        </div>

        <div className="mt-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleRecord}
            className={`flex flex-1 items-center justify-center gap-1 rounded-full px-2.5 py-1.5 font-mono text-[10px] uppercase ${
              isRecording
                ? 'bg-lab-danger text-white'
                : 'border border-lab-border bg-lab-raised text-lab-text hover:border-lab-accent'
            }`}
          >
            {isRecording ? <Square className="h-3 w-3" /> : <Circle className="h-3 w-3 text-lab-accent" />}
            {isRecording ? `Stop (${recordedEvents.length})` : 'Record Session'}
          </button>
          <button
            type="button"
            disabled={recordedEvents.length === 0}
            onClick={onReplayRecorded}
            className="rounded-full border border-lab-border bg-lab-raised px-2.5 py-1.5 font-mono text-[10px] text-lab-text disabled:opacity-40"
            title="Replay recorded events"
          >
            Replay
          </button>
          <button
            type="button"
            disabled={recordedEvents.length === 0}
            onClick={onExportRecorded}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-muted hover:text-lab-text disabled:opacity-40"
            title="Export session JSON"
          >
            <Download className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onImportRecorded}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-muted hover:text-lab-text"
            title="Import session JSON"
          >
            <Upload className="h-3 w-3" />
          </button>
        </div>
      </section>

      {/* Framebuffer & Pixel Inspector */}
      <section className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            466×466 Framebuffer Inspector
          </span>
          <button
            type="button"
            onClick={onCaptureNativePng}
            className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2 py-0.5 font-mono text-[9px] text-lab-text hover:border-lab-accent"
          >
            <Camera className="h-3 w-3" /> Save 466px PNG
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <div className="rounded-lg bg-lab-bg p-1.5">
            <div className="text-[9px] text-lab-muted">VIRTUAL CLOCK</div>
            <div className="text-lab-text">{(armNowMs / 1000).toFixed(2)} s</div>
          </div>
          <div className="rounded-lg bg-lab-bg p-1.5">
            <div className="text-[9px] text-lab-muted">ARM STACK</div>
            <div className="text-lab-text">{armStackWritten} / 8,192 B</div>
          </div>
          <div className="rounded-lg bg-lab-bg p-1.5">
            <div className="text-[9px] text-lab-muted">PRESENT FLIPS</div>
            <div className="text-lab-text">{armFlips}</div>
          </div>
          <div className="rounded-lg bg-lab-bg p-1.5">
            <div className="text-[9px] text-lab-muted">FILL_RECT CALLS</div>
            <div className="text-lab-text">{armRects.toLocaleString()}</div>
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between rounded-lg border border-lab-border/70 bg-lab-bg px-2.5 py-1.5 font-mono text-[10px]">
          {hoverPixel ? (
            <>
              <span className="text-lab-muted">
                ({hoverPixel.x}, {hoverPixel.y})
              </span>
              <span className="flex items-center gap-1.5 text-lab-text">
                <span className="inline-block h-3 w-3 rounded-sm border border-white/20" style={{ background: hoverPixel.hex }} />
                {hoverPixel.hex} · {hoverPixel.rgb565}
              </span>
            </>
          ) : (
            <span className="text-lab-muted">Hover circular display to sample RGB888 / RGB565 pixel</span>
          )}
        </div>
      </section>
    </div>
  );
};
