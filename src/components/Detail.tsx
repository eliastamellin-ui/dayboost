import { useEffect, useState } from 'react';
import type { CalEvent, Priority, Status, Task } from '../lib/types';
import { PRIORITY_LABEL, STATUS_CHOICES, STATUS_LABEL, isLate, labelOf, lateSteps, progress, toneOf } from '../lib/logic';
import { longDate, fromISODate, shortDate, timeOf } from '../lib/dates';
import { newTask, uid } from '../lib/store';
import { Pill } from './Board';
import { linksFromText, mailLinkOf, pickLinks, threadIdOf } from '../lib/links';
import { fetchThreadLinks, storedToken } from '../lib/google';

const ExtIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </svg>
);

function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="drawer-close" onClick={onClose} aria-label="Fermer">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        {children}
      </aside>
    </div>
  );
}

export function TaskDetail({
  task,
  categories,
  onSave,
  onDelete,
  onClose,
}: {
  task: Task;
  categories: string[];
  onSave: (t: Task) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [t, setT] = useState(task);
  const [newStep, setNewStep] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setT(task), [task]);

  // Enregistrement automatique à chaque modification.
  const update = (patch: Partial<Task>) => {
    const next = { ...t, ...patch };
    setT(next);
    onSave(next);
  };

  const p = progress(t);
  const late = lateSteps(t);

  // Liens pour faire la tâche : l'email d'origine, les liens trouvés dans l'email, et ceux écrits dans les notes.
  const mailLink = mailLinkOf(t);
  const threadId = t.mail?.threadId || (mailLink ? threadIdOf(mailLink) : undefined);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const getLinks = async () => {
    const token = storedToken();
    if (!threadId || !token) return;
    setFetching(true);
    setFetchError(null);
    try {
      const links = await fetchThreadLinks(token, threadId);
      setT((cur) => {
        const next = { ...cur, links };
        onSave(next);
        return next;
      });
    } catch (e) {
      setFetchError((e as Error).message);
    } finally {
      setFetching(false);
    }
  };
  useEffect(() => {
    if (threadId && t.links === undefined && storedToken()) void getLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);
  const noteLinks = pickLinks(linksFromText(t.notes).filter((l) => !l.url.startsWith('https://mail.google.com/')), 5);
  const actionLinks = [...(t.links || []), ...noteLinks.filter((n) => !t.links?.some((l) => l.url === n.url))];

  return (
    <Drawer title={`Tâche : ${t.title}`} onClose={onClose}>
      <div className="detail">
        <label className="sr-only" htmlFor="d-title">Titre</label>
        <textarea id="d-title" className="detail-title" rows={1} value={t.title} onChange={(e) => update({ title: e.target.value })} />
        <div className="detail-badges">
          <Pill tone={toneOf(t)} label={labelOf(t)} />
          {isLate(t) && <Pill tone="late" label="En retard" />}
          {t.source && <span className="chip">Importée de Google Tasks · {t.source.listTitle}</span>}
        </div>

        <div className="field-grid">
          <label>
            Statut
            <select value={t.status} onChange={(e) => update({ status: e.target.value as Status })}>
              {STATUS_CHOICES.map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </label>
          <label>
            Priorité
            <select value={t.priority ?? ''} onChange={(e) => update({ priority: (e.target.value || null) as Priority })}>
              <option value="">Aucune</option>
              {(Object.keys(PRIORITY_LABEL) as NonNullable<Priority>[]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
              ))}
            </select>
          </label>
          <label>
            Jour prévu
            <input type="date" value={t.date ?? ''} onChange={(e) => update({ date: e.target.value || undefined })} />
          </label>
          <label>
            Heure
            <input type="time" value={t.time ?? ''} onChange={(e) => update({ time: e.target.value || undefined })} />
          </label>
          <label>
            Deadline finale
            <input type="date" value={t.deadline ?? ''} onChange={(e) => update({ deadline: e.target.value || undefined })} />
          </label>
          <label>
            Catégorie
            <input list="cats" value={t.category} onChange={(e) => update({ category: e.target.value })} placeholder="Perso, Pro…" />
            <datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
        </div>

        {(mailLink || actionLinks.length > 0) && (
          <section className="detail-section todo-links">
            <h3>Pour faire la tâche</h3>
            <div className="row-gap">
              {actionLinks.map((l, i) => (
                <a key={l.url} className={`btn ${i === 0 ? 'btn-primary' : ''}`} href={l.url} target="_blank" rel="noreferrer">
                  {l.label} <ExtIcon />
                </a>
              ))}
              {mailLink && (
                <a className={`btn ${actionLinks.length === 0 ? 'btn-primary' : ''}`} href={mailLink} target="_blank" rel="noreferrer">
                  Ouvrir l'email{t.mail?.from ? ` de ${t.mail.from}` : ''} <ExtIcon />
                </a>
              )}
            </div>
            {fetching && <p className="muted small">Recherche des liens dans l'email…</p>}
            {fetchError && <p className="warn">{fetchError}</p>}
            {threadId && !fetching && t.links !== undefined && t.links.length === 0 && (
              <p className="muted small">Aucun lien d'action trouvé dans l'email : ouvre-le pour le traiter.</p>
            )}
            {threadId && !fetching && t.links === undefined && !storedToken() && (
              <p className="muted small">Connecte Google pour retrouver les liens de l'email (signer, payer…).</p>
            )}
          </section>
        )}

        <section className="detail-section">
          <div className="detail-section-head">
            <h3>Étapes</h3>
            {p.total > 0 && <span className="muted">{p.done} sur {p.total}</span>}
          </div>
          {p.total > 0 && (
            <div className="progress" aria-hidden="true"><span style={{ width: `${p.ratio * 100}%` }} /></div>
          )}
          {late.length > 0 && <p className="warn">{late.length} étape{late.length > 1 ? 's' : ''} en retard sur le planning.</p>}
          <ul className="steps">
            {t.steps.map((s) => (
              <li key={s.id} className={s.done ? 'done' : ''}>
                <input
                  type="checkbox"
                  checked={s.done}
                  aria-label={`Étape faite : ${s.title}`}
                  onChange={() => update({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })}
                />
                <input
                  className="step-title"
                  value={s.title}
                  aria-label="Nom de l'étape"
                  onChange={(e) => update({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)) })}
                />
                <input
                  type="date"
                  className={`step-date ${!s.done && s.date && late.includes(s) ? 'late' : ''}`}
                  value={s.date ?? ''}
                  aria-label="Date de l'étape"
                  onChange={(e) => update({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, date: e.target.value || undefined } : x)) })}
                />
                <button type="button" className="icon-btn" aria-label={`Supprimer l'étape ${s.title}`} onClick={() => update({ steps: t.steps.filter((x) => x.id !== s.id) })}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </li>
            ))}
          </ul>
          <form
            className="step-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newStep.trim()) return;
              update({ steps: [...t.steps, { id: uid(), title: newStep.trim(), done: false }] });
              setNewStep('');
            }}
          >
            <label className="sr-only" htmlFor="new-step">Nouvelle étape</label>
            <input id="new-step" value={newStep} onChange={(e) => setNewStep(e.target.value)} placeholder="Ajouter une étape…" />
            <button type="submit" className="btn">Ajouter</button>
          </form>
        </section>

        <section className="detail-section">
          <h3><label htmlFor="d-notes">Notes et détails</label></h3>
          <textarea id="d-notes" rows={6} value={t.notes} onChange={(e) => update({ notes: e.target.value })} placeholder="Contacts, liens, numéros, ce qu'il ne faut pas oublier…" />
        </section>

        <footer className="detail-foot">
          <span className="muted">Modifiée {shortDate(t.updatedAt.slice(0, 10)).toLowerCase()} · enregistrement automatique</span>
          {confirmDelete ? (
            <span className="row-gap">
              <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" onClick={() => { onDelete(t.id); onClose(); }}>Confirmer la suppression</button>
            </span>
          ) : (
            <button type="button" className="btn btn-ghost-danger" onClick={() => setConfirmDelete(true)}>Supprimer</button>
          )}
        </footer>
      </div>
    </Drawer>
  );
}

