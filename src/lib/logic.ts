import type { CalEvent, Priority, Status, Task } from './types';
import { programProgress, sessionsOn, whenSort } from './program';
import { addDays, dayMonth, daysBetween, fromISODate, longDate, timeOf, toISODate, todayISO } from './dates';

export const STATUS_LABEL: Record<Status, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  attente: 'En attente',
  bloque: 'Bloqué',
  fait: 'Terminé',
};

/** Les statuts proposés, dans l'ordre. */
export const STATUS_CHOICES: Status[] = ['a_faire', 'en_cours', 'attente', 'fait'];

export const statusTone = (s: Status): Tone =>
  s === 'fait' ? 'done' : s === 'en_cours' ? 'progress' : s === 'attente' ? 'wait' : s === 'bloque' ? 'blocked' : 'todo';

export const PRIORITY_LABEL: Record<NonNullable<Priority>, string> = {
  haute: 'Haute',
  moyenne: 'Moyenne',
  basse: 'Basse',
};

/** Couleur de case, façon tableau : fond + texte (contraste vérifié ≥ 4.5:1). */
export type Tone = 'done' | 'progress' | 'late' | 'blocked' | 'todo' | 'event' | 'mail' | 'wait';

export const TONE_LABEL_DEFAULT: Record<Tone, string> = {
  done: 'Terminé',
  progress: 'En cours',
  late: 'En retard',
  blocked: 'Bloqué',
  todo: 'À faire',
  event: 'RDV',
  mail: 'À répondre',
  wait: 'En attente',
};

export function lateSteps(t: Task, today = todayISO()) {
  if (t.program) return [];
  return t.steps.filter((s) => !s.done && s.date && s.date < today);
}

export function isLate(t: Task, today = todayISO()): boolean {
  // Une séance ratée ne met pas en retard : la semaine suivante repart à zéro.
  if (t.status === 'fait' || t.program || t.session) return false;
  if (t.date && t.date < today) return true;
  if (t.deadline && t.deadline < today) return true;
  return lateSteps(t, today).length > 0;
}

/** La case de statut montre toujours le statut choisi ; le retard s'affiche dans la colonne Échéance. */
/** La plus ancienne date dépassée (jour prévu, deadline ou étape), pour afficher « En retard · hier ». */
export function lateSince(t: Task, today = todayISO()): string | undefined {
  const dates = [t.date, t.deadline, ...lateSteps(t, today).map((s) => s.date)].filter((d): d is string => !!d && d < today);
  return dates.sort()[0];
}

/** En retard seulement à cause d'une étape datée (le jour prévu et la deadline ne sont pas dépassés). */
export function lateByStepOnly(t: Task, today = todayISO()): boolean {
  return isLate(t, today) && !(t.date && t.date < today) && !(t.deadline && t.deadline < today);
}

/** « En retard », ou « Étape en retard » quand seule une étape datée est dépassée. */
export function lateLabel(t: Task, today = todayISO()): string {
  return lateByStepOnly(t, today) ? 'Étape en retard' : 'En retard';
}

export function toneOf(t: Task): Tone {
  return statusTone(t.status);
}

export function labelOf(t: Task): string {
  return STATUS_LABEL[t.status];
}

export function progress(t: Task) {
  if (t.program) {
    const w = programProgress(t);
    return { ...w, ratio: w.total ? w.done / w.total : 0 };
  }
  const total = t.steps.length;
  const done = t.steps.filter((s) => s.done).length;
  return { total, done, ratio: total ? done / total : t.status === 'fait' ? 1 : 0 };
}

/** Avancement du jour d'une tâche du planning : 1 si terminée ou « fait pour aujourd'hui », sinon la part d'étapes cochées. */
export function dayProgress(t: Task, today = todayISO()) {
  if (t.status === 'fait' || t.dayDone === today) return 1;
  const p = progress(t);
  return p.total ? p.done / p.total : 0;
}

export function isLongTerm(t: Task, today = todayISO()) {
  return !!t.deadline && daysBetween(today, t.deadline) > 7;
}

