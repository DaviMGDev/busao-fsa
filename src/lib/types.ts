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
