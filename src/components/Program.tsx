import { useState } from 'react';
import type { Program, ProgramSlot, SessionWhen, Task } from '../lib/types';
import { ICON_PATHS } from '../lib/icons';
import { plannedOn, programProgress, programWeek, sessionIcon, WEEKDAYS, WHEN_LABEL, whenIsTime, whenLabel, type SessionState } from '../lib/program';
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

/** Dans la fiche : les 7 jours, et le choix des séances de chacun. */
export function ProgramEditor({ task, onChange }: { task: Task; onChange: (patch: Partial<Task>) => void }) {
  const [open, setOpen] = useState<number | null>(() => (task.program!.days.some((_, i) => plannedOn(task, i).length) ? null : 0));
  const [draft, setDraft] = useState('');
  const program = task.program!;
  const planned = program.days.reduce((n, _, i) => n + plannedOn(task, i).length, 0);
  const slotsOf = (i: number): ProgramSlot[] => plannedOn(task, i).map((p) => ({ step: p.step.id, when: p.when }));
  const withDay = (i: number, slots: ProgramSlot[]): Program => ({ ...program, days: program.days.map((x, k) => (k === i ? slots : x)) });
  const toggle = (i: number, id: string) => {
    const slots = slotsOf(i);
    onChange({ program: withDay(i, slots.some((s) => s.step === id) ? slots.filter((s) => s.step !== id) : [...slots, { step: id }]) });
  };
  const setWhen = (i: number, id: string, when?: SessionWhen) => onChange({ program: withDay(i, slotsOf(i).map((s) => (s.step === id ? { ...s, when } : s))) });

  const add = (i: number) => {
    const title = draft.trim();
    if (!title) return;
    const known = task.steps.find((s) => s.title.trim().toLowerCase() === title.toLowerCase());
    const step = known ?? { id: uid(), title, done: false };
    onChange({ program: withDay(i, [...slotsOf(i).filter((s) => s.step !== step.id), { step: step.id }]), ...(known ? {} : { steps: [...task.steps, step] }) });
    setDraft('');
  };

  return (
    <section className="detail-section">
      <div className="detail-section-head">
        <h3>Programme de la semaine</h3>
        <span className="muted small">{planned} activité{planned > 1 ? 's' : ''}</span>
      </div>
      <ul className="prog-days">
        {WEEKDAYS.map((name, i) => {
          const sessions = plannedOn(task, i);
          const isOpen = open === i;
          return (
            <li key={name} className={`${isOpen ? 'open' : ''} ${sessions.length ? '' : 'rest'}`}>
              <button type="button" className="prog-day" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : i); setDraft(''); }}>
                <span className="prog-head">
                  <span className="prog-name">{name}</span>
                  <span className="prog-count">{sessions.length ? `${sessions.length} activité${sessions.length > 1 ? 's' : ''}` : 'Repos'}</span>
                  <Glyph path={isOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} size={16} width={2.4} />
                </span>
                {sessions.length > 0 && (
                  <span className="prog-slots">
                    {sessions.map(({ step, when }) => (
                      <span key={step.id} className={`prog-slot ${toneClass(task, step.id)}`}>
                        <Glyph path={ICON_PATHS[sessionIcon(task, step.title)]} size={18} />
                        <span className="prog-label">{step.title || 'Sans nom'}</span>
                        {when && <span className="prog-when">{whenLabel(when)}</span>}
                      </span>
                    ))}
                  </span>
                )}
              </button>
              {isOpen && (
                <div className="prog-pick">
                  <div className="row-gap" role="group" aria-label={`Activités du ${name.toLowerCase()}`}>
                    <button type="button" className="prog-choice prog-rest" aria-pressed={sessions.length === 0} onClick={() => onChange({ program: withDay(i, []) })}>Repos</button>
                    {task.steps.map((s) => (
                      <button key={s.id} type="button" className={`prog-choice ${toneClass(task, s.id)}`} aria-pressed={sessions.some((x) => x.step.id === s.id)} onClick={() => toggle(i, s.id)}>
                        {s.title || 'Sans nom'}
                      </button>
                    ))}
                  </div>
                  {sessions.length > 0 && (
                    <ul className="prog-times">
                      {sessions.map(({ step, when }) => (
                        <li key={step.id}>
                          <span className="prog-label">{step.title || 'Sans nom'}</span>
                          <select
                            value={whenIsTime(when) ? 'heure' : (when ?? '')}
                            aria-label={`Moment de l'activité : ${step.title}`}
                            onChange={(e) => setWhen(i, step.id, e.target.value === 'heure' ? '18:00' : e.target.value || undefined)}
                          >
                            <option value="">Dans la journée</option>
                            {Object.entries(WHEN_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                            <option value="heure">Heure précise</option>
                          </select>
                          {whenIsTime(when) && (
                            <input type="time" value={when} aria-label={`Heure de l'activité : ${step.title}`} onChange={(e) => e.target.value && setWhen(i, step.id, e.target.value)} />
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <form className="step-add" onSubmit={(e) => { e.preventDefault(); add(i); }}>
                    <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Autre activité…" aria-label={`Nouvelle activité pour ${name.toLowerCase()}`} />
                    <button type="submit" className="btn">Ajouter</button>
                  </form>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small">Tu peux choisir plusieurs activités le même jour. Elles s'affichent dans Ma journée. Tout repart à zéro le lundi, même si tu en as raté une.</p>
    </section>
  );
}

const STATE_LABEL: Record<SessionState, string> = { faite: 'faite', ratee: 'ratée', prevue: 'prévue', avant: 'pas faite' };
const CHECK = 'M5 12.5l4.5 4.5L19 7';

/** Dans Ma journée : la semaine d'un programme en un coup d'œil. Toucher un jour passé coche une séance oubliée. */
export function ProgramWeekCard({ task, onOpen, onMark }: { task: Task; onOpen: () => void; onMark: (day: string, step: string, on: boolean) => void }) {
  const today = todayISO();
  const week = programWeek(task, today);
  const { total, done } = programProgress(task, today);
  const now = week.find((d) => d.day === today)!;
  const left = now.sessions.filter((s) => s.state === 'prevue');
  const next = week.find((d) => d.day > today && d.sessions.some((s) => s.state === 'prevue'));
  const names = (list: typeof left) => list.map((s) => s.step.title + (s.when ? ` (${whenLabel(s.when).toLowerCase()})` : '')).join(', ');
  const message =
    total > 0 && done === total
      ? 'Semaine complète, bravo !'
      : left.length
        ? `Aujourd'hui : ${names(left)}.`
        : next
          ? `${next.name} : ${names(next.sessions.filter((s) => s.state === 'prevue'))}.`
          : "Plus d'activité cette semaine. Tout repart lundi.";
  return (
    <section className="hero-card prog-card" aria-label={`Programme de la semaine : ${task.title}`}>
      <div className="detail-section-head">
        <h2><button type="button" onClick={onOpen} title="Ouvrir la fiche">{task.title}</button></h2>
        <strong>{done} sur {total}</strong>
      </div>
      <div className="prog-week">
        {week.map((d) => (
          <div key={d.day} className={`prog-col ${d.day === today ? 'is-today' : ''} ${d.sessions.length > 1 ? 'many' : ''}`}>
            <span aria-hidden="true">{d.name.slice(0, 3)}</span>
            {d.sessions.length === 0 && (
              <span className={`prog-tile is-repos ${d.day === today ? 'is-today' : ''}`} role="img" aria-label={`${d.name} : repos`}><Glyph path={ICON_PATHS.repos} size={22} /></span>
            )}
            {d.sessions.map(({ step, when, state }) => {
              const path = state === 'faite' ? CHECK : state === 'ratee' ? 'M8 12h8' : ICON_PATHS[sessionIcon(task, step.title)];
              const label = `${d.name}${when ? ` (${whenLabel(when).toLowerCase()})` : ''} : ${step.title}, ${STATE_LABEL[state]}`;
              const cls = `prog-tile ${toneClass(task, step.id)} is-${state} ${d.day === today ? 'is-today' : ''}`;
              const tile = <Glyph path={path} size={22} width={state === 'faite' ? 3 : 1.8} />;
              return d.day <= today ? (
                <button key={step.id} type="button" className={cls} title={label} aria-label={label} aria-pressed={state === 'faite'} onClick={() => onMark(d.day, step.id, state !== 'faite')}>{tile}</button>
              ) : (
                <span key={step.id} className={cls} role="img" title={label} aria-label={label}>{tile}</span>
              );
            })}
          </div>
        ))}
      </div>
      <p>{message}</p>
    </section>
  );
}
