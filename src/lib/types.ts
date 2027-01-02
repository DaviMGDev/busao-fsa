export interface BusLine {
  cod: number;
  sgl: string;
  nom: string;
  praca?: string;
}

export interface BusStop {
  cod: number;
  siu: string;
  nome: string;
  lat: number;
  lon: number;
  cor?: number;
  sent?: string;
  distanceMeters?: number;
}

export interface StopLineSummary {
  codLinha: number;
  numLinha: string;
  descricao: string;
  cor?: number;
}

export interface ArrivalPrediction {
  sgLin: string;
  apelidoLinha: string;
  prev: string;
  minutes: number | null;
  departureTime: string | null;
  numVeicGestor: string;
  codItinerario: number | null;
  acessivel: boolean;
  cor?: number;
}

export interface StopDetailsResponse {
  cod: number;
  horaConsulta: string | null;
  acessiveisOnly: boolean;
  previsoes: ArrivalPrediction[];
  linhas: StopLineSummary[];
}

export interface BusVehicle {
  numVeicGestor: string;
  lat: number;
  lon: number;
  direcao: number;
  descricao: string;
  codItinerario: number;
  cod?: string;
  cor?: number;
  acessivel?: boolean;
  flagAnimacao?: boolean;
}

export interface ItineraryRoute {
  codItinerario: number;
  points: [number, number][]; // [lat, lon]
}

export interface TimetableEntry {
  origem: string;
  horario: string;
  tipoDia: string;
}

export interface LineDetailsResponse {
  cod: number;
  sgl: string;
  nom: string;
  paradas: BusStop[];
  itinerarios: ItineraryRoute[];
  codItinerarios: number[];
  veiculos: BusVehicle[];
  horaConsulta: string;
}

export interface LineVehiclesResponse {
  cod: number;
  codItinerarios: number[];
  veiculos: BusVehicle[];
  horaConsulta: string;
}

export interface LineTimetableResponse {
  cod: number;
  qros: TimetableEntry[];
}

export interface FavoriteStop {
  type: 'stop';
  cod: number;
  nome: string;
  lat: number;
  lon: number;
}

export interface FavoriteLine {
  type: 'line';
  cod: number;
  sgl: string;
  nom: string;
}

export type FavoriteItem = FavoriteStop | FavoriteLine;

// ---- Route Planner & Transit Graph ----

export interface TransitGraphDirection {
  sent: string;
  stops: number[];
  codIt?: number;
  poly?: string;
}

export interface TransitGraphLine {
  cod: number;
  sgl: string;
  nom: string;
  dirs: TransitGraphDirection[];
}

export interface TransitGraph {
  generatedAt: string;
  lineCount: number;
  stopCount: number;
  stops: Record<string, [number, number, string]>; // [lat, lon, nome]
  lines: TransitGraphLine[];
}

export interface GeocodedPlace {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lon: number;
  source: 'landmark' | 'photon';
}

export interface RouteLegWalk {
  type: 'walk';
  fromLabel: string;
  toLabel: string;
  distanceMeters: number;
  durationMinutes: number;
  points: [number, number][]; // [lat, lon]
}

export interface RouteLegBus {
  type: 'bus';
  codLinha: number;
  sgl: string;
  nom: string;
  sent: string;
  boardStop: { cod: number; nome: string; lat: number; lon: number };
  alightStop: { cod: number; nome: string; lat: number; lon: number };
  stopCount: number;
  estimatedMinutes: number;
  liveWaitMinutes?: number | null;
  livePrevText?: string | null;
  nextDepartureTime?: string | null;
  departureSource?: 'live' | 'schedule' | null;
  transferWaitMinutes?: number | null;
  transferWaitSource?: 'live' | 'schedule' | 'safe-buffer' | null;
  points: [number, number][]; // [lat, lon]
}

export type RouteLeg = RouteLegWalk | RouteLegBus;

export interface PlannedRoute {
  id: string;
  transfers: number;
  totalMinutes: number;
  totalWalkMeters: number;
  estimatedDepartureTime?: string;
  estimatedArrivalTime?: string;
  minutesUntilDeparture?: number | null;
  isMorningOnly?: boolean;
  transferWaitMinutes?: number | null;
  transferWaitSource?: 'live' | 'schedule' | 'safe-buffer' | null;
  transferLabel?: string;
  transferPoint?: { lat: number; lon: number; nome: string };
  legs: RouteLeg[];
}

export interface RoutePlanResponse {
  origin: { lat: number; lon: number; label?: string };
  destination: { lat: number; lon: number; label?: string };
  routes: PlannedRoute[];
  graphMeta: {
    generatedAt: string;
    lineCount: number;
    stopCount: number;
  };
}
