import React, { useState } from 'react';
import {
  AlertTriangle,
  FastForward,
  Navigation,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  SkipBack,
  SkipForward,
  Smartphone,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  formatTd1Cue,
  type NavigationCue,
  type NetworkFaultConfig,
  type TravelMode,
  type TurnLinkStats,
} from '../protocol/turnLink';
import { type SampleRoute } from '../protocol/routes';

interface VirtualPhonePanelProps {
  routes: SampleRoute[];
  selectedRouteId: string;
  onSelectRoute: (id: string) => void;
  stepIndex: number;
  isPlaying: boolean;
  playbackSpeed: number;
  onPlaybackStart: () => void;
  onPlaybackPause: () => void;
  onPlaybackNext: () => void;
  onPlaybackPrev: () => void;
  onPlaybackRestart: () => void;
  onSpeedChange: (speed: number) => void;
  onImportRoute: () => void;
  onSendManualCue: (cue: NavigationCue, demoFlag: boolean) => void;
  onSendControl: (control: 'TD1|REROUTE' | 'TD1|STOP' | 'TD1|LOST' | 'TD1|WAIT' | 'TD1|CHECK') => void;
  onSendMalformed: () => void;
  onSimulateAppTermination: () => void;
  onReconnectNow: () => void;
  faults: NetworkFaultConfig;
  onFaultsChange: (next: NetworkFaultConfig) => void;
  linkStats: TurnLinkStats;
  lastNotification: { title: string; subtext: string; mode: string; td1: string } | null;
  armStatus: string;
}

const ACTIONS = [
  'LEFT',
  'RIGHT',
  'STRAIGHT',
  'KEEP LEFT',
  'KEEP RIGHT',
  'SLIGHT LEFT',
  'SLIGHT RIGHT',
  'SHARP LEFT',
  'SHARP RIGHT',
  'U-TURN',
  'ROUNDABOUT',
  '1ST EXIT',
  '2ND EXIT',
  '3RD EXIT',
  'MERGE',
  'TAKE RAMP',
  'CONTINUE',
  'HEAD NORTH',
  'BOARD',
  'RIDE',
  'GET OFF AT',
  'ARRIVED',
];

const SPEEDS = [0.5, 1, 2, 5, 10];

