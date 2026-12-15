import type { CalEvent, Task } from './types';
import { addDays, toISODate } from './dates';
import { newTask } from './store';
import { detect, type Suggestion } from './suggest';
import { linksFromHtml, linksFromText, pickLinks } from './links';
import type { TaskLink } from './types';

/**
 * Connexion Google côté navigateur (Google Identity Services, « token model »).
 * Aucun serveur n'est nécessaire : le jeton reste dans ce navigateur, valable 1 heure,
 * puis l'app en redemande un.
 */
export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks.readonly',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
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

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }) => TokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
    DAYBOOST_CONFIG?: { googleClientId?: string };
  }
}

const TOKEN_KEY = 'dayboost.google.token';

export function configuredClientId(): string {
  return localStorage.getItem('dayboost.clientId') || window.DAYBOOST_CONFIG?.googleClientId || '';
}

export function storedToken(): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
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

/** Ouvre la fenêtre Google si besoin. `silent` évite l'écran de choix quand l'accord est déjà donné. */
export async function signIn(silent = false): Promise<string> {
  const clientId = configuredClientId();
  if (!clientId) throw new Error("L'identifiant Google (Client ID) n'est pas encore configuré. Va dans Réglages.");
  await loadScript();
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES.join(' '),
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || 'Connexion refusée'));
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 }));
        localStorage.setItem('dayboost.google.connected', '1');
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(e.message || 'Fenêtre Google fermée')),
    });
    client.requestAccessToken({ prompt: silent ? '' : 'consent' });
  });
}

export function signOut() {
  const t = storedToken();
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('dayboost.google.connected');
  if (t && window.google) window.google.accounts.oauth2.revoke(t);
}

async function api<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    sessionStorage.removeItem(TOKEN_KEY);
    throw new Error('Session Google expirée : reconnecte-toi.');
  }
  if (!res.ok) throw new Error(`Google a répondu ${res.status} pour ${new URL(url).pathname}`);
  return res.json() as Promise<T>;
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
}

interface GMsg {
  id: string;
  threadId: string;
  internalDate: string;
  snippet: string;
  labelIds?: string[];
  payload: { headers: { name: string; value: string }[] };
}

const header = (m: GMsg, name: string) => m.payload.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
const cleanFrom = (v: string) => v.replace(/<.*>/, '').replace(/"/g, '').trim() || v;

/**
 * Emails qui attendent quelque chose :
 * - « à répondre » : conversation importante de moins de 30 jours dont le dernier message vient de quelqu'un d'autre, reçu il y a plus d'un jour ;
 * - « en attente » : conversation où tu as écrit en dernier il y a plus de 3 jours, sans retour.
 */
export async function fetchMailFollowUps(token: string): Promise<MailItem[]> {
  const me = (await api<{ emailAddress: string }>(token, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')).emailAddress.toLowerCase();
  const queries = [
    { q: 'in:inbox is:important newer_than:30d -category:promotions -category:social', max: 25 },
    { q: 'in:sent newer_than:30d', max: 25 },
  ];
  const threadIds = new Set<string>();
  for (const { q, max } of queries) {
    const res = await api<{ threads?: { id: string }[] }>(
      token,
      `https://gmail.googleapis.com/gmail/v1/users/me/threads?${new URLSearchParams({ q, maxResults: String(max) })}`,
    );
    for (const t of res.threads || []) threadIds.add(t.id);
  }

  const items: MailItem[] = [];
  const now = Date.now();
  await Promise.all(
    [...threadIds].map(async (id) => {
      const th = await api<{ messages: GMsg[] }>(
        token,
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=To`,
      );
      const msgs = th.messages || [];
      const last = msgs[msgs.length - 1];
      if (!last) return;
      const fromMe = header(last, 'From').toLowerCase().includes(me);
      const ageDays = (now - Number(last.internalDate)) / 86400000;
      const important = msgs.some((m) => m.labelIds?.includes('IMPORTANT'));
      const inInbox = last.labelIds?.includes('INBOX');
      let kind: MailItem['kind'] | null = null;
      if (!fromMe && important && inInbox && ageDays >= 1) kind = 'a_repondre';
      if (fromMe && ageDays >= 3 && msgs.length >= 1) kind = 'en_attente';
      if (!kind) return;
      const first = msgs[0];
      items.push({
        id: last.id,
        threadId: id,
        from: kind === 'en_attente' ? `À : ${cleanFrom(header(last, 'To'))}` : cleanFrom(header(last, 'From')),
        subject: header(first, 'Subject') || '(sans objet)',
        snippet: last.snippet,
        date: new Date(Number(last.internalDate)).toISOString(),
        kind,
        link: `https://mail.google.com/mail/u/0/#all/${id}`,
      });
    }),
  );
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Emails reçus ces 7 derniers jours (boîte principale) qui parlent d'un rendez-vous daté
 * ou d'une chose à faire : Dayboost les propose comme RDV ou comme tâche.
 */
export async function fetchMailSuggestions(token: string): Promise<Suggestion[]> {
  const q = 'in:inbox newer_than:7d -category:promotions -category:social -category:forums';
  const res = await api<{ messages?: { id: string }[] }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${new URLSearchParams({ q, maxResults: '30' })}`,
  );
  const out: Suggestion[] = [];
  await Promise.all(
    (res.messages || []).map(async ({ id }) => {
      const m = await api<GMsg>(
        token,
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      );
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
  return out;
}

const decodeEntities = (s: string) =>
  s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Emails étoilés dans Gmail : ceux que tu veux suivre. */
export async function fetchStarred(token: string): Promise<MailItem[]> {
  const res = await api<{ messages?: { id: string }[] }>(
    token,
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${new URLSearchParams({ q: 'is:starred', maxResults: '30' })}`,
  );
  const items = await Promise.all(
    (res.messages || []).map(async ({ id }) => {
      const m = await api<GMsg>(
        token,
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      );
      return {
        id: m.id,
        threadId: m.threadId,
        from: cleanFrom(header(m, 'From')),
        subject: header(m, 'Subject') || '(sans objet)',
        snippet: decodeEntities(m.snippet || ''),
        date: new Date(Number(m.internalDate)).toISOString(),
        kind: 'suivi' as const,
        link: `https://mail.google.com/mail/u/0/#all/${m.threadId}`,
      };
    }),
  );
  // Une ligne par conversation, la plus récente.
  const byThread = new Map<string, MailItem>();
  for (const it of items.sort((a, b) => b.date.localeCompare(a.date))) if (!byThread.has(it.threadId)) byThread.set(it.threadId, it);
  return [...byThread.values()];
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