export type Row =
  | { kind: 'task'; task: Task }
  /** day : le jour affiché (pour « jour 3 sur 8 » d'un événement de plusieurs jours) */
  | { kind: 'event'; event: CalEvent; day?: string };

// ---------- Rendez-vous ----------

/** Jour local de début (YYYY-MM-DD). */
export const eventDay = (e: CalEvent) => (e.allDay ? e.start.slice(0, 10) : toISODate(new Date(e.start)));

/** Dernier jour couvert (Google donne une fin exclusive pour les journées entières ; une fin à minuit ne compte pas). */
export function eventLastDay(e: CalEvent): string {
  if (!e.end) return eventDay(e);
  if (e.allDay) {
    const last = toISODate(addDays(fromISODate(e.end), -1));
    return last < eventDay(e) ? eventDay(e) : last;
  }
  const end = new Date(e.end);
  // Un rendez-vous de moins de 24 h (ex. 23:30 – 00:15) reste sur son jour de début.
  if (end.getTime() - new Date(e.start).getTime() < 86400000) return eventDay(e);
  let last = toISODate(end);
  if (end.getHours() === 0 && end.getMinutes() === 0 && last > eventDay(e)) last = toISODate(addDays(end, -1));
  return last;
}

/** Nombre de jours couverts (1 pour un rendez-vous dans la journée). */
export const eventSpan = (e: CalEvent) => daysBetween(eventDay(e), eventLastDay(e)) + 1;

export const eventCovers = (e: CalEvent, day: string) => eventDay(e) <= day && day <= eventLastDay(e);

function duration(e: CalEvent) {
  const mins = Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000);
  if (!(mins > 0)) return '';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** Texte de la pastille : l'heure, « Journée », « 8 jours » ou « Jour 3/8 ». */
export function eventBadge(e: CalEvent, day?: string): string {
  const n = eventSpan(e);
  if (n > 1) return day && eventCovers(e, day) && day !== eventDay(e) ? `Jour ${daysBetween(eventDay(e), day) + 1}/${n}` : `${n} jours`;
  return e.allDay ? 'Journée' : timeOf(e.start);
}

/** Ligne de détail sous le titre. */
export function eventSub(e: CalEvent, day?: string): string {
  const n = eventSpan(e);
  const parts: string[] = [];
  if (n > 1) {
    parts.push(`Du ${dayMonth(eventDay(e))}${e.allDay ? '' : ` ${timeOf(e.start)}`} au ${dayMonth(eventLastDay(e))}${e.allDay ? '' : ` ${timeOf(e.end)}`}`);
    if (day && eventCovers(e, day)) parts.push(`jour ${daysBetween(eventDay(e), day) + 1} sur ${n}`);
    else parts.push(`${n} jours`);
  } else if (e.allDay) parts.push('Toute la journée');
  else {
    parts.push(`${timeOf(e.start)} – ${timeOf(e.end)}`);
    const d = duration(e);
    if (d) parts.push(d);
  }
  parts.push(e.location || 'Agenda');
  return parts.join(' · ');
}

/** Phrase complète pour la fiche du rendez-vous. */
export function eventWhen(e: CalEvent): string {
  const n = eventSpan(e);
  const first = longDate(fromISODate(eventDay(e)));
  if (n > 1) {
    const last = longDate(fromISODate(eventLastDay(e))).toLowerCase();
    return `Du ${first.toLowerCase()}${e.allDay ? '' : ` à ${timeOf(e.start)}`} au ${last}${e.allDay ? '' : ` à ${timeOf(e.end)}`} (${n} jours)`;
  }
  if (e.allDay) return `${first}, toute la journée`;
  const d = duration(e);
  return `${first}, ${timeOf(e.start)} – ${timeOf(e.end)}${d ? ` (${d})` : ''}`;
}

const sortKey = (r: Row) =>
  r.kind === 'event' ? (r.event.allDay || (r.day && r.day !== eventDay(r.event)) ? '00:00' : timeOf(r.event.start)) : r.task.time || whenSort(r.task.session?.when);

