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

export const threadIdOf = (gmailLink: string) => gmailLink.match(/#[^/]+\/([A-Za-z0-9]+)/)?.[1];
