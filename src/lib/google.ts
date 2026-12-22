import type { CalEvent, Task } from './types';
import { addDays, toISODate } from './dates';
import { newTask } from './store';
import { detect, type Suggestion } from './suggest';
import { linksFromHtml, linksFromText, pickLinks } from './links';
import type { TaskLink } from './types';
import { pushServer } from './push';
import { afterSince, gmailQuery, mailFilters } from './mailFilters';

/**
 * Connexion Google côté navigateur (Google Identity Services).
 * Le jeton reste dans ce navigateur, valable 1 heure.
 * - Si le serveur de notifications (dossier worker/) a le secret Google, il garde un accès permanent
 *   (« refresh token ») et l'app renouvelle son jeton sans rien afficher.
 * - Sinon, l'app en redemande un à Google, ce qui ouvre brièvement sa fenêtre.
 */
export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks.readonly',
  'https://www.googleapis.com/auth/gmail.readonly',
];

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
  scope?: string;
}

interface TokenClient {
  requestAccessToken: (o?: { prompt?: string }) => void;
}

interface CodeResponse {
  code?: string;
  error?: string;
  error_description?: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            login_hint?: string;
            include_granted_scopes?: boolean;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }) => TokenClient;
          initCodeClient: (cfg: {
            client_id: string;
            scope: string;
            login_hint?: string;
            select_account?: boolean;
            include_granted_scopes?: boolean;
            ux_mode?: 'popup' | 'redirect';
            callback: (r: CodeResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }) => { requestCode: () => void };
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
    DAYBOOST_CONFIG?: { googleClientId?: string; pushServer?: string };
  }
}

const TOKEN_KEY = 'dayboost.google.token';
const EMAIL_KEY = 'dayboost.google.email';

export function configuredClientId(): string {
  return localStorage.getItem('dayboost.clientId') || window.DAYBOOST_CONFIG?.googleClientId || '';
}

/** Droit de modifier Gmail (archiver), demandé seulement au premier clic sur « Archiver ». */
export const GMAIL_MODIFY = 'https://www.googleapis.com/auth/gmail.modify';

export function hasScope(scope: string): boolean {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return !!raw && ((JSON.parse(raw) as { scope?: string }).scope || '').split(' ').includes(scope);
  } catch {
    return false;
  }
}

export function storedToken(): string | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const { token, exp } = JSON.parse(raw) as { token: string; exp: number };
    return Date.now() < exp - 60_000 ? token : null;
  } catch {
    return null;
  }
}

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Impossible de charger la connexion Google (pas de réseau ?)'));
    document.head.appendChild(s);
  });
}

interface Granted {
  token: string;
  exp: number;
  scope: string;
}

/** Demande un jeton à Google (fenêtre Google, ou rien de visible si l'accord est déjà donné). */
async function requestToken(scopes: string[], prompt: string, loginHint?: string): Promise<Granted> {
  const clientId = configuredClientId();
  if (!clientId) throw new Error("L'identifiant Google (Client ID) n'est pas encore configuré. Va dans Réglages.");
  await loadScript();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: scopes.join(' '),
      login_hint: loginHint,
      include_granted_scopes: true,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || 'Connexion refusée'));
        resolve({ token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000, scope: r.scope || '' });
      },
      error_callback: (e) => reject(new Error(e.message || 'Fenêtre Google fermée')),
    });
    client.requestAccessToken({ prompt });
  });
}

// ---------- Accès permanent, gardé par le serveur ----------

/** Clé (aléatoire) qui permet au serveur de redonner un jeton à cet appareil, par boîte (sans boîte : le compte principal). */
const refreshKeyName = (account?: string) => (account ? `dayboost.google.refreshKey:${account}` : 'dayboost.google.refreshKey');

/** Cette boîte peut être renouvelée sans fenêtre Google. */
export const hasSilentAccess = (account?: string) => !!localStorage.getItem(refreshKeyName(account)) && !!pushServer();

let serverCheck: { url: string; ok: Promise<boolean> } | null = null;
/** Le serveur sait-il garder un accès Google (secret configuré) ? Demandé une fois par lancement. */
function serverHasGoogle(): Promise<boolean> {
  const url = pushServer();
  if (!url) return Promise.resolve(false);
  if (serverCheck?.url !== url) {
    serverCheck = {
      url,
      ok: fetch(url + '/')
        .then((r) => r.json() as Promise<{ google?: boolean }>)
        .then((j) => !!j.google)
        .catch(() => false),
    };
  }
  return serverCheck.ok;
}

async function postServer<T>(path: string, body: unknown): Promise<{ status: number; data: T | null }> {
  const res = await fetch(pushServer() + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, data: (await res.json().catch(() => null)) as T | null };
}

interface ServerToken {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  key?: string;
  offline?: boolean;
  error?: string;
}

const fromServer = (t: ServerToken): Granted => ({ token: t.access_token!, exp: Date.now() + (t.expires_in ?? 3600) * 1000, scope: t.scope || '' });

