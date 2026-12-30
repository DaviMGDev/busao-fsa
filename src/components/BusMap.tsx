'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { isWebGLSupported } from '@/lib/webgl';
import type {
  BusStop,
  BusVehicle,
  ItineraryRoute,
  PlannedRoute,
} from '@/lib/types';
import type { ResolvedTheme } from './ThemeToggle';

export interface MapFlyTarget {
  lat: number;
  lon: number;
  zoom?: number;
  nonce: number;
}

export interface BusMapProps {
  theme: ResolvedTheme;
  stops: BusStop[];
  selectedStopCod: number | null;
  searchCenter: { lat: number; lon: number } | null;
  userLocation: { lat: number; lon: number } | null;
  itineraries: ItineraryRoute[];
  vehicles: BusVehicle[];
  activeLineSigla: string | null;
  plannedRoute: PlannedRoute | null;
  routeOrigin: { lat: number; lon: number; label?: string } | null;
  routeDestination: { lat: number; lon: number; label?: string } | null;
  selectedLandmark?: { lat: number; lon: number; label: string } | null;
  pickMode: 'origin' | 'destination' | null;
  sheetSnap?: 'closed' | 'half' | 'full';
  bottomNavVisible?: boolean;
  subViewActive?: boolean;
  hasLivePill?: boolean;
  flyTarget: MapFlyTarget | null;
  fitNonce: number;
  onStopClick: (stop: BusStop) => void;
  onMapClick: (lat: number, lon: number) => void;
  onMapReady?: (actions: { zoomIn: () => void; zoomOut: () => void }) => void;
}

const MapLoading = () => (
  <div className="flex h-full w-full items-center justify-center app-subtle">
    <div className="flex items-center gap-2 text-sm app-text-muted">
      <Loader2 className="h-5 w-5 animate-spin app-accent-text" />
      Carregando mapa de Feira de Santana…
    </div>
  </div>
);

const BusMapGL = dynamic(() => import('./BusMapGL'), {
  ssr: false,
  loading: MapLoading,
});

const BusMapFallback = dynamic(() => import('./BusMapFallback'), {
  ssr: false,
  loading: MapLoading,
});

export default function BusMap(props: BusMapProps) {
  const [mode, setMode] = useState<'detecting' | 'webgl' | '2d'>('detecting');

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('map') === '2d') {
        setMode('2d');
        return;
      }
    } catch {
      // ignore
    }
    setMode(isWebGLSupported() ? 'webgl' : '2d');
  }, []);

  const handleWebGLError = useCallback(() => {
    setMode('2d');
  }, []);

  if (mode === 'detecting') {
    return <MapLoading />;
  }

  if (mode === '2d') {
    return <BusMapFallback {...props} />;
  }

  return <BusMapGL {...props} onWebGLError={handleWebGLError} />;
}
