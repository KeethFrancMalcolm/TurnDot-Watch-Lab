/**
 * Synthetic Colombo / Sri Lanka sample journeys and JSON / GPX route importers.
 * Strictly synthetic data — never accesses real GPS history or personal location.
 */

import { formatTd1Cue, type NavigationCue, type TravelMode } from './turnLink';

export interface RouteStep {
  id: string;
  cue?: NavigationCue;
  control?: 'TD1|REROUTE' | 'TD1|WAIT' | 'TD1|LOST' | 'TD1|STOP' | 'TD1|CHECK';
  durationMs: number;
  lat: number;
  lon: number;
  speedKmh: number;
  headingDeg: number;
  notificationTitle: string;
  notificationSubtext: string;
}

export interface SampleRoute {
  id: string;
  name: string;
  subtitle: string;
  mode: TravelMode;
  steps: RouteStep[];
}

function makeStep(
  id: string,
  cue: NavigationCue,
  durationMs: number,
  lat: number,
  lon: number,
  speedKmh: number,
  headingDeg: number
): RouteStep {
  const dist = cue.amount ? `${cue.amount} ${cue.unit}` : cue.action;
  return {
    id,
    cue,
    durationMs,
    lat,
    lon,
    speedKmh,
    headingDeg,
    notificationTitle: `${cue.action} · ${dist}`,
    notificationSubtext: `${cue.road || 'Continue'} · ETA ${cue.eta}`,
  };
}