/** Clé d'une ligne : plusieurs séances d'un même programme partagent son id. */
export const rowKey = (t: Task) => (t.session ? `${t.id}:${t.session.day}:${t.session.step}` : t.id);

export interface Group {
  id: string;
  title: string;
  color: string;
  rows: Row[];
}

/** Répartit tâches et rendez-vous dans les groupes de « Ma journée » (chaque tâche dans un seul groupe). */
export function dayGroups(all: Task[], events: CalEvent[], today = todayISO()): Group[] {
  // Un programme de la semaine est représenté par les séances du jour (les jours de repos, il reste dans sa carte).
  const tasks = all.flatMap((t) => {
    if (!t.program) return t;
    const sessions = sessionsOn(t, today);
    return sessions.length || t.focus !== today ? sessions : t;
  });
  const used = new Set<string>();
  const take = (pred: (t: Task) => boolean) =>
    tasks.filter((t) => !used.has(rowKey(t)) && pred(t)).map((t) => {
      used.add(rowKey(t));
      return t;
    });

  // Ce que tu as choisi de travailler aujourd'hui passe avant tout le reste (même terminé, pour voir ta progression).
  const PRIO = { haute: 0, moyenne: 1, basse: 2 } as Record<string, number>;
  // Elles restent aussi dans leur groupe habituel (pas de take) : travailler dessus ne veut pas dire les finir.
  const planned = tasks.filter((t) => t.focus === today).sort(
    (a, b) =>
      Number(a.status === 'fait') - Number(b.status === 'fait') ||
      (a.time || whenSort(a.session?.when)).localeCompare(b.time || whenSort(b.session?.when)) ||
      (PRIO[a.priority ?? ''] ?? 3) - (PRIO[b.priority ?? ''] ?? 3),
  );

  const late = take(
    (t) => (t.status !== 'fait' && !!t.date && t.date < today) || (isLate(t, today) && !isLongTerm(t, today)),
  );
  const todayTasks = take((t) => t.date === today);
  const todayRows: Row[] = [
    ...events.filter((e) => eventCovers(e, today)).map((event) => ({ kind: 'event' as const, event, day: today })),
    ...todayTasks.map((task) => ({ kind: 'task' as const, task })),
  ].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  const week = take((t) => t.status !== 'fait' && !!t.date && daysBetween(today, t.date) > 0 && daysBetween(today, t.date) <= 7);
  const weekEvents = events.filter((e) => {
    const n = daysBetween(today, eventDay(e));
    return n > 0 && n <= 7;
  });
  const weekRows: Row[] = [
    ...weekEvents.map((event) => ({ kind: 'event' as const, event, day: eventDay(event) })),
    ...week.map((task) => ({ kind: 'task' as const, task })),
  ].sort((a, b) => {
    const da = a.kind === 'event' ? eventDay(a.event) : a.task.date!;
    const db = b.kind === 'event' ? eventDay(b.event) : b.task.date!;
    return da === db ? sortKey(a).localeCompare(sortKey(b)) : da.localeCompare(db);
  });

  const long = take((t) => t.status !== 'fait' && (!!t.deadline || (!!t.date && daysBetween(today, t.date) > 7)));
  const undated = take((t) => t.status !== 'fait' && !t.date && !t.deadline && !t.program);

  const asRows = (ts: Task[]) => ts.map((task) => ({ kind: 'task' as const, task }));
  return [
    { id: 'planning', title: 'Mon planning du jour', color: 'var(--logo-sun)', rows: asRows(planned) },
    { id: 'retard', title: 'En retard', color: 'var(--c-late)', rows: asRows(late) },
    { id: 'jour', title: "Aujourd'hui", color: 'var(--c-event)', rows: todayRows },
    { id: 'semaine', title: 'Cette semaine', color: 'var(--c-week)', rows: weekRows },
    { id: 'long', title: 'Long terme', color: 'var(--c-long)', rows: asRows(long.sort((a, b) => (a.deadline || a.date!).localeCompare(b.deadline || b.date!))) },
    { id: 'sans', title: 'Sans date', color: 'var(--c-muted)', rows: asRows(undated) },
  ];
}
