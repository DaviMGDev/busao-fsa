export const FSA_CENTER: [number, number] = [-12.2664, -38.9663];

export interface FsaLandmark {
  id: string;
  label: string;
  lat: number;
  lon: number;
  zoom?: number;
}

export const FSA_LANDMARKS: FsaLandmark[] = [
  {
    id: 'terminal-central',
    label: 'Terminal Central',
    lat: -12.2598,
    lon: -38.9615,
    zoom: 16,
  },
  {
    id: 'uefs',
    label: 'UEFS',
    lat: -12.1997,
    lon: -38.9722,
    zoom: 15,
  },
  {
    id: 'terminal-norte',
    label: 'Terminal Norte',
    lat: -12.2127,
    lon: -38.9647,
    zoom: 16,
  },
  {
    id: 'getulio-vargas',
    label: 'Av. Getúlio Vargas',
    lat: -12.2571,
    lon: -38.9532,
    zoom: 15,
  },
  {
    id: 'feiraguay',
    label: 'Feiraguay',
    lat: -12.2591,
    lon: -38.9686,
    zoom: 16,
  },
  {
    id: 'rodoviaria',
    label: 'Rodoviária',
    lat: -12.2546,
    lon: -38.9438,
    zoom: 16,
  },
  {
    id: 'boulevard',
    label: 'Boulevard',
    lat: -12.2528,
    lon: -38.9384,
    zoom: 16,
  },
  {
    id: 'tomba',
    label: 'Tomba',
    lat: -12.2836,
    lon: -38.9571,
    zoom: 15,
  },
];

export const ROUTE_COLORS = [
  '#059669', // emerald-600
  '#2563eb', // blue-600
  '#d97706', // amber-600
  '#9333ea', // purple-600
];

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function formatDistance(meters?: number): string {
  if (meters === undefined || Number.isNaN(meters)) return '';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}
