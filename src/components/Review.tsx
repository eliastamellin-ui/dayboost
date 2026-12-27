import type { Task } from '../lib/types';
import { sessionsDone } from '../lib/program';
import { isLate, isLongTerm, lateSince } from '../lib/logic';
import { addDays, daysBetween, shortDate, toISODate, todayISO } from '../lib/dates';
import { Drawer } from './Detail';
import { TaskIcon, taskIconId } from './TaskIcon';

/** Bilan des 7 derniers jours : ce qui est fini, ce qui traîne, ce qui attend une réponse, et la semaine qui vient. */
export function WeekReview({ tasks, onOpen, onClose }: { tasks: Task[]; onOpen: (t: Task) => void; onClose: () => void }) {
  const today = todayISO();
  const from = toISODate(addDays(new Date(), -6));
  const in7 = toISODate(addDays(new Date(), 7));
  const day = (iso: string) => iso.slice(0, 10);

  const done = [...tasks.filter((t) => t.status === 'fait' && t.doneAt && day(t.doneAt) >= from), ...tasks.flatMap((t) => sessionsDone(t, from))].sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
  const late = tasks
    .filter((t) => isLate(t, today) && !isLongTerm(t, today))
    .sort((a, b) => (lateSince(a, today) || today).localeCompare(lateSince(b, today) || today));
  const waiting = tasks.filter((t) => t.status === 'attente').sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const next = tasks
    .filter((t) => t.status !== 'fait' && !late.includes(t) && ((t.date && t.date >= today && t.date <= in7) || (t.deadline && t.deadline >= today && t.deadline <= in7)))
    .sort((a, b) => (a.date || a.deadline!).localeCompare(b.date || b.deadline!));

  const since = (iso: string) => {
    const n = daysBetween(day(iso), today);
    return n <= 0 ? "depuis aujourd'hui" : n === 1 ? 'depuis hier' : `depuis ${n} jours`;
  };
  const section = (title: string, tone: string, list: Task[], sub: (t: Task) => string, empty: string) => (
    <section className={`review-section tone-${tone}`}>
      <h3>
        {title} <span className="count">{list.length}</span>
      </h3>
      {list.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ul>
          {list.slice(0, 12).map((t) => (
            <li key={t.id + (t.session?.day ?? '')}>
              <button type="button" onClick={() => onOpen(t)}>
                <TaskIcon id={taskIconId(t)} checked={t.status === 'fait'} />
                <span className="txt">
                  <span className="t">{t.title}</span>
                  <span className="s">{[sub(t), t.category].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          ))}
          {list.length > 12 && <li className="muted small more">et {list.length - 12} autres</li>}
        </ul>
      )}
    </section>
  );

  return (
    <Drawer title="Bilan de la semaine" onClose={onClose}>
      <div className="detail review">
        <h2 className="detail-title static">Bilan de la semaine</h2>
        <p className="muted small">Les 7 derniers jours, du {shortDate(from).toLowerCase()} à aujourd'hui.</p>
        <div className="review-stats">
          <div className="stat done"><strong>{done.length}</strong><span>terminée{done.length > 1 ? 's' : ''}</span></div>
          <div className="stat late"><strong>{late.length}</strong><span>en retard</span></div>
          <div className="stat wait"><strong>{waiting.length}</strong><span>en attente</span></div>
        </div>
        {section('Terminé', 'done', done, (t) => shortDate(day(t.doneAt!)), 'Rien de terminé ces 7 derniers jours.')}
        {section('Ce qui traîne', 'late', late, (t) => (lateSince(t, today) ? `prévu ${shortDate(lateSince(t, today)).toLowerCase()}` : ''), 'Rien en retard, bravo.')}
        {section('En attente d\'une réponse', 'wait', waiting, (t) => since(t.updatedAt), "Aucune tâche n'attend quelqu'un.")}
        {section('La semaine qui vient', 'progress', next, (t) => (t.date && t.date <= in7 && t.date >= today ? shortDate(t.date) : `deadline ${shortDate(t.deadline).toLowerCase()}`), 'Rien de prévu dans les 7 prochains jours.')}
      </div>
    </Drawer>
  );
}