export const VirtualPhonePanel: React.FC<VirtualPhonePanelProps> = ({
  routes,
  selectedRouteId,
  onSelectRoute,
  stepIndex,
  isPlaying,
  playbackSpeed,
  onPlaybackStart,
  onPlaybackPause,
  onPlaybackNext,
  onPlaybackPrev,
  onPlaybackRestart,
  onSpeedChange,
  onImportRoute,
  onSendManualCue,
  onSendControl,
  onSendMalformed,
  onSimulateAppTermination,
  onReconnectNow,
  faults,
  onFaultsChange,
  linkStats,
  lastNotification,
  armStatus,
}) => {
  const [cue, setCue] = useState<NavigationCue>({
    mode: 'DRIVE',
    action: 'LEFT',
    amount: '450',
    unit: 'm',
    eta: '19:05',
    road: 'Duplication Rd',
  });
  const [demoEnvelope, setDemoEnvelope] = useState(false);

  const activeRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];
  const td1Preview = formatTd1Cue(cue);

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      {/* Virtual Pixel Companion Header */}
      <div className="rounded-2xl border border-lab-border bg-[#121316] p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-lab-accent" />
            <div>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-text">
                Virtual Pixel Companion
              </div>
              <div className="font-mono text-[9px] uppercase tracking-wider text-lab-muted">
                Virtual Link Only · Local TD2/TA2 · No Physical BLE
              </div>
            </div>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${
              faults.disconnected
                ? 'bg-lab-danger/20 text-lab-danger'
                : linkStats.connected
                  ? 'bg-lab-success/20 text-lab-success'
                  : 'bg-lab-warning/20 text-lab-warning'
            }`}
          >
            {faults.disconnected ? <WifiOff className="h-3 w-3" /> : <Wifi className="h-3 w-3" />}
            {faults.disconnected ? 'Link Cut' : linkStats.connected ? 'TD2 Live' : 'Idle'}
          </span>
        </div>

        {/* Simulated Pixel Google Maps Notification Card */}
        <div className="rounded-xl border border-[#2a332e] bg-[#14201b] p-2.5">
          <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#88c9a1]">
            <span className="flex items-center gap-1">
              <Navigation className="h-3 w-3" />
              SYNTHETIC MAPS NOTIFICATION
            </span>
            <span>{lastNotification?.mode || cue.mode}</span>
          </div>
          <div className="text-sm font-semibold text-lab-text">
            {lastNotification?.title || `${cue.action} · ${cue.amount} ${cue.unit}`}
          </div>
          <div className="mt-0.5 text-[11px] text-[#b4c4bc]">
            {lastNotification?.subtext || `${cue.road} · ETA ${cue.eta}`}
          </div>
          <div className="mt-2 truncate rounded bg-black/40 px-2 py-1 font-mono text-[10px] text-lab-muted">
            {lastNotification?.td1 || td1Preview}
          </div>
        </div>

        {/* Session Telemetry Strip */}
        <div className="mt-2 grid grid-cols-4 gap-1 text-center font-mono text-[10px]">
          <div className="rounded-lg bg-lab-surface px-1.5 py-1">
            <div className="text-[9px] text-lab-muted">SESS</div>
            <div className="text-lab-text">{linkStats.session.toString()}</div>
          </div>
          <div className="rounded-lg bg-lab-surface px-1.5 py-1">
            <div className="text-[9px] text-lab-muted">SEQ</div>
            <div className="text-lab-text">#{linkStats.sequence}</div>
          </div>
          <div className="rounded-lg bg-lab-surface px-1.5 py-1">
            <div className="text-[9px] text-lab-muted">ACK</div>
            <div className="text-lab-success">{linkStats.accepted}</div>
          </div>
          <div className="rounded-lg bg-lab-surface px-1.5 py-1">
            <div className="text-[9px] text-lab-muted">MISS</div>
            <div className={linkStats.misses > 0 ? 'text-lab-warning' : 'text-lab-muted'}>{linkStats.misses}</div>
          </div>
        </div>
      </div>

      {/* Sample Journeys & Playback */}
      <div className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            Synthetic Routes & Playback
          </span>
          <button
            type="button"
            onClick={onImportRoute}
            className="flex items-center gap-1 rounded-full border border-lab-border bg-lab-raised px-2.5 py-0.5 font-mono text-[10px] text-lab-text hover:border-lab-accent"
          >
            <Upload className="h-3 w-3" /> JSON / GPX
          </button>
        </div>

        <select
          value={selectedRouteId}
          onChange={(e) => onSelectRoute(e.target.value)}
          className="w-full rounded-lg border border-lab-border bg-lab-bg px-2.5 py-1.5 text-xs text-lab-text focus:border-lab-accent focus:outline-none"
        >
          {routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({r.mode})
            </option>
          ))}
        </select>

        <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-lab-muted">
          <span>{activeRoute.subtitle}</span>
          <span>
            Step {Math.min(stepIndex + 1, activeRoute.steps.length)} / {activeRoute.steps.length}
          </span>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onPlaybackPrev}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-text hover:border-lab-muted"
            title="Previous instruction"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="route-play-toggle"
            onClick={isPlaying ? onPlaybackPause : onPlaybackStart}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-lab-accent px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg hover:brightness-110"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause' : 'Start Route'}
          </button>
          <button
            type="button"
            data-testid="route-next-btn"
            onClick={onPlaybackNext}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-text hover:border-lab-muted"
            title="Next instruction"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onPlaybackRestart}
            className="rounded-full border border-lab-border bg-lab-raised p-1.5 text-lab-text hover:border-lab-muted"
            title="Restart route"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Speed Selector */}
        <div className="mt-2 flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 font-mono text-[10px] text-lab-muted">
            <FastForward className="h-3 w-3" /> Speed
          </span>
          <div className="flex gap-1">
            {SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => onSpeedChange(sp)}
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                  playbackSpeed === sp
                    ? 'bg-lab-text font-semibold text-lab-bg'
                    : 'bg-lab-raised text-lab-muted hover:text-lab-text'
                }`}
              >
                {sp}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Custom Navigation Event Builder */}
      <div className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            Compose Navigation Cue
          </span>
          <label className="flex cursor-pointer items-center gap-1 font-mono text-[10px] text-lab-muted">
            <input
              type="checkbox"
              checked={demoEnvelope}
              onChange={(e) => setDemoEnvelope(e.target.checked)}
              className="accent-lab-accent"
            />
            TD2D Demo
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-0.5 block font-mono text-[10px] text-lab-muted">Mode</label>
            <select
              value={cue.mode}
              onChange={(e) => setCue({ ...cue, mode: e.target.value as TravelMode })}
              className="w-full rounded-lg border border-lab-border bg-lab-bg px-2 py-1 text-xs text-lab-text"
            >
              <option value="DRIVE">Driving (DRIVE)</option>
              <option value="WALK">Walking (WALK)</option>
              <option value="TRANSIT">Transit (TRANSIT)</option>
              <option value="MAPS">Maps (MAPS)</option>
            </select>
          </div>
          <div>
            <label className="mb-0.5 block font-mono text-[10px] text-lab-muted">Maneuver</label>
            <select
              value={cue.action}
              onChange={(e) => setCue({ ...cue, action: e.target.value })}
              className="w-full rounded-lg border border-lab-border bg-lab-bg px-2 py-1 text-xs text-lab-text"
            >
              {ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-0.5 block font-mono text-[10px] text-lab-muted">Distance / Stops</label>
            <div className="flex gap-1">
              <input
                type="text"
                value={cue.amount}
                onChange={(e) => setCue({ ...cue, amount: e.target.value })}
                placeholder="450"
                className="w-1/2 rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-xs text-lab-text"
              />
              <select
                value={cue.unit}
                onChange={(e) => setCue({ ...cue, unit: e.target.value as NavigationCue['unit'] })}
                className="w-1/2 rounded-lg border border-lab-border bg-lab-bg px-1.5 py-1 font-mono text-xs text-lab-text"
              >
                <option value="m">m</option>
                <option value="km">km</option>
                <option value="ft">ft</option>
                <option value="mi">mi</option>
                <option value="stop">stop</option>
                <option value="stops">stops</option>
                <option value="">none</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-0.5 block font-mono text-[10px] text-lab-muted">ETA (24h)</label>
            <input
              type="text"
              value={cue.eta}
              maxLength={5}
              onChange={(e) => setCue({ ...cue, eta: e.target.value })}
              placeholder="19:05"
              className="w-full rounded-lg border border-lab-border bg-lab-bg px-2 py-1 font-mono text-xs text-lab-text"
            />
          </div>
        </div>

        <div className="mt-2">
          <label className="mb-0.5 flex justify-between font-mono text-[10px] text-lab-muted">
            <span>Street / Stop (max 19 ASCII)</span>
            <span>{cue.road.length}/19</span>
          </label>
          <input
            type="text"
            maxLength={19}
            value={cue.road}
            onChange={(e) => setCue({ ...cue, road: e.target.value })}
            className="w-full rounded-lg border border-lab-border bg-lab-bg px-2.5 py-1 text-xs text-lab-text"
          />
        </div>

        <button
          type="button"
          data-testid="sim-send-cue"
          onClick={() => onSendManualCue(cue, demoEnvelope)}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-full bg-lab-text px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-lab-bg hover:bg-white"
        >
          <Send className="h-3.5 w-3.5" /> Send {demoEnvelope ? 'TD2D' : 'TD2N'} to TurnDot
        </button>

        {/* Quick Navigation Control States */}
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onSendControl('TD1|REROUTE')}
            className="rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[10px] text-lab-warning hover:border-lab-warning"
          >
            Reroute
          </button>
          <button
            type="button"
            onClick={() => onSendControl('TD1|STOP')}
            className="rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[10px] text-lab-text hover:border-lab-muted"
          >
            Cancel Trip
          </button>
          <button
            type="button"
            onClick={() => onSendControl('TD1|LOST')}
            className="rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[10px] text-lab-danger hover:border-lab-danger"
          >
            Lost Signal
          </button>
          <button
            type="button"
            onClick={() => onSendControl('TD1|WAIT')}
            className="rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[10px] text-lab-muted hover:text-lab-text"
          >
            Waiting
          </button>
          <button
            type="button"
            onClick={onSendMalformed}
            className="rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[10px] text-lab-muted hover:text-lab-warning"
          >
            Malformed
          </button>
          <button
            type="button"
            onClick={onSimulateAppTermination}
            disabled={armStatus !== 'running'}
            className="rounded-full border border-lab-border bg-lab-raised px-2 py-1 font-mono text-[10px] text-lab-danger disabled:opacity-40"
          >
            Force Exit
          </button>
        </div>
      </div>

      {/* Network Condition & Fault Injection */}
      <div className="rounded-xl border border-lab-border bg-lab-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-lab-muted">
            <Radio className="h-3.5 w-3.5 text-lab-accent" />
            Network Fault Simulation
          </span>
          <button
            type="button"
            onClick={onReconnectNow}
            className="rounded-full border border-lab-success/50 bg-lab-success/15 px-2 py-0.5 font-mono text-[10px] text-lab-success hover:bg-lab-success/25"
          >
            Reconnect Now
          </button>
        </div>

        <div className="space-y-2">
          <div>
            <div className="mb-0.5 flex justify-between font-mono text-[10px]">
              <span className="text-lab-muted">Simulated Latency</span>
              <span className="text-lab-text">{faults.latencyMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={2500}
              step={50}
              value={faults.latencyMs}
              onChange={(e) => onFaultsChange({ ...faults, enabled: true, latencyMs: Number(e.target.value) })}
              className="lab-slider"
            />
          </div>

          <div>
            <div className="mb-0.5 flex justify-between font-mono text-[10px]">
              <span className="text-lab-muted">Reconnect Delay</span>
              <span className="text-lab-text">{faults.reconnectDelayMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={6000}
              step={250}
              value={faults.reconnectDelayMs}
              onChange={(e) => onFaultsChange({ ...faults, enabled: true, reconnectDelayMs: Number(e.target.value) })}
              className="lab-slider"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            {(
              [
                ['disconnected', 'Disconnect Link'],
                ['dropNextPacket', 'Drop Next Packet'],
                ['duplicatePacket', 'Duplicate Packet'],
                ['outOfOrderNext', 'Out-of-Order Replay'],
                ['dropAck', 'Drop TA2 Receipt'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10px] ${
                  faults[key]
                    ? 'border-lab-warning/60 bg-lab-warning/15 text-lab-warning'
                    : 'border-lab-border bg-lab-bg text-lab-muted'
                }`}
              >
                <input
                  type="checkbox"
                  checked={faults[key]}
                  onChange={(e) => onFaultsChange({ ...faults, enabled: true, [key]: e.target.checked })}
                  className="accent-lab-accent"
                />
                {label}
              </label>
            ))}
          </div>

          {faults.latencyMs > 2000 && (
            <div className="flex items-center gap-1.5 rounded-lg border border-lab-warning/40 bg-lab-warning/10 p-1.5 font-mono text-[10px] text-lab-warning">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              &gt;2000 ms delay triggers TurnDot LATE rejection (TA2=4).
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
