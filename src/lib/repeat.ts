import type { Repeat, Task } from './types';
import { fromISODate, toISODate, todayISO } from './dates';
import { uid } from './store';

export const REPEAT_LABEL: Record<Repeat, string> = {
  jour: 'Chaque jour',
  semaine: 'Chaque semaine',
  '2semaines': 'Toutes les 2 semaines',
  mois: 'Chaque mois',
  '3mois': 'Tous les 3 mois',
  '6mois': 'Tous les 6 mois',
  an: 'Chaque année',
};
export const REPEAT_CHOICES = Object.keys(REPEAT_LABEL) as Repeat[];

const STEP: Record<Repeat, { days?: number; months?: number }> = {
  jour: { days: 1 },
  semaine: { days: 7 },
  '2semaines': { days: 14 },
  mois: { months: 1 },
  '3mois': { months: 3 },
  '6mois': { months: 6 },
  an: { months: 12 },
};

/** Avance une date d'une période. Un 31 janvier + 1 mois donne le 28 (ou 29) février. */
export function shift(iso: string, r: Repeat, times = 1): string {
  const d = fromISODate(iso);
  const { days, months } = STEP[r];
  if (days) {
    d.setDate(d.getDate() + days * times);
    return toISODate(d);
  }
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months! * times, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return toISODate(target);
}

/**
 * Prochaine occurrence d'une tâche répétitive. Le calendrier d'origine est gardé (le 5 du mois reste le 5),
 * et si la tâche a été faite très en retard, on saute les dates déjà passées.
 */
export function nextOccurrence(t: Task, today = todayISO()): Task {
  const r = t.repeat!;
  const anchor = t.date || t.deadline || today;
  let n = 1;
  while (shift(anchor, r, n) < today && n < 1000) n++;
  const move = (iso?: string) => (iso ? shift(iso, r, n) : undefined);
  const now = new Date().toISOString();
  return {
    ...t,
    id: uid(),
    status: 'a_faire',
    date: t.date || t.deadline ? move(t.date) : shift(today, r),
    deadline: move(t.deadline),
    steps: t.steps.map((s) => ({ ...s, id: uid(), done: false, date: move(s.date) })),
    createdAt: now,
    updatedAt: now,
    nextId: undefined,
    source: undefined,
    sample: undefined,
  };
}