/** Nouveau jeton sans fenêtre, si le serveur garde un accès pour cette boîte. Sinon null (la fenêtre Google prendra le relais). */
async function silentToken(account?: string): Promise<Granted | null> {
  const key = localStorage.getItem(refreshKeyName(account));
  if (!key || !pushServer()) return null;
  try {
    const { status, data } = await postServer<ServerToken>('/google/token', { key });
    // Accès retiré ou expiré : on oublie la clé, la prochaine connexion passera par la fenêtre Google.
    if (status === 401 || status === 501) localStorage.removeItem(refreshKeyName(account));
    return status === 200 && data?.access_token ? fromServer(data) : null;
  } catch {
    return null;
  }
}

/** Fenêtre Google en mode « code » : le serveur échange le code contre un jeton et garde l'accès permanent. */
async function requestCode(scopes: string[], loginHint?: string, selectAccount = false): Promise<string> {
  const clientId = configuredClientId();
  if (!clientId) throw new Error("L'identifiant Google (Client ID) n'est pas encore configuré. Va dans Réglages.");
  await loadScript();
  return new Promise((resolve, reject) => {
    window.google!.accounts.oauth2
      .initCodeClient({
        client_id: clientId,
        scope: scopes.join(' '),
        login_hint: loginHint,
        select_account: selectAccount,
        include_granted_scopes: true,
        ux_mode: 'popup',
        callback: (r) => (r.code ? resolve(r.code) : reject(new Error(r.error_description || r.error || 'Connexion refusée'))),
        error_callback: (e) => reject(new Error(e.message || 'Fenêtre Google fermée')),
      })
      .requestCode();
  });
}

/**
 * Demande l'accord à Google dans sa fenêtre. Avec le serveur, l'accès devient permanent pour cette boîte
 * (`account`, sans boîte : le compte principal). Sans serveur, comme avant : jeton d'une heure.
 */
async function authorize(scopes: string[], opts: { account?: string; loginHint?: string; prompt: string }): Promise<Granted & { key?: string }> {
  if (await serverHasGoogle()) {
    const code = await requestCode(scopes, opts.loginHint, opts.prompt === 'select_account');
    const oldKey = opts.account !== undefined || opts.prompt !== 'select_account' ? localStorage.getItem(refreshKeyName(opts.account)) : null;
    const { data } = await postServer<ServerToken>('/google/code', { code, key: oldKey || undefined });
    if (!data?.access_token) throw new Error(`Connexion Google refusée par le serveur${data?.error ? ` : ${data.error}` : ''}.`);
    const g = fromServer(data) as Granted & { key?: string };
    if (data.offline && data.key) g.key = data.key;
    return g;
  }
  return requestToken(scopes, opts.prompt, opts.loginHint);
}

const covers = (g: Granted, scopes: string[]) => scopes.every((s) => g.scope.split(' ').includes(s));

/**
 * Jeton du compte principal. D'abord sans rien afficher (accès gardé par le serveur), sinon fenêtre Google.
 * `silent` : dans la fenêtre, pas d'écran de choix quand l'accord est déjà donné.
 */
export async function signIn(silent = false, extraScopes: string[] = []): Promise<string> {
  const scopes = [...SCOPES, ...extraScopes];
  let g: (Granted & { key?: string }) | null = await silentToken();
  if (!g || !covers(g, scopes)) {
    // Ton adresse, pour que Google ne te redemande pas de choisir ton compte à chaque renouvellement.
    g = await authorize(scopes, { loginHint: localStorage.getItem(EMAIL_KEY) || undefined, prompt: silent ? '' : 'consent' });
    if (g.key) localStorage.setItem(refreshKeyName(), g.key);
  }
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: g.token, exp: g.exp, scope: g.scope }));
  localStorage.setItem('dayboost.google.connected', '1');
  return g.token;
}

/** Renouvelle le jeton sans rien afficher. null si ce n'est pas possible (il faudra la fenêtre Google). */
export async function renewSilently(account?: string): Promise<string | null> {
  const g = await silentToken(account);
  if (!g) return null;
  localStorage.setItem(account ? accountTokenKey(account) : TOKEN_KEY, JSON.stringify(g));
  return g.token;
}

/** Le serveur oublie l'accès permanent de cette boîte. `revoke` : le retire aussi chez Google, donc sur tous tes appareils. */
function forgetSilentAccess(account?: string, revoke = true) {
  const key = localStorage.getItem(refreshKeyName(account));
  localStorage.removeItem(refreshKeyName(account));
  if (key && pushServer()) void postServer('/google/forget', { key, revoke }).catch(() => {});
}

/** Déconnecte cet appareil seulement : l'accord donné à Google reste valable pour tes autres appareils. */
export function signOut() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('dayboost.google.connected');
  forgetSilentAccess(undefined, false);
  for (const a of extraAccounts()) forgetSilentAccess(a, false);
}

/** Prépare la fenêtre Google à l'avance : ouverte sans attendre au clic, elle n'est pas bloquée par le navigateur. */
export function prepareSignIn() {
  void loadScript().catch(() => {});
  void serverHasGoogle();
}

// ---------- Autres boîtes Gmail ----------
// En plus du compte principal (Agenda, Tasks, Gmail), DayBoost peut lire d'autres boîtes Gmail ou Google Workspace
// pour suivre leurs emails étoilés et liés à une tâche. Chacune a son propre jeton d'une heure, dans ce navigateur.

