import React, { useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronUp, Cpu, Radio, Terminal, Trash2 } from 'lucide-react';
import type { ConsoleLogEntry, WirePacketRecord } from '../../shared/types';
import type { LiveMetricsStore } from '../utils/metricsTracker';
import type { TouchEventInfo } from './WatchChassis';

interface BottomConsoleProps {
  open: boolean;
  onToggle: () => void;
  logs: ConsoleLogEntry[];
  onClearLogs: () => void;
  wirePackets: WirePacketRecord[];
  onClearWire: () => void;
  uartLines: string[];
  motorLog: string;
  lastTouch: TouchEventInfo | null;
  lastCrownEvent: { at: string; kind: string; delta?: number } | null;
  metricsStore: LiveMetricsStore;
  armMetrics: {
    armStatus: string;
    armStackBytes: number;
    armFlips: number;
  };
}

type TabId = 'console' | 'wire' | 'inputs' | 'uart' | 'metrics';

export const BottomConsole: React.FC<BottomConsoleProps> = ({
  open,
  onToggle,
  logs,
  onClearLogs,
  wirePackets,
  onClearWire,
  uartLines,
  motorLog,
  lastTouch,
  lastCrownEvent,
  metricsStore,
  armMetrics,
}) => {
  const [tab, setTab] = useState<TabId>('console');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const live = useSyncExternalStore(metricsStore.subscribe, metricsStore.getSnapshot, metricsStore.getSnapshot);
  const pm = live.processMetrics;

  const filteredLogs = sourceFilter === 'all' ? logs : logs.filter((l) => l.source === sourceFilter);

  return (
    <div
      className={`flex flex-col border-t border-lab-border bg-lab-surface transition-all duration-200 ${
        open ? 'h-56' : 'h-8'
      }`}
    >
      {/* Header Bar */}
      <div className="flex h-8 shrink-0 items-center justify-between px-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggle}
            className="mr-1 flex items-center gap-1 font-mono text-[10px] uppercase tracking-widest text-lab-muted hover:text-lab-text"
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            Diagnostics
          </button>

          {(
            [
              ['console', `Console (${logs.length})`],
              ['wire', `Wire / TA2 (${wirePackets.length})`],
              ['inputs', 'Crown & Touch'],
              ['uart', 'UART / Motor'],
              ['metrics', 'Metrics'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                if (!open) onToggle();
              }}
              className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] transition ${
                open && tab === id
                  ? 'bg-lab-raised font-semibold text-lab-text'
                  : 'text-lab-muted hover:text-lab-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 font-mono text-[10px] text-lab-muted">
          <span
            className="hidden sm:inline"
            data-testid="metrics-header-fps"
            title="Canvas submissions/s in bounded 1 s sliding window (decays to 0 at idle)"
          >
            CANVAS FPS: {live.canvasFps}
          </span>
          <span
            className="hidden md:inline"
            data-testid="metrics-header-ram"
            title={`${pm.scopeNote} — Working Set total: Main ${pm.mainMemoryMb} MB, Renderer ${pm.rendererMemoryMb} MB, GPU ${pm.gpuMemoryMb} MB, Other ${pm.otherMemoryMb} MB`}
          >
            APP RAM: {pm.memoryMb} MB
          </span>
          <span
            className="hidden md:inline"
            data-testid="metrics-header-cpu"
            title={`${pm.scopeNote} — ${pm.cpuPercent}% total system CPU (${pm.logicalCores} logical cores; Renderer ${pm.rendererCpuPercent}%, Main ${pm.mainCpuPercent}%, GPU ${pm.gpuCpuPercent}%)`}
          >
            APP CPU: {pm.cpuPercent}%
          </span>
          <span className="hidden lg:inline">ARM: {armMetrics.armStatus.toUpperCase()}</span>
          {open && tab === 'console' && (
            <button type="button" onClick={onClearLogs} className="hover:text-lab-text" title="Clear logs">
              <Trash2 className="h-3 w-3" />
            </button>
          )}
          {open && tab === 'wire' && (
            <button type="button" onClick={onClearWire} className="hover:text-lab-text" title="Clear wire monitor">
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Panel Body */}
      {open && (
        <div className="flex-1 overflow-y-auto border-t border-lab-border bg-[#0b0c0e] p-2 font-mono text-[11px]">
          {tab === 'console' && (
            <div>
              <div className="mb-1.5 flex items-center gap-1">
                {['all', 'arm', 'wire', 'stock', 'crown', 'touch', 'sensor', 'test', 'system'].map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setSourceFilter(src)}
                    className={`rounded px-1.5 py-0.5 text-[9px] uppercase ${
                      sourceFilter === src ? 'bg-lab-accent text-lab-bg' : 'bg-lab-surface text-lab-muted'
                    }`}
                  >
                    {src}
                  </button>
                ))}
              </div>
              <div className="space-y-0.5">
                {filteredLogs.length === 0 ? (
                  <div className="text-lab-muted">No events recorded yet.</div>
                ) : (
                  filteredLogs.slice(-150).map((entry) => (
                    <div key={entry.id} className="flex gap-2 leading-tight">
                      <span className="shrink-0 text-lab-muted">{entry.timestamp}</span>
                      <span className="w-14 shrink-0 uppercase text-lab-accent">[{entry.source}]</span>
                      <span
                        className={
                          entry.level === 'error'
                            ? 'text-lab-danger'
                            : entry.level === 'warn'
                              ? 'text-lab-warning'
                              : entry.level === 'success'
                                ? 'text-lab-success'
                                : 'text-lab-text'
                        }
                      >
                        {entry.message}
                        {entry.detail ? <span className="ml-2 text-lab-muted">{entry.detail}</span> : null}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'wire' && (
            <table className="w-full border-collapse text-left text-[10px]">
              <thead>
                <tr className="border-b border-lab-border text-lab-muted">
                  <th className="py-1 pr-2">t (ms)</th>
                  <th className="py-1 pr-2">Dir</th>
                  <th className="py-1 pr-2">Type</th>
                  <th className="py-1 pr-2">Sess / Seq</th>
                  <th className="py-1 pr-2">Payload / ACK</th>
                  <th className="py-1">Hex</th>
                </tr>
              </thead>
              <tbody>
                {wirePackets.slice(-100).map((p) => (
                  <tr key={p.id} className="border-b border-lab-border/30">
                    <td className="py-1 pr-2 text-lab-muted">{p.atMs}</td>
                    <td
                      className={`py-1 pr-2 uppercase ${
                        p.direction === 'tx'
                          ? 'text-[#93c5fd]'
                          : p.direction === 'rx'
                            ? 'text-lab-success'
                            : 'text-lab-danger'
                      }`}
                    >
                      {p.direction}
                    </td>
                    <td className="py-1 pr-2 font-semibold text-lab-text">{p.kind}</td>
                    <td className="py-1 pr-2 text-lab-muted">
                      {p.session}#{p.seq}
                    </td>
                    <td className="py-1 pr-2 text-lab-text">
                      {p.kind === 'TA2'
                        ? `code=${p.ackCode} (${p.ackLabel})`
                        : p.body || '(handshake)'}
                      {p.note ? <span className="ml-1.5 text-lab-warning">[{p.note}]</span> : null}
                    </td>
                    <td className="max-w-[200px] truncate py-1 text-lab-muted" title={p.hex}>
                      {p.hex}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'inputs' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-lab-border bg-lab-surface p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase text-lab-muted">
                  <Radio className="h-3.5 w-3.5 text-lab-accent" /> Touch Coordinate Inspector (466×466)
                </div>
                {lastTouch ? (
                  <div className="space-y-1 text-[11px]">
                    <div>
                      Phase: <span className="text-lab-accent">{lastTouch.phase.toUpperCase()}</span>
                      {lastTouch.direction ? ` (${lastTouch.direction})` : ''}
                    </div>
                    <div>
                      Guest Coords: <span className="text-lab-text">({lastTouch.x}, {lastTouch.y})</span> · Radius:{' '}
                      <span className={lastTouch.radius > 233 ? 'text-lab-danger' : 'text-lab-success'}>
                        {lastTouch.radius} / 233 px
                      </span>
                    </div>
                    {lastTouch.note && <div className="text-lab-warning">{lastTouch.note}</div>}
                  </div>
                ) : (
                  <div className="text-lab-muted">Click, tap, or drag on the circular watch display.</div>
                )}
              </div>

              <div className="rounded-lg border border-lab-border bg-lab-surface p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase text-lab-muted">
                  <Terminal className="h-3.5 w-3.5 text-lab-accent" /> Crown Event Inspector
                </div>
                {lastCrownEvent ? (
                  <div className="space-y-1 text-[11px]">
                    <div>Time: {lastCrownEvent.at}</div>
                    <div>
                      Event: <span className="text-lab-accent">{lastCrownEvent.kind}</span>
                      {lastCrownEvent.delta !== undefined ? ` (delta ${lastCrownEvent.delta > 0 ? '+' : ''}${lastCrownEvent.delta})` : ''}
                    </div>
                  </div>
                ) : (
                  <div className="text-lab-muted">Rotate or press the crown (wheel, drag, ↑/↓, Space).</div>
                )}
              </div>
            </div>
          )}

          {tab === 'uart' && (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 whitespace-pre-wrap rounded border border-lab-border bg-black p-2 text-[10px] text-lab-text">
                {uartLines.length ? uartLines.slice(-60).join('\n') : 'No Stock Watch 3 Pro UART output yet.'}
              </div>
              <div className="whitespace-pre-wrap rounded border border-lab-border bg-black p-2 text-[10px] text-lab-muted">
                <div className="mb-1 text-lab-accent">MOTOR HAPTICS LOG</div>
                {motorLog || 'No vibration events logged.'}
              </div>
            </div>
          )}

          {tab === 'metrics' && (
            <div className="grid grid-cols-4 gap-2">
              <div className="rounded-lg border border-lab-border bg-lab-surface p-2">
                <div className="flex items-center gap-1 text-[9px] text-lab-muted">
                  <Cpu className="h-3 w-3 text-lab-accent" /> ELECTRON APP ({pm.processCount || '—'} PROCS)
                </div>
                <div className="mt-1 text-sm text-lab-text">
                  {pm.memoryMb} MB WS · {pm.cpuPercent}% CPU
                </div>
                <div className="mt-0.5 text-[9px] text-lab-muted">
                  Main {pm.mainMemoryMb}M ({pm.mainCpuPercent}%) · Renderer {pm.rendererMemoryMb}M ({pm.rendererCpuPercent}%) · GPU {pm.gpuMemoryMb}M ({pm.gpuCpuPercent}%)
                </div>
                <div className="mt-0.5 text-[9px] text-lab-muted">
                  System CPU ({pm.logicalCores} threads, ~{pm.cpuPercent1Core}% of 1c) · ARM worker {pm.armWorkerActive ? 'active (ext)' : 'idle'}
                </div>
              </div>
              <div className="rounded-lg border border-lab-border bg-lab-surface p-2">
                <div className="text-[9px] text-lab-muted">CANVAS SUBMISSIONS (1S)</div>
                <div className="mt-1 text-sm text-lab-success">{live.canvasFps} /s</div>
                <div className="mt-0.5 text-[9px] text-lab-muted">
                  Bounded 1 s window · decays to 0 at idle
                </div>
              </div>
              <div className="rounded-lg border border-lab-border bg-lab-surface p-2">
                <div className="text-[9px] text-lab-muted">ARM STACK WATERMARK</div>
                <div className="mt-1 text-sm text-lab-text">{armMetrics.armStackBytes} / 8192 B</div>
              </div>
              <div className="rounded-lg border border-lab-border bg-lab-surface p-2">
                <div className="text-[9px] text-lab-muted">FRAMES SUBMITTED</div>
                <div className="mt-1 text-sm text-lab-text">
                  ARM {armMetrics.armFlips} · Stock {live.stockFrames}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
