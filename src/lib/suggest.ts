import { addDays, parseQuickAdd, pad, toISODate, todayISO } from './dates';

/** Ce que Dayboost propose à partir d'un email : un rendez-vous à mettre dans l'agenda, ou une tâche. */
export interface Suggestion {
  id: string; // id du message Gmail
  threadId: string;
  kind: 'event' | 'task';
  title: string;
  from: string;
  snippet: string;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:MM
  link: string;
}

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const EVENT_WORDS = [
  'rdv', 'rendez-vous', 'rendez vous', 'reunion', 'meeting', 'visio', 'entretien', 'rencontre',
  'dejeuner', 'diner', 'invitation', 'convocation', 'appel prevu', 'call', 'atelier', 'webinaire', 'formation',
];
const TASK_WORDS = [
  'merci de', 'pourriez-vous', 'pouvez-vous', 'pourrais-tu', 'peux-tu', 'a envoyer', 'a renvoyer', 'a retourner',
  'avant le', 'au plus tard', 'date limite', 'echeance', 'a payer', 'facture', 'a signer', 'pieces justificatives',
  'documents manquants', 'pieces manquantes', 'en attente de votre', 'action requise', 'a completer', 'a valider',
];

const hasAny = (text: string, words: string[]) => words.some((w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(text));

/**
 * Repère dans le sujet et l'aperçu d'un email une date (« jeudi 14h », « le 20 janvier », « 15/01 »)
 * et des mots qui indiquent un rendez-vous ou une action à faire.
 * Les dates sont comprises par rapport au jour où l'email a été reçu.
 */
export function detect(subject: string, snippet: string, received: Date) {
  const text = `${subject} . ${snippet}`;
  const plain = strip(text);
  const isEvent = hasAny(plain, EVENT_WORDS);
  const isTask = hasAny(plain, TASK_WORDS);
  if (!isEvent && !isTask) return null;

  const p = parseQuickAdd(text.replace(/[.,;:!?()]/g, ' '), received);
  // Une heure seule sans jour donne la date de réception : on ne la garde que pour un rendez-vous.
  const date = p.date && p.date >= todayISO() ? p.date : undefined;
  if (isEvent && date) return { kind: 'event' as const, date, time: p.time };
  if (isTask) return { kind: 'task' as const, date };
  return null;
}

/** Lien qui ouvre Google Agenda avec le rendez-vous prérempli : tu vérifies, puis tu enregistres. */
export function calendarTemplateUrl(s: Suggestion) {
  const date = s.date ?? toISODate(addDays(new Date(), 1));
  const d = date.replace(/-/g, '');
  let dates: string;
  if (s.time) {
    const [h, m] = s.time.split(':').map(Number);
    const endH = (h + 1) % 24;
    dates = `${d}T${pad(h)}${pad(m)}00/${d}T${pad(endH)}${pad(m)}00`;
  } else {
    const next = toISODate(addDays(new Date(date + 'T12:00:00'), 1)).replace(/-/g, '');
    dates = `${d}/${next}`;
  }
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: s.title,
    dates,
    details: `Depuis l'email de ${s.from} : ${s.link}`,
    ctz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
