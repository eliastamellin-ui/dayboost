import { useState } from 'react';
import type { Program, Task } from '../lib/types';
import { ICON_PATHS, type IconId } from '../lib/icons';
import { programProgress, programWeek, sessionIcon, WEEKDAYS, type DayState } from '../lib/program';
import { todayISO } from '../lib/dates';
import { uid } from '../lib/store';

/** Couleur d'une séance : sa place dans la liste des étapes. */
const toneClass = (t: Task, stepId?: string | null) => {
  const i = t.steps.findIndex((s) => s.id === stepId);
  return i < 0 ? 'prog-rest' : `prog-tone-${i % 5}`;
};

function Glyph({ path, size = 21, width = 1.8 }: { path: string; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** Dans la fiche : les 7 jours, et le choix de la séance de chacun. */
export function ProgramEditor({ task, onChange }: { task: Task; onChange: (patch: Partial<Task>) => void }) {
  const [open, setOpen] = useState<number | null>(() => (task.program!.days.some(Boolean) ? null : 0));
  const [draft, setDraft] = useState('');
  const program = task.program!;
  const planned = program.days.filter((id) => task.steps.some((s) => s.id === id)).length;
  const withDay = (i: number, id: string | null): Program => ({ ...program, days: program.days.map((x, k) => (k === i ? id : x)) });

  const add = (i: number) => {
    const title = draft.trim();
    if (!title) return;
    const known = task.steps.find((s) => s.title.trim().toLowerCase() === title.toLowerCase());
    const step = known ?? { id: uid(), title, done: false };
    onChange({ program: withDay(i, step.id), ...(known ? {} : { steps: [...task.steps, step] }) });
    setDraft('');
  };

  return (
    <section className="detail-section">
      <div className="detail-section-head">
        <h3>Programme de la semaine</h3>
        <span className="muted small">{planned} séance{planned > 1 ? 's' : ''}</span>
      </div>
      <ul className="prog-days">
        {WEEKDAYS.map((name, i) => {
          const step = task.steps.find((s) => s.id === program.days[i]);
          const isOpen = open === i;
          return (
            <li key={name} className={isOpen ? 'open' : ''}>
              <button type="button" className="prog-day" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : i); setDraft(''); }}>
                <span className="prog-name">{name}</span>
                <span className={`prog-slot ${toneClass(task, step?.id)}`}>
                  {step && <Glyph path={ICON_PATHS[sessionIcon(task, step.title)]} />}
                  <span className="prog-label">{step ? step.title || 'Sans nom' : 'Repos'}</span>
                  <Glyph path={isOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} size={16} width={2.4} />
                </span>
              </button>
              {isOpen && (
                <div className="prog-pick">
                  <div className="row-gap" role="group" aria-label={`Séance du ${name.toLowerCase()}`}>
                    <button type="button" className="prog-choice prog-rest" aria-pressed={!step} onClick={() => onChange({ program: withDay(i, null) })}>Repos</button>
                    {task.steps.map((s) => (
                      <button key={s.id} type="button" className={`prog-choice ${toneClass(task, s.id)}`} aria-pressed={s.id === step?.id} onClick={() => onChange({ program: withDay(i, s.id) })}>
                        {s.title || 'Sans nom'}
                      </button>
                    ))}
                  </div>
                  <form className="step-add" onSubmit={(e) => { e.preventDefault(); add(i); }}>
                    <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Autre séance…" aria-label={`Nouvelle séance pour ${name.toLowerCase()}`} />
                    <button type="submit" className="btn">Ajouter</button>
                  </form>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small">La séance du jour s'affiche dans Ma journée. Tout repart à zéro le lundi, même si tu en as raté une.</p>
    </section>
  );
}

const STATE_LABEL: Record<DayState, string> = { faite: 'faite', ratee: 'ratée', prevue: 'prévue', avant: 'pas faite', repos: 'repos' };
const CHECK = 'M5 12.5l4.5 4.5L19 7';

/** Dans Ma journée : la semaine d'un programme en un coup d'œil. Toucher un jour passé coche une séance oubliée. */
export function ProgramWeekCard({ task, onOpen, onMark }: { task: Task; onOpen: () => void; onMark: (day: string, on: boolean) => void }) {
  const today = todayISO();
  const week = programWeek(task, today);
  const { total, done } = programProgress(task, today);
  const now = week.find((d) => d.day === today)!;
  const next = week.find((d) => d.day > today && d.state === 'prevue');
  const message =
    total > 0 && done === total
      ? 'Semaine complète, bravo !'
      : now.state === 'prevue'
        ? `Aujourd'hui : ${now.step!.title}.`
        : next
          ? `Prochaine séance : ${next.step!.title}, ${next.name.toLowerCase()}.`
          : 'Plus de séance cette semaine. Tout repart lundi.';
  return (
    <section className="hero-card prog-card" aria-label={`Programme de la semaine : ${task.title}`}>
      <div className="detail-section-head">
        <h2><button type="button" onClick={onOpen} title="Ouvrir la fiche">{task.title}</button></h2>
        <strong>{done} sur {total}</strong>
      </div>
      <div className="prog-week">
        {week.map((d) => {
          const icon: IconId = d.step ? sessionIcon(task, d.step.title) : 'repos';
          const path = d.state === 'faite' ? CHECK : d.state === 'ratee' ? 'M8 12h8' : ICON_PATHS[icon];
          const label = `${d.name} : ${d.step ? `${d.step.title}, ${STATE_LABEL[d.state]}` : 'repos'}`;
          const cls = `prog-tile ${toneClass(task, d.step?.id)} is-${d.state} ${d.day === today ? 'is-today' : ''}`;
          const tile = <Glyph path={path} size={22} width={d.state === 'faite' ? 3 : 1.8} />;
          return (
            <div key={d.day} className={`prog-col ${d.day === today ? 'is-today' : ''}`}>
              <span aria-hidden="true">{d.name.slice(0, 3)}</span>
              {d.step && d.day <= today ? (
                <button type="button" className={cls} title={label} aria-label={label} aria-pressed={d.state === 'faite'} onClick={() => onMark(d.day, d.state !== 'faite')}>{tile}</button>
              ) : (
                <span className={cls} role="img" title={label} aria-label={label}>{tile}</span>
              )}
            </div>
          );
        })}
      </div>
      <p>{message}</p>
    </section>
  );
}
