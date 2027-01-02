'use client';

import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type LngLatBoundsLike } from 'maplibre-gl';
import { FSA_CENTER, ROUTE_COLORS } from '@/lib/fsa-places';
import { getBusaoMapStyle } from '@/lib/map-style';
import { formatTransitName } from '@/lib/format-transit';
import type { BusMapProps } from './BusMap';
import type { BusStop, BusVehicle } from '@/lib/types';
import type { ResolvedTheme } from './ThemeToggle';

interface BusMapGLProps extends BusMapProps {
  onWebGLError?: () => void;
}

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

function circleGeoJson(
  lat: number,
  lon: number,
  radiusMeters: number,
  steps = 48
): GeoJSON.FeatureCollection {
  const coords: [number, number][] = [];
  const dLat = radiusMeters / 111320;
  const dLon = radiusMeters / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    coords.push([lon + Math.cos(angle) * dLon, lat + Math.sin(angle) * dLat]);
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [coords] },
      },
    ],
  };
}

function emptyFC(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function buildBusMarkerInnerHtml(
  vehicle: BusVehicle,
  fallbackSigla: string | null,
  color: string
): string {
  const label = escapeHtml((fallbackSigla || vehicle.descricao || 'BUS').slice(0, 5));
  const rotation = Number.isFinite(vehicle.direcao) ? vehicle.direcao : 0;
  return `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;gap:0;filter:drop-shadow(0 3px 8px rgba(0,0,0,0.34));">
      <div style="position:relative;display:inline-flex;align-items:center;gap:3px;height:26px;padding:0 7px 0 5px;border-radius:9999px;background:${color};border:2px solid #ffffff;color:#ffffff;font-weight:700;font-size:10.5px;font-variant-numeric:tabular-nums;line-height:1;white-space:nowrap;">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
          <path d="M8 6v6M16 6v6M2 12h20M4 18V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12"/>
          <path d="M4 18h16"/>
          <circle cx="7.5" cy="18.5" r="1.5" fill="currentColor"/>
          <circle cx="16.5" cy="18.5" r="1.5" fill="currentColor"/>
        </svg>
        <span>${label}</span>
      </div>
      <div style="position:absolute;inset:-8px;transform:rotate(${rotation}deg);display:flex;align-items:flex-start;justify-content:center;pointer-events:none;">
        <svg width="10" height="7" viewBox="0 0 10 7" style="margin-top:0;">
          <path d="M5 0L10 7H0L5 0Z" fill="${color}" stroke="#ffffff" stroke-width="1"/>
        </svg>
      </div>
    </div>
  `;
}

function buildBusPopupHtml(vehicle: BusVehicle, activeLineSigla: string | null): string {
  const title = escapeHtml(activeLineSigla || vehicle.descricao || 'Ônibus');
  const prefix = escapeHtml(vehicle.numVeicGestor || '—');
  const acess = vehicle.acessivel
    ? '<div style="margin-top:2px;color:var(--accent);font-weight:500;">Veículo acessível</div>'
    : '';
  return `
    <div style="min-width:140px;font-size:12px;line-height:1.45;">
      <div style="font-weight:600;font-size:13px;">Linha ${title}</div>
      <div style="opacity:0.85;">Prefixo <strong>${prefix}</strong></div>
      ${acess}
    </div>
  `;
}

function makeBusMarkerEl(vehicle: BusVehicle, fallbackSigla: string | null, color: string): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = '44px';
  el.style.height = '44px';
  el.style.cursor = 'pointer';
  el.innerHTML = buildBusMarkerInnerHtml(vehicle, fallbackSigla, color);
  return el;
}

function makePinEl(text: string, bg: string, size = 30): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.borderRadius = '9999px';
  el.style.background = bg;
  el.style.border = '3px solid #ffffff';
  el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.32)';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.color = '#ffffff';
  el.style.fontSize = size <= 26 ? '11px' : '12px';
  el.style.fontWeight = '800';
  el.textContent = text;
  return el;
}

