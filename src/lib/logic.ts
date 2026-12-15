import type { CalEvent, Priority, Status, Task } from './types';
import { daysBetween, todayISO } from './dates';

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
  return t.steps.filter((s) => !s.done && s.date && s.date < today);
}

export function isLate(t: Task, today = todayISO()): boolean {
  if (t.status === 'fait') return false;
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

export function toneOf(t: Task): Tone {
  return statusTone(t.status);
}

export function labelOf(t: Task): string {
  return STATUS_LABEL[t.status];
}

export function progress(t: Task) {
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
  | { kind: 'event'; event: CalEvent };

export const eventDay = (e: CalEvent) => e.start.slice(0, 10);

const sortKey = (r: Row) =>
  r.kind === 'event' ? (r.event.allDay ? '00:00' : r.event.start.slice(11, 16)) : r.task.time || '99:99';

export interface Group {
  id: string;
  title: string;
  color: string;
  rows: Row[];
}

/** Répartit tâches et rendez-vous dans les groupes de « Ma journée » (chaque tâche dans un seul groupe). */
export function dayGroups(tasks: Task[], events: CalEvent[], today = todayISO()): Group[] {
  const used = new Set<string>();
  const take = (pred: (t: Task) => boolean) =>
    tasks.filter((t) => !used.has(t.id) && pred(t)).map((t) => {
      used.add(t.id);
      return t;
    });

  // Ce que tu as choisi de travailler aujourd'hui passe avant tout le reste (même terminé, pour voir ta progression).
  const PRIO = { haute: 0, moyenne: 1, basse: 2 } as Record<string, number>;
  // Elles restent aussi dans leur groupe habituel (pas de take) : travailler dessus ne veut pas dire les finir.
  const planned = tasks.filter((t) => t.focus === today).sort(
    (a, b) =>
      Number(a.status === 'fait') - Number(b.status === 'fait') ||
      (a.time || '99').localeCompare(b.time || '99') ||
      (PRIO[a.priority ?? ''] ?? 3) - (PRIO[b.priority ?? ''] ?? 3),
  );

  const late = take(
    (t) => (t.status !== 'fait' && !!t.date && t.date < today) || (isLate(t, today) && !isLongTerm(t, today)),
  );
  const todayTasks = take((t) => t.date === today);
  const todayRows: Row[] = [
    ...events.filter((e) => eventDay(e) === today).map((event) => ({ kind: 'event' as const, event })),
    ...todayTasks.map((task) => ({ kind: 'task' as const, task })),
  ].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  const week = take((t) => t.status !== 'fait' && !!t.date && daysBetween(today, t.date) > 0 && daysBetween(today, t.date) <= 7);
  const weekEvents = events.filter((e) => {
    const n = daysBetween(today, eventDay(e));
    return n > 0 && n <= 7;
  });
  const weekRows: Row[] = [
    ...weekEvents.map((event) => ({ kind: 'event' as const, event })),
    ...week.map((task) => ({ kind: 'task' as const, task })),
  ].sort((a, b) => {
    const da = a.kind === 'event' ? eventDay(a.event) : a.task.date!;
    const db = b.kind === 'event' ? eventDay(b.event) : b.task.date!;
    return da === db ? sortKey(a).localeCompare(sortKey(b)) : da.localeCompare(db);
  });

  const long = take((t) => t.status !== 'fait' && (!!t.deadline || (!!t.date && daysBetween(today, t.date) > 7)));
  const undated = take((t) => t.status !== 'fait' && !t.date && !t.deadline);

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
