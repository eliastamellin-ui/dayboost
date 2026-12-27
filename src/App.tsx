import { useEffect, useMemo, useRef, useState } from 'react';
import type { CalEvent, Status, Task, View } from './lib/types';
import { newTask, uid, useLocalState, useTasks } from './lib/store';
import { gmailIdOf, taskForThread, taskThreadId } from './lib/links';
import { calendarTemplateUrl, type Suggestion } from './lib/suggest';
import { useGoogle } from './lib/useGoogle';
import { dayGroups, dayProgress, eventCovers, type Row } from './lib/logic';
import { markSession, plannedOn, programOn, sessionsOn } from './lib/program';
import { ProgramWeekCard } from './components/Program';
import { addDays, daysBetween, fromISODate, longDate, shortDate, timeOf, toISODate, todayISO } from './lib/dates';
import { Board, Pill } from './components/Board';
import { QuickAdd } from './components/QuickAdd';
import { EventDetail, TaskDetail } from './components/Detail';
import { BoxPill, type Box } from './components/BoxPill';
import { Planner } from './components/Planner';
import { WeekReview } from './components/Review';
import { searchTasks } from './lib/search';
import { Welcome } from './components/Welcome';
import { THEME_KEY, applyTheme, THEME_LABEL, THEME_SHORT, setThemeMode, themeMode, type ThemeMode } from './lib/theme';
import { DEFAULT_PREFS, PUSH_PREFS_KEY, disablePush, enablePush, needsHomeScreen, pushEnabled, pushPrefs, pushServer, pushSupported, setPushPrefs, setPushServer, syncPush, testPush, type PushPrefs } from './lib/push';
import { IconDefs } from './components/TaskIcon';
import { AI_KEY, aiKey, setAiKey, taskFromMail, testKey, type MailTask, type Verdict } from './lib/ai';
import { DRIVE_APPDATA, ENABLED, OWNER, accountOwner, cloudEnabled, cloudLastSync, syncCloud } from './lib/cloud';
import { ACCOUNT_NAMES_KEY, GMAIL_MODIFY, gmailLinkProps, accountLabel, accountUsedHere, defaultAccountName, mainEmail, type AccountNames, archiveThread, configuredClientId, fetchMailAnyAccount, hasScope, hasSilentAccess, storedToken, tokenFor, type MailItem } from './lib/google';
import { DEFAULT_MAIL_FILTERS, MAIL_FILTERS_KEY, afterSince, type MailFilters } from './lib/mailFilters';
import { LINKED_KNOWN, SEEN_KEY, clearReplyNotifications, isNewReply, notifyReplies, replyKey } from './lib/replies';