export function EventDetail({ event, onClose, onCreateTask }: { event: CalEvent; onClose: () => void; onCreateTask: (t: Task) => void }) {
  const day = longDate(fromISODate(event.start.slice(0, 10)));
  return (
    <Drawer title={`Rendez-vous : ${event.title}`} onClose={onClose}>
      <div className="detail">
        <h2 className="detail-title static">{event.title}</h2>
        <div className="detail-badges"><Pill tone="event" label="RDV" /><span className="chip">{event.calendar}</span></div>
        <dl className="facts">
          <dt>Quand</dt>
          <dd>{day}{event.allDay ? ', toute la journée' : `, ${timeOf(event.start)} – ${timeOf(event.end)}`}</dd>
          {event.location && (<><dt>Où</dt><dd>{event.location}</dd></>)}
        </dl>
        {event.description && <p className="event-desc">{event.description.replace(/<[^>]+>/g, ' ')}</p>}
        <div className="row-gap">
          {event.link && <a className="btn" href={event.link} target="_blank" rel="noreferrer">Ouvrir dans Google Agenda</a>}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onCreateTask(newTask({ title: `Préparer : ${event.title}`, date: event.start.slice(0, 10), category: 'Agenda' }));
              onClose();
            }}
          >
            Créer une tâche liée
          </button>
        </div>
      </div>
    </Drawer>
  );
}
