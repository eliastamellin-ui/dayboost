import { rowKey } from './logic';
import { sessionsOn } from './program';
import type { CalEvent, Task } from './types';
import { addDays, fromISODate, toISODate } from './dates';

/**
 * Notifications push sur le téléphone, même app fermée.
 * DayBoost n'a pas de serveur : un petit serveur Cloudflare (dossier worker/) garde la liste des prochains rappels
 * de cet appareil et réveille le téléphone à la bonne heure. L'app lui renvoie cette liste à chaque changement.
 */
const SERVER_KEY = 'dayboost.pushServer';
const SUB_KEY = 'dayboost.pushSub';
const LAST_KEY = 'dayboost.pushLast';
export const PUSH_PREFS_KEY = 'dayboost.pushPrefs';

export interface PushPrefs {
  morning: boolean;
  morningAt: string; // HH:MM
  taskTime: boolean;
  events: boolean;
  eventsBefore: number; // minutes
  /** Réponse reçue sur un email à suivre (vu à la synchro Gmail de l'app) */
  replies: boolean;
}
export const DEFAULT_PREFS: PushPrefs = { morning: true, morningAt: '08:30', taskTime: true, events: true, eventsBefore: 30, replies: true };

export const pushServer = () => (localStorage.getItem(SERVER_KEY) || window.DAYBOOST_CONFIG?.pushServer || '').replace(/\/+$/, '');
export const setPushServer = (url: string) => {
  const u = url.trim().replace(/\/+$/, '');
  if (u) localStorage.setItem(SERVER_KEY, /^https?:\/\//.test(u) ? u : 'https://' + u);
  else localStorage.removeItem(SERVER_KEY);
};
export const pushPrefs = (): PushPrefs => ({ ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PUSH_PREFS_KEY) || '{}') });
export const setPushPrefs = (p: PushPrefs) => {
  localStorage.setItem(PUSH_PREFS_KEY, JSON.stringify(p));
  localStorage.removeItem(LAST_KEY);
};
export const pushEnabled = () => !!localStorage.getItem(SUB_KEY) && typeof Notification !== 'undefined' && Notification.permission === 'granted';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** Sur iPhone, les notifications ne marchent que depuis l'app ajoutée à l'écran d'accueil. */
export const needsHomeScreen = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) && !(window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone);