/** Adresses des boîtes en plus du compte principal */
export const ACCOUNTS_KEY = 'dayboost.google.accounts';
const accountTokenKey = (email: string) => `dayboost.google.token:${email}`;
const ACCOUNT_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

export function extraAccounts(): string[] {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]') as string[];
  } catch {
    return [];
  }
}

/** Adresse du compte principal (connue après la première synchro Gmail) */
export const mainEmail = () => localStorage.getItem(EMAIL_KEY)?.toLowerCase() || '';

/** Toutes tes adresses : un message écrit depuis l'une d'elles n'est jamais une « réponse ». */
export const myAddresses = () => new Set([mainEmail(), ...extraAccounts()].filter(Boolean));

function readGranted(key: string): Granted | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Granted) : null;
  } catch {
    return null;
  }
}

/** Jeton encore valable pour cette boîte (sans `account` : le compte principal). */
export function accountToken(account?: string): string | null {
  if (!account) return storedToken();
  const g = readGranted(accountTokenKey(account));
  return g && Date.now() < g.exp - 60_000 ? g.token : null;
}

/** Cette boîte a-t-elle déjà été connectée sur cet appareil ? (la liste des boîtes vient aussi de tes autres appareils) */
export const accountUsedHere = (account: string) => !!readGranted(accountTokenKey(account)) || hasSilentAccess(account);

export function accountHasScope(account: string | undefined, scope: string): boolean {
  if (!account) return hasScope(scope);
  return (readGranted(accountTokenKey(account))?.scope || '').split(' ').includes(scope);
}

function forgetToken(token: string) {
  if (readGranted(TOKEN_KEY)?.token === token) localStorage.removeItem(TOKEN_KEY);
  for (const a of extraAccounts()) if (readGranted(accountTokenKey(a))?.token === token) localStorage.removeItem(accountTokenKey(a));
}

/**
 * Ajoute une boîte : Google te fait choisir le compte, puis on lit son adresse.
 * Renvoie l'adresse (la liste des boîtes est tenue par l'app).
 */
export async function addAccount(): Promise<string> {
  const g = await authorize(ACCOUNT_SCOPES, { prompt: 'select_account' });
  const email = (await api<{ emailAddress: string }>(g.token, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')).emailAddress.toLowerCase();
  if (email === mainEmail()) {
    if (g.key) void postServer('/google/forget', { key: g.key }).catch(() => {});
    throw new Error(`${email} est déjà ton compte principal.`);
  }
  localStorage.setItem(accountTokenKey(email), JSON.stringify({ token: g.token, exp: g.exp, scope: g.scope }));
  if (g.key) localStorage.setItem(refreshKeyName(email), g.key);
  return email;
}

/** Renouvelle l'accès d'une boîte : sans rien afficher si le serveur le garde, sinon fenêtre Google brève. */
export async function renewAccount(account: string, extraScopes: string[] = [], silent = true): Promise<string> {
  const scopes = [...ACCOUNT_SCOPES, ...extraScopes];
  let g: (Granted & { key?: string }) | null = await silentToken(account);
  if (!g || !covers(g, scopes)) {
    g = await authorize(scopes, { account, loginHint: account, prompt: silent ? '' : 'consent' });
    if (g.key) localStorage.setItem(refreshKeyName(account), g.key);
  }
  localStorage.setItem(accountTokenKey(account), JSON.stringify({ token: g.token, exp: g.exp, scope: g.scope }));
  return g.token;
}

export function removeAccount(account: string) {
  const g = readGranted(accountTokenKey(account));
  localStorage.removeItem(accountTokenKey(account));
  forgetSilentAccess(account);
  if (g && window.google) window.google.accounts.oauth2.revoke(g.token);
}

/** Jeton pour cette boîte avec ces droits : celui en mémoire s'il suffit, sinon Google en redonne un. */
export async function tokenFor(account: string | undefined, scopes: string[] = []): Promise<string> {
  const t = accountToken(account);
  const ok = scopes.every((s) => accountHasScope(account, s));
  if (t && ok) return t;
  if (!account) return signIn(ok, scopes);
  return renewAccount(account, scopes, ok);
}

/** Lien Gmail web d'une conversation, dans la bonne boîte. */
export const threadLink = (threadId: string, account?: string) =>
  account ? `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account)}#all/${threadId}` : `https://mail.google.com/mail/u/0/#all/${threadId}`;

/**
 * Lien « Ouvrir » d'un email : sur Android, il lance l'app Gmail plutôt que le navigateur.
 * On demande à Android d'ouvrir l'app elle-même (comme son icône) : un lien mail.google.com, même adressé à l'app,
 * n'est pas reconnu par Gmail et finissait dans le navigateur. Google ne permet pas d'ouvrir un email précis
 * dans l'app : elle s'ouvre sur sa boîte de réception. Sans l'app, le navigateur ouvre l'email.
 */
export function gmailHref(link: string): string {
  if (!/Android/i.test(navigator.userAgent) || !/^https:\/\/mail\.google\.com\//.test(link)) return link;
  return `intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.google.android.gm;S.browser_fallback_url=${encodeURIComponent(link)};end`;
}

/** Attributs d'un lien vers un email : nouvel onglet sur ordinateur, app Gmail sur Android (sans onglet vide). */
export function gmailLinkProps(link: string): { href: string; target?: string; rel?: string } {
  const href = gmailHref(link);
  return href.startsWith('intent:') ? { href } : { href, target: '_blank', rel: 'noreferrer' };
}

/** Noms courts choisis pour chaque boîte (« Karma », « Ouiliving », « Elias »), par adresse */
export const ACCOUNT_NAMES_KEY = 'dayboost.google.accountNames';
export type AccountNames = Record<string, string>;

const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w);

/** Nom proposé avant que tu en choisisses un : le domaine d'une adresse pro, sinon le début de l'adresse Gmail. */
export function defaultAccountName(email: string): string {
  const [local, domain = ''] = email.split('@');
  if (domain && !/^(gmail|googlemail)\./.test(domain)) return cap(domain.split('.')[0]);
  return cap(local.split(/[._+-]/)[0] || local);
}

function readNames(): AccountNames {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_NAMES_KEY) || '{}') as AccountNames;
  } catch {
    return {};
  }
}

