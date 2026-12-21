/**
 * Quels emails DayBoost montre : réglé dans Réglages › Emails.
 * Utile quand la boîte est en désordre depuis des années : on coche ce qu'on veut voir
 * et on choisit une date de début, les emails plus anciens sont ignorés.
 */
export interface MailFilters {
  /** « Emails à suivre » : les emails étoilés dans Gmail */
  starred: boolean;
  /** « Proposé depuis tes emails » : rendez-vous et choses à faire repérés dans les emails reçus */
  suggestions: boolean;
  /** « Emails à relancer » › À répondre : reçus, encore dans la boîte, sans réponse de ta part */
  toReply: boolean;
  /** « Emails à relancer » › En attente : envoyés par toi, sans retour depuis plus de 3 jours */
  waiting: boolean;
  /** À répondre : seulement les personnes à qui tu as déjà écrit (sinon, toute personne qui n'est pas un robot) */
  knownOnly: boolean;
  /** Seulement les emails que Gmail marque comme importants */
  importantOnly: boolean;
  /** Date de début (YYYY-MM-DD) : rien d'avant n'est montré. Vide : pas de limite. */
  since: string;
}

export const MAIL_FILTERS_KEY = 'dayboost.mailFilters';

export const DEFAULT_MAIL_FILTERS: MailFilters = {
  starred: true,
  suggestions: true,
  toReply: true,
  waiting: true,
  knownOnly: true,
  importantOnly: false,
  since: '',
};

export function mailFilters(): MailFilters {
  try {
    return { ...DEFAULT_MAIL_FILTERS, ...JSON.parse(localStorage.getItem(MAIL_FILTERS_KEY) || '{}') };
  } catch {
    return DEFAULT_MAIL_FILTERS;
  }
}

/** Début de la date choisie (minuit, heure locale), en millisecondes. 0 : pas de limite. */
export function sinceTime(f: MailFilters = mailFilters()): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.since)) return 0;
  const [y, m, d] = f.since.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** Morceau de recherche Gmail qui applique les filtres (date de début, importants seulement). */
export function gmailQuery(f: MailFilters = mailFilters(), opts: { important?: boolean } = { important: true }): string {
  const parts: string[] = [];
  const since = sinceTime(f);
  // Gmail accepte une date en secondes depuis 1970 : plus précis qu'une date (qui suit l'heure du Pacifique).
  if (since) parts.push(`after:${Math.floor(since / 1000)}`);
  if (opts.important && f.importantOnly) parts.push('is:important');
  return parts.join(' ');
}

/** L'email est-il assez récent pour la date de début choisie ? */
export const afterSince = (iso: string, f: MailFilters = mailFilters()) => {
  const since = sinceTime(f);
  return !since || new Date(iso).getTime() >= since;
};
