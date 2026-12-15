import { useState } from 'react';
import { parseQuickAdd } from '../lib/dates';
import { shortDate } from '../lib/dates';
import { PRIORITY_LABEL } from '../lib/logic';
import { newTask } from '../lib/store';
import type { Task } from '../lib/types';

export function QuickAdd({ onAdd, autoFocus }: { onAdd: (t: Task) => void; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const parsed = text.trim() ? parseQuickAdd(text) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed?.title) return;
    onAdd(
      newTask({
        title: parsed.title,
        date: parsed.date,
        time: parsed.time,
        category: parsed.category || '',
        priority: parsed.priority ?? null,
      }),
    );
    setText('');
  };

  return (
    <form className="quickadd" onSubmit={submit}>
      <svg className="quickadd-plus" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
      <label htmlFor="quickadd-input" className="sr-only">
        Ajouter une tâche
      </label>
      <input
        id="quickadd-input"
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Ajouter : garage demain 10h #perso"
        autoComplete="off"
      />
      <button type="submit" className="btn btn-primary" disabled={!parsed?.title}>
        Ajouter
      </button>
      {parsed && (parsed.date || parsed.category || parsed.priority) && (
        <p className="quickadd-preview" aria-live="polite">
          <strong>{parsed.title || '…'}</strong>
          {parsed.date && <span className="chip">{shortDate(parsed.date)}{parsed.time ? ` ${parsed.time}` : ''}</span>}
          {parsed.category && <span className="chip">{parsed.category}</span>}
          {parsed.priority && <span className="chip">Priorité {PRIORITY_LABEL[parsed.priority].toLowerCase()}</span>}
        </p>
      )}
    </form>
  );
}
