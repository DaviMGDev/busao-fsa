export const FSA_CENTER: [number, number] = [-12.2579, -38.9630];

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
    lat: -12.2545,
    lon: -38.9723,
    zoom: 16,
  },
  {
    id: 'uefs',
    label: 'UEFS',
    lat: -12.2000,
    lon: -38.9713,
    zoom: 15,
  },
  {
    id: 'terminal-norte',
    label: 'Terminal Norte',
    lat: -12.2240,
    lon: -38.9644,
    zoom: 16,
  },
  {
    id: 'getulio-vargas',
    label: 'Av. Getúlio Vargas',
    lat: -12.2555,
    lon: -38.9595,
    zoom: 15,
  },
  {
    id: 'feiraguay',
    label: 'Feiraguay',
    lat: -12.2601,
    lon: -38.9682,
    zoom: 16,
  },
  {
    id: 'rodoviaria',
    label: 'Rodoviária',
    lat: -12.2593,
    lon: -38.9581,
    zoom: 16,
  },
  {
    id: 'boulevard',
    label: 'Boulevard',
    lat: -12.2422,
    lon: -38.9486,
    zoom: 16,
  },
  {
    id: 'tomba',
    label: 'Tomba',
    lat: -12.2842,
    lon: -38.9571,
    zoom: 15,
  },
];

export const ROUTE_COLORS = [
  '#1d4ed8', // cobalt (Sinalização Baiana Moderna)
  '#d97706', // terminal amber
  '#0f766e', // deep teal
  '#4338ca', // indigo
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

export const WALK_SPEED_M_PER_MIN = 75; // ~4.5 km/h

export function estimateWalkMinutes(distanceMeters: number): number {
  return Math.max(1, Math.round(distanceMeters / WALK_SPEED_M_PER_MIN));
}
