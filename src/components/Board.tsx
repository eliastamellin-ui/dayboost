import { REPEAT_LABEL } from '../lib/repeat';
import { BoxPill, type Box } from './BoxPill';
import { useEffect, useRef, useState } from 'react';
import type { CalEvent, Status, Task } from '../lib/types';
import { eventBadge, eventDay, eventLastDay, eventSpan, eventSub, PRIORITY_LABEL, STATUS_CHOICES, STATUS_LABEL, isLate, labelOf, lateLabel, lateSince, progress, rowKey, statusTone, toneOf, type Row, type Tone } from '../lib/logic';
import { PROGRAM_LABEL, whenIsTime, whenLabel } from '../lib/program';
import { shortDate, todayISO } from '../lib/dates';
import { TaskIcon, taskIconId } from './TaskIcon';

export function Pill({ tone, label }: { tone: Tone; label: string }) {
  return <span className={`pill tone-${tone}`}>{label}</span>;
}

/** Une séance de programme est faite ou pas. */
const SESSION_CHOICES: Status[] = ['a_faire', 'fait'];

function StatusCell({ task, onStatus }: { task: Task; onStatus: (s: Status) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="status-cell">
      <button
        type="button"
        className={`pill pill-btn tone-${toneOf(task)}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Statut : ${labelOf(task)}. Changer`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {labelOf(task)}
      </button>
      {open && (
        <div className="status-menu" role="menu" onClick={(e) => e.stopPropagation()}>
          {(task.session ? SESSION_CHOICES : STATUS_CHOICES).map((s) => (
            <button
              key={s}
              type="button"
              role="menuitem"
              className={`pill tone-${statusTone(s)}`}
              onClick={() => {
                onStatus(s);
                setOpen(false);
              }}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


/** Mise en page téléphone : pas de cases, la sélection se fait par appui long (comme Gmail). */
const isPhone = () => window.matchMedia('(max-width: 860px)').matches;

/** Appui long (≈ 0,45 s) au doigt sur une ligne. Le toucher qui suit l'appui long n'ouvre pas la tâche. */
function useLongPress(onLongPress: (id: string) => void) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };
  const bind = (id: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch' || !isPhone()) return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        fired.current = true;
        start.current = null;
        navigator.vibrate?.(12);
        onLongPress(id);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent) => {
      if (isPhone()) e.preventDefault();
    },
  });
  /** true si ce clic est celui qui termine un appui long (à ignorer) */
  const consume = () => {
    const f = fired.current;
    fired.current = false;
    return f;
  };
  return { bind, consume };
}

function taskSub(t: Task) {
  const parts: string[] = [];
  if (t.time) parts.push(t.time);
  if (t.session?.when && !whenIsTime(t.session.when)) parts.push(whenLabel(t.session.when));
  if (t.session) parts.push(t.session.of);
  const p = progress(t);
  if (p.total) parts.push(`${p.done}/${p.total} ${t.program ? 'activités' : 'étapes'}`);
  if (t.category) parts.push(t.category);
  if (t.source) parts.push('Google Tasks');
  if (t.repeat) parts.push(`↻ ${REPEAT_LABEL[t.repeat].toLowerCase()}`);
  if (t.program) parts.push(`↻ ${PROGRAM_LABEL.toLowerCase()}`);
  return parts.join(' · ');
}

export function Board({
  title,
  color,
  rows,
  onOpenTask,
  onOpenEvent,
  onStatus,
  empty,
  action,
  selected,
  onSelect,
  onFocus,
  onDayDone,
  replyTaskIds,
  taskBox,
}: {
  title: string;
  color: string;
  rows: Row[];
  onOpenTask: (t: Task) => void;
  onOpenEvent: (e: CalEvent) => void;
  onStatus: (t: Task, s: Status) => void;
  empty?: string;
  action?: React.ReactNode;
  selected: Set<string>;
  onSelect: (ids: string[], on: boolean) => void;
  onFocus: (t: Task) => void;
  /** Seulement pour « Mon planning du jour » : colonne « Fait pour aujourd'hui » */
  onDayDone?: (t: Task) => void;
  /** Tâches dont l'email lié a reçu une nouvelle réponse */
  replyTaskIds?: Set<string>;
  /** Boîte mail de l'email lié à la tâche, quand plusieurs boîtes sont connectées */
  taskBox?: (t: Task) => Box | null;
}) {
  const dayCol = !!onDayDone;
  const today = todayISO();
  const [collapsed, setCollapsed] = useState(false);
  const taskIds = rows.flatMap((r) => (r.kind === 'task' && !r.task.session ? [r.task.id] : []));
  const allOn = taskIds.length > 0 && taskIds.every((id) => selected.has(id));
  const someOn = taskIds.some((id) => selected.has(id));
  const selecting = selected.size > 0;
  const press = useLongPress((id) => onSelect([id], true));
  /** Toucher une tâche : en mode sélection sur téléphone, on l'ajoute ou la retire ; sinon on ouvre sa fiche. */
  const activate = (t: Task) => {
    if (press.consume()) return;
    if (selecting && isPhone() && !t.session) onSelect([t.id], !selected.has(t.id));
    else onOpenTask(t);
  };
  return (
    <section className="board" style={{ ['--group' as string]: color }}>
      <h2 className="board-title">
        <button type="button" onClick={() => setCollapsed((c) => !c)} aria-expanded={!collapsed}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true" style={{ transform: collapsed ? 'rotate(-90deg)' : undefined }}>
            <path d="M6 9l6 6 6-6" />
          </svg>
          {title}
        </button>
        <span className="board-count">{rows.length} élément{rows.length > 1 ? 's' : ''}</span>
        {action}
      </h2>
      {!collapsed && (
        <div className="board-table" role="table" aria-label={title}>
          <div className={`board-row selectable board-head ${dayCol ? 'with-day' : ''}`} role="row">
            <span role="columnheader" className="cell-check">
              {taskIds.length > 0 && (
                <input
                  type="checkbox"
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = someOn && !allOn;
                  }}
                  onChange={() => onSelect(taskIds, !allOn)}
                  aria-label={`Tout sélectionner : ${title}`}
                />
              )}
            </span>
            <span role="columnheader" className="cell-sun" title="Mon planning du jour">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4.5" />
                <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
              </svg>
              <span className="sr-only">Planning du jour</span>
            </span>
            <span role="columnheader" className="head-title">Élément</span>
            {dayCol && <span role="columnheader" className="cell-day">Fait aujourd'hui</span>}
            <span role="columnheader">Statut</span>
            <span role="columnheader" className="col-wide">Échéance</span>
            <span role="columnheader" className="col-wide">Priorité</span>
            <span role="columnheader" className="col-wide">Catégorie</span>
          </div>
          {rows.length === 0 && <p className="board-empty">{empty || 'Rien ici pour le moment.'}</p>}
          {rows.map((r) =>
            r.kind === 'event' ? (
              <div className="board-row selectable clickable" role="row" key={'e' + r.event.id} onClick={() => onOpenEvent(r.event)}>
                <span role="cell" className="cell-check" />
                <span role="cell" className="cell-sun" />
                <button type="button" className="cell-title" role="cell" onClick={() => onOpenEvent(r.event)}>
                  <TaskIcon id="agenda" />
                  <span className="txt">
                    <span className="t">{r.event.title}</span>
                    <span className="s">{eventSub(r.event, r.day)}</span>
                  </span>
                </button>
                <span role="cell" className="cell-pill"><Pill tone="event" label={eventBadge(r.event, r.day)} /></span>
                <span role="cell" className="cell col-wide">
                  {eventSpan(r.event) > 1 ? `→ ${shortDate(eventLastDay(r.event))}` : shortDate(eventDay(r.event))}
                </span>
                <span role="cell" className="cell col-wide prio-none">–</span>
                <span role="cell" className="cell col-wide muted">Agenda</span>
              </div>
            ) : (
              <div className={`board-row selectable clickable ${dayCol ? 'with-day' : ''} ${selected.has(r.task.id) && !r.task.session ? 'is-selected' : ''}`} role="row" key={rowKey(r.task)} onClick={() => activate(r.task)} {...(r.task.session ? {} : press.bind(r.task.id))}>
                <span role="cell" className="cell-check" onClick={(e) => e.stopPropagation()}>
                  {/* Pas de sélection sur une séance : la supprimer supprimerait tout le programme. */}
                  {!r.task.session && (
                    <input
                      type="checkbox"
                      checked={selected.has(r.task.id)}
                      onChange={(e) => onSelect([r.task.id], e.target.checked)}
                      aria-label={`Sélectionner : ${r.task.title}`}
                    />
                  )}
                </span>
                <span role="cell" className="cell-sun" onClick={(e) => e.stopPropagation()}>
                  {r.task.status !== 'fait' || r.task.focus === today ? (
                    <button
                      type="button"
                      className={`sun ${r.task.focus === today ? 'on' : ''}`}
                      aria-pressed={r.task.focus === today}
                      title={r.task.focus === today ? 'Retirer de mon planning du jour' : 'Ajouter à mon planning du jour'}
                      aria-label={`${r.task.focus === today ? 'Retirer de' : 'Ajouter à'} mon planning du jour : ${r.task.title}`}
                      onClick={() => onFocus(r.task)}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill={r.task.focus === today ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="4.5" />
                        <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
                      </svg>
                    </button>
                  ) : null}
                </span>
                <button type="button" className="cell-title" role="cell" aria-pressed={selecting && isPhone() ? selected.has(r.task.id) : undefined}>
                  <TaskIcon id={taskIconId(r.task)} checked={selected.has(r.task.id) && !r.task.session} />
                  <span className="txt">
                    <span className={`t ${r.task.status === 'fait' ? 'done' : ''} ${dayCol && r.task.dayDone === today ? 'day-done' : ''}`}>{r.task.title}</span>
                    <span className="s">
                      {replyTaskIds?.has(r.task.id) && <span className="reply-badge">Nouvelle réponse</span>}
                      <BoxPill box={taskBox?.(r.task) ?? null} />
                      {taskSub(r.task)}
                    </span>
                  </span>
                </button>
                {dayCol && (
                  <span role="cell" className="cell-day" onClick={(e) => e.stopPropagation()}>
                    {r.task.status !== 'fait' && !r.task.session && (
                      <button
                        type="button"
                        className={`day-btn ${r.task.dayDone === today ? 'on' : ''}`}
                        aria-pressed={r.task.dayDone === today}
                        title={r.task.dayDone === today ? "Annuler : pas encore fait pour aujourd'hui" : "Fait pour aujourd'hui (la tâche reste en cours)"}
                        onClick={() => onDayDone!(r.task)}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                        <span className="day-btn-label">{r.task.dayDone === today ? "Fait aujourd'hui" : "Fait pour aujourd'hui"}</span>
                      </button>
                    )}
                  </span>
                )}
                <span role="cell" className="cell-pill">
                  <StatusCell task={r.task} onStatus={(s) => onStatus(r.task, s)} />
                </span>
                <span role="cell" className={`cell col-wide ${isLate(r.task) ? 'cell-late' : ''}`}>
                  {isLate(r.task) ? `${lateLabel(r.task)} · ${shortDate(lateSince(r.task)).toLowerCase()}` : shortDate(r.task.deadline || r.task.date) || '–'}
                </span>
                <span role="cell" className={`cell col-wide prio-${r.task.priority || 'none'}`}>
                  {r.task.priority ? PRIORITY_LABEL[r.task.priority] : '–'}
                </span>
                <span role="cell" className="cell col-wide muted">{r.task.category || '–'}</span>
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}