/** Nom court d'une boîte (sans `account` : le compte principal). */
export function accountLabel(account?: string, names: AccountNames = readNames()): string {
  const email = account ?? mainEmail();
  if (!email) return 'Principal';
  return names[email]?.trim() || defaultAccountName(email);
}

// Google limite le nombre d'appels simultanés (Gmail répond 403 « rateLimitExceeded » au-delà) :
// on en fait au plus 6 à la fois, et on réessaie après une courte pause si Google demande de ralentir.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_PARALLEL = 4;
const MIN_GAP_MS = 50; // au plus ~20 appels par seconde, sous la limite Gmail
let lastStart = 0;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  running++;
  const wait = lastStart + MIN_GAP_MS - Date.now();
  lastStart = Math.max(Date.now(), lastStart + MIN_GAP_MS);
  if (wait > 0) await sleep(wait);
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}
export async function api<T>(token: string, url: string, init?: { method: string; body: unknown }): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await slot(() =>
      fetch(url, {
        method: init?.method,
        headers: { Authorization: `Bearer ${token}`, ...(init ? { 'Content-Type': 'application/json' } : {}) },
        body: init ? JSON.stringify(init.body) : undefined,
      }),
    );
    if (res.status === 401) {
      forgetToken(token);
      throw new Error('Session Google expirée : reconnecte-toi.');
    }
    if (res.ok) return res.json() as Promise<T>;
    const err = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
    const reason = err?.error?.errors?.[0]?.reason || '';
    const message = err?.error?.message || '';
    const tooFast = res.status === 429 || /rateLimit|quota|concurrent/i.test(reason + ' ' + message);
    if (tooFast && attempt < 6) {
      const after = Number(res.headers.get('Retry-After')) * 1000;
      await sleep(after || 1500 * 2 ** attempt + Math.random() * 500);
      continue;
    }
    if (res.status === 403 && /insufficient|scope/i.test(reason + ' ' + message))
      throw new Error("Autorisation Google manquante : clique sur « Déconnecter » puis reconnecte-toi en cochant toutes les cases.");
    throw new Error(`Google a répondu ${res.status} pour ${new URL(url).pathname}${message ? ` (${message})` : ''}`);
  }
}

// ---------- Google Agenda ----------

interface GEvent {
  id: string;
  summary?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  location?: string;
  description?: string;
  htmlLink?: string;
  status?: string;
}

/** Rendez-vous de l'agenda principal, d'hier à dans 14 jours. */
export async function fetchEvents(token: string): Promise<CalEvent[]> {
  const from = addDays(new Date(), -1);
  from.setHours(0, 0, 0, 0);
  const to = addDays(new Date(), 14);
  const params = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  });
  const data = await api<{ items: GEvent[]; summary: string }>(
    token,
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
  );
  return (data.items || [])
    .filter((e) => e.status !== 'cancelled')
    .map((e) => ({
      id: e.id,
      title: e.summary || '(sans titre)',
      start: e.start.dateTime || e.start.date || '',
      end: e.end.dateTime || e.end.date || '',
      allDay: !e.start.dateTime,
      location: e.location,
      description: e.description,
      link: e.htmlLink,
      calendar: data.summary,
    }));
}

// ---------- Google Tasks ----------

interface GTaskList { id: string; title: string }
interface GTask { id: string; title: string; notes?: string; due?: string; status: 'needsAction' | 'completed'; deleted?: boolean; hidden?: boolean }

