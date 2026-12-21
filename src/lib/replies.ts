import type { MailItem } from './google';
import { pushEnabled, pushPrefs } from './push';

/**
 * Réponses aux emails à suivre (étoilés) : une réponse est « nouvelle » tant que tu ne l'as pas ouverte
 * (ou marquée vue). La liste des réponses vues voyage entre appareils avec la synchro.
 */
export const SEEN_KEY = 'dayboost.mails.repliesSeen';
/** Conversations liées à une tâche déjà vues une première fois (leur message d'alors n'est pas une réponse) */
export const LINKED_KNOWN = 'dayboost.mails.linkedKnown';
const NOTIFIED_KEY = 'dayboost.mails.repliesNotified';

/** Au-delà, une réponse jamais ouverte n'est plus signalée (évite de remonter de vieux échanges). */
const NEW_FOR_DAYS = 30;
/** Une réponse plus vieille que ça ne déclenche plus de notification (l'app n'était pas ouverte entre-temps). */
const NOTIFY_FOR_DAYS = 3;

export const replyKey = (m: MailItem) => (m.reply ? `${m.threadId}:${m.reply.id}` : '');

export function isNewReply(m: MailItem, seen: string[]): boolean {
  if (!m.reply) return false;
  const age = (Date.now() - new Date(m.reply.date).getTime()) / 86400_000;
  return age < NEW_FOR_DAYS && !seen.includes(replyKey(m));
}

/** Notification sur cet appareil pour chaque nouvelle réponse pas encore signalée. */
export async function notifyReplies(mails: MailItem[], seen: string[], subjectOf: (m: MailItem) => string = (m) => m.subject) {
  await clearReplyNotifications(mails, seen);
  if (!pushEnabled() || !pushPrefs().replies || !('serviceWorker' in navigator)) return;
  const notified: string[] = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '[]');
  const fresh = mails.filter(
    (m) => isNewReply(m, seen) && !notified.includes(replyKey(m)) && Date.now() - new Date(m.reply!.date).getTime() < NOTIFY_FOR_DAYS * 86400_000,
  );
  if (!fresh.length) return;
  localStorage.setItem(NOTIFIED_KEY, JSON.stringify([...notified, ...fresh.map(replyKey)].slice(-300)));
  const reg = await navigator.serviceWorker.ready;
  for (const m of fresh)
    await reg.showNotification(`Réponse de ${m.reply!.from}`, {
      body: `${subjectOf(m)}\n${m.reply!.snippet}`.slice(0, 300),
      tag: `reply:${m.threadId}`,
      badge: 'notification-badge.png',
      data: { url: './' },
    });
}

/**
 * Retire les notifications de réponse devenues inutiles : tu as répondu depuis Gmail (le dernier message est le tien),
 * tu as ouvert la réponse ou marqué « Vu », ou l'email n'est plus étoilé.
 */
export async function clearReplyNotifications(mails: MailItem[], seen: string[]) {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.getNotifications) return;
  const pending = new Set(mails.filter((m) => isNewReply(m, seen)).map((m) => `reply:${m.threadId}`));
  for (const n of await reg.getNotifications()) if (n.tag.startsWith('reply:') && !pending.has(n.tag)) n.close();
}
