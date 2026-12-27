import { addDays, fromISODate, toISODate, todayISO } from './dates';
import { iconFor, type IconId } from './icons';
import { uid } from './store';
import type { Program, Step, Task } from './types';

/**
 * Programme de la semaine : chaque jour (lundi = 0) peut recevoir une séance, prise dans les étapes de la tâche.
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

const stepOn = (t: Task, iso: string): Step | undefined => {
  const id = t.program?.days[weekdayOf(iso)];
  return id ? t.steps.find((s) => s.id === id) : undefined;
};

/** Un programme arrêté (tâche en Terminé) n'affiche plus de séances. */
export const programOn = (t: Task) => !!t.program && t.status !== 'fait';

/** L'icône d'une séance vient de son nom ; si rien n'y correspond, c'est celle de la tâche. */
export const sessionIcon = (t: Task, title: string): IconId => {
  const own = iconFor(title);
  return own === 'idee' ? t.icon || iconFor(t.title, t.category) : own;
};

const asSession = (t: Task, step: Step, day: string, done: boolean): Task => ({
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
  session: { day, of: t.title },
});

/**
 * La séance prévue ce jour-là, sous forme de tâche à afficher. Elle garde l'id du programme (l'ouvrir ouvre sa fiche) :
 * ne jamais l'enregistrer telle quelle, passer par `markSession`.
 */
export function sessionOn(t: Task, day: string): Task | undefined {
  const step = programOn(t) ? stepOn(t, day) : undefined;
  return step && asSession(t, step, day, t.program!.done[day] === step.id);
}

/** Séances faites depuis cette date, pour le bilan. */
export const sessionsDone = (t: Task, from: string): Task[] =>
  Object.entries(t.program?.done ?? {}).flatMap(([day, id]) => {
    const step = day >= from ? t.steps.find((s) => s.id === id) : undefined;
    return step ? [{ ...asSession(t, step, day, true), doneAt: `${day}T12:00:00` }] : [];
  });

/** Note une séance faite (ou pas). Les séances de plus de 60 jours sont oubliées. */
export function markSession(t: Task, day: string, on: boolean): Partial<Task> {
  const step = stepOn(t, day);
  if (!t.program || !step) return {};
  const limit = toISODate(addDays(new Date(), -60));
  const done = Object.fromEntries(Object.entries(t.program.done).filter(([d]) => d >= limit && d !== day));
  if (on) done[day] = step.id;
  return { program: { ...t.program, done } };
}

/** `avant` : jour déjà passé quand le programme a été créé, il ne compte pas comme raté. */
export type DayState = 'faite' | 'ratee' | 'prevue' | 'avant' | 'repos';
export interface ProgramDay {
  day: string;
  name: string;
  step?: Step;
  state: DayState;
}

export function programWeek(t: Task, today = todayISO()): ProgramDay[] {
  return weekDates(today).map((day, i) => {
    const step = stepOn(t, day);
    const state: DayState = !step ? 'repos' : t.program!.done[day] === step.id ? 'faite' : day >= today ? 'prevue' : day < t.program!.since ? 'avant' : 'ratee';
    return { day, name: WEEKDAYS[i], step, state };
  });
}

export function programProgress(t: Task, today = todayISO()) {
  const counted = programWeek(t, today).filter((d) => d.step && d.state !== 'avant');
  return { total: counted.length, done: counted.filter((d) => d.state === 'faite').length };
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
