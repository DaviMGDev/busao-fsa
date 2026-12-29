const UPPER_ACRONYMS = new Set([
  'UEFS',
  'FSA',
  'CIS',
  'OI',
  'BR',
  'BA',
  'II',
  'III',
  'IV',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
  'XIII',
  'XXIII',
  'KM',
  'HGCA',
  'UPA',
  'UFS',
  'IFBA',
  'SENAI',
  'SESI',
  'SESC',
  'DETRAN',
  'SA',
]);

const LOWER_WORDS = new Set([
  'de',
  'da',
  'do',
  'dos',
  'das',
  'e',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'para',
  'via',
  'por',
  'com',
  'a',
  'o',
  'as',
  'os',
]);

function formatWord(word: string, isFirst: boolean): string {
  if (!word) return word;

  // Preserve leading/trailing punctuation around tokens like "(SAIDA)" or "BA-502"
  const match = word.match(/^([("'[]*)(.*?)([)"'\].,;:/!?]*)$/);
  if (!match) return word;
  const [, prefix, core, suffix] = match;
  if (!core) return word;

  // Handle slash-joined tokens like "Noide/terminal"
  if (core.includes('/')) {
    const parts = core.split('/').map((p) => formatWord(p, true));
    return `${prefix}${parts.join('/')}${suffix}`;
  }

  // Handle hyphenated highways/codes like BR-324, BA-502, Km-2
  if (core.includes('-')) {
    const parts = core.split('-').map((p, idx) => {
      const up = p.toUpperCase();
      if (UPPER_ACRONYMS.has(up)) return up;
      if (/^\d+[A-Z]?$/i.test(p)) return p.toUpperCase();
      return formatWord(p, isFirst && idx === 0);
    });
    return `${prefix}${parts.join('-')}${suffix}`;
  }

  const upper = core.toUpperCase();
  if (UPPER_ACRONYMS.has(upper)) return `${prefix}${upper}${suffix}`;

  const lower = core.toLowerCase();
  if (!isFirst && LOWER_WORDS.has(lower)) return `${prefix}${lower}${suffix}`;

  return `${prefix}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${suffix}`;
}

export function formatTransitName(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  // Fix common missing accent on "ESTAÇÃO" / "SAÍDA" from API when uppercase
  const normalized = cleaned
    .replace(/\bESTACAO\b/gi, (m) => (m === m.toUpperCase() ? 'ESTAÇÃO' : 'Estação'))
    .replace(/\bSAIDA\b/gi, (m) => (m === m.toUpperCase() ? 'SAÍDA' : 'Saída'))
    .replace(/\bRODOVIARIA\b/gi, (m) => (m === m.toUpperCase() ? 'RODOVIÁRIA' : 'Rodoviária'))
    .replace(/\bUNIVERSIDADE\b/gi, (m) =>
      m === m.toUpperCase() ? 'UNIVERSIDADE' : 'Universidade'
    )
    .replace(/\bPRACA\b/gi, (m) => (m === m.toUpperCase() ? 'PRAÇA' : 'Praça'));

  const tokens = normalized.split(' ');
  return tokens
    .map((tok, i) => {
      const prev = i > 0 ? tokens[i - 1] : '';
      const isFirst = i === 0 || prev === '-' || prev === '/' || prev.endsWith('/');
      return formatWord(tok, isFirst);
    })
    .join(' ');
}

export function formatLivePrevBadge(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';

  // "SAÍDA: 11:00" or "SAIDA: 11:00" -> "Saída 11:00"
  const saidaMatch = trimmed.match(/^sa[ií]da\s*:?\s*(\d{1,2}:\d{2})$/i);
  if (saidaMatch) return `Saída ${saidaMatch[1]}`;

  // "2 Minutos" / "1 Minuto" -> "2 min" / "1 min"
  const minMatch = trimmed.match(/^(\d+)\s*min(?:uto)?s?$/i);
  if (minMatch) return `${minMatch[1]} min`;

  if (/^agora$/i.test(trimmed)) return 'Agora';

  return trimmed.replace(/:\s*/g, ' ');
}

export function formatActiveBusCount(count: number): string {
  if (count <= 0) return 'Sem GPS agora';
  if (count === 1) return '1 ônibus ativo';
  return `${count} ônibus ativos`;
}

export function getCurrentBahiaMinutes(): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Bahia',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return h * 60 + m;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

export function parseHHMM(text: string): number | null {
  const m = text.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h >= 24 || min >= 60) return null;
  return h * 60 + min;
}

export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
