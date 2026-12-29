'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { FSA_CENTER, ROUTE_COLORS } from '@/lib/fsa-places';
import type { BusStop, BusVehicle, ItineraryRoute } from '@/lib/types';
import type { ResolvedTheme } from './ThemeToggle';

export interface MapFlyTarget {
  lat: number;
  lon: number;
  zoom?: number;
  nonce: number;
}

interface BusMapProps {
  theme: ResolvedTheme;
  stops: BusStop[];
  selectedStopCod: number | null;
  searchCenter: { lat: number; lon: number } | null;
  userLocation: { lat: number; lon: number } | null;
  itineraries: ItineraryRoute[];
  vehicles: BusVehicle[];
  activeLineSigla: string | null;
  flyTarget: MapFlyTarget | null;
  fitNonce: number;
  onStopClick: (stop: BusStop) => void;
  onMapClick: (lat: number, lon: number) => void;
  onMapReady?: (actions: { zoomIn: () => void; zoomOut: () => void }) => void;
}

const TILE_LIGHT =
  'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
const TILE_DARK =
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const TILE_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a>';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createBusIcon(vehicle: BusVehicle, fallbackSigla: string | null, color: string): L.DivIcon {
  const label = escapeHtml(
    (fallbackSigla || vehicle.descricao || 'BUS').slice(0, 5)
  );
  const rotation = Number.isFinite(vehicle.direcao) ? vehicle.direcao : 0;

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
        <div style="position:relative;min-width:30px;height:30px;padding:0 5px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:10px;letter-spacing:-0.02em;line-height:1;">
          ${label}
        </div>
      </div>
    `,
  });
}

function createStopIcon(selected: boolean, lineMode: boolean): L.DivIcon {
  const size = selected ? 20 : lineMode ? 12 : 14;
  const bg = selected ? '#059669' : lineMode ? '#ffffff' : '#0f766e';
  const border = selected ? '#ffffff' : lineMode ? '#059669' : '#ffffff';
  const ring = selected
    ? 'box-shadow:0 0 0 5px rgba(5,150,105,0.28),0 2px 8px rgba(0,0,0,0.35);'
    : 'box-shadow:0 2px 5px rgba(0,0,0,0.28);';

  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:${selected ? 3 : 2.5}px solid ${border};${ring}transition:transform 0.15s ease;"></div>`,
  });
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
  flyTarget,
  fitNonce,
  onStopClick,
  onMapClick,
  onMapReady,
}: BusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const stopsLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const vehiclesLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const onStopClickRef = useRef(onStopClick);
  const onMapClickRef = useRef(onMapClick);
  onStopClickRef.current = onStopClick;
  onMapClickRef.current = onMapClick;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: FSA_CENTER,
      zoom: 14,
      zoomControl: false,
      preferCanvas: true,
    });

    const tile = L.tileLayer(theme === 'dark' ? TILE_DARK : TILE_LIGHT, {
      attribution: TILE_ATTR,
      maxZoom: 19,
      subdomains: 'abcd',
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    stopsLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    vehiclesLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapClickRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    tileRef.current = tile;

    onMapReady?.({
      zoomIn: () => map.zoomIn(),
      zoomOut: () => map.zoomOut(),
    });

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch tile layer when theme changes
  useEffect(() => {
    const tile = tileRef.current;
    if (!tile) return;
    tile.setUrl(theme === 'dark' ? TILE_DARK : TILE_LIGHT);
  }, [theme]);

  // Render search center and user GPS dot
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (searchCenter && !activeLineSigla) {
      L.circle([searchCenter.lat, searchCenter.lon], {
        radius: 1000,
        color: '#059669',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#059669',
        fillOpacity: 0.06,
        dashArray: '5 6',
        interactive: false,
      }).addTo(group);

      L.circleMarker([searchCenter.lat, searchCenter.lon], {
        radius: 5,
        color: '#ffffff',
        weight: 2,
        fillColor: '#059669',
        fillOpacity: 0.9,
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
        .bindTooltip('Sua localização', { direction: 'top', className: 'stop-tooltip' })
        .addTo(group);
    }
  }, [searchCenter, userLocation, activeLineSigla]);

  // Render route polylines
  useEffect(() => {
    const group = routeLayerRef.current;
    if (!group) return;
    group.clearLayers();

    itineraries.forEach((it, idx) => {
      if (it.points.length < 2) return;
      const color = ROUTE_COLORS[idx % ROUTE_COLORS.length];
      // White/dark casing for contrast
      L.polyline(it.points, {
        color: theme === 'dark' ? '#0f172a' : '#ffffff',
        weight: 8,
        opacity: 0.75,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);

      L.polyline(it.points, {
        color,
        weight: 4.5,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
    });
  }, [itineraries, theme]);

  // Render stops
  useEffect(() => {
    const group = stopsLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const lineMode = Boolean(activeLineSigla);
    for (const stop of stops) {
      const selected = stop.cod === selectedStopCod;
      const marker = L.marker([stop.lat, stop.lon], {
        icon: createStopIcon(selected, lineMode),
        zIndexOffset: selected ? 600 : 100,
      });

      marker.bindTooltip(
        `${escapeHtml(stop.nome)}${stop.siu ? ` · #${escapeHtml(stop.siu)}` : ''}`,
        {
          direction: 'top',
          offset: [0, -8],
          className: 'stop-tooltip',
        }
      );

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onStopClickRef.current(stop);
      });

      marker.addTo(group);
    }
  }, [stops, selectedStopCod, activeLineSigla]);

  // Render live buses
  useEffect(() => {
    const group = vehiclesLayerRef.current;
    if (!group) return;
    group.clearLayers();

    const itColorMap = new Map<number, string>();
    itineraries.forEach((it, idx) => {
      itColorMap.set(it.codItinerario, ROUTE_COLORS[idx % ROUTE_COLORS.length]);
    });

    for (const v of vehicles) {
      const color = itColorMap.get(v.codItinerario) ?? ROUTE_COLORS[0];
      const marker = L.marker([v.lat, v.lon], {
        icon: createBusIcon(v, activeLineSigla, color),
        zIndexOffset: 900,
      });

      const title = escapeHtml(activeLineSigla || v.descricao || 'Ônibus');
      const prefix = escapeHtml(v.numVeicGestor || '—');
      const acess = v.acessivel ? '<div style="margin-top:2px;color:#059669;font-weight:600;">♿ Veículo acessível</div>' : '';

      marker.bindPopup(`
        <div style="min-width:150px;font-size:12px;line-height:1.45;">
          <div style="font-weight:700;font-size:14px;">Linha ${title}</div>
          <div style="opacity:0.8;">Prefixo: <strong>${prefix}</strong></div>
          <div style="opacity:0.75;">Itinerário: ${v.codItinerario}</div>
          ${acess}
        </div>
      `);

      marker.addTo(group);
    }
  }, [vehicles, itineraries, activeLineSigla]);

  // Handle explicit flyTo requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTarget) return;
    map.flyTo([flyTarget.lat, flyTarget.lon], flyTarget.zoom ?? 16, {
      duration: 0.7,
    });
  }, [flyTarget]);

  // Fit bounds when a line finishes loading
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitNonce === 0) return;

    const coords: [number, number][] = [];
    for (const it of itineraries) {
      for (const pt of it.points) coords.push(pt);
    }
    if (coords.length === 0) {
      for (const s of stops) coords.push([s.lat, s.lon]);
    }
    if (coords.length === 0) return;

    const bounds = L.latLngBounds(coords);
    const isDesktop = window.innerWidth >= 768;
    map.fitBounds(bounds, {
      paddingTopLeft: isDesktop ? [430, 120] : [24, 120],
      paddingBottomRight: isDesktop ? [60, 48] : [24, Math.round(window.innerHeight * 0.46)],
      maxZoom: 15,
      animate: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      aria-label="Mapa interativo do transporte coletivo de Feira de Santana"
    />
  );
}
