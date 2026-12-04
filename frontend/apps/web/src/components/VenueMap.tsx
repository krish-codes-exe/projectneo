import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { ZonePulse, ZonePulseLevel } from '@eventshield/core';
import type { ZoneRecord } from '../lib/backend';

interface VenueMapProps {
  zones: ZoneRecord[];
  pulses: ZonePulse[];
  selectedZone: string | null;
  onSelectZone: (zoneId: string | null) => void;
}

const PULSE_COLORS: Record<ZonePulseLevel, { fill: string; stroke: string; text: string }> = {
  CALM: { fill: '#EFF6FF', stroke: '#93C5FD', text: '#1E3A8A' },
  BUSY: { fill: '#DBEAFE', stroke: '#2563EB', text: '#1E40AF' },
  ALERT: { fill: '#FEF3C7', stroke: '#D97706', text: '#92400E' },
  CRITICAL: { fill: '#FEE2E2', stroke: '#DC2626', text: '#991B1B' },
};

const CROWD_DOT: Record<string, string> = {
  GREEN: '#10B981',
  AMBER: '#F59E0B',
  RED: '#EF4444',
};

export function VenueMap({
  zones,
  pulses,
  selectedZone,
  onSelectZone,
}: VenueMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      crs: L.CRS.Simple,
      minZoom: -1,
      maxZoom: 2,
      zoomControl: true,
      attributionControl: false,
    });

    const bounds: L.LatLngBoundsExpression = [
      [0, 0],
      [400, 320],
    ];
    map.fitBounds(bounds);
    const layer = L.layerGroup().addTo(map);

    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const zoneCenters = new Map<string, [number, number]>();
    for (const z of zones) {
      const yTop = (3 - z.grid_y) * 95 + 15;
      const xLeft = z.grid_x * 95 + 15;
      zoneCenters.set(z.id, [yTop + 41, xLeft + 41]);
    }

    // Draw adjacency graph edges first
    const drawnEdges = new Set<string>();
    for (const z of zones) {
      const c1 = zoneCenters.get(z.id);
      if (!c1) continue;
      for (const adj of z.adjacent_zones) {
        const edgeKey = [z.id, adj].sort().join('--');
        if (drawnEdges.has(edgeKey)) continue;
        const c2 = zoneCenters.get(adj);
        if (!c2) continue;
        drawnEdges.add(edgeKey);
        L.polyline([c1, c2], {
          color: '#CBD5E1',
          weight: 2,
          dashArray: '4 4',
        }).addTo(layer);
      }
    }

    for (const z of zones) {
      const pulse = pulses.find((p) => p.zone === z.id);
      const level: ZonePulseLevel = pulse?.level ?? 'CALM';
      const activeCount = pulse?.activeCount ?? 0;
      const style = PULSE_COLORS[level];

      const yTop = (3 - z.grid_y) * 95 + 15;
      const xLeft = z.grid_x * 95 + 15;
      const rectBounds: L.LatLngBoundsExpression = [
        [yTop, xLeft],
        [yTop + 82, xLeft + 82],
      ];

      const isSelected = selectedZone === z.id;

      const rect = L.rectangle(rectBounds, {
        color: isSelected ? '#0F172A' : style.stroke,
        weight: isSelected ? 3 : 2,
        fillColor: style.fill,
        fillOpacity: 0.94,
      });

      rect.on('click', () => {
        onSelectZone(isSelected ? null : z.id);
      });

      rect.bindTooltip(
        `<div style="font-family: system-ui, sans-serif; min-width: 130px;">
          <div style="font-weight: 700; color: #0F172A;">${z.name}</div>
          <div style="font-size: 11px; color: #475569;">ID: ${z.id} • Crowd: ${z.crowd_level}</div>
          <div style="font-size: 11px; color: ${style.text}; font-weight: 600;">
            Pulse: ${level} (${activeCount} active)
          </div>
        </div>`,
        { direction: 'top', sticky: true }
      );

      const center: L.LatLngExpression = [yTop + 41, xLeft + 41];
      const dotColor = CROWD_DOT[z.crowd_level] ?? '#10B981';
      const shortLabel = z.id.replace('_', ' ');
      const marker = L.marker(center, {
        interactive: false,
        icon: L.divIcon({
          className: 'eventshield-zone-label',
          html: `<div style="text-align:center; pointer-events:none; transform:translate(-50%,-50%); width:78px;">
            <div style="font-weight:700; font-size:10px; line-height:1.15; color:#0F172A;">${shortLabel}</div>
            <div style="margin-top:2px; display:inline-flex; align-items:center; gap:3px; font-size:9px; font-weight:700; color:${style.text};">
              <span style="display:inline-block; width:6px; height:6px; border-radius:9999px; background:${dotColor};"></span>
              ${level}${activeCount > 0 ? ` (${activeCount})` : ''}
            </div>
          </div>`,
          iconSize: [0, 0],
        }),
      });

      rect.addTo(layer);
      marker.addTo(layer);
    }
  }, [zones, pulses, selectedZone, onSelectZone]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <h2 className="text-sm font-semibold text-slate-900">
          Venue Zone Graph ({zones.length} Zones)
        </h2>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span className="rounded bg-blue-50 px-2 py-0.5 text-blue-900">CALM</span>
          <span className="rounded bg-blue-100 px-2 py-0.5 text-blue-800">BUSY</span>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">ALERT</span>
          <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">CRITICAL</span>
        </div>
      </div>
      <div ref={containerRef} className="h-[340px] w-full bg-slate-50 sm:h-[390px]" />
    </div>
  );
}