export const SAMPLE_ROUTES: SampleRoute[] = [
  {
    id: 'colombo-drive-duplication',
    name: 'Duplication Rd → Marine Drive',
    subtitle: 'Driving · Colombo 03–04 (Synthetic)',
    mode: 'DRIVE',
    steps: [
      makeStep('d1', { mode: 'DRIVE', action: 'LEFT', amount: '450', unit: 'm', eta: '19:05', road: 'Duplication Rd' }, 2600, 6.8935, 79.8558, 36, 348),
      makeStep('d2', { mode: 'DRIVE', action: 'LEFT', amount: '225', unit: 'm', eta: '19:05', road: 'Duplication Rd' }, 2400, 6.8955, 79.8554, 34, 348),
      makeStep('d3', { mode: 'DRIVE', action: 'LEFT', amount: '30', unit: 'm', eta: '19:06', road: 'Duplication Rd' }, 2200, 6.8974, 79.855, 18, 340),
      makeStep('d4', { mode: 'DRIVE', action: 'KEEP RIGHT', amount: '300', unit: 'm', eta: '19:06', road: 'Kollupitiya' }, 2600, 6.9061, 79.8524, 42, 355),
      makeStep('d5', { mode: 'DRIVE', action: 'RIGHT', amount: '160', unit: 'm', eta: '19:07', road: 'Marine Drive' }, 2400, 6.9088, 79.8498, 46, 172),
      makeStep('d6', { mode: 'DRIVE', action: 'STRAIGHT', amount: '400', unit: 'm', eta: '19:08', road: 'Bambalapitiya' }, 2600, 6.8962, 79.8526, 48, 175),
      makeStep('d7', { mode: 'DRIVE', action: 'ARRIVED', amount: '', unit: '', eta: '19:09', road: 'Marine Drive' }, 3000, 6.8891, 79.854, 0, 175),
    ],
  },
  {
    id: 'colombo-walk-galle-flower',
    name: 'Galle Road → Flower Road',
    subtitle: 'Walking · Cinnamon Gardens (Synthetic)',
    mode: 'WALK',
    steps: [
      makeStep('w1', { mode: 'WALK', action: 'RIGHT', amount: '120', unit: 'm', eta: '18:42', road: 'Galle Road' }, 2400, 6.9112, 79.8499, 4.8, 12),
      makeStep('w2', { mode: 'WALK', action: 'RIGHT', amount: '60', unit: 'm', eta: '18:42', road: 'Galle Road' }, 2200, 6.9118, 79.8501, 4.8, 12),
      makeStep('w3', { mode: 'WALK', action: 'RIGHT', amount: '20', unit: 'm', eta: '18:42', road: 'Galle Road' }, 2000, 6.9122, 79.8502, 4.5, 45),
      makeStep('w4', { mode: 'WALK', action: 'STRAIGHT', amount: '85', unit: 'm', eta: '18:43', road: 'Continue ahead' }, 2400, 6.9124, 79.8511, 5.0, 92),
      makeStep('w5', { mode: 'WALK', action: 'LEFT', amount: '40', unit: 'm', eta: '18:43', road: 'Flower Road' }, 2200, 6.9123, 79.8522, 4.6, 85),
      makeStep('w6', { mode: 'WALK', action: 'LEFT', amount: '15', unit: 'm', eta: '18:43', road: 'Flower Road' }, 2000, 6.9126, 79.8526, 4.2, 20),
      makeStep('w7', { mode: 'WALK', action: 'ARRIVED', amount: '', unit: '', eta: '18:44', road: 'Flower Road' }, 3000, 6.9134, 79.8529, 0, 20),
    ],
  },
  {
    id: 'colombo-transit-fort',
    name: 'Bus to Colombo Fort Station',
    subtitle: 'Public Transport · Stop Countdown (Synthetic)',
    mode: 'TRANSIT',
    steps: [
      makeStep('t1', { mode: 'TRANSIT', action: 'BOARD', amount: '', unit: '', eta: '18:56', road: 'Bus to Fort' }, 2600, 6.8919, 79.8551, 0, 355),
      makeStep('t2', { mode: 'TRANSIT', action: 'RIDE', amount: '3', unit: 'stops', eta: '18:56', road: 'Colombo Fort' }, 2600, 6.9012, 79.8529, 28, 352),
      makeStep('t3', { mode: 'TRANSIT', action: 'RIDE', amount: '2', unit: 'stops', eta: '18:57', road: 'Kollupitiya' }, 2600, 6.9125, 79.8495, 30, 350),
      makeStep('t4', { mode: 'TRANSIT', action: 'GET OFF AT', amount: '1', unit: 'stop', eta: '18:58', road: 'Fort Station' }, 2800, 6.9278, 79.8482, 18, 12),
      makeStep('t5', { mode: 'TRANSIT', action: 'ARRIVED', amount: '', unit: '', eta: '18:58', road: 'Fort Station' }, 3000, 6.9337, 79.8501, 0, 12),
    ],
  },
  {
    id: 'colombo-reroute-demo',
    name: 'Bambalapitiya Reroute Scenario',
    subtitle: 'Driving · Mid-Route Recalculation (Synthetic)',
    mode: 'DRIVE',
    steps: [
      makeStep('r1', { mode: 'DRIVE', action: 'STRAIGHT', amount: '350', unit: 'm', eta: '19:12', road: 'Galle Road' }, 2200, 6.8902, 79.8556, 38, 350),
      {
        id: 'r2',
        control: 'TD1|REROUTE',
        durationMs: 2200,
        lat: 6.8931,
        lon: 79.8551,
        speedKmh: 24,
        headingDeg: 15,
        notificationTitle: 'Rerouting…',
        notificationSubtext: 'Finding a faster route around Kollupitiya',
      },
      makeStep('r3', { mode: 'DRIVE', action: 'RIGHT', amount: '200', unit: 'm', eta: '19:15', road: 'Duplication Rd' }, 2500, 6.8958, 79.8562, 34, 80),
      makeStep('r4', { mode: 'DRIVE', action: '2ND EXIT', amount: '150', unit: 'm', eta: '19:16', road: 'Flower Road' }, 2500, 6.9092, 79.8569, 28, 358),
      makeStep('r5', { mode: 'DRIVE', action: 'ARRIVED', amount: '', unit: '', eta: '19:18', road: 'Colombo Fort' }, 3000, 6.9337, 79.8501, 0, 0),
    ],
  },
];

