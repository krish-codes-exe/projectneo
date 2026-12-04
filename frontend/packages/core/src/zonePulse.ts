import type { MergedIncident, Packet, ZonePulse, ZonePulseLevel } from './types.js';

export function computeZonePulse(
  zoneIds: string[],
  incidents: MergedIncident[],
  checkins: Packet[] = []
): ZonePulse[] {
  return zoneIds.map((zone) => {
    const active = incidents.filter(
      (i) => i.zone === zone && i.status !== 'RESOLVED'
    );
    const p1Count = active.filter((i) => i.prio === 'P1').length;
    const p2Count = active.filter((i) => i.prio === 'P2').length;
    const p3Count = active.filter((i) => i.prio === 'P3').length;
    const checkinCount = checkins.filter((c) => c.zone === zone).length;

    const score = p1Count * 5 + p2Count * 3 + p3Count * 1;
    let level: ZonePulseLevel = 'CALM';
    if (p1Count >= 1 || score >= 8) {
      level = 'CRITICAL';
    } else if (score >= 4) {
      level = 'ALERT';
    } else if (active.length >= 1 || checkinCount >= 3) {
      level = 'BUSY';
    }

    return {
      zone,
      level,
      activeCount: active.length,
      p1Count,
      checkinCount,
      score,
    };
  });
}
