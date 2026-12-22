import { ACCOUNTS_KEY, ACCOUNT_NAMES_KEY, type AccountNames } from './google';
import { DEFAULT_MAIL_FILTERS, MAIL_FILTERS_KEY, type MailFilters } from './mailFilters';

/**
 * Réglages qui décident quels emails s'affichent, partagés entre appareils :
 * les filtres de Réglages › Emails affichés, la liste des autres boîtes et leurs noms courts.
 * Chaque réglage voyage séparément avec la date de son dernier changement : le plus récent gagne.
 * L'accès Google d'une boîte, lui, reste propre à chaque appareil.
 */
export interface PrefEntry {
  /** null : retiré (boîte enlevée, nom court effacé) */
  value: string | boolean | null;
  /** Moment du changement (ISO). Vide : réglage d'avant cette synchro, date inconnue. */
  at: string;
}
export type Prefs = Record<string, PrefEntry>;

/** Dernier état connu de chaque réglage sur cet appareil : ce qui en diffère vient d'être changé ici. */
const STAMPS_KEY = 'dayboost.syncedPrefs';
const FILTER = 'filter:';
const ACCOUNT = 'account:';
const NAME = 'name:';

const read = <T,>(k: string, d: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) || 'null') as T | null) ?? d;
  } catch {
    return d;
  }
};

function currentValues(): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries({ ...DEFAULT_MAIL_FILTERS, ...read<Partial<MailFilters>>(MAIL_FILTERS_KEY, {}) })) out[FILTER + k] = v;
  for (const email of read<string[]>(ACCOUNTS_KEY, [])) out[ACCOUNT + email] = true;
  for (const [email, name] of Object.entries(read<AccountNames>(ACCOUNT_NAMES_KEY, {}))) out[NAME + email] = name;
  return out;
}

/** Réglages de cet appareil, en datant ceux qui ont changé depuis la dernière lecture. */
export function localPrefs(): Prefs {
  const stamps = read<Prefs>(STAMPS_KEY, {});
  // Avant la toute première lecture, on ne sait pas quand les réglages ont été changés.
  const at = localStorage.getItem(STAMPS_KEY) === null ? '' : new Date().toISOString();
  const now = currentValues();
  const out: Prefs = {};
  for (const [k, value] of Object.entries(now)) out[k] = stamps[k]?.value === value ? stamps[k] : { value, at };
  for (const [k, old] of Object.entries(stamps)) if (!(k in now)) out[k] = old.value === null ? old : { value: null, at };
  localStorage.setItem(STAMPS_KEY, JSON.stringify(out));
  return out;
}

const isDefault = (k: string, v: PrefEntry['value']) =>
  k.startsWith(FILTER) && v === DEFAULT_MAIL_FILTERS[k.slice(FILTER.length) as keyof MailFilters];

/**
 * Le changement le plus récent gagne. Sans date des deux côtés (première synchro), un réglage choisi
 * l'emporte sur la valeur par défaut, sinon on garde celui du Drive (`b`) pour que les appareils se rejoignent.
 */
export function mergePrefs(a: Prefs, b: Prefs): Prefs {
  const out: Prefs = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = a[k];
    const y = b[k];
    if (!x || !y) out[k] = x || y;
    else if (x.at !== y.at) out[k] = x.at > y.at ? x : y;
    else out[k] = isDefault(k, y.value) ? x : y;
  }
  return out;
}

/** Applique les réglages reçus. Un réglage changé ici pendant la synchro est gardé (il partira à la suivante). */
export function applyPrefs(incoming: Prefs, write: (key: string, value: string) => void) {
  const prefs = mergePrefs(localPrefs(), incoming);
  const filters: Record<string, unknown> = { ...DEFAULT_MAIL_FILTERS };
  const names: AccountNames = {};
  // Garde l'ordre des boîtes de cet appareil : leur couleur en dépend.
  const accounts = read<string[]>(ACCOUNTS_KEY, []).filter((e) => prefs[ACCOUNT + e]?.value === true);
  for (const [k, { value }] of Object.entries(prefs)) {
    if (value === null) continue;
    if (k.startsWith(FILTER)) filters[k.slice(FILTER.length)] = value;
    else if (k.startsWith(NAME)) names[k.slice(NAME.length)] = String(value);
    else if (k.startsWith(ACCOUNT) && !accounts.includes(k.slice(ACCOUNT.length))) accounts.push(k.slice(ACCOUNT.length));
  }
  localStorage.setItem(STAMPS_KEY, JSON.stringify(prefs));
  const set = (key: string, value: unknown) => {
    const json = JSON.stringify(value);
    if (localStorage.getItem(key) !== json) write(key, json);
  };
  set(MAIL_FILTERS_KEY, filters);
  set(ACCOUNTS_KEY, accounts);
  set(ACCOUNT_NAMES_KEY, names);
}
