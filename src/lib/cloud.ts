import { plannedOn } from './program';
import { AI_KEY } from './ai';
import { api, hasScope, mainEmail, signOut } from './google';
import { AI_PREF, applyPrefs, localPrefs, mergePrefs, type Prefs } from './syncedPrefs';
import type { Task } from './types';

/**
 * Compte DayBoost : l'adresse Google avec laquelle tu te connectes. Tes données suivent ce compte, pas l'appareil.
 * Elles sont gardées dans un dossier caché de ton Google Drive (« appDataFolder ») :
 * seul DayBoost peut le lire, il n'apparaît pas dans ton Drive. Pas de serveur.
 * Ensuite, chaque appareil fusionne : pour une même tâche, la version modifiée en dernier gagne,
 * et une tâche supprimée sur un appareil disparaît aussi sur l'autre.
 */
export const DRIVE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
const FILE = 'dayboost-data.json';
export const ENABLED = 'dayboost.cloud.enabled';
const LAST = 'dayboost.cloud.lastSync';
/** Adresse du compte à qui appartiennent les données de cet appareil */
export const OWNER = 'dayboost.account';
/** Modifications qui n'ont pas pu partir avant une déconnexion : reprises à la prochaine connexion de ce compte. */
const PENDING = 'dayboost.pending:';
export const TASKS_KEY = 'dayboost.tasks.v1';
export const DELETED_TASKS = 'dayboost.deletedTasks';

/** Listes partagées entre appareils (on fait l'union) */
const SETS = ['dayboost.deletedSources', 'dayboost.mails.hidden', 'dayboost.suggestions.handled', 'dayboost.mails.repliesSeen'];

interface CloudData {
  version: 1;
  savedAt: string;
  tasks: Task[];
  deletedTasks: Record<string, string>;
  sets: Record<string, string[]>;
  /** Clé IA, là où les anciennes versions la lisent (les réglages sont maintenant dans `prefs`) */
  values: Record<string, string>;
  /** Réglages partagés, datés un par un (absent des données écrites par une ancienne version) */
  prefs?: Prefs;
}

export const cloudEnabled = () => localStorage.getItem(ENABLED) === '1';
export const cloudLastSync = () => localStorage.getItem(LAST);
/** Les données d'avant les comptes appartiennent au dernier compte Google connecté ici. */
export const accountOwner = () => localStorage.getItem(OWNER) || mainEmail();

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};

/** Écrit dans le navigateur et prévient l'app pour qu'elle se mette à jour. */
function write(key: string, value: string | null) {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
  window.dispatchEvent(new CustomEvent('dayboost:local', { detail: key }));
}

const oldValues = (p: Prefs) => ({ [AI_KEY]: String(p[AI_PREF]?.value || '') });
/** Réglages d'un enregistrement ; écrit par une ancienne version, il n'a que la clé IA. */
const remotePrefs = (d: CloudData): Prefs => d.prefs || (d.values?.[AI_KEY] ? { [AI_PREF]: { value: d.values[AI_KEY], at: '' } } : {});

function snapshot(): CloudData {
  const prefs = mergePrefs(localPrefs(), {});
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    // Les tâches d'exemple restent sur chaque appareil, elles ne voyagent pas.
    tasks: read<Task[]>(TASKS_KEY, []).filter((t) => !t.sample),
    deletedTasks: read<Record<string, string>>(DELETED_TASKS, {}),
    sets: Object.fromEntries(SETS.map((k) => [k, read<string[]>(k, [])])),
    values: oldValues(prefs),
    prefs,
  };
}

/** Remplace les données de cet appareil par celles reçues. */
function apply(d: CloudData, dropSamples = false) {
  const samples = dropSamples ? [] : read<Task[]>(TASKS_KEY, []).filter((t) => t.sample);
  write(TASKS_KEY, JSON.stringify([...d.tasks, ...samples.filter((s) => !d.deletedTasks[s.id])]));
  write(DELETED_TASKS, JSON.stringify(d.deletedTasks));
  for (const k of SETS) write(k, JSON.stringify(d.sets[k] || []));
  applyPrefs(remotePrefs(d), write);
}

