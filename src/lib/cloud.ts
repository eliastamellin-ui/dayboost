import { AI_KEY } from './ai';
import { AI_PREF, applyPrefs, localPrefs, mergePrefs, type Prefs } from './syncedPrefs';
import type { Task } from './types';

/**
 * Synchro entre appareils via un dossier caché de ton Google Drive (« appDataFolder ») :
 * seul DayBoost peut le lire, il n'apparaît pas dans ton Drive. Pas de serveur.
 * Ensuite, chaque appareil fusionne : pour une même tâche, la version modifiée en dernier gagne,
 * et une tâche supprimée sur un appareil disparaît aussi sur l'autre.
 */
export const DRIVE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata';
const FILE = 'dayboost-data.json';
const ENABLED = 'dayboost.cloud.enabled';
const LAST = 'dayboost.cloud.lastSync';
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
export function disableCloud() {
  localStorage.removeItem(ENABLED);
}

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
function apply(d: CloudData) {
  const samples = read<Task[]>(TASKS_KEY, []).filter((t) => t.sample);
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
  if (res.status === 403) throw new Error("Autorisation Drive manquante : clique sur « Activer la synchro » dans Réglages.");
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

/** Y a-t-il déjà des données DayBoost dans le Drive ? (pour la première activation) */
export async function remoteInfo(token: string): Promise<{ exists: boolean; tasks: number; savedAt?: string }> {
  const id = await findFile(token);
  if (!id) return { exists: false, tasks: 0 };
  const d = await download(token, id);
  return { exists: true, tasks: d.tasks.length, savedAt: d.savedAt };
}

/**
 * Première activation sur cet appareil :
 * - « upload » : les données de cet appareil deviennent la base (remplacent celles du Drive) ;
 * - « download » : cet appareil reprend les données du Drive (les siennes sont remplacées).
 */
export async function enableCloud(token: string, mode: 'upload' | 'download') {
  const id = await findFile(token);
  if (mode === 'download' && id) apply(await download(token, id));
  else await upload(token, id, snapshot());
  localStorage.setItem(ENABLED, '1');
  localStorage.setItem(LAST, new Date().toISOString());
}

let running: Promise<void> | null = null;
let lastRemote = '';
let lastLocal = '';
/** Synchro courante : fusionne cet appareil et le Drive, puis enregistre le résultat des deux côtés. */
export function syncCloud(token: string): Promise<void> {
  if (!cloudEnabled()) return Promise.resolve();
  if (running) return running;
  running = (async () => {
    const meta = await findFileMeta(token);
    const id = meta?.id || null;
    const local = snapshot();
    // Rien n'a changé ni ici ni dans le Drive depuis la dernière synchro : on s'arrête là (1 seul petit appel).
    const localHash = JSON.stringify({ ...local, savedAt: '' });
    if (meta && meta.modifiedTime === lastRemote && localHash === lastLocal) return;
    const remote = id ? await download(token, id) : null;
    const merged = remote ? merge(local, remote) : local;
    const strip = (d: CloudData) => JSON.stringify({ ...d, savedAt: '' });
    if (remote && strip(merged) !== strip({ ...local, tasks: local.tasks })) apply(merged);
    if (!remote || strip(merged) !== strip(remote)) await upload(token, id, merged);
    lastRemote = (await findFileMeta(token))?.modifiedTime || '';
    lastLocal = JSON.stringify({ ...snapshot(), savedAt: '' });
    localStorage.setItem(LAST, new Date().toISOString());
    window.dispatchEvent(new CustomEvent('dayboost:local', { detail: LAST }));
  })().finally(() => {
    running = null;
  });
  return running;
}
