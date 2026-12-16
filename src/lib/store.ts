import { useCallback, useEffect, useState } from 'react';
import { nextOccurrence } from './repeat';
import type { Task } from './types';
import { addDays, toISODate } from './dates';

const KEY = 'dayboost.tasks.v1';
const SEEDED = 'dayboost.seeded';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const DELETED_KEY = 'dayboost.deletedSources';

export function newTask(partial: Partial<Task> = {}): Task {
  const now = new Date().toISOString();
  return {
    id: uid(),
    title: '',
    status: 'a_faire',
    priority: null,
    category: '',
    notes: '',
    steps: [],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

function samples(): Task[] {
  const d = (n: number) => toISODate(addDays(new Date(), n));
  return [
    newTask({ title: 'Rassembler les relevés de compte', date: d(-1), time: '10:30', priority: 'haute', category: 'Dossier banque', status: 'en_cours', notes: 'Relevés des 3 derniers mois, à envoyer au conseiller.', sample: true }),
    newTask({ title: 'Payer la facture d’électricité', date: d(0), priority: 'moyenne', category: 'Maison', status: 'fait', sample: true }),
    newTask({ title: 'Appeler le plombier', date: d(0), time: '16:00', priority: 'basse', category: 'Maison', sample: true }),
    newTask({ title: 'Préparer la réunion de jeudi', date: d(2), priority: 'moyenne', category: 'Pro', sample: true }),
    newTask({
      title: 'Dossier banque',
      deadline: d(32),
      priority: 'haute',
      category: 'Perso',
      status: 'en_cours',
      notes: 'Demande de prêt : tout envoyer avant la deadline.',
      steps: [
        { id: uid(), title: 'Prendre rendez-vous', done: true, date: d(-6) },
        { id: uid(), title: 'Rassembler les relevés', done: false, date: d(-1) },
        { id: uid(), title: 'Remplir le formulaire', done: false, date: d(10) },
        { id: uid(), title: 'Envoyer le dossier complet', done: false, date: d(25) },
      ],
      sample: true,
    }),
    newTask({
      title: 'Déclaration d’impôts',
      deadline: d(150),
      priority: 'moyenne',
      category: 'Perso',
      status: 'en_cours',
      steps: [
        { id: uid(), title: 'Créer le dossier de justificatifs', done: true },
        { id: uid(), title: 'Scanner les factures', done: true },
        { id: uid(), title: 'Vérifier la déclaration préremplie', done: false, date: d(120) },
      ],
      sample: true,
    }),
  ];
}

function load(): Task[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Task[];
  } catch {
    /* données illisibles : on repart de zéro */
  }
  if (!localStorage.getItem(SEEDED)) {
    localStorage.setItem(SEEDED, '1');
    return samples();
  }
  return [];
}

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(tasks));
  }, [tasks]);

  // Garde les onglets ouverts en même temps à jour.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY && e.newValue) setTasks(JSON.parse(e.newValue));
    };
    // Données reçues de la synchro entre appareils.
    const onLocal = (e: Event) => {
      if ((e as CustomEvent).detail === KEY) setTasks(load());
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('dayboost:local', onLocal);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('dayboost:local', onLocal);
    };
  }, []);

  const upsert = useCallback((t: Task) => {
    setTasks((all) => {
      const before = all.find((x) => x.id === t.id);
      let stamped: Task = withDoneAt(before, { ...t, updatedAt: new Date().toISOString() });
      // Tâche répétitive qui passe en Terminé : on crée la suivante (une seule fois).
      let next: Task | null = null;
      if (stamped.repeat && stamped.status === 'fait' && before?.status !== 'fait' && !before?.nextId && !stamped.nextId) {
        next = nextOccurrence(stamped);
        stamped = { ...stamped, nextId: next.id };
      }
      const list = before ? all.map((x) => (x.id === t.id ? stamped : x)) : [stamped, ...all];
      return next ? [next, ...list] : list;
    });
  }, []);

  /** Supprime une ou plusieurs tâches. Une tâche venue de Google Tasks est notée pour ne pas revenir à la prochaine synchro. */
  const removeMany = useCallback((ids: string[]) => {
    const drop = new Set(ids);
    setTasks((all) => {
      const gone = all.filter((x) => drop.has(x.id) && x.source).map((x) => x.source!.id);
      if (gone.length) {
        const prev = JSON.parse(localStorage.getItem(DELETED_KEY) || '[]') as string[];
        localStorage.setItem(DELETED_KEY, JSON.stringify([...prev, ...gone].slice(-2000)));
      }
      // Trace des suppressions, pour que la tâche disparaisse aussi sur tes autres appareils.
      const tomb = JSON.parse(localStorage.getItem('dayboost.deletedTasks') || '{}') as Record<string, string>;
      const now = new Date().toISOString();
      for (const id of drop) tomb[id] = now;
      localStorage.setItem('dayboost.deletedTasks', JSON.stringify(tomb));
      return all.filter((x) => !drop.has(x.id));
    });
  }, []);
  const remove = useCallback((id: string) => removeMany([id]), [removeMany]);

  const removeSamples = useCallback(() => setTasks((all) => all.filter((x) => !x.sample)), []);

  /** Ajoute les tâches Google Tasks absentes et reporte leur état « terminé ». */
  const mergeGoogleTasks = useCallback((incoming: Task[]) => {
    let added = 0;
    setTasks((all) => {
      const bySource = new Map(all.filter((t) => t.source).map((t) => [t.source!.id, t]));
      const deleted = new Set(JSON.parse(localStorage.getItem(DELETED_KEY) || '[]') as string[]);
      const next = [...all];
      for (const g of incoming) {
        if (deleted.has(g.source!.id)) continue;
        const existing = bySource.get(g.source!.id);
        if (!existing) {
          next.unshift(g);
          added++;
        } else if (g.status === 'fait' && existing.status !== 'fait') {
          const i = next.findIndex((t) => t.id === existing.id);
          next[i] = { ...existing, status: 'fait', updatedAt: new Date().toISOString(), doneAt: new Date().toISOString() };
        }
      }
      return next;
    });
    return added;
  }, []);

  /** Modifie plusieurs tâches d'un coup (ex. : planning du jour). */
  const patchMany = useCallback((patches: Map<string, Partial<Task>>) => {
    const now = new Date().toISOString();
    setTasks((all) => all.map((x) => (patches.has(x.id) ? withDoneAt(x, { ...x, ...patches.get(x.id), updatedAt: now }) : x)));
  }, []);

  return { tasks, upsert, patchMany, remove, removeMany, removeSamples, mergeGoogleTasks };
}

/** Date où la tâche est passée en Terminé (pour le bilan de la semaine). */
function withDoneAt(before: Task | undefined, after: Task): Task {
  if (after.status !== 'fait') return after.doneAt ? { ...after, doneAt: undefined } : after;
  if (before?.status === 'fait' && after.doneAt) return after;
  return { ...after, doneAt: before?.status === 'fait' ? before.doneAt : after.updatedAt };
}

export function useLocalState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  useEffect(() => {
    const onLocal = (e: Event) => {
      if ((e as CustomEvent).detail !== key) return;
      try {
        const raw = localStorage.getItem(key);
        if (raw) setValue(JSON.parse(raw) as T);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('dayboost:local', onLocal);
    return () => window.removeEventListener('dayboost:local', onLocal);
  }, [key]);
  return [value, setValue] as const;
}
