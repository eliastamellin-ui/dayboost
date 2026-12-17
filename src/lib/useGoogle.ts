import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalEvent, Task } from './types';
import {
  configuredClientId,
  fetchEvents,
  fetchGoogleTasks,
  fetchMailFollowUps,
  fetchMailSuggestions,
  fetchLinkedThreads,
  fetchStarred,
  hasScope,
  signIn,
  signOut,
  storedToken,
  type DriveFile,
  type MailItem,
} from './google';
import { useLocalState } from './store';
import type { Suggestion } from './suggest';
import { triage, type Verdict } from './ai';
import { DRIVE_APPDATA, TASKS_KEY, cloudEnabled, syncCloud } from './cloud';
import { taskThreadId } from './links';

export interface GoogleState {
  connected: boolean;
  configured: boolean;
  syncing: boolean;
  lastSync: string | null;
  error: string | null;
  events: CalEvent[];
  mails: MailItem[];
  files: DriveFile[];
  suggestions: Suggestion[];
  starred: MailItem[];
  /** Emails liés à une tâche ouverte, sans étoile : suivis aussi pour leurs réponses */
  linked: MailItem[];
  verdicts: Record<string, Verdict>;
  connect: () => Promise<void>;
  sync: () => Promise<void>;
  disconnect: () => void;
}

/** Récupère Agenda, Google Tasks, Gmail et Drive, toutes les 15 minutes tant que la session est ouverte. */
export function useGoogle(mergeGoogleTasks: (t: Task[]) => number): GoogleState {
  const [events, setEvents] = useLocalState<CalEvent[]>('dayboost.cache.events', []);
  const [mails, setMails] = useLocalState<MailItem[]>('dayboost.cache.mails', []);
  const [files, setFiles] = useLocalState<DriveFile[]>('dayboost.cache.files', []);
  const [suggestions, setSuggestions] = useLocalState<Suggestion[]>('dayboost.cache.suggestions', []);
  const [starred, setStarred] = useLocalState<MailItem[]>('dayboost.cache.starred', []);
  const [linked, setLinked] = useLocalState<MailItem[]>('dayboost.cache.linkedMails', []);
  const [verdicts, setVerdicts] = useLocalState<Record<string, Verdict>>('dayboost.cache.verdicts', {});
  const [lastSync, setLastSync] = useLocalState<string | null>('dayboost.lastSync', null);
  const [connected, setConnected] = useState(() => localStorage.getItem('dayboost.google.connected') === '1');
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const pull = useCallback(
    async (token: string) => {
      // Chaque service est indépendant : si l'un échoue, les autres s'affichent quand même.
      const errors: string[] = [];
      const run = async <T,>(label: string, fn: () => Promise<T>, done: (v: T) => unknown) => {
        try {
          await done(await fn());
        } catch (e) {
          errors.push(`${label} : ${(e as Error).message}`);
        }
      };
      await Promise.all([
        run('Agenda', () => fetchEvents(token), setEvents),
        run('Google Tasks', () => fetchGoogleTasks(token), (t) => mergeGoogleTasks(t)),
        run('Gmail', () => fetchMailFollowUps(token), async (m) => {
          setMails(m);
          // Tri par l'IA (si une clé est enregistrée) : séparément, pour ne pas bloquer le reste.
          await run('IA', () => triage(m, token), setVerdicts);
        }),
        run('Gmail (propositions)', () => fetchMailSuggestions(token), setSuggestions),
        ...(cloudEnabled() && hasScope(DRIVE_APPDATA) ? [run('Synchro entre appareils', () => syncCloud(token), () => {})] : []),
        run('Gmail (étoilés)', () => fetchStarred(token), async (st) => {
          setStarred(st);
          // Emails liés à une tâche ouverte mais pas étoilés : suivis aussi.
          const tasks: Task[] = JSON.parse(localStorage.getItem(TASKS_KEY) || '[]');
          const starredIds = new Set(st.map((m) => m.threadId));
          const ids = [...new Set(tasks.filter((t) => t.status !== 'fait' && !t.sample).map((t) => taskThreadId(t)).filter((id): id is string => !!id && !starredIds.has(id)))];
          await run('Gmail (emails liés)', () => fetchLinkedThreads(token, ids), setLinked);
        }),
      ]);
      setLastSync(new Date().toISOString());
      setError(errors.length ? errors.join(' · ') : null);
    },
    [mergeGoogleTasks, setEvents, setMails, setFiles, setSuggestions, setStarred, setLinked, setVerdicts, setLastSync],
  );

  const sync = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSyncing(true);
    try {
      const token = storedToken() ?? (await signIn(true));
      setConnected(true);
      await pull(token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
      setSyncing(false);
    }
  }, [pull]);

  const connect = useCallback(async () => {
    setError(null);
    setSyncing(true);
    try {
      const token = await signIn(false);
      setConnected(true);
      await pull(token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [pull]);

  const disconnect = useCallback(() => {
    signOut();
    setConnected(false);
    setEvents([]);
    setMails([]);
    setFiles([]);
    setSuggestions([]);
    setStarred([]);
    setLinked([]);
  }, [setEvents, setMails, setFiles, setSuggestions, setStarred, setLinked]);

  // Au lancement, synchronise si une session Google est encore valide, puis toutes les 15 min.
  useEffect(() => {
    if (!connected) return;
    if (storedToken()) void sync();
    const id = window.setInterval(() => storedToken() && void sync(), 15 * 60 * 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  return { connected, configured: !!configuredClientId(), syncing, lastSync, error, events, mails, files, suggestions, starred, linked, verdicts, connect, sync, disconnect };
}
