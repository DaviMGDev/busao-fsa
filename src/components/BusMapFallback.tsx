'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { FSA_CENTER, ROUTE_COLORS } from '@/lib/fsa-places';
import { formatTransitName } from '@/lib/format-transit';
import type { BusMapProps } from './BusMap';

const TILE_OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';

type SheetSnap = 'closed' | 'half' | 'full';

interface MapPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function computeMapPadding(
  containerEl: HTMLElement | null,
  sheetSnap: SheetSnap,
  bottomNavVisible: boolean,
  subViewActive: boolean,
  hasLivePill: boolean
): MapPadding {
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 768;
  const vw = containerEl?.clientWidth || winW;
  const vh = containerEl?.clientHeight || winH;

  let top: number;
  let bottom: number;
  let left: number;
  let right: number;

  if (winW >= 768) {
    left = winW >= 1024 ? 452 : 432;
    right = 72;
    top = 76;
    bottom = 56;
  } else {
    left = 28;
    right = 28;
    top = (subViewActive ? 28 : 132) + (hasLivePill ? 44 : 0);
    if (sheetSnap === 'closed') {
      bottom = (bottomNavVisible ? 64 : 0) + 72;
    } else if (sheetSnap === 'half') {
      bottom = Math.round(winH * 0.5) + (bottomNavVisible ? 64 : 0) + 16;
    } else {
      bottom = Math.min(Math.round(winH * 0.72), Math.max(120, winH - top - 80));
    }
  }

  const maxHoriz = Math.max(0, vw - 81);
  if (left + right > maxHoriz) {
    const scale = maxHoriz / (left + right);
    left = Math.floor(left * scale);
    right = Math.floor(right * scale);
  }
  const maxVert = Math.max(0, vh - 81);
  if (top + bottom > maxVert) {
    const scale = maxVert / (top + bottom);
    top = Math.floor(top * scale);
    bottom = Math.floor(bottom * scale);
  }

  return { top, bottom, left, right };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createBusIcon(labelText: string, rotation: number, color: string): L.DivIcon {
  const label = escapeHtml(labelText.slice(0, 5));
  return L.divIcon({
    className: '',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    popupAnchor: [0, -20],
    html: `
      <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
        <span class="bus-marker-pulse" style="position:absolute;inset:4px;border-radius:9999px;background:${color};opacity:0.4;"></span>
        <div style="position:absolute;inset:0;transform:rotate(${rotation}deg);display:flex;align-items:flex-start;justify-content:center;pointer-events:none;">
          <svg width="14" height="10" viewBox="0 0 14 10" style="margin-top:-1px;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.45));">
            <path d="M7 0L14 10H0L7 0Z" fill="${color}" stroke="#ffffff" stroke-width="1.2"/>
          </svg>
        </div>
        <div style="position:relative;min-width:30px;height:30px;padding:0 5px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:10px;line-height:1;">
          ${label}
        </div>
      </div>
    `,
  });
}

function createPinIcon(text: string, bg: string, size = 30): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:3px solid #ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.32);display:flex;align-items:center;justify-content:center;color:#ffffff;font-size:${size <= 26 ? 11 : 12}px;font-weight:800;">${text}</div>`,
  });
}

function createStopIcon(selected: boolean, lineMode: boolean, isDark: boolean): L.DivIcon {
  const accent = isDark ? '#60a5fa' : '#1d4ed8';
  const size = selected ? 16 : lineMode ? 10 : 12;
  const bg = selected ? accent : lineMode ? (isDark ? '#1c1e20' : '#ffffff') : accent;
  const border = selected ? '#ffffff' : lineMode ? accent : '#ffffff';
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid ${border};box-shadow:0 2px 6px rgba(0,0,0,0.28);"></div>`,
  });
}