export function stepToTd1(step: RouteStep): string {
  if (step.control) return step.control;
  if (step.cue) return formatTd1Cue(step.cue);
  return 'TD1|WAIT';
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function importJsonRoute(text: string, fallbackName = 'Imported JSON Route'): SampleRoute {
  const parsed = JSON.parse(text) as Partial<SampleRoute> & { steps?: Array<Record<string, unknown>> };
  if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('JSON route must contain a non-empty "steps" array.');
  }
  const mode: TravelMode =
    parsed.mode === 'WALK' || parsed.mode === 'DRIVE' || parsed.mode === 'TRANSIT' || parsed.mode === 'MAPS'
      ? parsed.mode
      : 'DRIVE';
  const steps: RouteStep[] = parsed.steps.map((raw, idx) => {
    if (typeof raw.control === 'string') {
      return {
        id: String(raw.id || `imp-${idx}`),
        control: raw.control as RouteStep['control'],
        durationMs: Number(raw.durationMs) || 2200,
        lat: Number(raw.lat) || 6.9061,
        lon: Number(raw.lon) || 79.8524,
        speedKmh: Number(raw.speedKmh) || 0,
        headingDeg: Number(raw.headingDeg) || 0,
        notificationTitle: String(raw.notificationTitle || raw.control),
        notificationSubtext: String(raw.notificationSubtext || 'Imported control event'),
      };
    }
    const cueObj = (raw.cue as Partial<NavigationCue>) || (raw as Partial<NavigationCue>);
    const cue: NavigationCue = {
      mode: (cueObj.mode as TravelMode) || mode,
      action: String(cueObj.action || 'STRAIGHT').toUpperCase(),
      amount: cueObj.amount !== undefined ? String(cueObj.amount) : '150',
      unit: (cueObj.unit as NavigationCue['unit']) ?? 'm',
      eta: String(cueObj.eta || '19:10'),
      road: String(cueObj.road || `Waypoint ${idx + 1}`),
    };
    return makeStep(
      String(raw.id || `imp-${idx}`),
      cue,
      Number(raw.durationMs) || 2400,
      Number(raw.lat) || 6.9061,
      Number(raw.lon) || 79.8524,
      Number(raw.speedKmh) || (mode === 'WALK' ? 5 : 35),
      Number(raw.headingDeg) || 0
    );
  });
  return {
    id: `json-${Date.now()}`,
    name: parsed.name || fallbackName,
    subtitle: parsed.subtitle || `Imported JSON · ${steps.length} steps`,
    mode,
    steps,
  };
}

export function importGpxRoute(xmlText: string, fallbackName = 'Imported GPX Route'): SampleRoute {
  const ptRegex = /<(?:trkpt|rtept|wpt)\s+[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:trkpt|rtept|wpt)>/gi;
  const selfCloseRegex = /<(?:trkpt|rtept|wpt)\s+[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*\/>/gi;
  const pts: Array<{ lat: number; lon: number; name?: string }> = [];

  let m: RegExpExecArray | null;
  while ((m = ptRegex.exec(xmlText)) !== null) {
    const nameMatch = m[3].match(/<name>([^<]+)<\/name>/i);
    pts.push({ lat: parseFloat(m[1]), lon: parseFloat(m[2]), name: nameMatch?.[1]?.trim() });
  }
  if (pts.length === 0) {
    while ((m = selfCloseRegex.exec(xmlText)) !== null) {
      pts.push({ lat: parseFloat(m[1]), lon: parseFloat(m[2]) });
    }
  }
  if (pts.length < 2) {
    throw new Error('GPX file must contain at least 2 <trkpt>, <rtept>, or <wpt> coordinates.');
  }

  const routeNameMatch = xmlText.match(/<name>([^<]+)<\/name>/i);
  const steps: RouteStep[] = [];
  let prevBearing: number | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const distM = Math.max(10, Math.round(haversineMeters(a.lat, a.lon, b.lat, b.lon)));
    const brg = Math.round(bearingDeg(a.lat, a.lon, b.lat, b.lon));
    let action = 'STRAIGHT';
    if (prevBearing !== null) {
      let delta = ((brg - prevBearing + 540) % 360) - 180;
      if (delta <= -135 || delta >= 135) action = 'U-TURN';
      else if (delta < -45) action = 'LEFT';
      else if (delta < -18) action = 'SLIGHT LEFT';
      else if (delta > 45) action = 'RIGHT';
      else if (delta > 18) action = 'SLIGHT RIGHT';
    }
    prevBearing = brg;
    const isKm = distM >= 1000;
    const amount = isKm ? (distM / 1000).toFixed(1) : String(distM);
    const unit: NavigationCue['unit'] = isKm ? 'km' : 'm';
    steps.push(
      makeStep(
        `gpx-${i}`,
        {
          mode: 'DRIVE',
          action,
          amount,
          unit,
          eta: '19:15',
          road: b.name || `GPX Leg ${i + 1}`,
        },
        2400,
        a.lat,
        a.lon,
        36,
        brg
      )
    );
  }
  const last = pts[pts.length - 1];
  steps.push(
    makeStep(
      'gpx-arrived',
      { mode: 'DRIVE', action: 'ARRIVED', amount: '', unit: '', eta: '19:20', road: last.name || 'Destination' },
      3000,
      last.lat,
      last.lon,
      0,
      prevBearing ?? 0
    )
  );

  return {
    id: `gpx-${Date.now()}`,
    name: routeNameMatch?.[1]?.trim() || fallbackName,
    subtitle: `Imported GPX · ${steps.length} synthesized steps`,
    mode: 'DRIVE',
    steps,
  };
}
