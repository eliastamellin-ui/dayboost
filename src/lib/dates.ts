import type { Priority } from './types';

export const pad = (n: number) => String(n).padStart(2, '0');
export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISODate(new Date());
export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const fromISODate = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** « sam. 19 déc. » */
export const dayMonth = (iso: string) => {
  const d = fromISODate(iso);
  return `${JOURS[d.getDay()].slice(0, 3)}. ${d.getDate()} ${MOIS_COURTS[d.getMonth()]}`;
};

export const longDate = (d: Date) => `${cap(JOURS[d.getDay()])} ${d.getDate()} ${MOIS[d.getMonth()]}`;

export const daysBetween = (a: string, b: string) =>
  Math.round((fromISODate(b).getTime() - fromISODate(a).getTime()) / 86400000);

export function shortDate(iso?: string): string {
  if (!iso) return '';
  const diff = daysBetween(todayISO(), iso);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return 'Demain';
  if (diff === -1) return 'Hier';
  const d = fromISODate(iso);
  if (diff > 1 && diff < 7) return cap(JOURS[d.getDay()]);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MOIS_COURTS[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}`;
}

export function timeOf(iso: string) {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export interface Parsed {
  title: string;
  date?: string;
  time?: string;
  category?: string;
  priority?: Priority;
}

/**
 * Comprend une saisie rapide en français :
 * « Appeler le garage demain 10h #perso !haute ».
 * `strip` garde la même longueur de texte (on retire seulement les accents
 * combinants d'un texte déjà composé), donc les positions restent valables.
 */
export function parseQuickAdd(input: string, now = new Date()): Parsed {
  let text = ` ${input.normalize('NFC').trim()} `;
  const out: Parsed = { title: '' };

  const cut = (index: number, length: number) => {
    text = text.slice(0, index) + ' ' + text.slice(index + length);
  };

  let m = text.match(/\s#([\p{L}\p{N}_-]+)/u);
  if (m && m.index !== undefined) {
    out.category = cap(m[1]);
    cut(m.index, m[0].length);
  }

  m = text.match(/\s!(haute|urgent|moyenne|basse|!*)(?=\s)/i);
  if (m && m.index !== undefined) {
    const v = strip(m[1]);
    out.priority = v === 'basse' ? 'basse' : v === 'moyenne' ? 'moyenne' : 'haute';
    cut(m.index, m[0].length);
  }

  m = text.match(/\s(?:à\s|a\s)?(\d{1,2})\s?(?:h|:)\s?(\d{2})?(?=\s)/i);
  if (m && m.index !== undefined) {
    const h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h < 24 && min < 60) {
      out.time = `${pad(h)}:${pad(min)}`;
      cut(m.index, m[0].length);
    }
  }

  const rel: [RegExp, number][] = [
    [/\sapres[- ]demain(?=\s)/, 2],
    [/\sdemain(?=\s)/, 1],
    [/\saujourd'?hui(?=\s)/, 0],
    [/\sce soir(?=\s)/, 0],
  ];
  for (const [re, n] of rel) {
    const r = strip(text).match(re);
    if (r && r.index !== undefined) {
      out.date = toISODate(addDays(now, n));
      cut(r.index, r[0].length);
      break;
    }
  }

  if (!out.date) {
    const r = strip(text).match(
      /\s(?:le\s)?(\d{1,2})(?:\/(\d{1,2})|\s(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre))(?:\/(\d{4})|\s(\d{4}))?(?=\s)/,
    );
    if (r && r.index !== undefined) {
      const day = Number(r[1]);
      const month = r[2] ? Number(r[2]) - 1 : MOIS.map(strip).indexOf(r[3]);
      const explicitYear = r[4] ?? r[5];
      let year = explicitYear ? Number(explicitYear) : now.getFullYear();
      let d = new Date(year, month, day);
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (!explicitYear && d < today) {
        year += 1;
        d = new Date(year, month, day);
      }
      if (month >= 0 && month < 12 && day >= 1 && day <= 31) {
        out.date = toISODate(d);
        cut(r.index, r[0].length);
      }
    }
  }

  if (!out.date) {
    const r = strip(text).match(/\s(?:ce\s|le\s)?(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?:\sprochain)?(?=\s)/);
    if (r && r.index !== undefined) {
      const target = JOURS.indexOf(r[1]);
      let diff = (target - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      out.date = toISODate(addDays(now, diff));
      cut(r.index, r[0].length);
    }
  }

  if (out.time && !out.date) out.date = toISODate(now);
  out.title = text.replace(/\s+/g, ' ').trim();
  return out;
}
