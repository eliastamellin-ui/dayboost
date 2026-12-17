import type { Task } from './types';

/** Minuscules, sans accents : « Réunion » et « reunion » se retrouvent. */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function haystack(t: Task) {
  return fold([t.title, t.category, t.notes, ...t.steps.map((s) => s.title), t.mail?.from || '', t.source?.listTitle || ''].join('\n'));
}

/** Tâches qui contiennent tous les mots tapés (titre, catégorie, notes, étapes, expéditeur). Les tâches du titre passent devant, les terminées à la fin. */
export function searchTasks(tasks: Task[], query: string): Task[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (t: Task) => {
    const title = fold(t.title);
    return (t.status === 'fait' ? 10 : 0) + (title.startsWith(words[0]) ? 0 : words.every((w) => title.includes(w)) ? 1 : 2);
  };
  return tasks
    .filter((t) => {
      const h = haystack(t);
      return words.every((w) => h.includes(w));
    })
    .map((t) => ({ t, s: score(t) }))
    .sort((a, b) => a.s - b.s || (a.t.date || a.t.deadline || '9').localeCompare(b.t.date || b.t.deadline || '9'))
    .map((x) => x.t);
}
