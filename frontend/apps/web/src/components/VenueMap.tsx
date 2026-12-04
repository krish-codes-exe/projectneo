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
  CALM: { fill: '#FFFDF8', stroke: '#25282C', text: '#25282C' },
  BUSY: { fill: '#DBEAFE', stroke: '#2F70D8', text: '#1E3A8A' },
  ALERT: { fill: '#F6D96F', stroke: '#25282C', text: '#25282C' },
  CRITICAL: { fill: '#FDE4DF', stroke: '#F06E57', text: '#991B1B' },
};

const CROWD_DOT: Record<string, string> = {
  GREEN: '#368564',
  AMBER: '#F6D96F',
  RED: '#F06E57',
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

    // Draw adjacency graph edges with dashed ink lines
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
          color: '#565B63',
          weight: 2,
          dashArray: '5 5',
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
        color: isSelected ? '#4667E8' : style.stroke,
        weight: isSelected ? 3.5 : 2,
        fillColor: style.fill,
        fillOpacity: 0.96,
      });

      rect.on('click', () => {
        onSelectZone(isSelected ? null : z.id);
      });

      rect.bindTooltip(
        `<div style="font-family: Manrope, system-ui, sans-serif; min-width: 140px; color:#25282C;">
          <div style="font-weight: 800;">${z.name}</div>
          <div style="font-family: 'DM Mono', monospace; font-size: 11px; color: #565B63;">ID: ${z.id} • Crowd: ${z.crowd_level}</div>
          <div style="font-size: 11px; color: ${style.text}; font-weight: 700;">
            Pulse: ${level} (${activeCount} active)
          </div>
        </div>`,
        { direction: 'top', sticky: true }
      );

      const center: L.LatLngExpression = [yTop + 41, xLeft + 41];
      const dotColor = CROWD_DOT[z.crowd_level] ?? '#368564';
      const shortLabel = z.id.replace('_', ' ');
      const marker = L.marker(center, {
        interactive: false,
        icon: L.divIcon({
          className: 'eventshield-zone-label',
          html: `<div style="text-align:center; pointer-events:none; transform:translate(-50%,-50%); width:78px;">
            <div style="font-weight:800; font-size:10px; line-height:1.15; color:#25282C;">${shortLabel}</div>
            <div style="margin-top:2px; display:inline-flex; align-items:center; gap:3px; font-family:'DM Mono',monospace; font-size:9px; font-weight:600; color:${style.text};">
              <span style="display:inline-block; width:7px; height:7px; border-radius:9999px; border:1px solid #25282C; background:${dotColor};"></span>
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
    <div className="ink-card relative z-0 isolate overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#25282C] bg-[#FAF5EA] px-4 py-2.5">
        <h2 className="text-sm font-extrabold text-[#25282C]">
          Venue Zone Graph ({zones.length} Zones)
        </h2>
        <div className="font-mono-dm flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
          <span className="rounded border border-[#25282C] bg-[#FFFDF8] px-1.5 py-0.5 text-[#25282C]">
            CALM
          </span>
          <span className="rounded border border-[#25282C] bg-[#DBEAFE] px-1.5 py-0.5 text-[#1E3A8A]">
            BUSY
          </span>
          <span className="rounded border border-[#25282C] bg-[#F6D96F] px-1.5 py-0.5 text-[#25282C]">
            ALERT
          </span>
          <span className="rounded border border-[#25282C] bg-[#FDE4DF] px-1.5 py-0.5 text-[#991B1B]">
            CRITICAL
          </span>
        </div>
      </div>
      <div ref={containerRef} className="relative z-0 h-[340px] w-full bg-[#EDE7D8] sm:h-[390px]" />
    </div>
  );
}