async function post(path: string, body: unknown) {
  const server = pushServer();
  if (!server) throw new Error("Ajoute d'abord l'adresse du serveur de notifications.");
  const res = await fetch(server + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Le serveur de notifications a répondu ${res.status}.`);
  return res.json() as Promise<{ ok: boolean; status?: number; count?: number }>;
}

const b64ToBytes = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/** Demande l'autorisation, abonne cet appareil et l'enregistre sur le serveur. */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new Error("Ce navigateur ne sait pas recevoir de notifications.");
  if (needsHomeScreen()) throw new Error("Sur iPhone, ajoute d'abord DayBoost à l'écran d'accueil (bouton Partager, puis « Sur l'écran d'accueil »), puis ouvre l'app depuis son icône.");
  const server = pushServer();
  if (!server) throw new Error("Ajoute d'abord l'adresse du serveur de notifications.");
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error("Notifications refusées. Autorise-les dans les réglages du téléphone pour DayBoost.");
  const info = (await fetch(server + '/vapid').then((r) => r.json()).catch(() => null)) as { publicKey?: string } | null;
  if (!info?.publicKey) throw new Error("Le serveur de notifications ne répond pas : vérifie son adresse.");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Abonnement fait avec une autre clé (autre serveur) : on le refait.
    const key = sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
    const want = b64ToBytes(info.publicKey);
    if (!key || key.length !== want.length || key.some((b, i) => b !== want[i])) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(info.publicKey) });
  localStorage.setItem(SUB_KEY, JSON.stringify(sub.toJSON()));
  localStorage.removeItem(LAST_KEY);
}

export async function disablePush() {
  const raw = localStorage.getItem(SUB_KEY);
  localStorage.removeItem(SUB_KEY);
  localStorage.removeItem(LAST_KEY);
  if (raw) await post('/unsubscribe', { subscription: JSON.parse(raw) }).catch(() => {});
  const reg = await navigator.serviceWorker?.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}

export async function testPush() {
  const raw = localStorage.getItem(SUB_KEY);
  if (!raw) throw new Error('Active les notifications sur cet appareil.');
  const r = await post('/test', { subscription: JSON.parse(raw) });
  if (r.status && r.status >= 300) throw new Error(`Le service de notifications du téléphone a refusé l'envoi (${r.status}).`);
}

export interface PushItem {
  id: string;
  at: number;
  title: string;
  body: string;
  tag?: string;
}

const at = (iso: string, hhmm: string) => {
  const d = fromISODate(iso);
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d.getTime();
};
const list = (titles: string[], max = 4) => titles.slice(0, max).join(', ') + (titles.length > max ? ` et ${titles.length - max} autre${titles.length - max > 1 ? 's' : ''}` : '');

/** Rappels des 7 prochains jours : résumé du matin, tâches à leur heure, rendez-vous un peu avant. */
export function buildItems(tasks: Task[], events: CalEvent[], prefs = pushPrefs(), now = new Date()): PushItem[] {
  const items: PushItem[] = [];
  const open = tasks.filter((t) => t.status !== 'fait' && !t.sample);
  for (let n = 0; n < 7; n++) {
    const day = toISODate(addDays(now, n));
    // Programmes de la semaine : les séances de ce jour pas encore faites.
    const dayTasks = open.flatMap((t) => (t.program ? sessionsOn(t, day) : t)).filter((t) => t.status !== 'fait');
    if (prefs.morning) {
      const planned = dayTasks.filter((t) => t.date === day || t.deadline === day || t.focus === day);
      const late = n === 0 ? open.filter((t) => (t.date && t.date < day) || (t.deadline && t.deadline < day)) : [];
      const rdv = events.filter((e) => (e.allDay ? e.start.slice(0, 10) : toISODate(new Date(e.start))) === day);
      if (planned.length || late.length || rdv.length) {
        const parts = [
          planned.length ? `${planned.length} tâche${planned.length > 1 ? 's' : ''} : ${list(planned.map((t) => t.title))}` : '',
          rdv.length ? `${rdv.length} rendez-vous : ${list(rdv.map((e) => e.title), 2)}` : '',
          late.length ? `${late.length} en retard` : '',
        ].filter(Boolean);
        items.push({ id: `matin:${day}`, at: at(day, prefs.morningAt), title: 'Ta journée DayBoost', body: parts.join(' · '), tag: `matin:${day}` });
      }
    }
    if (prefs.taskTime)
      for (const t of dayTasks)
        if (t.date === day && t.time) items.push({ id: `t:${rowKey(t)}:${day}:${t.time}`, at: at(day, t.time), title: t.title, body: [`À ${t.time}`, t.category].filter(Boolean).join(' · '), tag: `t:${rowKey(t)}` });
  }
  if (prefs.events)
    for (const e of events) {
      if (e.allDay) continue;
      const start = new Date(e.start).getTime();
      const time = new Date(e.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      items.push({ id: `e:${e.id}:${e.start}`, at: start - prefs.eventsBefore * 60_000, title: e.title, body: [`Dans ${prefs.eventsBefore} min, à ${time}`, e.location].filter(Boolean).join(' · '), tag: `e:${e.id}` });
    }
  const limit = now.getTime() + 8 * 86400_000;
  return items.filter((i) => i.at > now.getTime() && i.at < limit).sort((a, b) => a.at - b.at).slice(0, 200);
}

/** Envoie la liste des rappels au serveur si elle a changé depuis le dernier envoi. */
export async function syncPush(tasks: Task[], events: CalEvent[]) {
  const raw = localStorage.getItem(SUB_KEY);
  if (!raw || !pushServer() || !pushEnabled()) return;
  const items = buildItems(tasks, events);
  const sig = JSON.stringify(items.map((i) => [i.id, i.at, i.title, i.body])) + pushServer();
  const last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null') as { sig: string; when: number } | null;
  // Renvoi au moins une fois par jour, pour que les jours suivants soient couverts même sans changement.
  if (last && last.sig === sig && Date.now() - last.when < 12 * 3600_000) return;
  await post('/sync', { subscription: JSON.parse(raw), items });
  localStorage.setItem(LAST_KEY, JSON.stringify({ sig, when: Date.now() }));
}
