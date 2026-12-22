import { AI_KEY, setAiKey } from './ai';
import { ACCOUNTS_KEY, ACCOUNT_NAMES_KEY, type AccountNames } from './google';
import { DEFAULT_MAIL_FILTERS, MAIL_FILTERS_KEY, type MailFilters } from './mailFilters';
import { DEFAULT_PREFS, PUSH_PREFS_KEY, pushPrefs } from './push';
import { THEME_KEY, themeMode } from './theme';

/**
 * Réglages partagés entre appareils : emails affichés, autres boîtes et leurs noms courts, choix de notifications,
 * report automatique, thème et clé IA.
 * Chaque réglage voyage séparément avec la date de son dernier changement : le plus récent gagne.
 * Restent propres à chaque appareil : l'accès Google de chaque boîte, l'activation des notifications,
 * et les adresses techniques (serveur, identifiant client).
 */
type PrefValue = string | number | boolean;
export interface PrefEntry {
  /** null : retiré (boîte enlevée, nom court effacé, clé IA retirée) */
  value: PrefValue | null;
  /** Moment du changement (ISO). Vide : réglage d'avant cette synchro, date inconnue. */
  at: string;
}
export type Prefs = Record<string, PrefEntry>;

/** Dernier état connu de chaque réglage sur cet appareil : ce qui en diffère vient d'être changé ici. */
const STAMPS_KEY = 'dayboost.syncedPrefs';
const FILTER = 'filter:';
const ACCOUNT = 'account:';
const NAME = 'name:';
const NOTIF = 'notif:';
const THEME = 'theme';
const CARRY = 'carryOver';
const CARRY_KEY = 'dayboost.carryOver';
export const AI_PREF = 'aiKey';

const DEFAULTS: Record<string, PrefValue> = { [THEME]: 'heure', [CARRY]: false };
for (const [k, v] of Object.entries(DEFAULT_MAIL_FILTERS)) DEFAULTS[FILTER + k] = v;
for (const [k, v] of Object.entries(DEFAULT_PREFS)) DEFAULTS[NOTIF + k] = v;
const isDefault = (k: string, v: PrefEntry['value']) => k in DEFAULTS && v === DEFAULTS[k];

const read = <T,>(k: string, d: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) || 'null') as T | null) ?? d;
  } catch {
    return d;
  }
};

function currentValues(): Record<string, PrefValue> {
  const out: Record<string, PrefValue> = { [THEME]: themeMode(), [CARRY]: read<boolean>(CARRY_KEY, false) };
  for (const [k, v] of Object.entries(pushPrefs())) out[NOTIF + k] = v;
  const ai = localStorage.getItem(AI_KEY);
  if (ai) out[AI_PREF] = ai;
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
  for (const [k, value] of Object.entries(now)) out[k] = stamps[k]?.value === value ? stamps[k] : { value, at: isDefault(k, value) && !stamps[k] ? '' : at };
  for (const [k, old] of Object.entries(stamps)) if (!(k in now)) out[k] = old.value === null ? old : { value: null, at };
  localStorage.setItem(STAMPS_KEY, JSON.stringify(out));
  return out;
}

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
  const notif: Record<string, unknown> = { ...DEFAULT_PREFS };
  const names: AccountNames = {};
  // Garde l'ordre des boîtes de cet appareil : leur couleur en dépend.
  const accounts = read<string[]>(ACCOUNTS_KEY, []).filter((e) => prefs[ACCOUNT + e]?.value === true);
  for (const [k, { value }] of Object.entries(prefs)) {
    if (value === null) continue;
    if (k.startsWith(FILTER)) filters[k.slice(FILTER.length)] = value;
    else if (k.startsWith(NOTIF)) notif[k.slice(NOTIF.length)] = value;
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
  set(CARRY_KEY, prefs[CARRY]?.value === true);
  if (JSON.stringify(pushPrefs()) !== JSON.stringify(notif)) write(PUSH_PREFS_KEY, JSON.stringify(notif));
  const theme = prefs[THEME]?.value;
  if (theme && theme !== themeMode()) write(THEME_KEY, String(theme));
  const ai = String(prefs[AI_PREF]?.value || '');
  if (ai !== (localStorage.getItem(AI_KEY) || '')) {
    // Passe par setAiKey : le modèle retenu pour l'ancienne clé est oublié aussi.
    setAiKey(ai);
    window.dispatchEvent(new CustomEvent('dayboost:local', { detail: AI_KEY }));
  }
}
