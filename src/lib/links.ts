import type { TaskLink } from './types';

/** Liens de service qu'on ne propose jamais comme action. */
const NOISE = /unsubscribe|desinscri|desabonn|se desinscrire|preferences|privacy|confidentialite|mentions legales|cgu|cgv|facebook\.|twitter\.|instagram\.|linkedin\.|youtube\.|tiktok\.|pinterest\.|\/\/x\.com|apps\.apple\.com|play\.google\.com|^mailto:|^tel:|voir (la|cette) version (en ligne|web)|afficher dans (le|votre) navigateur|view in browser/;
/** Mots qui montrent qu'un lien sert à faire quelque chose. */
const ACTION = /sign|valid|confirm|pay|regl|acced|consult|voir|ouvr|telecharg|download|document|contrat|bail|dossier|facture|repond|complet|activ|rejoin|join|meet\.google|zoom\.us|teams\.microsoft|cliquez|commencer|acceder|suivre|track|rendez|reserv|devis/;

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};

/** Tri des liens d'un email : on garde ceux qui servent à agir, sans doublons ni liens de désinscription. */
export function pickLinks(raw: { url: string; label: string }[], max = 5): TaskLink[] {
  const seen = new Set<string>();
  const scored: (TaskLink & { score: number; i: number })[] = [];
  raw.forEach(({ url, label }, i) => {
    if (!/^https?:\/\//i.test(url)) return;
    const clean = label.replace(/\s+/g, ' ').trim();
    const hay = strip(`${clean} ${url}`);
    if (NOISE.test(hay)) return;
    const key = url.replace(/[#?].*$/, '') + '|' + clean;
    if (seen.has(url) || seen.has(key)) return;
    seen.add(url);
    seen.add(key);
    let score = 0;
    if (ACTION.test(strip(clean))) score += 3;
    else if (ACTION.test(hay)) score += 1;
    if (clean.length >= 3 && clean.length <= 60) score += 1;
    if (!clean || /^https?:/.test(clean)) score -= 1;
    scored.push({ url, label: clean && clean.length <= 60 && !/^https?:/.test(clean) ? clean : host(url), score, i });
  });
  return scored
    .filter((l) => l.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map(({ url, label }) => ({ url, label }));
}

/** Liens d'un email HTML (texte du lien + adresse). */
export function linksFromHtml(html: string): { url: string; label: string }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('a[href]')].map((a) => ({
    url: a.getAttribute('href') || '',
    label: a.textContent?.trim() || a.querySelector('img')?.getAttribute('alt') || a.getAttribute('title') || '',
  }));
}

/** Adresses web écrites en clair dans un texte. */
export function linksFromText(text: string): { url: string; label: string }[] {
  return [...text.matchAll(/https?:\/\/[^\s<>"'«»)]+/g)].map((m) => ({ url: m[0].replace(/[.,;:!?]+$/, ''), label: '' }));
}

/** Lien Gmail d'une tâche : celui enregistré, ou celui écrit dans les notes (tâches créées avant). */
export function mailLinkOf(t: { mail?: { link: string }; notes: string }): string | undefined {
  return t.mail?.link || t.notes.match(/https:\/\/mail\.google\.com\/[^\s]+/)?.[0];
}

// Gmail web nomme une conversation avec ces 40 consonnes (ex. FMfcgz…) : c'est un nombre qui, écrit en base 64,
// donne le texte « f:<id en décimal> » (« thread-f: » dans les liens plus anciens, « msg-f: » pour un seul message).
// L'API Gmail veut ce même id en hexadécimal. Les liens plus anciens portent directement l'id hexadécimal.
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZbcdfghjklmnpqrstvwxz';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const API_ID = /^[0-9a-f]{12,20}$/;

function unletter(token: string): string {
  let n = 0n;
  for (const c of token) n = n * 40n + BigInt(LETTERS.indexOf(c));
  let digits = '';
  while (n > 0n) {
    digits = B64[Number(n % 64n)] + digits;
    n /= 64n;
  }
  try {
    return atob(digits + '='.repeat((4 - (digits.length % 4)) % 4));
  } catch {
    return '';
  }
}

/** Id de l'API Gmail (hexadécimal) pour un lien Gmail web, ou pour un id déjà au format de l'API. */
export function gmailIdOf(link: string): { kind: 'thread' | 'message'; id: string } | undefined {
  const text = link.trim().replace(/^<|>$/g, '');
  if (API_ID.test(text)) return { kind: 'thread', id: text };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.hostname !== 'mail.google.com') return undefined;
  const perm = (v: string | null) => {
    const m = v?.match(/^(thread-|msg-)?f:(\d+)$/);
    return m ? { kind: m[1] === 'msg-' ? ('message' as const) : ('thread' as const), id: BigInt(m[2]).toString(16) } : undefined;
  };
  const fromQuery = perm(url.searchParams.get('permmsgid')) || perm(url.searchParams.get('permthid'));
  if (fromQuery) return fromQuery;
  const th = url.searchParams.get('th');
  if (th && API_ID.test(th)) return { kind: 'thread', id: th };
  // #inbox/<id>, #label/<nom>/<id>, #search/<recherche>/<id>, parfois suivi de ?projector=1
  const last = url.hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '').split('/').pop() || '';
  if (API_ID.test(last)) return { kind: 'thread', id: last };
  if (last.length >= 16 && [...last].every((c) => LETTERS.includes(c))) return perm(unletter(last));
  return undefined;
}

export const isGmailLink = (s: string) => !!gmailIdOf(s) && /mail\.google\.com/.test(s);
export const threadIdOf = (gmailLink: string) => gmailIdOf(gmailLink)?.id;

/** Conversation Gmail liée à une tâche : créée depuis l'email, liée dans « Email lié », ou lien collé dans les notes. */
export function taskThreadId(t: { mail?: { threadId: string; link: string }; notes: string }): string | undefined {
  if (t.mail?.threadId) return t.mail.threadId;
  const link = mailLinkOf(t);
  return link ? threadIdOf(link) : undefined;
}

/** Tâche liée à cette conversation (une tâche encore ouverte de préférence). */
export function taskForThread<T extends { status: string; mail?: { threadId: string; link: string }; notes: string }>(tasks: T[], threadId: string): T | undefined {
  const linked = tasks.filter((t) => taskThreadId(t) === threadId);
  return linked.find((t) => t.status !== 'fait') || linked[0];
}