export default function BusMapFallback({
  theme,
  stops,
  selectedStopCod,
  searchCenter,
  userLocation,
  itineraries,
  vehicles,
  activeLineSigla,
  plannedRoute,
  routeOrigin,
  routeDestination,
  selectedLandmark,
  pickMode,
  sheetSnap = 'closed',
  bottomNavVisible = true,
  subViewActive = false,
  hasLivePill = false,
  flyTarget,
  fitNonce,
  onStopClick,
  onMapClick,
  onMapReady,
}: BusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const radiusLayerRef = useRef<L.LayerGroup | null>(null);
  const routesLayerRef = useRef<L.LayerGroup | null>(null);
  const stopsLayerRef = useRef<L.LayerGroup | null>(null);
  const vehiclesLayerRef = useRef<L.LayerGroup | null>(null);
  const pinsLayerRef = useRef<L.LayerGroup | null>(null);

  const onStopClickRef = useRef(onStopClick);
  const onMapClickRef = useRef(onMapClick);
  onStopClickRef.current = onStopClick;
  onMapClickRef.current = onMapClick;

  const viewportRef = useRef({
    sheetSnap,
    bottomNavVisible,
    subViewActive,
    hasLivePill,
  });
  viewportRef.current = {
    sheetSnap,
    bottomNavVisible,
    subViewActive,
    hasLivePill,
  };

  // Initialize Leaflet 2D map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: FSA_CENTER,
      zoom: 13,
      zoomControl: false,
      preferCanvas: true,
    });

    L.tileLayer(TILE_OSM, {
      attribution: TILE_ATTR,
      maxZoom: 19,
    }).addTo(map);

    radiusLayerRef.current = L.layerGroup().addTo(map);
    routesLayerRef.current = L.layerGroup().addTo(map);
    stopsLayerRef.current = L.layerGroup().addTo(map);
    pinsLayerRef.current = L.layerGroup().addTo(map);
    vehiclesLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapClickRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    onMapReady?.({
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pick-mode cursor
  useEffect(() => {
    const el = containerRef.current;
    if (el) el.style.cursor = pickMode ? 'crosshair' : '';
  }, [pickMode]);

  // Search radius & user GPS
  useEffect(() => {
    const group = radiusLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (searchCenter && !activeLineSigla && !plannedRoute) {
      L.circle([searchCenter.lat, searchCenter.lon], {
        radius: 1000,
        color: theme === 'dark' ? '#60a5fa' : '#1d4ed8',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#1d4ed8',
        fillOpacity: 0.06,
        dashArray: '5 6',
        interactive: false,
      }).addTo(group);
    }

    if (userLocation) {
      const gpsIcon = L.divIcon({
        className: '',
        iconSize: [20, 20],
        iconAnchor: [10, 10],
        html: `
          <div style="position:relative;width:20px;height:20px;display:flex;align-items:center;justify-content:center;">
            <span class="bus-marker-pulse" style="position:absolute;inset:0;border-radius:9999px;background:#3b82f6;opacity:0.45;"></span>
            <span style="position:relative;width:12px;height:12px;border-radius:9999px;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
          </div>
        `,
      });
      L.marker([userLocation.lat, userLocation.lon], {
        icon: gpsIcon,
        zIndexOffset: 500,
      })
        .bindTooltip('Sua localização', { direction: 'top' })
        .addTo(group);
    }
  }, [searchCenter, userLocation, activeLineSigla, plannedRoute, theme]);

  // Bus route polylines & walking dashed legs
  useEffect(() => {
    const group = routesLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const isDark = theme === 'dark';
    const casingColor = isDark ? '#090e11' : '#ffffff';
    const walkColor = isDark ? '#94a3b8' : '#475569';

    if (plannedRoute) {
      let busIdx = 0;
      for (const leg of plannedRoute.legs) {
        if (leg.points.length < 2) continue;
        if (leg.type === 'walk') {
          L.polyline(leg.points, {
            color: walkColor,
            weight: 3.5,
            opacity: 0.9,
            dashArray: '6 7',
            lineCap: 'round',
          }).addTo(group);
        } else {
          const color = ROUTE_COLORS[busIdx++ % ROUTE_COLORS.length];
          L.polyline(leg.points, {
            color: casingColor,
            weight: 8,
            opacity: 0.78,
            lineJoin: 'round',
            lineCap: 'round',
          }).addTo(group);
          L.polyline(leg.points, {
            color,
            weight: 4.5,
            opacity: 0.94,
            lineJoin: 'round',
            lineCap: 'round',
          }).addTo(group);
        }
      }
    } else {
      itineraries.forEach((it, idx) => {
        if (it.points.length < 2) return;
        const color = ROUTE_COLORS[idx % ROUTE_COLORS.length];
        L.polyline(it.points, {
          color: casingColor,
          weight: 8,
          opacity: 0.78,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(group);
        L.polyline(it.points, {
          color,
          weight: 4.5,
          opacity: 0.94,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(group);
      });
    }
  }, [itineraries, plannedRoute, theme]);

  // Stops
  useEffect(() => {
    const group = stopsLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const isDark = theme === 'dark';
    const lineMode = Boolean(activeLineSigla);

    const stopList = plannedRoute
      ? plannedRoute.legs.flatMap((leg) =>
          leg.type === 'bus'
            ? [
                { cod: leg.boardStop.cod, siu: '', nome: leg.boardStop.nome, lat: leg.boardStop.lat, lon: leg.boardStop.lon },
                { cod: leg.alightStop.cod, siu: '', nome: leg.alightStop.nome, lat: leg.alightStop.lat, lon: leg.alightStop.lon },
              ]
            : []
        )
      : stops;

    const seen = new Set<number>();
    for (const stop of stopList) {
      if (seen.has(stop.cod)) continue;
      seen.add(stop.cod);
      const selected = Boolean(plannedRoute) || stop.cod === selectedStopCod;
      const marker = L.marker([stop.lat, stop.lon], {
        icon: createStopIcon(selected, lineMode && !plannedRoute, isDark),
        zIndexOffset: selected ? 600 : 100,
      });
      marker.bindTooltip(escapeHtml(formatTransitName(stop.nome)), {
        direction: 'top',
        offset: [0, -8],
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onStopClickRef.current(stop);
      });
      marker.addTo(group);
    }
  }, [stops, selectedStopCod, activeLineSigla, plannedRoute, theme]);

  // Live buses
  useEffect(() => {
    const group = vehiclesLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (plannedRoute) return;

    const itColorMap = new Map<number, string>();
    itineraries.forEach((it, idx) => {
      itColorMap.set(it.codItinerario, ROUTE_COLORS[idx % ROUTE_COLORS.length]);
    });

    for (const v of vehicles) {
      const color = itColorMap.get(v.codItinerario) ?? ROUTE_COLORS[0];
      const title = escapeHtml(activeLineSigla || v.descricao || 'Ônibus');
      const prefix = escapeHtml(v.numVeicGestor || '—');
      const acess = v.acessivel
        ? '<div style="margin-top:2px;color:var(--accent);font-weight:500;">Veículo acessível</div>'
        : '';

      L.marker([v.lat, v.lon], {
        icon: createBusIcon(activeLineSigla || v.descricao || 'BUS', v.direcao || 0, color),
        zIndexOffset: 900,
      })
        .bindPopup(
          `<div style="min-width:140px;font-size:12px;line-height:1.45;">
            <div style="font-weight:600;font-size:13px;">Linha ${title}</div>
            <div>Prefixo <strong>${prefix}</strong></div>
            ${acess}
          </div>`
        )
        .addTo(group);
    }
  }, [vehicles, itineraries, activeLineSigla, plannedRoute]);

  // Route Origin / Destination / Transfer pins
  useEffect(() => {
    const group = pinsLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (routeOrigin) {
      L.marker([routeOrigin.lat, routeOrigin.lon], {
        icon: createPinIcon('A', '#047857', 30),
        zIndexOffset: 800,
      })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Origem:</strong> ${escapeHtml(routeOrigin.label || 'Ponto A')}</div>`
        )
        .addTo(group);
    }

    if (routeDestination) {
      L.marker([routeDestination.lat, routeDestination.lon], {
        icon: createPinIcon('B', '#e11d48', 30),
        zIndexOffset: 800,
      })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Destino:</strong> ${escapeHtml(routeDestination.label || 'Ponto B')}</div>`
        )
        .addTo(group);
    }

    if (plannedRoute?.transferPoint) {
      const tp = plannedRoute.transferPoint;
      L.marker([tp.lat, tp.lon], {
        icon: createPinIcon('⇄', '#0284c7', 26),
        zIndexOffset: 820,
      })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Baldeação:</strong> ${escapeHtml(tp.nome)}</div>`
        )
        .addTo(group);
    }

    if (selectedLandmark && !plannedRoute && !activeLineSigla) {
      const lmIcon = L.divIcon({
        className: '',
        html: `<div style="display:inline-flex;align-items:center;padding:4px 9px;border-radius:9999px;background:#1d4ed8;color:#ffffff;border:2px solid #ffffff;box-shadow:0 4px 12px rgba(15,23,42,0.28);font-size:11px;font-weight:600;white-space:nowrap;">${escapeHtml(selectedLandmark.label)}</div>`,
        iconAnchor: [40, 26],
      });
      L.marker([selectedLandmark.lat, selectedLandmark.lon], {
        icon: lmIcon,
        zIndexOffset: 750,
        interactive: false,
      }).addTo(group);
    }
  }, [routeOrigin, routeDestination, plannedRoute, selectedLandmark, activeLineSigla]);

  // Fly to explicit target (offset camera center so target lands in center of visible gap)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTarget) return;
    const vp = viewportRef.current;
    const pad = computeMapPadding(
      containerRef.current,
      vp.sheetSnap,
      vp.bottomNavVisible,
      vp.subViewActive,
      vp.hasLivePill
    );
    const desiredZoom = flyTarget.zoom ?? 15.5;
    const maxZoom = map.getMaxZoom();
    const targetZoom = Number.isFinite(maxZoom) ? Math.min(desiredZoom, maxZoom) : desiredZoom;
    const pt = map.project([flyTarget.lat, flyTarget.lon], targetZoom);
    // Shift camera center opposite to overlay so pin appears in center of visible gap
    const offsetX = (pad.right - pad.left) / 2;
    const offsetY = (pad.bottom - pad.top) / 2;
    const adjustedCenter = map.unproject(L.point(pt.x + offsetX, pt.y + offsetY), targetZoom);
    map.flyTo(adjustedCenter, targetZoom, { duration: 0.65 });
  }, [flyTarget]);

  // Fit bounds when route or line loads
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitNonce === 0) return;

    const coords: [number, number][] = [];
    if (plannedRoute) {
      for (const leg of plannedRoute.legs) {
        for (const pt of leg.points) coords.push(pt);
      }
      if (routeOrigin) coords.push([routeOrigin.lat, routeOrigin.lon]);
      if (routeDestination) coords.push([routeDestination.lat, routeDestination.lon]);
    } else {
      for (const it of itineraries) {
        for (const pt of it.points) coords.push(pt);
      }
      if (coords.length === 0) {
        for (const s of stops) coords.push([s.lat, s.lon]);
      }
    }

    if (coords.length < 2) return;
    const bounds = L.latLngBounds(coords);
    const vp = viewportRef.current;
    const pad = computeMapPadding(
      containerRef.current,
      vp.sheetSnap,
      vp.bottomNavVisible,
      vp.subViewActive,
      vp.hasLivePill
    );
    map.fitBounds(bounds, {
      paddingTopLeft: [pad.left, pad.top],
      paddingBottomRight: [pad.right, pad.bottom],
      maxZoom: 15.5,
      animate: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce, plannedRoute?.id]);

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        role="application"
        data-map-theme={theme}
        className="relative z-0 h-full w-full"
        aria-label="Mapa 2D interativo do transporte coletivo de Feira de Santana"
      />
      <div className="pointer-events-none fixed bottom-[68px] left-3 z-[15] rounded-lg border app-border app-panel px-2.5 py-1 text-xs font-medium app-text-muted md:bottom-4 md:left-[432px] lg:left-[452px]">
        Modo 2D (sem WebGL)
      </div>
    </div>
  );
}
