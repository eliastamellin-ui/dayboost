import { addDays, fromISODate, toISODate, todayISO } from './dates';
import { iconFor, type IconId } from './icons';
import { uid } from './store';
import type { Program, ProgramSlot, SessionWhen, Step, Task } from './types';

/**
 * Programme de la semaine : chaque jour (lundi = 0) peut recevoir une ou plusieurs séances, prises dans les étapes de la tâche.
 * Les séances faites sont notées par date : chaque lundi, la semaine repart donc à zéro toute seule, et une séance
 * ratée ne met jamais la tâche en retard.
 */
export const PROGRAM_LABEL = 'Programme de la semaine';
export const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

export const weekdayOf = (iso: string) => (fromISODate(iso).getDay() + 6) % 7;

/** Les 7 dates de la semaine (lundi → dimanche) qui contient ce jour. */
export function weekDates(iso = todayISO()): string[] {
  const monday = addDays(fromISODate(iso), -weekdayOf(iso));
  return WEEKDAYS.map((_, i) => toISODate(addDays(monday, i)));
}

export const WHEN_LABEL: Record<string, string> = { matin: 'Matin', aprem: 'Après-midi', soir: 'Soir' };
export const whenIsTime = (w?: SessionWhen) => !!w && /^\d{2}:\d{2}$/.test(w);
export const whenLabel = (w?: SessionWhen) => (w ? (WHEN_LABEL[w] ?? w) : '');
const WHEN_SORT: Record<string, string> = { matin: '09:00', aprem: '14:00', soir: '19:00' };
export const whenSort = (w?: SessionWhen) => (w ? (WHEN_SORT[w] ?? w) : '99:99');

interface Planned {
  step: Step;
  when?: SessionWhen;
}

/** Séances prévues un jour de la semaine (0 = lundi), dans l'ordre de la journée. */
export function plannedOn(t: Task, weekday: number): Planned[] {
  const raw = t.program?.days[weekday];
  const slots: ProgramSlot[] = typeof raw === 'string' ? [{ step: raw }] : (raw ?? []);
  return slots
    .flatMap(({ step, when }) => {
      const s = t.steps.find((x) => x.id === step);
      return s ? [{ step: s, when }] : [];
    })
    .sort((a, b) => whenSort(a.when).localeCompare(whenSort(b.when)));
}

const doneOn = (t: Task, day: string): string[] => {
  const raw = t.program?.done[day];
  return typeof raw === 'string' ? [raw] : (raw ?? []);
};

/** Un programme arrêté (tâche en Terminé) n'affiche plus de séances. */
export const programOn = (t: Task) => !!t.program && t.status !== 'fait';

/** L'icône d'une séance vient de son nom ; si rien n'y correspond, c'est celle de la tâche. */
export const sessionIcon = (t: Task, title: string): IconId => {
  const own = iconFor(title);
  return own === 'idee' ? t.icon || iconFor(t.title, t.category) : own;
};

const asSession = (t: Task, { step, ...slot }: Planned, day: string, done: boolean): Task => ({
  ...t,
  title: step.title,
  icon: sessionIcon(t, step.title),
  status: done ? 'fait' : 'a_faire',
  date: day,
  deadline: undefined,
  steps: [],
  program: undefined,
  dayDone: undefined,
  doneAt: undefined,
  time: whenIsTime(slot.when) ? slot.when : slot.when ? undefined : t.time,
  session: { day, of: t.title, step: step.id, when: slot.when },
});

/**
 * Les séances prévues ce jour-là, sous forme de tâches à afficher. Elles gardent l'id du programme (les ouvrir ouvre sa
 * fiche) : ne jamais les enregistrer telles quelles, passer par `markSession`.
 */
export const sessionsOn = (t: Task, day: string): Task[] =>
  programOn(t) ? plannedOn(t, weekdayOf(day)).map((p) => asSession(t, p, day, doneOn(t, day).includes(p.step.id))) : [];

/** Séances faites depuis cette date, pour le bilan. */
export const sessionsDone = (t: Task, from: string): Task[] =>
  Object.keys(t.program?.done ?? {})
    .filter((day) => day >= from)
    .flatMap((day) =>
      doneOn(t, day).flatMap((id) => {
        const step = t.steps.find((s) => s.id === id);
        return step ? [{ ...asSession(t, { step }, day, true), doneAt: `${day}T12:00:00` }] : [];
      }),
    );

/** Note une séance faite (ou pas). Les séances de plus de 60 jours sont oubliées. */
export function markSession(t: Task, day: string, stepId: string, on: boolean): Partial<Task> {
  if (!t.program) return {};
  const limit = toISODate(addDays(new Date(), -60));
  const done = Object.fromEntries(Object.entries(t.program.done).filter(([d]) => d >= limit && d !== day));
  const ids = [...doneOn(t, day).filter((id) => id !== stepId), ...(on ? [stepId] : [])];
  if (ids.length) done[day] = ids;
  return { program: { ...t.program, done } };
}

/** `avant` : jour déjà passé quand le programme a été créé, il ne compte pas comme raté. */
export type SessionState = 'faite' | 'ratee' | 'prevue' | 'avant';
export interface ProgramDay {
  day: string;
  name: string;
  /** Vide : repos */
  sessions: (Planned & { state: SessionState })[];
}

export function programWeek(t: Task, today = todayISO()): ProgramDay[] {
  return weekDates(today).map((day, i) => ({
    day,
    name: WEEKDAYS[i],
    sessions: plannedOn(t, i).map((p) => ({
      ...p,
      state: doneOn(t, day).includes(p.step.id) ? 'faite' : day >= today ? 'prevue' : day < t.program!.since ? 'avant' : 'ratee',
    })),
  }));
}

export function programProgress(t: Task, today = todayISO()) {
  const counted = programWeek(t, today).flatMap((d) => d.sessions).filter((s) => s.state !== 'avant');
  return { total: counted.length, done: counted.filter((s) => s.state === 'faite').length };
}

/** Passe une tâche en programme. Ses étapes deviennent les séances ; sans étape, la tâche elle-même en est une. */
export function startProgram(t: Task, previous?: Program): Partial<Task> {
  const steps = t.steps.length ? t.steps : [{ id: uid(), title: t.title.trim() || 'Séance', done: false }];
  const program: Program = {
    days: previous?.days ?? WEEKDAYS.map(() => null),
    done: previous?.done ?? {},
    since: previous?.since ?? todayISO(),
    before: { date: t.date, deadline: t.deadline },
  };
  return { steps, program, repeat: undefined, date: undefined, deadline: undefined };
}

/** Quitte le programme : la tâche retrouve ses dates d'avant. */
export const stopProgram = (t: Task): Partial<Task> => ({ program: undefined, date: t.program?.before?.date, deadline: t.program?.before?.deadline });
