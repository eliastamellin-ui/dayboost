import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalEvent, Task } from './types';
import {
  ACCOUNTS_KEY,
  accountToken,
  addAccount as addGoogleAccount,
  configuredClientId,
  extraAccounts,
  fetchEvents,
  fetchGoogleTasks,
  fetchMailFollowUps,
  fetchMailSuggestions,
  fetchLinkedThreads,
  fetchStarred,
  hasScope,
  hasSilentAccess,
  removeAccount as removeGoogleAccount,
  renewAccount as renewGoogleAccount,
  renewSilently,
  signIn,
  storedToken,
  type DriveFile,
  type MailItem,
} from './google';
import { useLocalState } from './store';
import type { Suggestion } from './suggest';
import { triage, type Verdict } from './ai';
import { DRIVE_APPDATA, TASKS_KEY, claimDevice, closeAccount, cloudEnabled, linkAccount, syncCloud } from './cloud';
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
  /** Autres boîtes Gmail suivies (emails étoilés et liés), en plus du compte principal */
  accounts: string[];
  /** Boîtes dont l'accès d'une heure a expiré : à renouveler d'un clic */
  expiredAccounts: string[];
  addAccount: () => Promise<string>;
  renewAccount: (email: string) => Promise<void>;
  removeAccount: (email: string) => void;
  connect: () => Promise<void>;
  sync: (interactive?: boolean) => Promise<void>;
  /** Déconnecte cet appareil et en retire les données du compte (elles restent dans le compte). */
  disconnect: () => Promise<void>;
  /** Connexion en cours : on récupère les données du compte. */
  opening: boolean;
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
  const [accounts, setAccounts] = useLocalState<string[]>(ACCOUNTS_KEY, []);
  // Relu après chaque synchro ou renouvellement, pour l'affichage « accès expiré ».
  const [tokenTick, setTokenTick] = useState(0);
  const [lastSync, setLastSync] = useLocalState<string | null>('dayboost.lastSync', null);
  const [connected, setConnected] = useState(() => localStorage.getItem('dayboost.google.connected') === '1');
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const busy = useRef(false);

  const pull = useCallback(
    async (token: string) => {
      // Chaque service est indépendant : si l'un échoue, les autres s'affichent quand même.
      const errors: string[] = [];
      // D'abord le compte : un autre compte que celui de cet appareil repart sur ses propres données.
      if ((await claimDevice(token)) === 'switched') {
        window.location.reload();
        return;
      }
      await linkAccount(token).catch((e) => errors.push(`Compte DayBoost : ${(e as Error).message}`));
      setOpening(false);
      const extra = extraAccounts();
      const tasks: Task[] = JSON.parse(localStorage.getItem(TASKS_KEY) || '[]');
      // Conversations liées à une tâche ouverte de cette boîte (sans boîte : le compte principal), hors étoilées.
      const linkedIds = (acc: string | undefined, st: MailItem[]) => {
        const starredIds = new Set(st.map((m) => m.threadId));
        const ids = tasks
          .filter((t) => t.status !== 'fait' && !t.sample && (t.mail?.account || undefined) === acc)
          .map((t) => taskThreadId(t))
          .filter((id): id is string => !!id && !starredIds.has(id));
        return [...new Set(ids)];
      };
      // Remplace les emails de cette boîte dans les listes, sans toucher à ceux des autres.
      const keep = (acc: string | undefined, st: MailItem[], l: MailItem[]) => {
        setStarred((prev) => [...prev.filter((m) => m.account !== acc && (!m.account || extra.includes(m.account))), ...st].sort((a, b) => b.date.localeCompare(a.date)));
        setLinked((prev) => [...prev.filter((m) => m.account !== acc && (!m.account || extra.includes(m.account))), ...l]);
      };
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
        ...(cloudEnabled() && hasScope(DRIVE_APPDATA) ? [run('Compte DayBoost', () => syncCloud(token), () => {})] : []),
        run('Gmail (étoilés)', () => fetchStarred(token), async (st) => {
          // Emails liés à une tâche ouverte mais pas étoilés : suivis aussi.
          const ids = linkedIds(undefined, st);
          await run('Gmail (emails liés)', () => fetchLinkedThreads(token, ids), (l) => keep(undefined, st, l));
        }),
        // Autres boîtes : leurs emails étoilés et liés, avec le jeton de chacune.
        // Une boîte dont l'accès a expiré garde ses emails de la dernière synchro.
        ...extra.map((acc) =>
          run(`Gmail ${acc}`, async () => {
            // Accès expiré : renouvelé sans fenêtre si le serveur le garde.
            const t = accountToken(acc) ?? (await renewSilently(acc));
            if (!t) return null;
            const st = await fetchStarred(t, acc);
            return { st, linked: await fetchLinkedThreads(t, linkedIds(acc, st), acc) };
          }, (r) => r && keep(acc, r.st, r.linked)),
        ),      ]);
      setLastSync(new Date().toISOString());
      setTokenTick((n) => n + 1);
      setError(errors.length ? errors.join(' · ') : null);
    },
    [mergeGoogleTasks, setEvents, setMails, setFiles, setSuggestions, setStarred, setLinked, setVerdicts, setLastSync],
  );

  /**
   * `interactive` (par défaut) : si l'accès ne peut pas être renouvelé sans rien afficher, ouvre la fenêtre Google.
   * Les synchros automatiques (lancement, retour sur l'app, toutes les 15 min) n'ouvrent jamais de fenêtre :
   * le bandeau « Reconnecter » (ou ton prochain contact avec l'écran) prend le relais.
   */
  const sync = useCallback(async (interactive = true) => {
    if (busy.current) return;
    busy.current = true;
    setSyncing(true);
    try {
      const token = storedToken() ?? (await renewSilently()) ?? (interactive ? await signIn(true, [DRIVE_APPDATA]) : null);
      if (!token) return;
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
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setSyncing(true);
    try {
      const token = await signIn(false, [DRIVE_APPDATA]);
      setOpening(true);
      setConnected(true);
      await pull(token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
      setOpening(false);
      setSyncing(false);
    }
  }, [pull]);

  const disconnect = useCallback(async () => {
    setSyncing(true);
    await closeAccount(storedToken() ?? (await renewSilently()));
    window.location.reload();
  }, []);

  // Boîte ajoutée ou renouvelée : on resynchronise tout de suite (avec le compte principal s'il est encore valable).
  const refresh = useCallback(async () => {
    const t = storedToken();
    if (!t || busy.current) return;
    busy.current = true;
    setSyncing(true);
    try {
      await pull(t);
    } finally {
      busy.current = false;
      setSyncing(false);
    }
  }, [pull]);

  const addAccount = useCallback(async () => {
    setError(null);
    const email = await addGoogleAccount();
    const next = extraAccounts().includes(email) ? extraAccounts() : [...extraAccounts(), email];
    // Écrit tout de suite : la synchro qui suit lit la liste ici.
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
    setAccounts(next);
    void refresh();
    return email;
  }, [setAccounts, refresh]);

  const renewAccount = useCallback(
    async (email: string) => {
      try {
        await renewGoogleAccount(email);
        void refresh();
      } finally {
        setTokenTick((n) => n + 1);
      }
    },
    [refresh],
  );

  const removeAccount = useCallback(
    (email: string) => {
      removeGoogleAccount(email);
      const next = extraAccounts().filter((x) => x !== email);
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next));
      setAccounts(next);
      setStarred((s) => s.filter((m) => m.account !== email));
      setLinked((s) => s.filter((m) => m.account !== email));
    },
    [setAccounts, setStarred, setLinked],
  );

  // Boîte retirée sur un autre appareil : son accès et ses emails partent d'ici aussi.
  const prevAccounts = useRef(accounts);
  useEffect(() => {
    const gone = prevAccounts.current.filter((a) => !accounts.includes(a));
    prevAccounts.current = accounts;
    if (!gone.length) return;
    gone.forEach(removeGoogleAccount);
    const stays = (m: MailItem) => !m.account || !gone.includes(m.account);
    setStarred((s) => s.filter(stays));
    setLinked((s) => s.filter(stays));
  }, [accounts, setStarred, setLinked]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const expiredAccounts = useMemo(() => accounts.filter((a) => !accountToken(a)), [accounts, tokenTick, syncing]);

  // Au lancement, synchronise si une session Google est encore valide (ou renouvelable sans fenêtre), puis toutes les 15 min.
  useEffect(() => {
    if (!connected) return;
    const canSync = () => !!storedToken() || hasSilentAccess();
    if (canSync()) void sync(false);
    const id = window.setInterval(() => canSync() && void sync(false), 15 * 60 * 1000);
    // Retour sur l'app (téléphone déverrouillé, onglet rouvert) : on resynchronise si la dernière synchro date
    // de plus d'une minute, pour qu'un email étoilé entre-temps apparaisse sans attendre les 15 min.
    const onBack = () => {
      if (document.visibilityState !== 'visible' || !canSync()) return;
      const last = Date.parse(localStorage.getItem('dayboost.lastSync')?.replace(/"/g, '') || '') || 0;
      if (Date.now() - last > 60_000 || !storedToken()) void sync(false);
    };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  return { connected, configured: !!configuredClientId(), syncing, lastSync, error, events, mails, files, suggestions, starred, linked, verdicts, accounts, expiredAccounts, addAccount, renewAccount, removeAccount, connect, sync, disconnect, opening };
}
