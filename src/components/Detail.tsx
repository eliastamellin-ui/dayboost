import { useEffect, useRef, useState } from 'react';
import type { CalEvent, Priority, Program, Repeat, Status, Task, TaskLink } from '../lib/types';
import { REPEAT_CHOICES, REPEAT_LABEL, nextOccurrence } from '../lib/repeat';
import { eventBadge, eventDay, eventWhen, PRIORITY_LABEL, STATUS_CHOICES, STATUS_LABEL, isLate, labelOf, lateByStepOnly, lateSteps, progress, toneOf } from '../lib/logic';
import { PROGRAM_LABEL, startProgram, stopProgram } from '../lib/program';
import { ProgramEditor } from './Program';
import { shortDate, todayISO } from '../lib/dates';
import { newTask, uid } from '../lib/store';
import { Pill } from './Board';
import { IconGlyph, taskIconId } from './TaskIcon';
import { ICON_LABEL, ICON_PATHS, type IconId } from '../lib/icons';
import { gmailIdOf, linksFromText, mailLinkOf, pickLinks } from '../lib/links';
import { BoxPill, type Box } from './BoxPill';
import { accountToken, gmailLinkProps, fetchMailAnyAccount, fetchThreadLinks, type MailItem } from '../lib/google';
import { aiKey, summarizeMail } from '../lib/ai';

const ExtIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </svg>
);

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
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
  reply,
  onReplySeen,
  box,
}: {
  /** Boîte de l'email lié (nom court), quand plusieurs boîtes sont connectées */
  box?: Box | null;
  task: Task;
  categories: string[];
  onSave: (t: Task) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  /** Email à suivre lié, quand une nouvelle réponse y est arrivée */
  reply?: MailItem;
  onReplySeen?: (m: MailItem) => void;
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

  // Un programme quitté par erreur est retrouvé tel quel si on le remet avant de fermer la fiche.
  const lastProgram = useRef<Program | undefined>(undefined);
  const setRepeat = (v: Repeat | 'programme' | '') => {
    if (v === 'programme') return update(startProgram(t, lastProgram.current));
    if (t.program) lastProgram.current = t.program;
    update({ ...(t.program ? stopProgram(t) : {}), repeat: v || undefined });
  };

  const p = progress(t);
  const late = lateSteps(t);

  // Liens pour faire la tâche : l'email d'origine, les liens trouvés dans l'email, et ceux écrits dans les notes.
  const mailLink = mailLinkOf(t);
  const mailRef = t.mail?.threadId ? { kind: 'thread' as const, id: t.mail.threadId } : mailLink ? gmailIdOf(mailLink) : undefined;
  const threadId = mailRef?.id;
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  // Boîte de l'email lié (sans : le compte principal)
  const account = t.mail?.account;
  const getLinks = async (id = threadId, acc = account) => {
    const token = accountToken(acc);
    if (!id || !token) return;
    setFetching(true);
    setFetchError(null);
    try {
      const links = await fetchThreadLinks(token, id);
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
    if (threadId && t.links === undefined && accountToken(account)) void getLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  // Résumé de l'email lié, fait par Gemini (seulement pour les emails liés à une tâche).
  const [summing, setSumming] = useState(false);
  const [sumError, setSumError] = useState<string | null>(null);
  const [mailInput, setMailInput] = useState('');
  // Google reste « connecté » même quand le jeton d'une heure a expiré : on le renouvelle sans écran de choix.
  const googleOn = !!accountToken() || localStorage.getItem('dayboost.google.connected') === '1';
  const summarize = async (ref = mailRef, link = mailLink) => {
    if (!ref || !googleOn || !aiKey()) return;
    setSumming(true);
    setSumError(null);
    try {
      // Email collé sans boîte connue : on le cherche dans chaque boîte connectée.
      const known = t.mail && t.mail.threadId === ref.id ? t.mail.account : undefined;
      const { mail, account: acc } = await fetchMailAnyAccount(ref, known, link);
      const points = await summarizeMail(mail);
      const fresh = !t.mail || t.mail.threadId !== mail.threadId;
      setT((cur) => {
        const next: Task = {
          ...cur,
          mail: { threadId: mail.threadId, link: cur.mail?.link || link || '', from: cur.mail?.from || mail.from, account: acc },
          mailSummary: { points, at: new Date().toISOString(), threadId: mail.threadId },
        };
        onSave(next);
        return next;
      });
      if (fresh || t.links === undefined) void getLinks(mail.threadId, acc);
    } catch (e) {
      setSumError((e as Error).message);
    } finally {
      setSumming(false);
    }
  };
  useEffect(() => {
    // Pas encore de résumé, ou une réponse est arrivée depuis le dernier : Gemini le refait.
    const stale = !!reply?.reply && !!t.mailSummary && t.mailSummary.at < reply.reply.date;
    if (mailRef && (!t.mailSummary || stale) && accountToken(account) && aiKey()) void summarize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id, reply?.reply?.id]);
  const linkMail = (raw: string) => {
    const link = raw.trim();
    const ref = gmailIdOf(link);
    if (!ref || !/mail\.google\.com/.test(link)) {
      setSumError("Ce n'est pas un lien Gmail. Ouvre l'email dans Gmail et copie l'adresse en haut du navigateur.");
      return;
    }
    setMailInput('');
    setSumError(null);
    // Pour un lien vers un seul message, l'id est corrigé par celui de la conversation après la lecture.
    const next: Task = { ...t, mail: { threadId: ref.id, link, from: '' }, mailSummary: undefined, links: undefined };
    setT(next);
    onSave(next);
    void summarize(ref, link);
  };
  const unlinkMail = () => {
    setSumError(null);
    update({ mail: undefined, mailSummary: undefined, links: undefined });
  };

  const noteLinks = pickLinks(linksFromText(t.notes).filter((l) => !l.url.startsWith('https://mail.google.com/')), 5);
  const actionLinks = [...(t.links || []), ...noteLinks.filter((n) => !t.links?.some((l) => l.url === n.url))].filter(
    (l) => !t.myLinks?.some((m) => m.url === l.url),
  );
  const myLinks = t.myLinks || [];
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [addingLink, setAddingLink] = useState(false);
  const addLink = () => {
    let url = linkUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let label = linkLabel.trim();
    if (!label) {
      try {
        label = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        label = url;
      }
    }
    const link: TaskLink = { url, label };
    update({ myLinks: [...myLinks, link] });
    setLinkLabel('');
    setLinkUrl('');
    setAddingLink(false);
  };
  const nextPreview = t.repeat ? nextOccurrence(t) : null;
  const [pickIcon, setPickIcon] = useState(false);

  return (
    <Drawer title={`Tâche : ${t.title}`} onClose={onClose}>
      <div className="detail">
        <div className="detail-head">
          <button type="button" className="task-icon icon-pick" onClick={() => setPickIcon((v) => !v)} aria-expanded={pickIcon} aria-label="Changer l'icône de la tâche" title="Changer l'icône">
            <IconGlyph id={taskIconId(t)} size={24} />
          </button>
          <label className="sr-only" htmlFor="d-title">Titre</label>
          <textarea id="d-title" className="detail-title" rows={1} value={t.title} onChange={(e) => update({ title: e.target.value })} />
        </div>
        {pickIcon && (
          <div className="icon-grid" role="group" aria-label="Icône de la tâche">
            <button type="button" className={`icon-auto ${!t.icon ? 'on' : ''}`} aria-pressed={!t.icon} onClick={() => { update({ icon: undefined }); setPickIcon(false); }}>Auto</button>
            {(Object.keys(ICON_PATHS) as IconId[]).map((id) => (
              <button key={id} type="button" className={`task-icon ${t.icon === id ? 'on' : ''}`} aria-pressed={t.icon === id} title={ICON_LABEL[id]} aria-label={ICON_LABEL[id]} onClick={() => { update({ icon: id }); setPickIcon(false); }}>
                <IconGlyph id={id} />
              </button>
            ))}
          </div>
        )}
        <div className="detail-badges">
          <Pill tone={toneOf(t)} label={labelOf(t)} />
          {isLate(t) && <Pill tone="late" label={lateByStepOnly(t) ? `${late.length} étape${late.length > 1 ? 's' : ''} en retard` : 'En retard'} />}
          {t.status !== 'fait' && (
            <button
              type="button"
              className={`btn btn-sm ${t.focus === todayISO() ? 'btn-primary' : ''}`}
              onClick={() => update({ focus: t.focus === todayISO() ? undefined : todayISO() })}
              aria-pressed={t.focus === todayISO()}
            >
              {t.focus === todayISO() ? '✓ Dans mon planning du jour' : '+ Planning du jour'}
            </button>
          )}
          {t.program && <span className="chip">↻ {PROGRAM_LABEL}</span>}
          {t.repeat && <span className="chip">↻ {REPEAT_LABEL[t.repeat]}</span>}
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
          {!t.program && (
            <label>
              Jour prévu
              <input type="date" value={t.date ?? ''} onChange={(e) => update({ date: e.target.value || undefined })} />
            </label>
          )}
          <label>
            Heure
            <input type="time" value={t.time ?? ''} onChange={(e) => update({ time: e.target.value || undefined })} />
          </label>
          {!t.program && (
            <label>
              Deadline finale
              <input type="date" value={t.deadline ?? ''} onChange={(e) => update({ deadline: e.target.value || undefined })} />
            </label>
          )}
          <label>
            Catégorie
            <input list="cats" value={t.category} onChange={(e) => update({ category: e.target.value })} placeholder="Perso, Pro…" />
            <datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label className="span-2">
            Répéter
            <select value={t.program ? 'programme' : (t.repeat ?? '')} onChange={(e) => setRepeat(e.target.value as Repeat | 'programme' | '')}>
              <option value="">Ne pas répéter</option>
              {REPEAT_CHOICES.map((r) => (
                <option key={r} value={r}>{REPEAT_LABEL[r]}</option>
              ))}
              <option value="programme">{PROGRAM_LABEL}</option>
            </select>
          </label>
        </div>
        {t.program && <ProgramEditor key={t.id} task={t} onChange={update} />}
        {nextPreview && !t.nextId && (
          <p className="muted small">
            Quand tu la passes en Terminé, la suivante est créée pour le {(nextPreview.date || nextPreview.deadline)!.split('-').reverse().join('/')}, avec les mêmes étapes et liens.
          </p>
        )}
        {t.nextId && !t.program && <p className="muted small">La prochaine occurrence a déjà été créée.</p>}

        <section className="detail-section mail-sum">
          <h3>Email lié</h3>
          {reply?.reply && (
            <div className="reply-banner" role="status">
              <span className="reply-badge">Nouvelle réponse</span>
              <p>
                <strong>{reply.reply.from}</strong>
                {' · '}
                {new Date(reply.reply.date).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="muted small">« {reply.reply.snippet} »</p>
              <div className="reply-actions">
                <a className="btn btn-sm btn-primary" href={reply.link} target="_blank" rel="noreferrer" onClick={() => onReplySeen?.(reply)}>
                  Lire la réponse
                </a>
                <button type="button" className="btn btn-sm" onClick={() => onReplySeen?.(reply)}>Vu</button>
              </div>
            </div>
          )}
          {!mailRef ? (
            <form
              className="mail-link-form"
              onSubmit={(e) => {
                e.preventDefault();
                linkMail(mailInput);
              }}
            >
              <input
                value={mailInput}
                onChange={(e) => setMailInput(e.target.value)}
                onPaste={(e) => {
                  const v = e.clipboardData.getData('text');
                  if (gmailIdOf(v)) {
                    e.preventDefault();
                    linkMail(v);
                  }
                }}
                placeholder="Colle le lien de l'email Gmail"
                inputMode="url"
                aria-label="Lien de l'email Gmail"
              />
              <button type="submit" className="btn" disabled={!mailInput.trim()}>
                Lier
              </button>
            </form>
          ) : (
            <div className={`ai-card ${summing ? 'busy' : ''}`}>
              <div className="ai-head">
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10z" fill="url(#db-rainbow)" />
                </svg>
                <span>Résumé{t.mail?.from ? ` · ${t.mail.from}` : ''}</span>
                <BoxPill box={box ?? null} />
                {t.mail && (
                  <button type="button" className="icon-btn" onClick={unlinkMail} aria-label="Retirer l'email lié" title="Retirer l'email lié">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                )}
              </div>
              {summing && !t.mailSummary && <p className="muted small">Gemini lit l'email…</p>}
              {t.mailSummary && (
                <ul className="ai-points">
                  {t.mailSummary.points.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              )}
              {!t.mailSummary && !summing && !googleOn && <p className="muted small">Connecte Google dans Réglages pour lire l'email.</p>}
              {!t.mailSummary && !summing && googleOn && !aiKey() && <p className="muted small">Ajoute ta clé Gemini dans Réglages pour résumer l'email.</p>}
              <div className="ai-foot">
                <span className="muted small">{t.mailSummary ? `Par Gemini (${shortDate(t.mailSummary.at.slice(0, 10)).toLowerCase()}) ; il peut y avoir des erreurs.` : ''}</span>
                {googleOn && aiKey() && (
                  <button type="button" className="btn btn-sm" disabled={summing} onClick={() => void summarize()}>
                    {summing ? 'Résumé en cours…' : t.mailSummary ? 'Actualiser' : 'Résumer avec Gemini'}
                  </button>
                )}
              </div>
            </div>
          )}
          {sumError && <p className="warn">{sumError}</p>}
        </section>

        <section className="detail-section todo-links">
          <h3>Liens pour faire la tâche</h3>
          {(myLinks.length > 0 || actionLinks.length > 0 || mailLink) && (
            <div className="row-gap">
              {myLinks.map((l, i) => (
                <span key={'m' + l.url} className="link-chip">
                  <a className={`btn ${i === 0 ? 'btn-primary' : ''}`} href={l.url} target="_blank" rel="noreferrer">
                    {l.label} <ExtIcon />
                  </a>
                  <button type="button" className="icon-btn" aria-label={`Retirer le lien ${l.label}`} onClick={() => update({ myLinks: myLinks.filter((x) => x !== l) })}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </span>
              ))}
              {actionLinks.map((l, i) => (
                <a key={l.url} className={`btn ${myLinks.length === 0 && i === 0 ? 'btn-primary' : ''}`} href={l.url} target="_blank" rel="noreferrer">
                  {l.label} <ExtIcon />
                </a>
              ))}
              {mailLink && (
                <a className={`btn ${myLinks.length + actionLinks.length === 0 ? 'btn-primary' : ''}`} {...gmailLinkProps(mailLink)}>
                  Ouvrir l'email{t.mail?.from ? ` de ${t.mail.from}` : ''} <ExtIcon />
                </a>
              )}
            </div>
          )}
          {fetching && <p className="muted small">Recherche des liens dans l'email…</p>}
          {fetchError && <p className="warn">{fetchError}</p>}
          {threadId && !fetching && t.links !== undefined && t.links.length === 0 && myLinks.length === 0 && (
            <p className="muted small">Aucun lien d'action trouvé dans l'email : ouvre-le pour le traiter.</p>
          )}
          {threadId && !fetching && t.links === undefined && !accountToken(account) && (
            <p className="muted small">Connecte Google pour retrouver les liens de l'email (signer, payer…).</p>
          )}
          {addingLink ? (
            <form
              className="link-add"
              onSubmit={(e) => {
                e.preventDefault();
                addLink();
              }}
            >
              <label>
                Nom
                <input value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} placeholder="Qonto, EDF, Free…" autoFocus />
              </label>
              <label>
                Adresse
                <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="app.qonto.com" inputMode="url" />
              </label>
              <div className="row-gap">
                <button type="submit" className="btn btn-primary" disabled={!linkUrl.trim()}>Ajouter le lien</button>
                <button type="button" className="btn" onClick={() => setAddingLink(false)}>Annuler</button>
              </div>
            </form>
          ) : (
            <div>
              <button type="button" className="link-btn" onClick={() => setAddingLink(true)}>+ Ajouter un lien</button>
            </div>
          )}
        </section>

        <section className="detail-section">
          <div className="detail-section-head">
            <h3>{t.program ? 'Tes activités' : 'Étapes'}</h3>
            {!t.program && p.total > 0 && <span className="muted">{p.done} sur {p.total}</span>}
          </div>
          {!t.program && p.total > 0 && (
            <div className="progress" aria-hidden="true"><span style={{ width: `${p.ratio * 100}%` }} /></div>
          )}
          {late.length > 0 && <p className="warn">{late.length} étape{late.length > 1 ? 's' : ''} en retard sur le planning.</p>}
          <ul className="steps">
            {t.steps.map((s) => (
              <li key={s.id} className={s.done && !t.program ? 'done' : ''}>
                {!t.program && <input
                  type="checkbox"
                  checked={s.done}
                  aria-label={`Étape faite : ${s.title}`}
                  onChange={() => update({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })}
                />}
                <input
                  className="step-title"
                  value={s.title}
                  aria-label="Nom de l'étape"
                  onChange={(e) => update({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)) })}
                />
                {!t.program && <input
                  type="date"
                  className={`step-date ${!s.done && s.date && late.includes(s) ? 'late' : ''}`}
                  value={s.date ?? ''}
                  aria-label="Date de l'étape"
                  onChange={(e) => update({ steps: t.steps.map((x) => (x.id === s.id ? { ...x, date: e.target.value || undefined } : x)) })}
                />}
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
            <input id="new-step" value={newStep} onChange={(e) => setNewStep(e.target.value)} placeholder={t.program ? 'Ajouter une activité…' : 'Ajouter une étape…'} />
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
  return (
    <Drawer title={`Rendez-vous : ${event.title}`} onClose={onClose}>
      <div className="detail">
        <h2 className="detail-title static">{event.title}</h2>
        <div className="detail-badges"><Pill tone="event" label={eventBadge(event)} /><span className="chip">{event.calendar}</span></div>
        <dl className="facts">
          <dt>Quand</dt>
          <dd>{eventWhen(event)}</dd>
          {event.location && (<><dt>Où</dt><dd>{event.location}</dd></>)}
        </dl>
        {event.description && <p className="event-desc">{event.description.replace(/<[^>]+>/g, ' ')}</p>}
        <div className="row-gap">
          {event.link && <a className="btn" href={event.link} target="_blank" rel="noreferrer">Ouvrir dans Google Agenda</a>}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onCreateTask(newTask({ title: `Préparer : ${event.title}`, date: eventDay(event), category: 'Agenda' }));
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
