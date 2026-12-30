export type FareId = 'cartao' | 'estudante' | 'especie';

export interface FareOption {
  id: FareId;
  label: string;
  shortLabel: string;
  value: number;
  note: string;
}

export const FSA_FARES: FareOption[] = [
  {
    id: 'cartao',
    label: 'Cartão / VT',
    shortLabel: 'Cartão',
    value: 5.4,
    note: 'Via Feira / Vale-transporte',
  },
  {
    id: 'estudante',
    label: 'Meia estudante',
    shortLabel: 'Estudante',
    value: 2.7,
    note: 'Com carteira escolar ativa',
  },
  {
    id: 'especie',
    label: 'Dinheiro',
    shortLabel: 'Dinheiro',
    value: 5.9,
    note: 'Pagamento em espécie a bordo',
  },
];

export const FARE_STORAGE_KEY = 'busao_fsa_fare_v1';

export function getFareById(id: FareId): FareOption {
  return FSA_FARES.find((f) => f.id === id) ?? FSA_FARES[0];
}

export function getNextFareId(id: FareId): FareId {
  const idx = FSA_FARES.findIndex((f) => f.id === id);
  return FSA_FARES[(idx + 1) % FSA_FARES.length].id;
}

export function formatBRL(value: number): string {
  return `R$ ${value.toFixed(2).replace('.', ',')}`;
}

export type VehicleKind = 'brt' | 'padrao' | 'micro';

export function inferVehicleType(sgl: string, nom = ''): VehicleKind {
  const code = `${sgl} ${nom}`.toUpperCase();
  if (code.includes('BRT')) return 'brt';
  if (
    code.includes('MICRO') ||
    code.includes('ALIMENT') ||
    code.includes('CIRCULAR') ||
    code.includes('DISTR') ||
    /^(05[0-9]|09[0-9]|1[0-2][0-9])/.test(sgl.trim().toUpperCase())
  ) {
    return 'micro';
  }
  return 'padrao';
}

export function getVehicleImageSrc(kind: VehicleKind): string {
  return `/images/bus-${kind}.jpg`;
}

export function getVehicleLabel(kind: VehicleKind): string {
  if (kind === 'brt') return 'BRT';
  if (kind === 'micro') return 'Micro';
  return 'Padrão';
}