/** Tâches Google (celles créées depuis Gmail ou Agenda), converties en tâches Dayboost. */
export async function fetchGoogleTasks(token: string): Promise<Task[]> {
  const lists = await api<{ items?: GTaskList[] }>(token, 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100');
  const out: Task[] = [];
  for (const list of lists.items || []) {
    const params = new URLSearchParams({ showCompleted: 'true', showHidden: 'false', maxResults: '100' });
    const data = await api<{ items?: GTask[] }>(token, `https://tasks.googleapis.com/tasks/v1/lists/${list.id}/tasks?${params}`);
    for (const t of data.items || []) {
      if (t.deleted || !t.title?.trim()) continue;
      out.push(
        newTask({
          // Même identifiant sur tous tes appareils, pour ne pas créer de doublons à la synchro.
          id: `gt-${t.id}`,
          title: t.title,
          notes: t.notes || '',
          date: t.due ? t.due.slice(0, 10) : undefined,
          status: t.status === 'completed' ? 'fait' : 'a_faire',
          category: list.title === 'My Tasks' || list.title === 'Mes tâches' ? 'Google Tasks' : list.title,
          source: { kind: 'gtask', id: t.id, listId: list.id, listTitle: list.title },
        }),
      );
    }
  }
  return out;
}

// ---------- Gmail ----------

export interface MailItem {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  snippet: string;
  date: string; // ISO
  kind: 'a_repondre' | 'en_attente' | 'suivi';
  link: string;
  /** Emails à suivre : dernier message de la conversation, arrivé après l'email étoilé et pas écrit par toi */
  reply?: MailReply;
  /** Boîte d'où vient l'email, quand ce n'est pas le compte principal */
  account?: string;
}

export interface MailReply {
  id: string;
  from: string;
  snippet: string;
  date: string; // ISO
}

interface GMsg {
  id: string;
  threadId: string;
  internalDate: string;
  snippet: string;
  labelIds?: string[];
  payload: { headers: { name: string; value: string }[] };
}

// Un email ne change pas : on garde ses en-têtes pour ne pas les redemander à chaque synchro.
const MSG_CACHE = 'dayboost.cache.gmailMessages';
const msgCache: Record<string, GMsg> = (() => {
  try {
    return JSON.parse(localStorage.getItem(MSG_CACHE) || '{}');
  } catch {
    return {};
  }
})();
function saveMsgCache() {
  const keys = Object.keys(msgCache);
  for (const k of keys.slice(0, Math.max(0, keys.length - 600))) delete msgCache[k];
  try {
    localStorage.setItem(MSG_CACHE, JSON.stringify(msgCache));
  } catch {
    /* stockage plein : tant pis pour le cache */
  }
}
async function getMeta(token: string, id: string, headers: string[]): Promise<GMsg> {
  const key = `${id}|${headers.join(',')}`;
  if (msgCache[key]) return msgCache[key];
  const m = await api<GMsg>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&${headers.map((h) => `metadataHeaders=${h}`).join('&')}`,
  );
  msgCache[key] = m;
  return m;
}

// Une conversation ne change que si son historyId change.
const threadCache: Record<string, GMsg[]> = {};
async function getThread(token: string, id: string, historyId: string, headers: string[]): Promise<GMsg[]> {
  const key = `${id}|${historyId}`;
  if (threadCache[key]) return threadCache[key];
  const th = await api<{ messages?: GMsg[] }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}?format=metadata&${headers.map((h) => `metadataHeaders=${h}`).join('&')}`,
  );
  return (threadCache[key] = th.messages || []);
}

