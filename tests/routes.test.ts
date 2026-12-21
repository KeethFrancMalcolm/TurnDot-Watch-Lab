import { describe, expect, it } from 'vitest';
import { importGpxRoute, importJsonRoute, SAMPLE_ROUTES, stepToTd1 } from '../src/protocol/routes';

describe('Synthetic Routes & JSON/GPX Importers', () => {
  it('provides Colombo synthetic journeys covering Driving, Walking, Transit, and Reroute', () => {
    expect(SAMPLE_ROUTES.length).toBeGreaterThanOrEqual(4);
    const allTd1 = SAMPLE_ROUTES.flatMap((r) => r.steps.map(stepToTd1));
    expect(allTd1.some((s) => s.includes('Duplication Rd') && s.includes('450|m|19:05'))).toBe(true);
    expect(allTd1.some((s) => s.includes('Galle Road'))).toBe(true);
    expect(allTd1.some((s) => s.includes('Flower Road'))).toBe(true);
    expect(allTd1.some((s) => s.includes('Fort Station') && s.includes('stop'))).toBe(true);
    expect(allTd1.some((s) => s.includes('Marine Drive'))).toBe(true);
    expect(allTd1.some((s) => s.includes('Bambalapitiya'))).toBe(true);
    expect(allTd1.some((s) => s.includes('Kollupitiya'))).toBe(true);
    expect(allTd1.includes('TD1|REROUTE')).toBe(true);
  });

  it('imports custom JSON routes cleanly', () => {
    const route = importJsonRoute(
      JSON.stringify({
        name: 'Custom Colombo Test',
        mode: 'WALK',
        steps: [
          { action: 'LEFT', amount: '120', unit: 'm', eta: '18:30', road: 'Marine Drive' },
          { control: 'TD1|REROUTE' },
          { action: 'ARRIVED', amount: '', unit: '', eta: '18:35', road: 'Bambalapitiya' },
        ],
      })
    );
    expect(route.steps.length).toBe(3);
    expect(stepToTd1(route.steps[0])).toBe('TD1|WALK|LEFT|120|m|18:30|Marine Drive');
    expect(stepToTd1(route.steps[1])).toBe('TD1|REROUTE');
    expect(stepToTd1(route.steps[2])).toBe('TD1|WALK|ARRIVED|||18:35|Bambalapitiya');
  });

  it('imports GPX tracks and computes turn maneuvers and arrival', () => {
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
    <gpx version="1.1">
      <trk><name>Colombo GPX Track</name><trkseg>
        <trkpt lat="6.8935" lon="79.8558"><name>Duplication Rd</name></trkpt>
        <trkpt lat="6.8980" lon="79.8558"><name>Kollupitiya</name></trkpt>
        <trkpt lat="6.8980" lon="79.8510"><name>Marine Drive</name></trkpt>
      </trkseg></trk>
    </gpx>`;
    const route = importGpxRoute(gpx);
    expect(route.name).toBe('Colombo GPX Track');
    expect(route.steps.length).toBe(3);
    expect(route.steps[0].cue?.action).toBe('STRAIGHT');
    expect(route.steps[1].cue?.action).toBe('LEFT');
    expect(route.steps[2].cue?.action).toBe('ARRIVED');
  });
});
