import { useMemo, useState } from 'react';
import type { Task } from '../lib/types';
import { dayGroups, isLate, lateLabel } from '../lib/logic';
import { shortDate, todayISO } from '../lib/dates';
import { Drawer } from './Detail';

/** Choix des sujets à travailler aujourd'hui, parmi toutes les tâches ouvertes (long terme compris). */
export function Planner({ tasks, onSave, onClose }: { tasks: Task[]; onSave: (ids: Set<string>) => void; onClose: () => void }) {
  const today = todayISO();
  const [picked, setPicked] = useState(() => new Set(tasks.filter((t) => t.focus === today).map((t) => t.id)));
  const [q, setQ] = useState('');

  const sections = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'fait');
    const carried = open.filter((t) => t.focus && t.focus < today && !t.program);
    const rest = open.map((t) => (t.focus === today ? { ...t, focus: undefined } : t)).filter((t) => !carried.some((c) => c.id === t.id));
    const groups = dayGroups(rest, []).filter((g) => g.id !== 'planning');
    return [
      { id: 'report', title: 'Pas terminé la dernière fois', tasks: carried },
      ...groups.map((g) => ({ id: g.id, title: g.title, tasks: g.rows.flatMap((r) => (r.kind === 'task' ? [tasks.find((t) => t.id === r.task.id)!] : [])) })),
    ]
      .map((s) => ({ ...s, tasks: s.tasks.filter((t) => !q || `${t.title} ${t.category}`.toLowerCase().includes(q.toLowerCase())) }))
      .filter((s) => s.tasks.length > 0);
  }, [tasks, today, q]);

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Drawer title="Mon planning du jour" onClose={onClose}>
      <div className="detail planner">
        <h2 className="detail-title static">Mon planning du jour</h2>
        <p className="muted small">Coche les sujets sur lesquels tu veux avancer aujourd'hui. Ils s'affichent en tête de Ma journée.</p>
        <input className="planner-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une tâche…" aria-label="Chercher une tâche" />
        {sections.length === 0 && <p className="muted">Aucune tâche ouverte{q ? ' ne correspond' : ''}.</p>}
        {sections.map((s) => (
          <section key={s.id} className="planner-section">
            <h3>{s.title}</h3>
            <ul>
              {s.tasks.map((t) => {
                const when = t.deadline ? `deadline ${shortDate(t.deadline).toLowerCase()}` : t.date ? shortDate(t.date) : '';
                return (
                  <li key={t.id}>
                    <label className={picked.has(t.id) ? 'on' : ''}>
                      <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} />
                      <span className="planner-text">
                        <span className="t">{t.title}</span>
                        <span className="s">
                          {[t.category, when, isLate(t) ? lateLabel(t).toLowerCase() : ''].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <div className="planner-foot">
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSave(picked);
              onClose();
            }}
          >
            Valider mon planning ({picked.size})
          </button>
        </div>
      </div>
    </Drawer>
  );
}