export function merge(a: CloudData, b: CloudData): CloudData {
  const deletedTasks = { ...a.deletedTasks };
  for (const [id, at] of Object.entries(b.deletedTasks)) if (!deletedTasks[id] || deletedTasks[id] < at) deletedTasks[id] = at;
  const byId = new Map<string, Task>();
  for (const t of [...a.tasks, ...b.tasks]) {
    const cur = byId.get(t.id);
    if (!cur || cur.updatedAt < t.updatedAt) byId.set(t.id, t);
  }
  // Une tâche Google Tasks importée sur deux appareils (avant la synchro) : on n'en garde qu'une.
  const bySource = new Map<string, Task>();
  for (const t of byId.values()) {
    if (!t.source) continue;
    const cur = bySource.get(t.source.id);
    if (!cur || cur.updatedAt < t.updatedAt) bySource.set(t.source.id, t);
  }
  const tasks = [...byId.values()].filter(
    (t) => (!t.source || bySource.get(t.source.id) === t) && (!deletedTasks[t.id] || deletedTasks[t.id] < t.updatedAt),
  );
  // Garde l'ordre de « a » (cet appareil), les nouvelles tâches en tête.
  const order = new Map(a.tasks.map((t, i) => [t.id, i]));
  tasks.sort((x, y) => (order.get(x.id) ?? -1) - (order.get(y.id) ?? -1));
  const sets: Record<string, string[]> = {};
  for (const k of SETS) sets[k] = [...new Set([...(a.sets[k] || []), ...(b.sets[k] || [])])].slice(-2000);
  const prefs = mergePrefs(remotePrefs(a), remotePrefs(b));
  return { version: 1, savedAt: new Date().toISOString(), tasks, deletedTasks, sets, values: oldValues(prefs), prefs };
}

// ---------- Google Drive (dossier caché de l'app) ----------

async function drive<T>(token: string, url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers || {}) } });
  if (res.status === 401) throw new Error('Session Google expirée : reconnecte-toi.');
  if (res.status === 403) throw new Error("Autorisation Drive manquante : reconnecte-toi dans Réglages › Comptes.");
  if (!res.ok) throw new Error(`Google Drive a répondu ${res.status}`);
  return (res.status === 204 ? null : res.json()) as Promise<T>;
}

async function findFileMeta(token: string): Promise<{ id: string; modifiedTime: string } | null> {
  const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name='${FILE}'`, fields: 'files(id,modifiedTime)', pageSize: '1' });
  const r = await drive<{ files?: { id: string; modifiedTime: string }[] }>(token, `https://www.googleapis.com/drive/v3/files?${q}`);
  return r.files?.[0] || null;
}
async function findFile(token: string): Promise<string | null> {
  return (await findFileMeta(token))?.id || null;
}