const NAV: { id: View; label: string; icon: React.ReactNode }[] = [
  { id: 'jour', label: 'Ma journée', icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> },
  { id: 'taches', label: 'Toutes les tâches', icon: <><path d="M9 11l2 2 4-4" /><rect x="3" y="4" width="18" height="16" rx="3" /></> },
  { id: 'agenda', label: 'Agenda', icon: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  { id: 'reglages', label: 'Réglages', icon: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></> },
];

type SettingsId = 'comptes' | 'emails' | 'notifications' | 'planning' | 'apparence' | 'donnees';
const SETTINGS: { id: SettingsId; label: string; color: string; icon: React.ReactNode }[] = [
  { id: 'comptes', label: 'Comptes', color: 'var(--logo-blue)', icon: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></> },
  { id: 'emails', label: 'Emails affichés', color: 'var(--logo-mint)', icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></> },
  { id: 'notifications', label: 'Notifications', color: 'var(--logo-coral)', icon: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></> },
  { id: 'planning', label: 'Planning du jour', color: 'var(--logo-sun)', icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> },
  { id: 'apparence', label: 'Apparence', color: 'var(--logo-violet)', icon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /> },
  { id: 'donnees', label: 'Données et synchro', color: 'var(--logo-mint)', icon: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></> },
];

function SearchIcon() {
  return (
    <svg className="search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function MailBoard({ mails, verdicts, onArchive }: { mails: MailItem[]; verdicts: Record<string, Verdict>; onArchive: (m: MailItem) => void }) {
  const [showInfo, setShowInfo] = useState(false);
  const isInfo = (m: MailItem) => m.kind === 'a_repondre' && verdicts[m.id]?.verdict === 'info';
  const infoCount = mails.filter(isInfo).length;
  const shown = showInfo ? mails : mails.filter((m) => !isInfo(m));
  return (
    <section className="board" id="emails-a-relancer" style={{ ['--group' as string]: 'var(--c-late)' }}>
      <h2 className="board-title">
        <span className="board-title-static">Emails à relancer</span>
        <span className="board-count">{shown.length} email{shown.length > 1 ? 's' : ''}</span>
        {infoCount > 0 && (
          <button type="button" className="link-btn board-info-toggle" onClick={() => setShowInfo((v) => !v)}>
            {showInfo ? "Masquer ceux que l'IA classe « pour info »" : `+ ${infoCount} classé${infoCount > 1 ? 's' : ''} « pour info » par l'IA`}
          </button>
        )}
      </h2>
      <div className="board-table">
        {shown.length === 0 && <p className="board-empty">Aucun email en attente de réponse.</p>}
        {shown.map((m) => {
          const days = daysBetween(m.date.slice(0, 10), todayISO());
          return (
            <div className="board-row suggest-row mail-row" key={m.threadId}>
              <a className="cell-title" {...gmailLinkProps(m.link)} title="Ouvrir l'email dans Gmail">
                <span className="t">{m.subject}</span>
                <span className="s">
                  {m.from} · {m.kind === 'a_repondre' ? 'reçu' : 'envoyé'} il y a {days} jour{days > 1 ? 's' : ''}
                  {verdicts[m.id]?.reason && m.kind === 'a_repondre' ? ` · IA : ${verdicts[m.id].reason}` : ''}
                </span>
              </a>
              <span className="cell-pill">
                <Pill tone={isInfo(m) ? 'todo' : m.kind === 'a_repondre' ? 'mail' : 'wait'} label={isInfo(m) ? 'Pour info' : m.kind === 'a_repondre' ? 'À répondre' : 'En attente'} />
              </span>
              <span className="cell suggest-when">{shortDate(m.date.slice(0, 10))}</span>
              <span className="cell suggest-actions">
                <a className="btn btn-sm btn-primary" {...gmailLinkProps(m.link)}>{m.kind === 'a_repondre' ? 'Répondre' : 'Relancer'}</a>
                <button type="button" className="btn btn-sm" onClick={() => onArchive(m)} title="Archive dans Gmail et retire de la liste">Archiver</button>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SuggestionBoard({ items, onTask, onDone }: { items: Suggestion[]; onTask: (s: Suggestion) => void; onDone: (s: Suggestion) => void }) {
  if (items.length === 0) return null;
  return (
    <section className="board" style={{ ['--group' as string]: 'var(--c-blocked)' }}>
      <h2 className="board-title">
        <span className="board-title-static">Proposé depuis tes emails</span>
        <span className="board-count">{items.length} proposition{items.length > 1 ? 's' : ''}</span>
      </h2>
      <div className="board-table">
        {items.map((s) => {
          const when = s.date ? `${shortDate(s.date)}${s.time ? ` ${s.time}` : ''}` : 'sans date';
          return (
            <div className="board-row suggest-row" key={s.id}>
              <a className="cell-title" href={s.link} target="_blank" rel="noreferrer" title="Ouvrir l'email dans Gmail">
                <span className="t">{s.title}</span>
                <span className="s">De {s.from} · {s.snippet}</span>
              </a>
              <span className="cell-pill">
                <Pill tone={s.kind === 'event' ? 'event' : 'blocked'} label={s.kind === 'event' ? 'RDV ?' : 'Tâche ?'} />
              </span>
              <span className="cell suggest-when">{when}</span>
              <span className="cell suggest-actions">
                <a
                  className={`btn btn-sm ${s.kind === 'event' ? 'btn-primary' : ''}`}
                  href={calendarTemplateUrl(s)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => onDone(s)}
                >
                  Ajouter à l'agenda
                </a>
                <button type="button" className={`btn btn-sm ${s.kind === 'task' ? 'btn-primary' : ''}`} onClick={() => onTask(s)}>
                  En tâche
                </button>
                <button type="button" className="btn btn-sm btn-quiet" onClick={() => onDone(s)} aria-label={`Ignorer : ${s.title}`}>
                  Ignorer
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function StarredBoard({
  mails,
  since,
  tasks,
  onTask,
  onLink,
  onOpen,
  onUnstar,
  onArchive,
  seen,
  onSeen,
  boxOf,
}: {
  /** Boîte d'un email (nom court et couleur), quand plusieurs boîtes sont connectées */
  boxOf: (account?: string) => Box | null;
  mails: MailItem[];
  /** Date de début choisie dans Réglages (vide : pas de limite) */
  since: string;
  tasks: Task[];
  seen: string[];
  onSeen: (m: MailItem) => void;
  onTask: (m: MailItem) => void;
  onLink: (m: MailItem, t: Task) => void;
  onOpen: (t: Task) => void;
  onUnstar: (m: MailItem) => void;
  onArchive: (m: MailItem) => void;
}) {
  // « Lier à une tâche » : liste des tâches ouvertes, celles dont le titre ressemble à l'objet de l'email en premier.
  const [linking, setLinking] = useState<string | null>(null);
  const words = (x: string) => new Set(x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['re', 'tr', 'fwd'].includes(w)));
  const linkChoices = (m: MailItem) => {
    const w = words(m.subject);
    const score = (t: Task) => [...words(t.title)].filter((x) => w.has(x)).length;
    return tasks
      .filter((t) => t.status !== 'fait' && !t.sample)
      .map((t) => ({ t, s: score(t) }))
      .sort((a, b) => b.s - a.s || a.t.title.localeCompare(b.t.title))
      .map((x) => x.t);
  };
  // Les emails qui ont déjà une tâche passent dans une ligne repliée « Déjà en tâche »,
  // sauf quand une nouvelle réponse est arrivée : ils remontent en haut de la liste.
  const [showLinked, setShowLinked] = useState(false);
  const fresh = (m: MailItem) => isNewReply(m, seen);
  const withReply = mails.filter(fresh).sort((a, b) => b.reply!.date.localeCompare(a.reply!.date));
  const todo = mails.filter((m) => !fresh(m) && !taskForThread(tasks, m.threadId));
  const linked = mails.filter((m) => !fresh(m) && !!taskForThread(tasks, m.threadId));
  const ago = (iso: string) => {
    const d = daysBetween(iso.slice(0, 10), todayISO());
    return d === 0 ? "aujourd'hui" : d === 1 ? 'hier' : `il y a ${d} jours`;
  };
  return (
    <section className="board" style={{ ['--group' as string]: 'var(--c-progress)' }}>
      <h2 className="board-title">
        <span className="board-title-static">Emails à suivre</span>
        <span className="board-count">
          {todo.length} email{todo.length > 1 ? 's' : ''} sans tâche
          {withReply.length > 0 && ` · ${withReply.length} nouvelle${withReply.length > 1 ? 's' : ''} réponse${withReply.length > 1 ? 's' : ''}`}
        </span>
      </h2>
      <div className="board-table">
        {mails.length === 0 && (
          <p className="board-empty">
            {since
              ? `Aucun email étoilé depuis le ${fromISODate(since).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}, ta date de début (Réglages › Emails affichés).`
              : 'Mets une étoile sur un email dans Gmail pour le retrouver ici.'}
          </p>
        )}
        {mails.length > 0 && todo.length === 0 && withReply.length === 0 && <p className="board-empty">Tous tes emails étoilés ont déjà une tâche.</p>}
        {[...withReply, ...todo, ...(showLinked ? linked : [])].map((m) => {
          const task = taskForThread(tasks, m.threadId);
          const isNew = fresh(m);
          return (
            <div className={`board-row suggest-row ${isNew ? 'has-reply' : ''}`} key={m.threadId}>
              <a className="cell-title" {...gmailLinkProps(m.link)} title="Ouvrir l'email dans Gmail" onClick={() => isNew && onSeen(m)}>
                <span className="t">{m.subject}</span>
                <span className="s">
                  <BoxPill box={boxOf(m.account)} />
                  {isNew ? `Réponse de ${m.reply!.from} ${ago(m.reply!.date)} : ${m.reply!.snippet}` : `De ${m.from} · reçu ${ago(m.date)}`}
                </span>
              </a>
              <span className="cell-pill">
                {isNew ? (
                  <Pill tone="mail" label="Nouvelle réponse" />
                ) : task ? (
                  <Pill tone={task.status === 'fait' ? 'done' : 'progress'} label={task.status === 'fait' ? 'Tâche faite' : 'En tâche'} />
                ) : (
                  <Pill tone="wait" label="À suivre" />
                )}
              </span>
              <span className="cell suggest-when">{shortDate((isNew ? m.reply!.date : m.date).slice(0, 10))}</span>
              <span className="cell suggest-actions">
                {isNew && (
                  <>
                    <a className="btn btn-sm btn-primary" {...gmailLinkProps(m.link)} onClick={() => onSeen(m)}>Lire la réponse</a>
                    <button type="button" className="btn btn-sm" onClick={() => onSeen(m)} title="Retire le badge « Nouvelle réponse »">Vu</button>
                  </>
                )}
                {task ? (
                  <button type="button" className="btn btn-sm" onClick={() => onOpen(task)}>Voir la tâche</button>
                ) : linking === m.threadId ? (
                  <select
                    className="link-task-select"
                    autoFocus
                    defaultValue=""
                    aria-label="Choisir la tâche à laquelle lier cet email"
                    onChange={(e) => {
                      const t = tasks.find((x) => x.id === e.target.value);
                      if (t) onLink(m, t);
                      setLinking(null);
                    }}
                    onBlur={() => setLinking(null)}
                  >
                    <option value="" disabled>Lier à quelle tâche ?</option>
                    {linkChoices(m).map((t) => (
                      <option key={t.id} value={t.id}>{t.title}</option>
                    ))}
                  </select>
                ) : (
                  <>
                    <button type="button" className={`btn btn-sm ${isNew ? '' : 'btn-primary'}`} onClick={() => onTask(m)}>En faire une tâche</button>
                    <button type="button" className="btn btn-sm" onClick={() => setLinking(m.threadId)} title="Tu as déjà une tâche pour cet email : relie-les">Lier à une tâche</button>
                  </>
                )}
                {!isNew && <a className="btn btn-sm" {...gmailLinkProps(m.link)}>Ouvrir</a>}
                <button type="button" className="btn btn-sm" onClick={() => onUnstar(m)} title="Retire l'étoile dans Gmail : l'email reste dans ta boîte">Retirer l'étoile</button>
                <button type="button" className="btn btn-sm" onClick={() => onArchive(m)} title="Retire l'étoile et archive l'email dans Gmail">Archiver</button>
              </span>
            </div>
          );
        })}
        {linked.length > 0 && (
          <button type="button" className="linked-toggle" aria-expanded={showLinked} onClick={() => setShowLinked((v) => !v)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true" style={{ transform: showLinked ? undefined : 'rotate(-90deg)' }}>
              <path d="M6 9l6 6 6-6" />
            </svg>
            {showLinked ? 'Masquer' : 'Voir'} les emails déjà en tâche ({linked.length})
          </button>
        )}
      </div>
    </section>
  );
}

/** En-tête du jour : anneau de progression (le cercle du logo), prochain rendez-vous, emails à relancer. */
function DayHero({ planTasks, todayRows, nextEvent, mailCount }: { planTasks: Task[]; todayRows: Row[]; nextEvent?: CalEvent; mailCount: number }) {
  const today = todayISO();
  let pct: number;
  let title: string;
  let text: string;
  if (planTasks.length) {
    const total = planTasks.length;
    const score = planTasks.reduce((n, t) => n + dayProgress(t, today), 0);
    const done = planTasks.filter((t) => dayProgress(t, today) === 1).length;
    pct = Math.round((score / total) * 100);
    const left = total - done;
    title = left === 0 ? 'Planning bouclé, bravo !' : pct > 0 ? 'Ta journée avance' : 'C\'est parti';
    text = `${done} faite${done > 1 ? 's' : ''} sur ${total} dans ton planning.${left > 0 ? ` Encore ${left} et c'est bouclé.` : ''}`;
  } else {
    const ts = todayRows.flatMap((r) => (r.kind === 'task' ? [r.task] : []));
    const done = ts.filter((t) => t.status === 'fait').length;
    pct = ts.length ? Math.round((done / ts.length) * 100) : 0;
    title = ts.length ? 'Aujourd\'hui' : 'Journée libre';
    text = ts.length ? `${done} terminée${done > 1 ? 's' : ''} sur ${ts.length}. Choisis tes tâches du jour avec le soleil.` : 'Rien de prévu. Ajoute une tâche ou choisis-en pour ton planning.';
  }
  const mins = nextEvent ? Math.round((new Date(nextEvent.start).getTime() - Date.now()) / 60000) : 0;
  const inTime = mins < 60 ? `dans ${Math.max(mins, 1)} min` : `dans ${Math.floor(mins / 60)} h${mins % 60 ? String(mins % 60).padStart(2, '0') : ''}`;
  return (
    <section className="hero" aria-label="Résumé du jour">
      <div className="hero-card hero-day">
        <div className={`ring ${pct >= 100 ? 'full' : ''}`} style={{ ['--pct' as string]: `${pct}%` }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avancement de la journée">
          <span>{pct}%</span>
        </div>
        <div>
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
      </div>
      {nextEvent && (
        <div className="hero-card hero-event">
          <div className="kicker-row">
            <span className="hero-kicker">Prochain rendez-vous</span>
            <span className="hero-kicker muted">{inTime}</span>
          </div>
          <div className="when">
            <div style={{ minWidth: 0 }}>
              <div className="time">{timeOf(nextEvent.start)}</div>
              <div className="what">{nextEvent.title}</div>
              <p className="muted small">{nextEvent.location || nextEvent.calendar}</p>
            </div>
          </div>
        </div>
      )}
      {mailCount > 0 && (
        <div className="hero-card hero-mail">
          <span className="hero-kicker">Emails à relancer</span>
          <span className="big">{mailCount}</span>
          <a href="#emails-a-relancer">Voir les emails</a>
        </div>
      )}
    </section>
  );
}

export default function App() {
  const { tasks, upsert, patchMany, remove, removeMany, removeSamples, mergeGoogleTasks } = useTasks();
  const g = useGoogle(mergeGoogleTasks);
  const [view, setView] = useState<View>('jour');
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [openEvent, setOpenEvent] = useState<CalEvent | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchTick, setSearchTick] = useState(0);
  /** Ouvre « Tâches » et met le curseur dans la recherche. */
  const openSearch = () => {
    setView('taches');
    setSearchTick((n) => n + 1);
  };
  useEffect(() => {
    if (!searchTick) return;
    searchRef.current?.focus();
    searchRef.current?.select();
  }, [searchTick]);
  // « / » ou Ctrl/Cmd + K, n'importe où (hors champ de saisie) : rechercher une tâche.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        openSearch();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const [planning, setPlanning] = useState(false);
  const [review, setReview] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(themeMode);
  // Réglages : liste de rubriques (sur téléphone, une rubrique à la fois avec retour).
  const [settingsTab, setSettingsTab] = useState<SettingsId | null>(null);
  const [clientId, setClientId] = useState(configuredClientId());
  // Compte DayBoost : les données suivent l'adresse Google, pas l'appareil.
  const [cloudOn, setCloudOn] = useState(cloudEnabled);
  const [, setCloudTick] = useState(0);
  const [noAccount, setNoAccount] = useLocalState('dayboost.noAccount', false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const onLocal = (e: Event) => (e as CustomEvent).detail === ENABLED && setCloudOn(cloudEnabled());
    // Déconnexion ou changement de compte dans un autre onglet.
    const onStorage = (e: StorageEvent) => {
      if (e.key === OWNER && e.oldValue && e.newValue !== e.oldValue) window.location.reload();
    };
    window.addEventListener('dayboost:local', onLocal);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('dayboost:local', onLocal);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  // Nom court de chaque boîte (« Karma », « Ouiliving », « Elias »), affiché en pastille dès qu'il y a plusieurs boîtes.
  const [accountNames, setAccountNames] = useLocalState<AccountNames>(ACCOUNT_NAMES_KEY, {});
  const boxOf = (account?: string): Box | null =>
    g.accounts.length
      ? { name: accountLabel(account, accountNames), email: account ?? mainEmail(), tone: account ? Math.max(0, g.accounts.indexOf(account)) + 1 : 0 }
      : null;
  const [aiInput, setAiInput] = useState('');
  const [aiSaved, setAiSaved] = useState(() => !!aiKey());
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const saveAiKey = async () => {
    const k = aiInput.trim();
    if (!k) return;
    setAiStatus({ ok: true, text: 'Vérification de la clé…' });
    try {
      const model = await testKey(k);
      setAiKey(k);
      setAiSaved(true);
      setAiInput('');
      setAiStatus({ ok: true, text: `Clé enregistrée. Modèle utilisé : ${model}.` });
      if (g.connected) void g.sync();
    } catch (e) {
      setAiStatus({ ok: false, text: (e as Error).message });
    }
  };

  const openTask = tasks.find((t) => t.id === openTaskId) || null;
  const categories = useMemo(() => [...new Set(tasks.map((t) => t.category).filter(Boolean))].sort(), [tasks]);
  const groups = useMemo(() => dayGroups(tasks, g.events), [tasks, g.events]);
  const hasSamples = tasks.some((t) => t.sample);
  // Réglages › Emails affichés : les listes d'emails cochées et la date de début.
  const [storedMailFilters, setMailFilters] = useLocalState<Partial<MailFilters>>(MAIL_FILTERS_KEY, DEFAULT_MAIL_FILTERS);
  const mailF = useMemo<MailFilters>(() => ({ ...DEFAULT_MAIL_FILTERS, ...storedMailFilters }), [storedMailFilters]);
  const updateMailFilters = (p: Partial<MailFilters>) => setMailFilters((f) => ({ ...DEFAULT_MAIL_FILTERS, ...f, ...p }));
  // Les listes déjà chargées sont filtrées tout de suite ; une synchro suit pour aller chercher ce qui manque.
  const mailFiltersJson = JSON.stringify(mailF);
  const firstFilters = useRef(mailFiltersJson);
  const { connected: gConnected, sync: gSync, syncing: gSyncing } = g;
  useEffect(() => {
    // Une synchro en cours a pu partir avec les anciens réglages : on attend qu'elle finisse pour en relancer une.
    if (mailFiltersJson === firstFilters.current || !gConnected || gSyncing) return;
    const t = setTimeout(() => {
      firstFilters.current = mailFiltersJson;
      void gSync(false);
    }, 1200);
    return () => clearTimeout(t);
  }, [mailFiltersJson, gConnected, gSync, gSyncing]);
  // Propositions déjà acceptées ou ignorées : on ne les remontre pas.
  const [handled, setHandled] = useLocalState<string[]>('dayboost.suggestions.handled', []);
  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    if (!mailF.suggestions) return [];
    return g.suggestions
      .filter((s) => !handled.includes(s.id) && !(s.date && s.date < todayISO()) && !tasks.some((t) => taskThreadId(t) === s.threadId))
      .filter((s) => (seen.has(s.threadId) ? false : (seen.add(s.threadId), true)))
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  }, [g.suggestions, handled, tasks, mailF]);
  const markHandled = (s: Suggestion) => setHandled((h) => [...h.slice(-300), s.id]);
  // Emails archivés : retirés de la liste tout de suite, puis archivés dans Gmail.
  // Si un nouveau message arrive dans la conversation, elle peut revenir.
  const [hiddenMails, setHiddenMails] = useLocalState<string[]>('dayboost.mails.hidden', []);
  const [mailError, setMailError] = useState<string | null>(null);
  // Prochain rendez-vous d'aujourd'hui (recalculé à chaque affichage pour ne pas garder un rendez-vous passé)
  const nextEvent = g.events
    .filter((e) => !e.allDay && e.start.slice(0, 10) === todayISO() && new Date(e.start).getTime() > Date.now())
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  const followUps = useMemo(
    () =>
      g.mails.filter(
        (m) => !hiddenMails.includes(`${m.threadId}:${m.id}`) && (m.kind === 'a_repondre' ? mailF.toReply : mailF.waiting) && afterSince(m.date, mailF),
      ),
    [g.mails, hiddenMails, mailF],
  );
  // Étoilés de plus d'un an : masqués (l'étoile reste dans Gmail).
  const starredShown = useMemo(() => {
    if (!mailF.starred) return [];
    const limit = toISODate(addDays(new Date(), -365));
    return g.starred.filter((m) => m.date.slice(0, 10) >= limit && afterSince(m.date, mailF) && !hiddenMails.includes(`${m.threadId}:${m.id}`));
  }, [g.starred, hiddenMails, mailF]);
  // Réponses arrivées sur les emails à suivre : badge « Nouvelle réponse » jusqu'à ce que tu l'ouvres, et notification.
  const [repliesSeen, setRepliesSeen] = useLocalState<string[]>(SEEN_KEY, []);
  const markReplySeen = (m: MailItem) => m.reply && setRepliesSeen((s) => (s.includes(replyKey(m)) ? s : [...s.slice(-500), replyKey(m)]));
  // Suivis : les emails étoilés, plus ceux liés à une tâche ouverte (« Email lié ») sans étoile.
  const followed = useMemo(() => {
    const ids = new Set(starredShown.map((m) => m.threadId));
    return [...starredShown, ...g.linked.filter((m) => !ids.has(m.threadId))];
  }, [starredShown, g.linked]);
  const newReplies = useMemo(() => new Map(followed.filter((m) => isNewReply(m, repliesSeen)).map((m) => [m.threadId, m])), [followed, repliesSeen]);
  const replyTaskIds = useMemo(
    () => new Set(tasks.filter((t) => t.status !== 'fait' && newReplies.has(taskThreadId(t) || '')).map((t) => t.id)),
    [tasks, newReplies],
  );
  useEffect(() => {
    // Email tout juste lié à une tâche : le message déjà là quand tu l'as lié n'est pas une nouvelle réponse.
    const known: string[] = JSON.parse(localStorage.getItem(LINKED_KNOWN) || '[]');
    const first = g.linked.filter((m) => !known.includes(m.threadId));
    let seen = repliesSeen;
    if (first.length) {
      localStorage.setItem(LINKED_KNOWN, JSON.stringify([...known, ...first.map((m) => m.threadId)].slice(-500)));
      const keys = first.filter((m) => m.reply).map(replyKey);
      if (keys.length) {
        seen = [...repliesSeen, ...keys];
        setRepliesSeen((s) => [...s.slice(-500), ...keys.filter((k) => !s.includes(k))]);
      }
    }
    void notifyReplies(followed, seen, (m) => {
      const title = taskForThread(tasks, m.threadId)?.title || m.subject;
      const box = boxOf(m.account);
      return box ? `${box.name} · ${title}` : title;
    }).catch(() => {});
    // Seulement quand la synchro Gmail rapporte de nouveaux emails.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.starred, g.linked]);
  // Réponse ouverte ou marquée « Vu » (ici ou sur l'autre appareil) : sa notification disparaît aussi.
  useEffect(() => {
    void clearReplyNotifications(followed, repliesSeen).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repliesSeen]);
  // Tâche liée à un email étoilé qui passe en Terminé : on propose de retirer l'étoile dans Gmail.
  const [unstarOffer, setUnstarOffer] = useState<{ task: Task; mail: MailItem } | null>(null);
  const prevDone = useRef<Map<string, boolean> | null>(null);
  useEffect(() => {
    const now = new Map(tasks.map((t) => [t.id, t.status === 'fait']));
    const before = prevDone.current;
    prevDone.current = now;
    if (!before) return;
    for (const t of tasks) {
      if (t.status !== 'fait' || before.get(t.id) !== false) continue;
      const id = taskThreadId(t);
      const mail = id ? starredShown.find((m) => m.threadId === id) : undefined;
      if (mail) setUnstarOffer({ task: t, mail });
    }
  }, [tasks, starredShown]);
  useEffect(() => {
    if (!unstarOffer) return;
    const id = window.setTimeout(() => setUnstarOffer(null), 12000);
    return () => window.clearTimeout(id);
  }, [unstarOffer]);
  const archiveMail = async (m: MailItem, labels: string[] = ['INBOX']) => {
    setMailError(null);
    setHiddenMails((h) => [...h.slice(-500), `${m.threadId}:${m.id}`]);
    try {
      // Le premier archivage demande à Google le droit de modifier Gmail (une seule fois).
      const token = await tokenFor(m.account, [GMAIL_MODIFY]);
      await archiveThread(token, m.threadId, labels);
    } catch (e) {
      setMailError(`L'email est retiré de la liste, mais Gmail ne l'a pas archivé : ${(e as Error).message}`);
    }
  };
  // Après chaque modification (tâches, emails ignorés…), synchro avec l'autre appareil quelques secondes plus tard,
  // et aussi quand on revient sur l'app.
  useEffect(() => {
    if (!cloudOn) return;
    const go = () => {
      const token = storedToken();
      if (token && hasScope(DRIVE_APPDATA)) syncCloud(token).catch(() => {});
    };
    const id = window.setTimeout(go, 3000);
    return () => window.clearTimeout(id);
  }, [cloudOn, tasks, handled, hiddenMails, repliesSeen, mailFiltersJson, g.accounts, accountNames]);
  // Récupère les changements de l'autre appareil : toutes les 30 s tant que l'app est à l'écran, et dès qu'on y revient.
  useEffect(() => {
    if (!cloudOn) return;
    const go = () => {
      if (document.visibilityState !== 'visible') return;
      const token = storedToken();
      if (token && hasScope(DRIVE_APPDATA)) syncCloud(token).then(() => setCloudTick((n) => n + 1)).catch(() => {});
    };
    go();
    const id = window.setInterval(go, 30_000);
    document.addEventListener('visibilitychange', go);
    window.addEventListener('focus', go);
    window.addEventListener('online', go);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', go);
      window.removeEventListener('focus', go);
      window.removeEventListener('online', go);
    };
  }, [cloudOn]);
  // L'accès Google dure 1 heure. Si le serveur garde un accès permanent, il est renouvelé sans rien afficher
  // (au lancement, au retour sur l'app). Sinon, ou si Google demande une validation, la première fois que tu touches
  // l'écran, DayBoost ouvre la fenêtre Google puis resynchronise.
  useEffect(() => {
    if (!g.connected) return;
    // Une seule tentative automatique toutes les 30 minutes : si la fenêtre Google est fermée ou refusée,
    // on ne la réaffiche pas à chaque clic (un bandeau « Reconnecter » prend le relais).
    // Les autres boîtes suivent, une par contact (Google n'ouvre qu'une fenêtre par clic).
    const onTouch = () => {
      const due = (key: string) => {
        const last = Number(localStorage.getItem(key) || 0);
        if (Date.now() - last < 30 * 60 * 1000) return false;
        localStorage.setItem(key, String(Date.now()));
        return true;
      };
      if (!storedToken()) {
        if (g.syncing) return;
        // Renouvelable sans fenêtre : pas besoin d'attendre 30 minutes ni d'ouvrir Google.
        if (hasSilentAccess()) return void g.sync(false);
        if (due('dayboost.google.autoRenewAt')) void g.sync();
        return;
      }
      const acc = g.expiredAccounts.find((a) => hasSilentAccess(a) || (accountUsedHere(a) && due(`dayboost.google.autoRenewAt:${a}`)));
      if (acc) void g.renewAccount(acc).catch(() => {});
    };
    window.addEventListener('pointerdown', onTouch, true);
    return () => window.removeEventListener('pointerdown', onTouch, true);
  }, [g.connected, g.sync, g.syncing, g.expiredAccounts, g.renewAccount]);
  const starredToTask = (m: MailItem) => {
    const t = newTask({
      title: m.subject.replace(/^((re|tr|fwd?|fw)\s*:\s*)+/i, '').trim() || m.subject,
      category: 'Email',
      mail: { threadId: m.threadId, link: m.link, from: m.from, account: m.account },
      notes: `Email de ${m.from} :\n« ${m.snippet} »`,
    });
    upsert(t);
    setOpenTaskId(t.id);
  };
  // Email étoilé relié à une tâche déjà existante : la tâche garde tout, elle reçoit juste l'email (et son résumé sera refait).
  const linkStarred = (m: MailItem, t: Task) => {
    patchMany(new Map([[t.id, { mail: { threadId: m.threadId, link: m.link, from: m.from, account: m.account }, mailSummary: undefined, links: undefined }]]));
  };
  const suggestionToTask = (s: Suggestion) => {
    const t = newTask({
      title: s.title,
      // « avant le 20 janvier » est une échéance ; un rendez-vous garde son jour et son heure.
      ...(s.kind === 'task' ? { deadline: s.date } : { date: s.date, time: s.time }),
      category: 'Email',
      mail: { threadId: s.threadId, link: s.link, from: s.from },
      notes: `Depuis l'email de ${s.from} :\n« ${s.snippet} »`,
    });
    upsert(t);
    markHandled(s);
    setOpenTaskId(t.id);
  };

  // Une séance de programme se coche pour son jour ; la tâche du programme, elle, reste ouverte.
  const setSession = (id: string, day: string, step: string, on: boolean) => {
    const parent = tasks.find((x) => x.id === id);
    if (parent) patchMany(new Map([[id, markSession(parent, day, step, on)]]));
  };
  const setStatus = (t: Task, s: Status) => (t.session ? setSession(t.id, t.session.day, t.session.step, s === 'fait') : upsert({ ...t, status: s }));
  // Après un ajout : soit on ouvre la fiche tout de suite, soit un bandeau propose de l'ouvrir pendant quelques secondes.
  const [justAdded, setJustAdded] = useState<Task | null>(null);
  useEffect(() => {
    if (!justAdded) return;
    const t = window.setTimeout(() => setJustAdded(null), 7000);
    return () => window.clearTimeout(t);
  }, [justAdded]);
  const add = (t: Task, open = false) => {
    upsert(t);
    if (open) {
      setJustAdded(null);
      setOpenTaskId(t.id);
    } else setJustAdded(t);
  };
  // Lien Gmail collé dans l'ajout rapide : Gemini lit l'email et prépare la tâche (titre, dates, priorité, étapes, résumé).
  const addFromMail = async (link: string) => {
    const ref = gmailIdOf(link);
    if (!ref) throw new Error("Ce n'est pas un lien Gmail.");
    if (!g.connected) throw new Error("Connecte Google dans Réglages pour que DayBoost puisse lire l'email.");
    const { mail, account } = await fetchMailAnyAccount(ref, undefined, link);
    const already = taskForThread(tasks, mail.threadId);
    if (already) {
      setOpenTaskId(already.id);
      return;
    }
    let mt: MailTask = { title: mail.subject || "Traiter l'email", priority: null, category: '', steps: [], points: [] };
    if (aiKey()) mt = await taskFromMail(mail, categories);
    const now = new Date().toISOString();
    add(
      newTask({
        title: mt.title,
        date: mt.date,
        time: mt.date ? mt.time : undefined,
        deadline: mt.deadline,
        priority: mt.priority,
        category: mt.category,
        steps: mt.steps.map((title) => ({ id: uid(), title, done: false })),
        mail: { threadId: mail.threadId, link, from: mail.from, account },
        mailSummary: mt.points.length ? { points: mt.points, at: now, threadId: mail.threadId } : undefined,
      }),
      true,
    );
  };
  // Sélection multiple (cases à cocher) pour supprimer plusieurs tâches d'un coup.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const onSelect = (ids: string[], on: boolean) => {
    setConfirmDelete(false);
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const clearSelection = () => {
    setSelected(new Set());
    setConfirmDelete(false);
  };
  // Notifications push : la liste des prochains rappels est renvoyée au serveur quand tâches ou rendez-vous changent.
  const [pushOn, setPushOn] = useState(pushEnabled);
  const [pushUrl, setPushUrl] = useState(pushServer);
  const [prefs, setPrefs] = useState<PushPrefs>(pushPrefs);
  const [pushMsg, setPushMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    if (!pushOn) return;
    const id = window.setTimeout(() => void syncPush(tasks, g.events).catch((e) => setPushMsg({ ok: false, text: (e as Error).message })), 3000);
    return () => window.clearTimeout(id);
  }, [pushOn, tasks, g.events, prefs]);
  const pushAction = async (fn: () => Promise<void>, ok: string) => {
    setPushBusy(true);
    setPushMsg(null);
    try {
      await fn();
      setPushOn(pushEnabled());
      setPushMsg({ ok: true, text: ok });
    } catch (e) {
      setPushMsg({ ok: false, text: (e as Error).message });
    } finally {
      setPushBusy(false);
    }
  };
  const updatePrefs = (p: Partial<PushPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    setPushPrefs(next);
  };
  // Option : les tâches du planning d'un jour passé, pas terminées, reviennent toutes seules au planning d'aujourd'hui.
  const [carryOver, setCarryOver] = useLocalState('dayboost.carryOver', false);
  // Réglage reçu d'un autre appareil : l'affichage suit.
  useEffect(() => {
    const onLocal = (e: Event) => {
      const key = (e as CustomEvent).detail;
      if (key === THEME_KEY) {
        setTheme(themeMode());
        applyTheme();
      } else if (key === PUSH_PREFS_KEY) setPrefs(pushPrefs());
      else if (key === AI_KEY) setAiSaved(!!aiKey());
    };
    window.addEventListener('dayboost:local', onLocal);
    return () => window.removeEventListener('dayboost:local', onLocal);
  }, []);
  // Réglage changé ici : il part vers l'autre appareil quelques secondes plus tard.
  useEffect(() => {
    if (!cloudOn) return;
    const id = window.setTimeout(() => {
      const token = storedToken();
      if (token && hasScope(DRIVE_APPDATA)) syncCloud(token).catch(() => {});
    }, 3000);
    return () => window.clearTimeout(id);
  }, [cloudOn, theme, prefs, carryOver, aiSaved]);
  const todayKeyNow = todayISO();
  useEffect(() => {
    if (!carryOver) return;
    const patches = new Map<string, Partial<Task>>();
    for (const t of tasks) if (t.focus && t.focus < todayKeyNow && !t.program && t.status !== 'fait') patches.set(t.id, { focus: todayKeyNow });
    if (patches.size) patchMany(patches);
  }, [carryOver, tasks, patchMany, todayKeyNow]);
  // Planning du jour : la tâche a focus = aujourd'hui.
  const savePlanning = (ids: Set<string>) => {
    const today = todayISO();
    const patches = new Map<string, Partial<Task>>();
    for (const t of tasks) {
      if (ids.has(t.id) && t.focus !== today) patches.set(t.id, { focus: today });
      else if (!ids.has(t.id) && t.focus === today) patches.set(t.id, { focus: undefined });
    }
    if (patches.size) patchMany(patches);
  };
  const toggleDayDone = (t: Task) => {
    const today = todayISO();
    patchMany(new Map([[t.id, { dayDone: t.dayDone === today ? undefined : today }]]));
  };
  const toggleFocus = (t: Task) => {
    const today = todayISO();
    patchMany(new Map([[t.id, { focus: t.focus === today ? undefined : today }]]));
  };
  const planSelected = () => {
    const today = todayISO();
    patchMany(new Map([...selected].map((id) => [id, { focus: today }])));
    clearSelection();
  };
  const deleteSelected = () => {
    removeMany([...selected]);
    clearSelection();
  };
  useEffect(() => {
    if (selected.size === 0) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !openTaskId && !openEvent && clearSelection();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selected.size, openTaskId, openEvent]);
  // Une tâche supprimée ailleurs (fiche détail) sort de la sélection.
  const selectedCount = tasks.filter((t) => selected.has(t.id)).length;
  const boardProps = { onOpenTask: (t: Task) => setOpenTaskId(t.id), onOpenEvent: setOpenEvent, onStatus: setStatus, selected, onSelect, onFocus: toggleFocus, replyTaskIds, taskBox: (t: Task) => (taskThreadId(t) ? boxOf(t.mail?.account) : null) };

  const header = (title: string, sub: string, extra?: React.ReactNode, logo = false) => (
    <header className="page-head">
      <div>
        <p className="muted">{sub}</p>
        {logo ? (
          <h1>
            <span className="head-greet">{title}</span>
            {/* Sur téléphone, le logo remplace « Bonjour / Bonsoir ». */}
            <span className="head-logo">
              <img src="./logo-mark.png" alt="" width="34" height="34" />
              DayBoost
            </span>
          </h1>
        ) : (
          <h1>{title}</h1>
        )}
      </div>
      <div className="row-gap">
        {extra}
        {g.connected ? (
          <button type="button" className="btn" onClick={() => void g.sync()} disabled={g.syncing}>
            {g.syncing ? 'Synchronisation…' : 'Synchroniser'}
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => setView('reglages')}>Connecter Google</button>
        )}
      </div>
    </header>
  );

  const panel: SettingsId = settingsTab ?? 'comptes';
  const settingsStatus: Record<SettingsId, string> = {
    comptes: [g.connected ? accountOwner() || 'Connecté' : 'Non connecté', ...(g.accounts.length ? [`${g.accounts.length} autre${g.accounts.length > 1 ? 's' : ''} boîte${g.accounts.length > 1 ? 's' : ''}`] : []), aiSaved ? 'Gemini prêt' : 'Gemini sans clé'].join(' · '),
    emails: [
      `${[mailF.starred, mailF.suggestions, mailF.toReply, mailF.waiting].filter(Boolean).length} liste${[mailF.starred, mailF.suggestions, mailF.toReply, mailF.waiting].filter(Boolean).length > 1 ? 's' : ''} sur 4`,
      mailF.since ? `depuis le ${fromISODate(mailF.since).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'sans date de début',
    ].join(' · '),
    notifications: pushOn ? 'Activées sur cet appareil' : 'Désactivées',
    planning: carryOver ? 'Report automatique activé' : 'Report automatique désactivé',
    apparence: THEME_SHORT[theme],
    donnees: [cloudOn ? 'Dans ton compte' : 'Sur cet appareil seulement', `${tasks.length} tâches`].join(' · '),
  };
  let content: React.ReactNode;
  if (view === 'jour') {
    const todayGroup = groups.find((x) => x.id === 'jour')!;
    const programs = tasks.filter((t) => programOn(t) && t.program!.days.some((_, i) => plannedOn(t, i).length > 0));
    const planGroup = groups.find((x) => x.id === 'planning')!;
    content = (
      <>
        {header(
          new Date().getHours() >= 18 ? 'Bonsoir' : 'Bonjour',
          longDate(new Date()),
          <>
            <button type="button" className="btn" onClick={openSearch} title="Rechercher une tâche ( / )" aria-label="Rechercher une tâche">
              <SearchIcon />
              <span className="hide-mobile">Rechercher</span>
            </button>
            <button type="button" className="btn" onClick={() => setReview(true)}>
              Bilan<span className="hide-mobile"> de la semaine</span>
            </button>
          </>,
          true,
        )}
        <QuickAdd onAdd={add} onMail={addFromMail} />
        <DayHero
          planTasks={planGroup.rows.flatMap((r) => (r.kind === 'task' ? [r.task] : []))}
          todayRows={todayGroup.rows}
          nextEvent={nextEvent}
          mailCount={g.connected ? followUps.length : 0}
        />
        {programs.length > 0 && (
          <div className="hero">
            {programs.map((t) => (
              <ProgramWeekCard key={t.id} task={t} onOpen={() => setOpenTaskId(t.id)} onMark={(day, step, on) => setSession(t.id, day, step, on)} />
            ))}
          </div>
        )}
        {hasSamples && (
          <p className="banner">
            Ce sont des tâches d'exemple pour découvrir l'app.{' '}
            <button type="button" className="link-btn" onClick={removeSamples}>Les effacer</button>
          </p>
        )}
        {!g.connected && !!clientId && (
          <p className="banner">
            Tes tâches sont seulement sur cet appareil.{' '}
            <button type="button" className="link-btn" onClick={() => void g.connect()}>Me connecter</button> pour les retrouver partout.
          </p>
        )}
        {g.connected && !cloudOn && !g.syncing && (
          <p className="banner">
            Tes tâches et tes réglages ne sont pas encore dans ton compte.{' '}
            <button type="button" className="link-btn" onClick={() => void g.connect()}>Les y mettre</button>
          </p>
        )}
        {g.connected && !storedToken() && !g.syncing && (
          <p className="banner">
            Ta connexion Google a expiré.{' '}
            <button type="button" className="link-btn" onClick={() => void g.sync()}>Reconnecter</button>
          </p>
        )}
        {g.connected && storedToken() && g.expiredAccounts.length > 0 && !g.syncing && (
          <p className="banner">
            {g.expiredAccounts.length > 1
              ? 'Certaines de tes boîtes ne sont pas connectées sur cet appareil : leurs emails peuvent manquer.'
              : `Ta boîte ${accountLabel(g.expiredAccounts[0], accountNames)} n'est pas connectée sur cet appareil : ses emails peuvent manquer.`}{' '}
            {g.expiredAccounts.map((a) => (
              <button key={a} type="button" className="link-btn" onClick={() => void g.renewAccount(a).catch(() => {})}>
                Reconnecter{g.expiredAccounts.length > 1 ? ` ${accountLabel(a, accountNames)}` : ''}
              </button>
            ))}
          </p>
        )}
        {g.error && <p className="banner banner-error" role="alert">{g.error}</p>}
        {groups
          .filter((x) => x.rows.length > 0 || x.id === 'jour' || x.id === 'planning')
          .map((x) => (
            <Board
              key={x.id}
              title={x.title}
              color={x.color}
              rows={x.rows}
              {...boardProps}
              onDayDone={x.id === 'planning' ? toggleDayDone : undefined}
              empty={x.id === 'planning' ? 'Choisis les sujets sur lesquels tu travailles aujourd\'hui.' : "Rien de prévu aujourd'hui. Ajoute une tâche ci-dessus."}
              action={
                x.id === 'planning' ? (
                  <button type="button" className="btn btn-sm btn-primary board-action" onClick={() => setPlanning(true)}>
                    {x.rows.length ? 'Modifier' : 'Choisir'}
                    <span className="hide-mobile">{x.rows.length ? ' mon planning' : ' mes tâches'}</span>
                  </button>
                ) : undefined
              }
            />
          ))}
        {g.connected && mailF.starred && <StarredBoard
            mails={starredShown}
            since={mailF.since}
            tasks={tasks}
            onTask={starredToTask}
            onLink={linkStarred}
            onOpen={(t) => setOpenTaskId(t.id)}
            onUnstar={(m) => void archiveMail(m, ['STARRED'])}
            onArchive={(m) => void archiveMail(m, ['STARRED', 'INBOX'])}
            seen={repliesSeen}
            onSeen={markReplySeen}
            boxOf={boxOf}
          />}
        {g.connected && mailF.suggestions && <SuggestionBoard items={suggestions} onTask={suggestionToTask} onDone={markHandled} />}
        {mailError && <p className="banner banner-error" role="alert">{mailError}</p>}
        {g.connected && (mailF.toReply || mailF.waiting) && <MailBoard mails={followUps} verdicts={g.verdicts} onArchive={(m) => void archiveMail(m)} />}
      </>
    );
  } else if (view === 'taches') {
    const found = query.trim() ? searchTasks(tasks, query) : null;
    const visible = tasks.filter((t) => showDone || t.status !== 'fait');
    const byCat = new Map<string, Task[]>();
    for (const t of visible) {
      const k = t.category || 'Sans catégorie';
      byCat.set(k, [...(byCat.get(k) || []), t]);
    }
    const palette = ['var(--c-event)', 'var(--c-week)', 'var(--c-long)', 'var(--c-done)', 'var(--c-late)', 'var(--c-muted)'];
    content = (
      <>
        {header('Toutes les tâches', `${tasks.filter((t) => t.status !== 'fait').length} à faire`)}
        <div className="search" role="search">
          <SearchIcon />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('');
              } else if (e.key === 'Enter' && found?.length) {
                setOpenTaskId(found[0].id);
              }
            }}
            placeholder="Rechercher une tâche…"
            aria-label="Rechercher une tâche"
            autoComplete="off"
            enterKeyHint="search"
          />
          {query && (
            <button type="button" className="icon-btn" onClick={() => { setQuery(''); searchRef.current?.focus(); }} aria-label="Effacer la recherche">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          )}
        </div>
        {found ? (
          <Board
            title={`Résultats pour « ${query.trim()} »`}
            color="var(--primary)"
            rows={found.map((task) => ({ kind: 'task' as const, task }))}
            {...boardProps}
            empty="Aucune tâche ne correspond. Essaie un autre mot."
          />
        ) : (
          <>
        <QuickAdd onAdd={add} onMail={addFromMail} />
        <label className="toggle">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Afficher les tâches terminées
        </label>
        {[...byCat.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([cat, ts], i) => (
            <Board
              key={cat}
              title={cat}
              color={palette[i % palette.length]}
              rows={ts
                .sort((a, b) => (a.date || a.deadline || '9').localeCompare(b.date || b.deadline || '9'))
                .map((task) => ({ kind: 'task' as const, task }))}
              {...boardProps}
            />
          ))}
        {visible.length === 0 && <p className="board-empty">Aucune tâche. Ajoute la première ci-dessus.</p>}
          </>
        )}
      </>
    );
  } else if (view === 'agenda') {
    const days = Array.from({ length: 14 }, (_, i) => toISODate(addDays(new Date(), i)));
    content = (
      <>
        {header('Agenda', '14 prochains jours')}
        {!g.connected && <p className="banner">Connecte Google Agenda dans les Réglages pour voir tes rendez-vous ici.</p>}
        {days.map((d, i) => {
          const rows: Row[] = [
            ...g.events.filter((e) => eventCovers(e, d)).map((event) => ({ kind: 'event' as const, event, day: d })),
            ...tasks.flatMap((t) => (t.program ? sessionsOn(t, d) : t.date === d || t.deadline === d ? t : [])).map((task) => ({ kind: 'task' as const, task })),
          ];
          if (rows.length === 0 && i > 0) return null;
          return <Board key={d} title={longDate(fromISODate(d))} color={i === 0 ? 'var(--c-event)' : 'var(--c-week)'} rows={rows} {...boardProps} empty="Journée libre." />;
        })}
      </>
    );
  } else {
    content = (
      <>
        {header('Réglages', 'Connexions et données')}
        <div className={`settings ${settingsTab ? 'has-tab' : ''}`}>
          <nav className="settings-list" aria-label="Rubriques des réglages">
            {SETTINGS.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`settings-item ${panel === r.id ? 'active' : ''}`}
                aria-current={panel === r.id ? 'page' : undefined}
                onClick={() => {
                  setSettingsTab(r.id);
                  window.scrollTo(0, 0);
                }}
              >
                <span className="settings-ico" style={{ ['--ico' as string]: r.color }}>
                  <Icon>{r.icon}</Icon>
                </span>
                <span className="settings-txt">
                  <span className="t">{r.label}</span>
                  <span className="s">{settingsStatus[r.id]}</span>
                </span>
                <svg className="settings-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
              </button>
            ))}
          </nav>
          <div className="settings-panel">
            <button type="button" className="settings-back" onClick={() => setSettingsTab(null)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
              Réglages
            </button>
            <h2 className="settings-title">{SETTINGS.find((r) => r.id === panel)!.label}</h2>
            {panel === 'comptes' && (
              <>
            <section className="card">
              <h2>Ton compte DayBoost</h2>
              {g.connected ? (
                <>
                  <p>
                    <strong>{accountOwner() || 'Connecté'}</strong>
                  </p>
                  <p className="muted">
                    {cloudOn
                      ? 'Connecte-toi avec cette adresse sur ton téléphone et ton ordinateur : tu y retrouves les mêmes tâches et les mêmes réglages.'
                      : "Tes tâches et tes réglages sont encore seulement sur cet appareil. Il manque ton accord pour les garder dans ton Google Drive."}
                  </p>
                  <div className="row-gap">
                    {cloudOn ? (
                      <button type="button" className="btn" onClick={() => void g.sync()} disabled={g.syncing}>{g.syncing ? 'Synchronisation…' : 'Synchroniser maintenant'}</button>
                    ) : (
                      <button type="button" className="btn btn-primary" onClick={() => void g.connect()} disabled={g.syncing}>Les mettre dans mon compte</button>
                    )}
                    {!leaving && <button type="button" className="btn btn-ghost-danger" onClick={() => setLeaving(true)}>Me déconnecter</button>}
                  </div>
                  {leaving && (
                    <div className="cloud-choice">
                      <p>
                        {cloudOn
                          ? 'Tes tâches et tes réglages seront retirés de cet appareil. Ils restent dans ton compte et reviennent dès que tu te reconnectes.'
                          : 'Tes tâches restent sur cet appareil. Ton agenda et tes emails ne s\'y afficheront plus.'}
                      </p>
                      <div className="row-gap">
                        <button type="button" className="btn btn-danger" disabled={g.syncing} onClick={() => void g.disconnect()}>Me déconnecter</button>
                        <button type="button" className="btn" onClick={() => setLeaving(false)}>Annuler</button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="muted">Connecte-toi avec ton adresse Google pour retrouver tes tâches et tes réglages sur tous tes appareils.</p>
                  <button type="button" className="btn btn-primary" onClick={() => void g.connect()} disabled={!clientId || g.syncing}>
                    Continuer avec Google
                  </button>
                </>
              )}
              <p className="muted small">
                DayBoost lit ton agenda, tes Google Tasks et tes emails Gmail. Rien n'y est modifié, sauf quand tu cliques sur « Archiver » ou « Retirer l'étoile ».
              </p>
              {g.error && <p className="banner banner-error" role="alert">{g.error}</p>}
            </section>
            <section className="card">
              <h2>Autres boîtes mail</h2>
              <p className="muted">
                Ajoute tes autres adresses Gmail ou Google Workspace (une adresse pro, par exemple). DayBoost y suit les emails étoilés et ceux liés à une
                tâche, et te prévient quand une réponse arrive. Seule la lecture des emails est demandée ; l'agenda et les tâches restent ceux du compte principal.
              </p>
              {g.accounts.length > 0 && (
                <>
                  <p className="muted small">Le nom court s'affiche sur chaque email et chaque tâche liée, pour savoir de quelle boîte ils viennent.</p>
                  <ul className="account-list">
                    {[undefined, ...g.accounts].map((a) => {
                      const email = a ?? mainEmail();
                      const expired = !!a && g.expiredAccounts.includes(a);
                      const box = boxOf(a)!;
                      return (
                        <li key={email || 'principal'}>
                          <span className="account-email">
                            <BoxPill box={box} />
                            {email || 'Compte principal'}
                            {!a && <span className="muted small"> · principal</span>}
                          </span>
                          <input
                            className="account-name"
                            value={accountNames[email] ?? ''}
                            placeholder={email ? defaultAccountName(email) : 'Nom court'}
                            aria-label={`Nom court de ${email || 'ton compte principal'}`}
                            maxLength={20}
                            disabled={!email}
                            onChange={(e) => {
                              const v = e.target.value;
                              setAccountNames((n) => {
                                const next = { ...n };
                                if (v.trim()) next[email] = v;
                                else delete next[email];
                                return next;
                              });
                            }}
                          />
                          {a && <span className={`chip ${expired ? '' : 'ok'}`}>{expired ? 'À connecter ici' : 'Connectée'}</span>}
                          {a && expired && (
                            <button type="button" className="btn btn-sm" onClick={() => void g.renewAccount(a).catch((e) => setAccountMsg((e as Error).message))}>
                              Reconnecter
                            </button>
                          )}
                          {a && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={() => g.removeAccount(a)}>Retirer</button>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <button
                type="button"
                className="btn"
                disabled={!g.connected || g.syncing}
                onClick={() => {
                  setAccountMsg(null);
                  g.addAccount()
                    .then((email) => setAccountMsg(`${email} ajoutée. Ses emails étoilés arrivent dans « Emails à suivre ».`))
                    .catch((e) => setAccountMsg((e as Error).message));
                }}
              >
                Ajouter une boîte mail
              </button>
              {!g.connected && <p className="muted small">Connecte d'abord ton compte Google principal.</p>}
              {accountMsg && <p className="muted small" role="status">{accountMsg}</p>}
            </section>
            <section className="card">
              <h2><label htmlFor="ai-key">Clé IA (Gemini)</label></h2>
              <p className="muted">
                Sert à trier tes emails : ceux qui sont seulement « pour info » sortent de « À répondre ». La clé est gardée avec tes réglages, dans ton compte. Pour les emails déjà
                filtrés, Gemini reçoit l'expéditeur, l'objet et le texte du dernier message (sans pièces jointes ni historique). Crée une clé gratuite sur{' '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.
              </p>
              {aiSaved && (
                <div className="row-gap">
                  <span className="chip ok">Clé enregistrée</span>
                  <button
                    type="button"
                    className="btn btn-ghost-danger"
                    onClick={() => {
                      setAiKey('');
                      setAiSaved(false);
                      setAiStatus(null);
                    }}
                  >
                    Retirer la clé
                  </button>
                </div>
              )}
              <form
                className="row-gap"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveAiKey();
                }}
              >
                <input id="ai-key" className="grow" type="password" autoComplete="off" value={aiInput} onChange={(e) => setAiInput(e.target.value)} placeholder={aiSaved ? 'Remplacer la clé…' : 'Colle ta clé ici'} />
                <button type="submit" className="btn" disabled={!aiInput.trim()}>Enregistrer</button>
              </form>
              {aiStatus && <p className={aiStatus.ok ? 'muted small' : 'banner banner-error'} role="status">{aiStatus.text}</p>}
            </section>
            <section className="card">
              <h2><label htmlFor="client-id">Identifiant Google (Client ID)</label></h2>
              <p className="muted">À créer une seule fois dans Google Cloud Console. Je t'envoie la marche à suivre.</p>
              <form
                className="row-gap"
                onSubmit={(e) => {
                  e.preventDefault();
                  localStorage.setItem('dayboost.clientId', clientId.trim());
                  window.location.reload();
                }}
              >
                <input id="client-id" className="grow" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" />
                <button type="submit" className="btn">Enregistrer</button>
              </form>
            </section>
              </>
            )}
            {panel === 'emails' && (
              <>
            <section className="card">
              <h2>Listes d'emails</h2>
              <p className="muted">Coche ce que tu veux voir sur « Ma journée ». Rien n'est modifié dans Gmail.</p>
              <div className="mail-filters">
                {([
                  ['starred', 'Emails à suivre', 'Les emails que tu as étoilés dans Gmail, avec les réponses qui arrivent.'],
                  ['suggestions', 'Proposé depuis tes emails', 'Les rendez-vous et choses à faire repérés dans les emails des 7 derniers jours.'],
                  ['toReply', 'À répondre', "Les emails d'une vraie personne, encore dans ta boîte, sans réponse de ta part (14 derniers jours)."],
                  ['waiting', 'En attente de réponse', "Les emails que tu as envoyés il y a plus de 3 jours, restés sans retour."],
                ] as const).map(([key, label, hint]) => (
                  <label key={key} className="switch-row">
                    <input type="checkbox" checked={mailF[key]} onChange={(e) => updateMailFilters({ [key]: e.target.checked })} />
                    <span>
                      <strong>{label}</strong>
                      <span className="muted small">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>
            <section className="card">
              <h2>Trier encore</h2>
              <div className="mail-filters">
                <label className="switch-row">
                  <input type="checkbox" checked={mailF.knownOnly} onChange={(e) => updateMailFilters({ knownOnly: e.target.checked })} />
                  <span>
                    <strong>Seulement les personnes à qui j'ai déjà écrit</strong>
                    <span className="muted small">Pour « À répondre » : un inconnu qui t'écrit n'y apparaît pas.</span>
                  </span>
                </label>
                <label className="switch-row">
                  <input type="checkbox" checked={mailF.importantOnly} onChange={(e) => updateMailFilters({ importantOnly: e.target.checked })} />
                  <span>
                    <strong>Seulement les emails importants</strong>
                    <span className="muted small">Ceux que Gmail marque d'une étiquette jaune « Important ». Pratique quand la boîte reçoit beaucoup d'emails.</span>
                  </span>
                </label>
              </div>
            </section>
            <section className="card">
              <h2><label htmlFor="mail-since">Date de début</label></h2>
              <p className="muted">
                Les emails plus anciens que cette date sont ignorés, même étoilés. Choisis une date récente si ta boîte est en désordre depuis longtemps :
                tu repars de zéro sans rien trier dans Gmail.
              </p>
              <div className="row-gap">
                <input
                  id="mail-since"
                  type="date"
                  value={mailF.since}
                  max={todayISO()}
                  onChange={(e) => updateMailFilters({ since: e.target.value })}
                />
                <button type="button" className="btn btn-sm" onClick={() => updateMailFilters({ since: todayISO() })}>Aujourd'hui</button>
                <button type="button" className="btn btn-sm" onClick={() => updateMailFilters({ since: toISODate(addDays(new Date(), -30)) })}>Il y a 1 mois</button>
                {mailF.since && <button type="button" className="btn btn-sm btn-ghost-danger" onClick={() => updateMailFilters({ since: '' })}>Pas de limite</button>}
              </div>
            </section>
              </>
            )}
            {panel === 'notifications' && (
              <>
            <section className="card">
              <h2>Notifications sur ce téléphone</h2>
              <p className="muted">
                DayBoost te prévient même quand l'app est fermée : le résumé de ta journée le matin, chaque tâche à son heure et tes rendez-vous un peu avant.
                Les titres de tes prochains rappels sont envoyés à ton serveur de notifications (Cloudflare) pour qu'il te les envoie à l'heure.
              </p>
              {!pushSupported() ? (
                <p className="banner">Ce navigateur ne sait pas recevoir de notifications.</p>
              ) : needsHomeScreen() ? (
                <p className="banner">Sur iPhone, ajoute d'abord DayBoost à l'écran d'accueil (bouton Partager, puis « Sur l'écran d'accueil »), puis ouvre l'app depuis son icône pour activer les notifications.</p>
              ) : (
                <>
                  <label className="field-row">
                    <span>Adresse du serveur</span>
                    <input
                      value={pushUrl}
                      onChange={(e) => setPushUrl(e.target.value)}
                      onBlur={() => {
                        setPushServer(pushUrl);
                        setPushUrl(pushServer());
                      }}
                      placeholder="https://dayboost-push.ton-nom.workers.dev"
                      inputMode="url"
                      autoComplete="off"
                    />
                  </label>
                  {pushOn ? (
                    <div className="row-gap">
                      <span className="chip ok">Activées sur cet appareil</span>
                      <button type="button" className="btn" disabled={pushBusy} onClick={() => void pushAction(testPush, 'Notification de test envoyée : elle doit arriver dans quelques secondes.')}>
                        Envoyer un test
                      </button>
                      <button type="button" className="btn btn-ghost-danger" disabled={pushBusy} onClick={() => void pushAction(disablePush, 'Notifications désactivées sur cet appareil.')}>
                        Désactiver
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={pushBusy || !pushUrl.trim()}
                      onClick={() =>
                        void pushAction(async () => {
                          setPushServer(pushUrl);
                          await enablePush();
                          await syncPush(tasks, g.events);
                          await testPush();
                        }, 'Notifications activées. Une notification de test arrive.')
                      }
                    >
                      {pushBusy ? 'Activation…' : 'Activer les notifications'}
                    </button>
                  )}
                  {pushOn && (
                    <div className="push-prefs">
                      <label className="switch-row">
                        <input type="checkbox" checked={prefs.morning} onChange={(e) => updatePrefs({ morning: e.target.checked })} />
                        <span>
                          <strong>Résumé du matin</strong>
                          <span className="muted small">
                            Chaque jour à{' '}
                            <input type="time" className="inline-time" value={prefs.morningAt} onChange={(e) => updatePrefs({ morningAt: e.target.value || DEFAULT_PREFS.morningAt })} aria-label="Heure du résumé du matin" />
                            , tes tâches du jour, tes rendez-vous et ce qui est en retard.
                          </span>
                        </span>
                      </label>
                      <label className="switch-row">
                        <input type="checkbox" checked={prefs.taskTime} onChange={(e) => updatePrefs({ taskTime: e.target.checked })} />
                        <span>
                          <strong>Tâches avec une heure</strong>
                          <span className="muted small">Un rappel à l'heure prévue.</span>
                        </span>
                      </label>
                      <label className="switch-row">
                        <input type="checkbox" checked={prefs.events} onChange={(e) => updatePrefs({ events: e.target.checked })} />
                        <span>
                          <strong>Rendez-vous</strong>
                          <span className="muted small">
                            Un rappel{' '}
                            <select className="inline-time" value={prefs.eventsBefore} onChange={(e) => updatePrefs({ eventsBefore: Number(e.target.value) })} aria-label="Délai avant le rendez-vous">
                              {[10, 15, 30, 60, 120].map((m) => (
                                <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>
                              ))}
                            </select>{' '}
                            avant.
                          </span>
                        </span>
                      </label>
                      <label className="switch-row">
                        <input type="checkbox" checked={prefs.replies} onChange={(e) => updatePrefs({ replies: e.target.checked })} />
                        <span>
                          <strong>Réponses aux emails à suivre</strong>
                          <span className="muted small">Quand quelqu'un répond à un email étoilé, même s'il est déjà en tâche. Vu à la synchro Gmail, quand DayBoost est ouvert.</span>
                        </span>
                      </label>
                    </div>
                  )}
                </>
              )}
              {pushMsg && <p className={pushMsg.ok ? 'muted small' : 'banner banner-error'} role="status">{pushMsg.text}</p>}
            </section>
              </>
            )}
            {panel === 'planning' && (
              <>
            <section className="card">
              <h2>Planning du jour</h2>
              <label className="switch-row">
                <input type="checkbox" checked={carryOver} onChange={(e) => setCarryOver(e.target.checked)} />
                <span>
                  <strong>Reporter les tâches non terminées</strong>
                  <span className="muted small"> Le lendemain, les tâches de ton planning qui ne sont pas en Terminé y reviennent toutes seules. Tu peux toujours les retirer.</span>
                </span>
              </label>
            </section>
              </>
            )}
            {panel === 'apparence' && (
              <>
            <section className="card">
              <h2><label htmlFor="theme-mode">Apparence</label></h2>
              <select
                id="theme-mode"
                className="theme-select"
                value={theme}
                onChange={(e) => {
                  const m = e.target.value as ThemeMode;
                  setTheme(m);
                  setThemeMode(m);
                }}
              >
                {(Object.keys(THEME_LABEL) as ThemeMode[]).map((m) => (
                  <option key={m} value={m}>{THEME_LABEL[m]}</option>
                ))}
              </select>
            </section>
              </>
            )}
            {panel === 'donnees' && (
              <>
            <section className="card">
              <h2>Où sont tes données</h2>
              {cloudOn ? (
                <>
                  <p>Tes tâches et tes réglages sont dans ton compte <strong>{accountOwner()}</strong>.</p>
                  <p className="muted">
                    Ils sont gardés dans un dossier caché de ton Google Drive, que seul DayBoost peut lire.
                    {cloudLastSync() && ` Dernière synchro : ${new Date(cloudLastSync()!).toLocaleString('fr-FR')}.`}
                  </p>
                </>
              ) : (
                <>
                  <p>Tes tâches et tes réglages sont seulement sur cet appareil.</p>
                  <button type="button" className="btn btn-primary" onClick={() => void g.connect()} disabled={!clientId || g.syncing}>
                    {g.connected ? 'Les mettre dans mon compte' : 'Continuer avec Google'}
                  </button>
                </>
              )}
            </section>
            <section className="card">
              <h2>Données</h2>
              <p className="muted">{tasks.length} tâches.</p>
              {hasSamples && <button type="button" className="btn" onClick={removeSamples}>Effacer les tâches d'exemple</button>}
            </section>
              </>
            )}
          </div>
        </div>
      </>
    );
  }

  // Première ouverture : on propose le compte. Un appareil qui a déjà ses tâches garde l'app ouverte, avec un bandeau.
  if (clientId && (g.opening || (!g.connected && !noAccount && !tasks.some((t) => !t.sample))))
    return <Welcome busy={g.syncing} opening={g.opening} error={g.error} onConnect={() => void g.connect()} onSkip={() => setNoAccount(true)} />;

  return (
    <div className="app">
      <IconDefs />
      <nav className="sidebar" aria-label="Navigation principale">
        <p className="brand">
          <img className="brand-mark" src="./logo-mark.png" alt="" width="28" height="28" />
          DayBoost
        </p>
        {NAV.map((n) => (
          <button key={n.id} type="button" className={`nav-item ${view === n.id ? 'active' : ''}`} aria-current={view === n.id ? 'page' : undefined} onClick={() => setView(n.id)}>
            <Icon>{n.icon}</Icon>
            <span>{n.label}</span>
          </button>
        ))}
      </nav>
      <main className="main">{content}</main>
      {selectedCount > 0 && (
        <div className="select-bar" role="region" aria-label="Sélection">
          <span className="select-count">{selectedCount} tâche{selectedCount > 1 ? 's' : ''} sélectionnée{selectedCount > 1 ? 's' : ''}</span>
          {confirmDelete ? (
            <>
              <span className="select-warn">Supprimer définitivement ?</span>
              <button type="button" className="btn btn-sm btn-danger" onClick={deleteSelected}>Oui, supprimer</button>
              <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(false)}>Non</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sm btn-primary" onClick={planSelected}>Ajouter à mon planning</button>
              <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(true)}>Supprimer</button>
              <button type="button" className="btn btn-sm" onClick={clearSelection}>Annuler</button>
            </>
          )}
        </div>
      )}
      {justAdded && selectedCount === 0 && !openTask && (
        <div className="toast" role="status">
          <span className="toast-text">
            <strong>{justAdded.title}</strong> ajoutée
          </span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => { setOpenTaskId(justAdded.id); setJustAdded(null); }}>
            Ouvrir la fiche
          </button>
          <button type="button" className="icon-btn toast-close" aria-label="Fermer" onClick={() => setJustAdded(null)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
      )}
      {unstarOffer && (
        <div className="toast toast-top" role="status">
          <span className="toast-text">
            Tâche terminée : retirer l'étoile de l'email dans Gmail ?
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              void archiveMail(unstarOffer.mail, ['STARRED']);
              setUnstarOffer(null);
            }}
          >
            Retirer l'étoile
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setUnstarOffer(null)}>
            Garder
          </button>
        </div>
      )}
      {review && <WeekReview tasks={tasks} onOpen={(t) => setOpenTaskId(t.id)} onClose={() => setReview(false)} />}
      {planning && <Planner tasks={tasks} onSave={savePlanning} onClose={() => setPlanning(false)} />}
      {openTask && (
        <TaskDetail
          task={openTask}
          categories={categories}
          onSave={upsert}
          onDelete={remove}
          onClose={() => setOpenTaskId(null)}
          reply={newReplies.get(taskThreadId(openTask) || '')}
          onReplySeen={markReplySeen}
          box={openTask.mail || taskThreadId(openTask) ? boxOf(openTask.mail?.account) : null}
        />
      )}
      {openEvent && <EventDetail event={openEvent} onClose={() => setOpenEvent(null)} onCreateTask={(t) => { upsert(t); setOpenTaskId(t.id); }} />}
    </div>
  );
}