const header = (m: GMsg, name: string) => m.payload.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const cleanFrom = (v: string) => v.replace(/<.*>/, '').replace(/"/g, '').trim() || v;

const emailOf = (v: string) => (v.match(/<([^>]+)>/)?.[1] || v).trim().toLowerCase();
const AUTO_SENDER = /no-?reply|ne-?pas-?repondre|do-?not-?reply|notification|newsletter|mailer|bounce|automated|alert|info@|news@|hello@|bonjour@|contact@|service-?client|marketing/;
const AUTO_LABELS = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS'];

/** Email envoyé par un robot (newsletter, facture, confirmation…) : rien à répondre. */
function isAutomatic(m: GMsg) {
  if (header(m, 'List-Unsubscribe') || header(m, 'List-Id')) return true;
  if (/bulk|list|junk/i.test(header(m, 'Precedence'))) return true;
  if (header(m, 'Auto-Submitted') && header(m, 'Auto-Submitted') !== 'no') return true;
  if (m.labelIds?.some((l) => AUTO_LABELS.includes(l))) return true;
  return AUTO_SENDER.test(emailOf(header(m, 'From')));
}

/**
 * Emails qui attendent quelque chose, sur les 14 derniers jours :
 * - « à répondre » : le dernier message vient d'une vraie personne à qui tu as déjà écrit, il est encore dans ta boîte et date d'au moins 1 jour ;
 * - « en attente » : tu as écrit en dernier à quelqu'un d'autre que toi il y a plus de 3 jours, sans retour.
 * Quand tu réponds depuis Gmail, la conversation quitte « à répondre » à la synchro suivante.
 */
export async function fetchMailFollowUps(token: string): Promise<MailItem[]> {
  const me = (await api<{ emailAddress: string }>(token, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')).emailAddress.toLowerCase();
  localStorage.setItem(EMAIL_KEY, me);
  // Réglages › Emails : ce que tu as coché, et la date de début.
  const f = mailFilters();
  const queries = [
    ...(f.toReply ? [{ q: `in:inbox newer_than:14d -category:promotions -category:social -category:updates -category:forums ${gmailQuery(f)}`.trim(), max: 30 }] : []),
    ...(f.waiting ? [{ q: `in:sent newer_than:14d ${gmailQuery(f, { important: false })}`.trim(), max: 25 }] : []),
  ];
  const threadIds = new Map<string, string>();
  for (const { q, max } of queries) {
    const res = await api<{ threads?: { id: string; historyId: string }[] }>(
      token,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?${new URLSearchParams({ q, maxResults: String(max) })}`,
    );
    for (const t of res.threads || []) threadIds.set(t.id, t.historyId);
  }

  // Tu as déjà écrit à cette personne ? (gardé en mémoire pour ne pas redemander à chaque synchro)
  const known: Record<string, boolean> = JSON.parse(localStorage.getItem('dayboost.knownContacts') || '{}');
  const isKnown = async (addr: string) => {
    if (known[addr]) return true;
    const r = await api<{ messages?: unknown[] }>(
      token,
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${new URLSearchParams({ q: `in:sent to:${addr}`, maxResults: '1' })}`,
    );
    if (r.messages?.length) known[addr] = true;
    return !!r.messages?.length;
  };

  const headers = ['From', 'Subject', 'To', 'Cc', 'List-Unsubscribe', 'List-Id', 'Precedence', 'Auto-Submitted'];
  const items: MailItem[] = [];
  const now = Date.now();
  await Promise.all(
    [...threadIds].map(async ([id, historyId]) => {
      const msgs = await getThread(token, id, historyId, headers);
      const last = msgs[msgs.length - 1];
      if (!last) return;
      const from = emailOf(header(last, 'From'));
      const fromMe = from === me;
      const ageDays = (now - Number(last.internalDate)) / 86400000;
      let kind: MailItem['kind'] | null = null;
      if (!afterSince(new Date(Number(last.internalDate)).toISOString(), f)) return;
      if (f.toReply && !fromMe && last.labelIds?.includes('INBOX') && ageDays >= 1 && !isAutomatic(last) && (!f.knownOnly || (await isKnown(from)))) kind = 'a_repondre';
      if (f.waiting && fromMe && ageDays >= 3) {
        const to = `${header(last, 'To')},${header(last, 'Cc')}`.split(',').map(emailOf).filter(Boolean);
        if (to.some((a) => a !== me)) kind = 'en_attente';
      }
      if (!kind) return;
      items.push({
        id: last.id,
        threadId: id,
        from: kind === 'en_attente' ? `À : ${cleanFrom(header(last, 'To'))}` : cleanFrom(header(last, 'From')),
        subject: header(msgs[0], 'Subject') || '(sans objet)',
        snippet: last.snippet,
        date: new Date(Number(last.internalDate)).toISOString(),
        kind,
        link: `https://mail.google.com/mail/u/0/#all/${id}`,
      });
    }),
  );
  localStorage.setItem('dayboost.knownContacts', JSON.stringify(known));
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/** Archive une conversation dans Gmail (elle quitte la boîte de réception, rien n'est supprimé). */
export async function archiveThread(token: string, threadId: string, removeLabelIds: string[] = ['INBOX']) {
  await api(token, `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}/modify`, {
    method: 'POST',
    body: { removeLabelIds },
  });
}

/**
 * Emails reçus ces 7 derniers jours (boîte principale) qui parlent d'un rendez-vous daté
 * ou d'une chose à faire : Dayboost les propose comme RDV ou comme tâche.
 */
export async function fetchMailSuggestions(token: string): Promise<Suggestion[]> {
  const f = mailFilters();
  if (!f.suggestions) return [];
  const q = `in:inbox newer_than:7d -category:promotions -category:social -category:forums ${gmailQuery(f)}`.trim();
  const res = await api<{ messages?: { id: string }[] }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${new URLSearchParams({ q, maxResults: '30' })}`,
  );
  const out: Suggestion[] = [];
  await Promise.all(
    (res.messages || []).map(async ({ id }) => {
      const m = await getMeta(token, id, ['From', 'Subject']);
      const subject = header(m, 'Subject') || '(sans objet)';
      const snippet = decodeEntities(m.snippet || '');
      const found = detect(subject, snippet, new Date(Number(m.internalDate)));
      if (!found) return;
      out.push({
        id: m.id,
        threadId: m.threadId,
        kind: found.kind,
        title: subject.replace(/^((re|tr|fwd?|fw)\s*:\s*)+/i, '').trim() || subject,
        from: cleanFrom(header(m, 'From')),
        snippet,
        date: found.date,
        time: 'time' in found ? found.time : undefined,
        link: `https://mail.google.com/mail/u/0/#all/${m.threadId}`,
      });
    }),
  );
  saveMsgCache();
  return out;
}

const decodeEntities = (s: string) =>
  s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * Emails étoilés dans Gmail : ceux que tu veux suivre. Une ligne par conversation (le dernier message étoilé),
 * avec la réponse arrivée depuis, s'il y en a une : le dernier message de la conversation, écrit par quelqu'un d'autre que toi.
 */