function ensureDynamicLayers(map: maplibregl.Map, theme: ResolvedTheme) {
  const isDark = theme === 'dark';
  const walkColor = isDark ? '#9ca3af' : '#4b5563';
  const casingColor = isDark ? '#161718' : '#ffffff';

  if (!map.getSource('radius-src')) {
    map.addSource('radius-src', { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'radius-fill',
      type: 'fill',
      source: 'radius-src',
      paint: { 'fill-color': '#1d4ed8', 'fill-opacity': 0.07 },
    });
    map.addLayer({
      id: 'radius-line',
      type: 'line',
      source: 'radius-src',
      paint: {
        'line-color': isDark ? '#60a5fa' : '#1d4ed8',
        'line-width': 1.5,
        'line-opacity': 0.45,
        'line-dasharray': [4, 4],
      },
    });
  }

  if (!map.getSource('routes-src')) {
    map.addSource('routes-src', { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'routes-casing',
      type: 'line',
      source: 'routes-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': casingColor,
        'line-width': 8,
        'line-opacity': 0.8,
      },
    });
    map.addLayer({
      id: 'routes-line',
      type: 'line',
      source: 'routes-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 4.5,
        'line-opacity': 0.94,
      },
    });
  }

  if (!map.getSource('walk-src')) {
    map.addSource('walk-src', { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'walk-line',
      type: 'line',
      source: 'walk-src',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': walkColor,
        'line-width': 3.5,
        'line-dasharray': [1.8, 1.8],
        'line-opacity': 0.9,
      },
    });
  }

  if (!map.getSource('stops-src')) {
    map.addSource('stops-src', { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'stops-circle',
      type: 'circle',
      source: 'stops-src',
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          11,
          [
            'case',
            ['boolean', ['get', 'selected'], false],
            7,
            ['boolean', ['get', 'lineMode'], false],
            2,
            3.5,
          ],
          13,
          [
            'case',
            ['boolean', ['get', 'selected'], false],
            8,
            ['boolean', ['get', 'lineMode'], false],
            3,
            5,
          ],
          15,
          [
            'case',
            ['boolean', ['get', 'selected'], false],
            9,
            ['boolean', ['get', 'lineMode'], false],
            5,
            6.5,
          ],
        ],
        'circle-color': [
          'case',
          ['boolean', ['get', 'selected'], false],
          isDark ? '#60a5fa' : '#1d4ed8',
          ['boolean', ['get', 'lineMode'], false],
          isDark ? '#1c1e20' : '#ffffff',
          isDark ? '#60a5fa' : '#1d4ed8',
        ],
        'circle-stroke-width': [
          'case',
          ['boolean', ['get', 'selected'], false],
          2.5,
          ['boolean', ['get', 'lineMode'], false],
          1.5,
          2,
        ],
        'circle-stroke-color': [
          'case',
          ['boolean', ['get', 'selected'], false],
          '#ffffff',
          ['boolean', ['get', 'lineMode'], false],
          isDark ? '#60a5fa' : '#1d4ed8',
          '#ffffff',
        ],
        'circle-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          11,
          ['case', ['boolean', ['get', 'selected'], false], 1, 0.72],
          14,
          1,
        ],
      },
    });
  }
}