async function download(token: string, id: string): Promise<CloudData> {
  return drive<CloudData>(token, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
}

async function upload(token: string, id: string | null, data: CloudData) {
  const body = JSON.stringify(data);
  if (id) {
    await drive(token, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    return;
  }
  const boundary = 'dayboost' + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name: FILE, parents: ['appDataFolder'] });
  const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  await drive(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
}

// ---------- Compte ----------

/** Ce qui reste sur l'appareil quand on change de compte : tout le reste appartient au compte. */
const DEVICE_KEYS = ['dayboost.clientId', 'dayboost.pushServer', 'dayboost.pushSub', 'dayboost.seeded'];

/** Met de côté ce qui n'a pas pu être envoyé dans le compte. */
function stash(owner: string) {
  if (!owner) return;
  const before = read<CloudData | null>(PENDING + owner, null);
  localStorage.setItem(PENDING + owner, JSON.stringify(before ? merge(snapshot(), before) : snapshot()));
}

/** Retire de cet appareil les données du compte. La page doit être rechargée juste après. */
function clearDevice(keep: string[] = []) {
  for (const k of Object.keys(localStorage))
    if (k.startsWith('dayboost.') && !DEVICE_KEYS.includes(k) && !keep.includes(k) && !k.startsWith(PENDING)) localStorage.removeItem(k);
}

async function emailOf(token: string): Promise<string> {
  const gmail = await api<{ emailAddress: string }>(token, 'https://gmail.googleapis.com/gmail/v1/users/me/profile').catch(() => null);
  const email = gmail?.emailAddress ?? (await drive<{ user: { emailAddress: string } }>(token, 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).user.emailAddress;
  return email.toLowerCase();
}

let checked = { token: '', email: '' };
/** Adresse du compte de ce jeton (demandée une fois par jeton). */
async function identify(token: string): Promise<string> {
  if (checked.token !== token) checked = { token, email: await emailOf(token) };
  return checked.email;
}

/** Même tâche saisie à la main sur deux appareils avant le compte : identique en tout point, on n'en garde qu'une. */
const sameTask = (t: Task) => JSON.stringify([t.title.trim(), t.status, t.date, t.time, t.deadline, t.priority, t.category, t.notes, t.steps.map((s) => [s.title, s.done, s.date]), t.mail?.threadId, t.program?.days.map((_, i) => plannedOn(t, i).map((p) => [p.step.title, p.when]))]);

/**
 * À appeler avec un jeton du compte principal avant de lire quoi que ce soit. Si les données d'ici sont celles d'un autre
 * compte, elles sont mises de côté et l'appareil repart avec le nouveau (« switched » : recharger la page).
 */
export async function claimDevice(token: string): Promise<'ok' | 'switched'> {
  const email = await identify(token);
  const owner = accountOwner();
  if (owner && owner !== email) {
    await running?.catch(() => {});
    stash(owner);
    clearDevice(['dayboost.google.token', 'dayboost.google.connected', 'dayboost.google.refreshKey']);
    localStorage.setItem(OWNER, email);
    return 'switched';
  }
  localStorage.setItem(OWNER, email);
  return 'ok';
}

/** Première connexion de cet appareil : ses données et celles du compte sont réunies. Ensuite, `syncCloud` suffit. */
export async function linkAccount(token: string): Promise<void> {
  const email = await identify(token);
  const pending = read<CloudData | null>(PENDING + email, null);
  if (!hasScope(DRIVE_APPDATA) || (cloudEnabled() && !pending)) return;

  const id = await findFile(token);
  const remote = id ? await download(token, id) : null;
  let mine = snapshot();
  if (pending) mine = merge(mine, pending);
  if (remote) {
    const ids = new Set(remote.tasks.map((t) => t.id));
    const same = new Set(remote.tasks.map(sameTask));
    mine = { ...mine, tasks: mine.tasks.filter((t) => ids.has(t.id) || !same.has(sameTask(t))) };
  }
  const merged = remote ? merge(mine, remote) : mine;
  // Le compte a déjà de vraies tâches : les exemples ne servent plus.
  apply(merged, merged.tasks.length > 0);
  await upload(token, id, merged);
  localStorage.removeItem(PENDING + email);
  write(ENABLED, '1');
  write(LAST, new Date().toISOString());
}

/**
 * Déconnexion : les derniers changements partent dans le compte, puis l'appareil est vidé. Sans réseau, ils sont gardés
 * de côté pour la prochaine connexion. Tes autres appareils restent connectés. La page doit être rechargée juste après.
 */
export async function closeAccount(token: string | null) {
  if (cloudEnabled()) {
    try {
      await running?.catch(() => {});
      if (!token) throw new Error('hors ligne');
      await syncCloud(token);
    } catch {
      stash(accountOwner());
    }
    signOut();
    clearDevice();
    return;
  }
  // Jamais reliées à un compte : les données restent sur cet appareil, seul ce qui vient de Google s'en va.
  signOut();
  for (const k of Object.keys(localStorage)) if (k.startsWith('dayboost.cache.')) localStorage.removeItem(k);
}

let running: Promise<void> | null = null;
let lastRemote = '';
let lastLocal = '';
/** Synchro courante : fusionne cet appareil et le Drive, puis enregistre le résultat des deux côtés. */
export function syncCloud(token: string): Promise<void> {
  if (!cloudEnabled()) return Promise.resolve();
  if (running) return running;
  running = (async () => {
    // Jamais les données d'un compte dans le Drive d'un autre.
    if ((await identify(token)) !== accountOwner()) throw new Error('Ce compte Google n\'est pas celui de cet appareil.');
    const meta = await findFileMeta(token);
    const id = meta?.id || null;
    let local = snapshot();
    // Rien n'a changé ni ici ni dans le Drive depuis la dernière synchro : on s'arrête là (1 seul petit appel).
    const localHash = JSON.stringify({ ...local, savedAt: '' });
    if (meta && meta.modifiedTime === lastRemote && localHash === lastLocal) return;
    const remote = id ? await download(token, id) : null;
    // Relu après le téléchargement : une tâche modifiée entre-temps ne doit pas être écrasée.
    local = snapshot();
    const merged = remote ? merge(local, remote) : local;
    const strip = (d: CloudData) => JSON.stringify({ ...d, savedAt: '' });
    if (remote && strip(merged) !== strip({ ...local, tasks: local.tasks })) apply(merged);
    // Lu avant l'envoi : ce qui change pendant l'envoi partira à la synchro suivante.
    const sent = JSON.stringify({ ...snapshot(), savedAt: '' });
    if (!remote || strip(merged) !== strip(remote)) await upload(token, id, merged);
    lastRemote = (await findFileMeta(token))?.modifiedTime || '';
    lastLocal = sent;
    localStorage.setItem(LAST, new Date().toISOString());
    window.dispatchEvent(new CustomEvent('dayboost:local', { detail: LAST }));
  })().finally(() => {
    running = null;
  });
  return running;
}