export async function fetchStarred(token: string, account?: string): Promise<MailItem[]> {
  if (!account && !mainEmail()) {
    const me = (await api<{ emailAddress: string }>(token, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')).emailAddress.toLowerCase();
    localStorage.setItem(EMAIL_KEY, me);
  }
  const mine = myAddresses();
  const f = mailFilters();
  if (!f.starred) return [];
  const res = await api<{ threads?: { id: string; historyId: string }[] }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads?${new URLSearchParams({ q: `is:starred newer_than:1y ${gmailQuery(f, { important: false })}`.trim(), maxResults: '30' })}`,
  );
  const items = await Promise.all(
    (res.threads || []).map(async ({ id, historyId }): Promise<MailItem | null> => {
      const msgs = (await getThread(token, id, historyId, ['From', 'Subject'])).filter((m) => !m.labelIds?.includes('DRAFT'));
      const starred = msgs.filter((m) => m.labelIds?.includes('STARRED'));
      const m = starred[starred.length - 1];
      if (!m) return null;
      const last = msgs[msgs.length - 1];
      const reply =
        last && last.id !== m.id && Number(last.internalDate) > Number(m.internalDate) && !mine.has(emailOf(header(last, 'From')))
          ? { id: last.id, from: cleanFrom(header(last, 'From')), snippet: decodeEntities(last.snippet || ''), date: new Date(Number(last.internalDate)).toISOString() }
          : undefined;
      return {
        id: m.id,
        threadId: id,
        from: cleanFrom(header(m, 'From')),
        subject: header(m, 'Subject') || header(msgs[0], 'Subject') || '(sans objet)',
        snippet: decodeEntities(m.snippet || ''),
        date: new Date(Number(m.internalDate)).toISOString(),
        kind: 'suivi' as const,
        link: threadLink(id, account),
        account,
        reply,
      };
    }),
  );
  return items.filter((x): x is MailItem => !!x).sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Conversations liées à une tâche sans être étoilées (« Email lié » d'une tâche) : on regarde leur dernier message.
 * S'il vient de quelqu'un d'autre que toi, il est donné comme réponse ; l'app ignore celui qu'elle voit au moment du lien.
 */
export async function fetchLinkedThreads(token: string, threadIds: string[], account?: string): Promise<MailItem[]> {
  const mine = myAddresses();
  const items = await Promise.all(
    threadIds.slice(0, 40).map(async (id): Promise<MailItem | null> => {
      const th = await api<{ messages?: GMsg[] }>(
        token,
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      ).catch(() => null);
      const msgs = (th?.messages || []).filter((m) => !m.labelIds?.includes('DRAFT'));
      const last = msgs[msgs.length - 1];
      if (!last) return null;
      const fromMe = mine.has(emailOf(header(last, 'From')));
      const date = new Date(Number(last.internalDate)).toISOString();
      return {
        id: last.id,
        threadId: id,
        from: cleanFrom(header(msgs[0], 'From')),
        subject: header(msgs[0], 'Subject') || '(sans objet)',
        snippet: decodeEntities(last.snippet || ''),
        date,
        kind: 'suivi' as const,
        link: threadLink(id, account),
        account,
        reply: fromMe ? undefined : { id: last.id, from: cleanFrom(header(last, 'From')), snippet: decodeEntities(last.snippet || ''), date },
      };
    }),
  );
  return items.filter((x): x is MailItem => !!x);
}

interface GPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GPart[];
}

const b64 = (data: string) => {
  const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

function bodies(part: GPart, out: { html: string[]; text: string[] }) {
  if (part.body?.data) {
    if (part.mimeType === 'text/html') out.html.push(b64(part.body.data));
    else if (part.mimeType === 'text/plain') out.text.push(b64(part.body.data));
  }
  for (const p of part.parts || []) bodies(p, out);
  return out;
}

/** Retire l'historique cité (« Le … a écrit : », lignes « > », message transféré…) pour garder le nouveau texte. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (
      /^(le|on)\s.{0,200}(a écrit|wrote)\s*:?$/i.test(l) ||
      /^-{2,}\s*(original message|message d'origine|forwarded message|message transféré)/i.test(l) ||
      /^(de|from)\s*:\s.+@/i.test(l)
    )
      break;
    if (l.startsWith('>')) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Texte du message (sans pièces jointes ni historique), coupé vers 2 pages. */
export async function fetchMessageText(token: string, id: string, max = 6000): Promise<string> {
  const m = await api<{ payload: GPart }>(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
  const { html, text } = bodies(m.payload, { html: [], text: [] });
  let body = text.join('\n');
  if (!body.trim() && html.length) {
    const doc = new DOMParser().parseFromString(html.join('\n'), 'text/html');
    doc.querySelectorAll('style,script,blockquote,.gmail_quote').forEach((n) => n.remove());
    body = (doc.body as HTMLElement).innerText || doc.body.textContent || '';
  }
  const clean = stripQuoted(body);
  return clean.length > max ? clean.slice(0, max) + ' […]' : clean;
}

/** Liens utiles du dernier message reçu d'une conversation (signer, payer, consulter…). */
export async function fetchThreadLinks(token: string, threadId: string): Promise<TaskLink[]> {
  const th = await api<{ messages?: (GMsg & { payload: GPart & GMsg['payload'] })[] }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`,
  );
  const msgs = th.messages || [];
  // Du plus récent au plus ancien, on prend le premier message qui contient des liens utiles.
  for (const m of [...msgs].reverse()) {
    const { html, text } = bodies(m.payload, { html: [], text: [] });
    const raw = html.length ? html.flatMap(linksFromHtml) : text.flatMap(linksFromText);
    const links = pickLinks(raw);
    if (links.length) return links;
  }
  return [];
}

export interface MailForSummary {
  threadId: string;
  subject: string;
  from: string;
  messages: { from: string; date: string; text: string; files: string[] }[];
}

type FullMsg = GMsg & { payload: GPart & GMsg['payload'] & { filename?: string } };

function fileNames(part: GPart & { filename?: string }, out: string[] = []) {
  if (part.filename) out.push(part.filename);
  for (const p of part.parts || []) fileNames(p, out);
  return out;
}

function plainText(part: GPart): string {
  const { html, text } = bodies(part, { html: [], text: [] });
  let body = text.join('\n');
  if (!body.trim() && html.length) {
    const doc = new DOMParser().parseFromString(html.join('\n'), 'text/html');
    doc.querySelectorAll('style,script,blockquote,.gmail_quote').forEach((n) => n.remove());
    body = (doc.body as HTMLElement).innerText || doc.body.textContent || '';
  }
  return stripQuoted(body);
}

/** Conversation Gmail à résumer : chaque message (texte sans historique cité, coupé), avec le nom de ses pièces jointes. */
export async function fetchMailForSummary(token: string, ref: { kind: 'thread' | 'message'; id: string }): Promise<MailForSummary> {
  const url = (id: string) => `https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}?format=full`;
  let th: { id: string; messages?: FullMsg[] } | null = null;
  if (ref.kind === 'thread') th = await api<{ id: string; messages?: FullMsg[] }>(token, url(ref.id)).catch(() => null);
  if (!th) {
    // Lien vers un seul message (ou ancien id) : on retrouve sa conversation.
    const m = await api<{ threadId: string }>(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${ref.id}?format=minimal`).catch(() => {
      throw new Error("Email introuvable : vérifie que le lien vient bien d'une boîte connectée à DayBoost.");
    });
    th = await api<{ id: string; messages?: FullMsg[] }>(token, url(m.threadId));
  }
  const msgs = (th.messages || []).filter((m) => !m.labelIds?.includes('DRAFT'));
  const header = (m: GMsg, name: string) => m.payload.headers.find((h) => h.name.toLowerCase() === name)?.value || '';
  const who = (v: string) => v.replace(/<[^>]+>/, '').replace(/"/g, '').trim() || v;
  // On garde les 8 derniers messages, environ 12 000 caractères en tout.
  const last = msgs.slice(-8);
  const per = Math.max(1200, Math.floor(12000 / Math.max(1, last.length)));
  return {
    threadId: th.id,
    subject: msgs[0] ? header(msgs[0], 'subject') : '',
    from: msgs[0] ? who(header(msgs[0], 'from')) : '',
    messages: last.map((m) => {
      const text = plainText(m.payload);
      return {
        from: who(header(m, 'from')),
        date: new Date(Number(m.internalDate)).toISOString().slice(0, 16).replace('T', ' '),
        text: text.length > per ? text.slice(0, per) + ' […]' : text,
        files: fileNames(m.payload),
      };
    }),
  };
}

/**
 * Comme fetchMailForSummary, mais cherche l'email dans la bonne boîte : celle donnée, celle écrite dans le lien
 * (…?authuser=adresse), sinon le compte principal puis chaque autre boîte connectée.
 */
export async function fetchMailAnyAccount(
  ref: { kind: 'thread' | 'message'; id: string },
  account?: string,
  link?: string,
): Promise<{ mail: MailForSummary; account?: string }> {
  let fromLink: string | undefined;
  try {
    const u = link ? new URL(link).searchParams.get('authuser') : null;
    if (u?.includes('@')) fromLink = u.toLowerCase();
  } catch {
    /* pas une adresse */
  }
  const known = new Set(extraAccounts());
  const first = account ?? (fromLink && known.has(fromLink) ? fromLink : undefined);
  const order = first !== undefined ? [first] : [undefined, ...known];
  let lastError: Error | null = null;
  for (const acc of order) {
    // En cherchant dans toutes les boîtes, on saute celles dont l'accès a expiré (pas de fenêtre Google en rafale).
    if (order.length > 1 && acc && !accountToken(acc)) continue;
    try {
      const token = await tokenFor(acc);
      return { mail: await fetchMailForSummary(token, ref), account: acc };
    } catch (e) {
      lastError = e as Error;
    }
  }
  throw order.length > 1 ? new Error("Email introuvable dans tes boîtes connectées : vérifie que sa boîte est ajoutée dans Réglages > Comptes.") : lastError!;
}

// ---------- Google Drive ----------

export interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
  webViewLink?: string;
  iconLink?: string;
}

export async function fetchRecentFiles(token: string): Promise<DriveFile[]> {
  const params = new URLSearchParams({
    orderBy: 'modifiedByMeTime desc',
    pageSize: '8',
    q: 'trashed = false and mimeType != "application/vnd.google-apps.folder"',
    fields: 'files(id,name,modifiedTime,webViewLink,iconLink)',
  });
  const data = await api<{ files?: DriveFile[] }>(token, `https://www.googleapis.com/drive/v3/files?${params}`);
  return data.files || [];
}

export const todayKey = () => toISODate(new Date());