export default function BusMap({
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
  onWebGLError,
}: BusMapGLProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const currentThemeRef = useRef<ResolvedTheme>(theme);
  const stopsMapRef = useRef<Map<number, BusStop>>(new Map());
  const busMarkersRef = useRef<
    Map<string, { marker: maplibregl.Marker; el: HTMLDivElement; popup: maplibregl.Popup }>
  >(new Map());
  const pinMarkersRef = useRef<maplibregl.Marker[]>([]);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);

  const onStopClickRef = useRef(onStopClick);
  const onMapClickRef = useRef(onMapClick);
  const onWebGLErrorRef = useRef(onWebGLError);
  onStopClickRef.current = onStopClick;
  onMapClickRef.current = onMapClick;
  onWebGLErrorRef.current = onWebGLError;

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

  const latestDataRef = useRef({
    theme,
    stops,
    selectedStopCod,
    searchCenter,
    itineraries,
    activeLineSigla,
    plannedRoute,
  });
  latestDataRef.current = {
    theme,
    stops,
    selectedStopCod,
    searchCenter,
    itineraries,
    activeLineSigla,
    plannedRoute,
  };

  function syncGeoJsonSources(map: maplibregl.Map) {
    if (!styleReadyRef.current) return;
    const d = latestDataRef.current;
    ensureDynamicLayers(map, d.theme);

    // Search radius
    const radiusSrc = map.getSource('radius-src') as GeoJSONSource | undefined;
    if (radiusSrc) {
      if (d.searchCenter && !d.activeLineSigla && !d.plannedRoute) {
        radiusSrc.setData(circleGeoJson(d.searchCenter.lat, d.searchCenter.lon, 1000));
      } else {
        radiusSrc.setData(emptyFC());
      }
    }

    // Bus route lines & walking dashed legs
    const routesSrc = map.getSource('routes-src') as GeoJSONSource | undefined;
    const walkSrc = map.getSource('walk-src') as GeoJSONSource | undefined;
    const routeFeatures: GeoJSON.Feature[] = [];
    const walkFeatures: GeoJSON.Feature[] = [];

    if (d.plannedRoute) {
      let busColorIdx = 0;
      for (const leg of d.plannedRoute.legs) {
        if (leg.points.length < 2) continue;
        const coords = leg.points.map(([lat, lon]) => [lon, lat]);
        if (leg.type === 'walk') {
          walkFeatures.push({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: coords },
          });
        } else {
          routeFeatures.push({
            type: 'Feature',
            properties: { color: ROUTE_COLORS[busColorIdx % ROUTE_COLORS.length] },
            geometry: { type: 'LineString', coordinates: coords },
          });
          busColorIdx++;
        }
      }
    } else {
      d.itineraries.forEach((it, idx) => {
        if (it.points.length < 2) return;
        routeFeatures.push({
          type: 'Feature',
          properties: { color: ROUTE_COLORS[idx % ROUTE_COLORS.length] },
          geometry: {
            type: 'LineString',
            coordinates: it.points.map(([lat, lon]) => [lon, lat]),
          },
        });
      });
    }

    routesSrc?.setData({ type: 'FeatureCollection', features: routeFeatures });
    walkSrc?.setData({ type: 'FeatureCollection', features: walkFeatures });

    // Stop points
    const stopsSrc = map.getSource('stops-src') as GeoJSONSource | undefined;
    const lineMode = Boolean(d.activeLineSigla);
    const stopMap = new Map<number, BusStop>();
    const stopFeatures: GeoJSON.Feature[] = [];

    if (!d.plannedRoute) {
      for (const s of d.stops) {
        stopMap.set(s.cod, s);
        stopFeatures.push({
          type: 'Feature',
          properties: {
            cod: s.cod,
            nome: s.nome,
            selected: s.cod === d.selectedStopCod,
            lineMode,
          },
          geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        });
      }
    } else {
      // Show boarding/alighting stops of planned route
      for (const leg of d.plannedRoute.legs) {
        if (leg.type !== 'bus') continue;
        for (const s of [leg.boardStop, leg.alightStop]) {
          if (stopMap.has(s.cod)) continue;
          const full: BusStop = { cod: s.cod, siu: '', nome: s.nome, lat: s.lat, lon: s.lon };
          stopMap.set(s.cod, full);
          stopFeatures.push({
            type: 'Feature',
            properties: {
              cod: s.cod,
              nome: s.nome,
              selected: true,
              lineMode: false,
            },
            geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
          });
        }
      }
    }
    stopsMapRef.current = stopMap;
    stopsSrc?.setData({ type: 'FeatureCollection', features: stopFeatures });
  }

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let disposed = false;
    let map: maplibregl.Map;

    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: 'bg-initial',
              type: 'background',
              paint: { 'background-color': theme === 'dark' ? '#161718' : '#f6f6f4' },
            },
          ],
        },
        center: [FSA_CENTER[1], FSA_CENTER[0]], // [lon, lat]
        zoom: 13.5,
        attributionControl: { compact: true },
      });
    } catch {
      onWebGLErrorRef.current?.();
      return;
    }

    map.on('error', (evt) => {
      const msg = String(evt?.error?.message ?? '');
      if (/webgl/i.test(msg) || /context/i.test(msg)) {
        onWebGLErrorRef.current?.();
      }
    });

    const canvas = map.getCanvas();
    const handleContextLost = () => {
      onWebGLErrorRef.current?.();
    };
    canvas.addEventListener('webglcontextcreationerror', handleContextLost);

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
    });

    map.on('mouseenter', 'stops-circle', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      if (!feat || feat.geometry.type !== 'Point') return;
      const nome = String(feat.properties?.nome ?? '');
      popup
        .setLngLat(feat.geometry.coordinates as [number, number])
        .setHTML(
          `<div style="font-size:12px;font-weight:500;">${escapeHtml(formatTransitName(nome))}</div>`
        )
        .addTo(map);
    });

    map.on('mouseleave', 'stops-circle', () => {
      map.getCanvas().style.cursor = '';
      popup.remove();
    });

    map.on('click', (e) => {
      const stopFeatures = map.getLayer('stops-circle')
        ? map.queryRenderedFeatures(e.point, { layers: ['stops-circle'] })
        : [];
      if (stopFeatures.length > 0) {
        const cod = Number(stopFeatures[0].properties?.cod);
        const stop = stopsMapRef.current.get(cod);
        if (stop) {
          onStopClickRef.current(stop);
          return;
        }
      }
      onMapClickRef.current(e.lngLat.lat, e.lngLat.lng);
    });

    map.on('style.load', () => {
      styleReadyRef.current = true;
      syncGeoJsonSources(map);
    });

    mapRef.current = map;
    onMapReady?.({
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
    });

    getBusaoMapStyle(theme)
      .then((customStyle) => {
        if (disposed || !mapRef.current) return;
        currentThemeRef.current = theme;
        styleReadyRef.current = false;
        map.setStyle(customStyle);
      })
      .catch(() => {
        // Keep fallback background
      });

    return () => {
      disposed = true;
      canvas.removeEventListener('webglcontextcreationerror', handleContextLost);
      popup.remove();
      busMarkersRef.current.forEach((entry) => entry.marker.remove());
      busMarkersRef.current.clear();
      pinMarkersRef.current.forEach((m) => m.remove());
      userMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch vector style on theme change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentThemeRef.current === theme) return;
    let cancelled = false;
    getBusaoMapStyle(theme)
      .then((customStyle) => {
        if (cancelled || !mapRef.current) return;
        currentThemeRef.current = theme;
        styleReadyRef.current = false;
        map.setStyle(customStyle);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [theme]);

  // Cursor hint during pickMode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = pickMode ? 'crosshair' : '';
  }, [pickMode]);

  // Sync GeoJSON data
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncGeoJsonSources(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, stops, selectedStopCod, searchCenter, itineraries, activeLineSigla, plannedRoute]);

  // User GPS pulsing marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;
    if (!userLocation) return;

    const el = document.createElement('div');
    el.style.cssText =
      'position:relative;width:20px;height:20px;display:flex;align-items:center;justify-content:center;';
    el.innerHTML = `
      <span class="bus-marker-pulse" style="position:absolute;inset:0;border-radius:9999px;background:#3b82f6;opacity:0.45;"></span>
      <span style="position:relative;width:12px;height:12px;border-radius:9999px;background:#2563eb;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></span>
    `;
    userMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([userLocation.lon, userLocation.lat])
      .addTo(map);
  }, [userLocation]);

  // Live bus markers (in-place reconciliation so open popups never close on refresh)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const existing = busMarkersRef.current;

    const itColorMap = new Map<number, string>();
    itineraries.forEach((it, idx) => {
      itColorMap.set(it.codItinerario, ROUTE_COLORS[idx % ROUTE_COLORS.length]);
    });

    const activeKeys = new Set<string>();
    vehicles.forEach((v, idx) => {
      const key = v.numVeicGestor ? `${v.numVeicGestor}-${v.codItinerario}` : `bus-${v.codItinerario}-${idx}`;
      activeKeys.add(key);
      const color = itColorMap.get(v.codItinerario) ?? ROUTE_COLORS[0];
      const popupHtml = buildBusPopupHtml(v, activeLineSigla);
      const prev = existing.get(key);

      if (prev) {
        prev.marker.setLngLat([v.lon, v.lat]);
        prev.el.innerHTML = buildBusMarkerInnerHtml(v, activeLineSigla, color);
        prev.popup.setHTML(popupHtml);
      } else {
        const popup = new maplibregl.Popup({ offset: 22 }).setHTML(popupHtml);
        const el = makeBusMarkerEl(v, activeLineSigla, color);
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([v.lon, v.lat])
          .setPopup(popup)
          .addTo(map);
        existing.set(key, { marker, el, popup });
      }
    });

    for (const [key, entry] of existing.entries()) {
      if (!activeKeys.has(key)) {
        entry.marker.remove();
        existing.delete(key);
      }
    }
  }, [vehicles, itineraries, activeLineSigla, plannedRoute]);

  // Route planner Origin / Destination / Transfer pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    pinMarkersRef.current.forEach((m) => m.remove());
    pinMarkersRef.current = [];

    if (routeOrigin) {
      const m = new maplibregl.Marker({ element: makePinEl('A', '#047857', 30) })
        .setLngLat([routeOrigin.lon, routeOrigin.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 18 }).setHTML(
            `<div style="font-size:12px;"><strong>Origem:</strong> ${escapeHtml(routeOrigin.label || 'Ponto A')}</div>`
          )
        )
        .addTo(map);
      pinMarkersRef.current.push(m);
    }

    if (routeDestination) {
      const m = new maplibregl.Marker({ element: makePinEl('B', '#e11d48', 30) })
        .setLngLat([routeDestination.lon, routeDestination.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 18 }).setHTML(
            `<div style="font-size:12px;"><strong>Destino:</strong> ${escapeHtml(routeDestination.label || 'Ponto B')}</div>`
          )
        )
        .addTo(map);
      pinMarkersRef.current.push(m);
    }

    if (plannedRoute?.transferPoint) {
      const tp = plannedRoute.transferPoint;
      const m = new maplibregl.Marker({ element: makePinEl('⇄', '#0284c7', 26) })
        .setLngLat([tp.lon, tp.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<div style="font-size:12px;"><strong>Baldeação:</strong> ${escapeHtml(tp.nome)}</div>`
          )
        )
        .addTo(map);
      pinMarkersRef.current.push(m);
    }

    if (selectedLandmark && !plannedRoute && !activeLineSigla) {
      const el = document.createElement('div');
      el.style.cssText =
        'display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:9999px;background:#1d4ed8;color:#ffffff;border:2px solid #ffffff;box-shadow:0 4px 12px rgba(15,23,42,0.28);font-size:11px;font-weight:600;white-space:nowrap;pointer-events:none;';
      el.textContent = selectedLandmark.label;
      const m = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -4] })
        .setLngLat([selectedLandmark.lon, selectedLandmark.lat])
        .addTo(map);
      pinMarkersRef.current.push(m);
    }
  }, [routeOrigin, routeDestination, plannedRoute, selectedLandmark, activeLineSigla]);

  const lastFlyNonceRef = useRef(0);

  // Fly to explicit target
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTarget) return;
    if (flyTarget.nonce === lastFlyNonceRef.current) return;
    lastFlyNonceRef.current = flyTarget.nonce;
    const vp = viewportRef.current;
    const padding = computeMapPadding(
      containerRef.current,
      vp.sheetSnap,
      vp.bottomNavVisible,
      vp.subViewActive,
      vp.hasLivePill
    );
    map.stop();
    map.flyTo({
      center: [flyTarget.lon, flyTarget.lat],
      zoom: flyTarget.zoom ?? 15.5,
      padding,
      duration: 650,
    });
  }, [flyTarget]);

  // Fit bounds when line or planned route updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitNonce === 0) return;

    const coords: [number, number][] = [];
    if (plannedRoute) {
      for (const leg of plannedRoute.legs) {
        for (const [lat, lon] of leg.points) coords.push([lon, lat]);
      }
      if (routeOrigin) coords.push([routeOrigin.lon, routeOrigin.lat]);
      if (routeDestination) coords.push([routeDestination.lon, routeDestination.lat]);
    } else {
      for (const it of itineraries) {
        for (const [lat, lon] of it.points) coords.push([lon, lat]);
      }
      if (coords.length === 0) {
        for (const s of stops) coords.push([s.lon, s.lat]);
      }
    }

    if (coords.length < 2) return;
    const bounds = coords.reduce(
      (b, c) => b.extend(c),
      new maplibregl.LngLatBounds(coords[0], coords[0])
    );

    map.stop();
    const basePadding = computeMapPadding(
      containerRef.current,
      sheetSnap,
      bottomNavVisible,
      subViewActive,
      hasLivePill
    );
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const padding = isMobile
      ? { ...basePadding, left: Math.max(basePadding.left, 44), right: Math.max(basePadding.right, 44) }
      : basePadding;
    const cam = map.cameraForBounds(bounds as LngLatBoundsLike, {
      padding,
      maxZoom: 15.5,
    });
    if (cam && cam.center) {
      map.easeTo({
        center: cam.center,
        zoom: cam.zoom ?? 13.5,
        padding,
        duration: 450,
      });
    } else {
      map.easeTo({
        center: bounds.getCenter(),
        zoom: 13,
        padding,
        duration: 450,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce, plannedRoute?.id]);

  return (
    <div
      ref={containerRef}
      role="application"
      data-map-theme={theme}
      className="h-full w-full"
      aria-label="Mapa vetorial interativo do transporte coletivo de Feira de Santana"
    />
  );
}
