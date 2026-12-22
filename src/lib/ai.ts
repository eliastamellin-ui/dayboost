import { fetchMessageText, type MailForSummary, type MailItem } from './google';

/**
 * Tri des emails par l'IA (Gemini, clé gratuite Google AI Studio).
 * La clé reste dans ce navigateur (et dans le dossier caché du Drive si la synchro est activée). Pour les emails qui restent après le filtrage, on envoie l'expéditeur, l'objet
 * et le texte du dernier message (sans pièces jointes ni historique cité, coupé vers 2 pages). Chaque email n'est classé qu'une fois.
 */
export const AI_KEY = 'dayboost.aiKey';
const MODEL_KEY = 'dayboost.aiModel';
const VERDICTS_KEY = 'dayboost.aiVerdicts.v2';
const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export const aiKey = () => localStorage.getItem(AI_KEY) || '';
export const setAiKey = (k: string) => {
  if (k) localStorage.setItem(AI_KEY, k.trim());
  else localStorage.removeItem(AI_KEY);
  localStorage.removeItem(MODEL_KEY);
};

export interface Verdict {
  verdict: 'repondre' | 'info';
  reason: string;
}

class AiBusy extends Error {}

async function call<T>(key: string, path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-goog-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json() as Promise<T>;
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error("La clé IA n'est pas acceptée par Google. Vérifie-la dans Réglages.");
    // 429 (trop d'appels) ou 500/503 (Gemini surchargé) : on attend un peu et on réessaie.
    if ([429, 500, 502, 503, 504].includes(res.status)) {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
        continue;
      }
      throw new AiBusy(`L'IA est occupée (${res.status})`);
    }
    throw new Error(`L'IA a répondu ${res.status}`);
  }
}

/** Choisit le modèle « Flash » le plus récent disponible pour cette clé (les noms changent souvent). */
export async function pickModel(key: string): Promise<string> {
  const cached = JSON.parse(localStorage.getItem(MODEL_KEY) || 'null') as { name: string; at: number } | null;
  if (cached && Date.now() - cached.at < 86400000) return cached.name;
  const data = await call<{ models?: { name: string; supportedGenerationMethods?: string[] }[] }>(key, 'models?pageSize=1000');
  const ok = (data.models || []).filter(
    (m) => m.supportedGenerationMethods?.includes('generateContent') && /flash/.test(m.name) && !/image|tts|audio|live|embed|vision|thinking|exp/.test(m.name),
  );
  const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] || 0);
  const rank = (n: string) => [
    n.endsWith('gemini-flash-latest') ? 1 : 0,
    /preview/.test(n) ? 0 : 1,
    version(n),
    /lite/.test(n) ? 0 : 1,
  ];
  ok.sort((a, b) => {
    const ra = rank(a.name);
    const rb = rank(b.name);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return rb[i] - ra[i];
    return 0;
  });
  const name = ok[0]?.name;
  if (!name) throw new Error("Aucun modèle Gemini disponible avec cette clé.");
  localStorage.setItem(MODEL_KEY, JSON.stringify({ name, at: Date.now(), others: ok.slice(1, 3).map((m) => m.name) }));
  return name;
}

const PROMPT = `Tu tries les emails reçus par Elias, un particulier qui gère aussi des projets (location, travaux, assurances).
Pour chaque email, décide :
- "repondre" si une personne attend vraiment une réponse ou une action d'Elias (question, demande, devis à valider, rendez-vous à confirmer, document à envoyer) ;
- "info" si c'est pour information seulement (confirmation, notification, facture déjà payée par prélèvement, publicité, accusé de réception, message automatique, remerciement sans question).
Donne une raison très courte en français (6 mots maximum).
Réponds uniquement en JSON : [{"id": "...", "verdict": "repondre" | "info", "reason": "..."}]`;

/** Classe les emails « à répondre » pas encore vus par l'IA. Renvoie tous les verdicts connus, par id de message. */
export async function triage(mails: MailItem[], token: string): Promise<Record<string, Verdict>> {
  const key = aiKey();
  const known: Record<string, Verdict> = JSON.parse(localStorage.getItem(VERDICTS_KEY) || '{}');
  if (!key) return known;
  const todo = mails.filter((m) => m.kind === 'a_repondre' && !known[m.id]).slice(0, 20);
  if (todo.length === 0) return known;
  const model = await pickModel(key);
  const others = (JSON.parse(localStorage.getItem(MODEL_KEY) || '{}') as { others?: string[] }).others || [];
  const input = await Promise.all(
    todo.map(async (m) => ({
      id: m.id,
      de: m.from,
      objet: m.subject,
      texte: await fetchMessageText(token, m.id).catch(() => m.snippet),
    })),
  );
  type Res = { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const body = {
    contents: [{ role: 'user', parts: [{ text: `${PROMPT}\n\nEmails :\n${JSON.stringify(input)}` }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  };
  // Si le modèle principal est surchargé, on essaie un autre modèle Flash ; sinon on réessaiera à la prochaine synchro, sans bloquer la liste.
  let res: Res | null = null;
  for (const m of [model, ...others]) {
    try {
      res = await call<Res>(key, `${m}:generateContent`, body);
      break;
    } catch (e) {
      if (!(e instanceof AiBusy)) throw e;
    }
  }
  if (!res) return known;
  const text = res.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '[]';
  let out: { id: string; verdict: string; reason?: string }[] = [];
  try {
    out = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim());
  } catch {
    throw new Error("L'IA a renvoyé une réponse illisible, nouvel essai à la prochaine synchro.");
  }
  for (const o of out) {
    if (todo.some((m) => m.id === o.id) && (o.verdict === 'repondre' || o.verdict === 'info')) known[o.id] = { verdict: o.verdict, reason: o.reason || '' };
  }
  // Ne garde que les 500 derniers verdicts.
  const entries = Object.entries(known).slice(-500);
  localStorage.setItem(VERDICTS_KEY, JSON.stringify(Object.fromEntries(entries)));
  return Object.fromEntries(entries);
}

const SUMMARY_PROMPT = `Tu résumes une conversation email pour Elias, qui l'a liée à une tâche de sa liste.
Écris de 2 à 5 points courts en français, comme un aperçu : qui a envoyé quoi, les chiffres, montants et dates importants,
les pièces jointes utiles (cite leur nom), et ce qu'on attend d'Elias s'il y a quelque chose à faire.
Tutoie-le (« tu », « ton », « tes »). Pas de formule de politesse, pas d'invention : seulement ce qui est écrit.
Réponds uniquement en JSON : {"points": ["...", "..."]}`;

/** Envoie une consigne à Gemini et lit sa réponse JSON (essaie un autre modèle Flash s'il est surchargé). */
async function askJson<T>(text: string): Promise<T> {
  const key = aiKey();
  if (!key) throw new Error('Ajoute ta clé Gemini dans Réglages pour utiliser l\'IA.');
  const model = await pickModel(key);
  const others = (JSON.parse(localStorage.getItem(MODEL_KEY) || '{}') as { others?: string[] }).others || [];
  type Res = { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const body = { contents: [{ role: 'user', parts: [{ text }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } };
  let res: Res | null = null;
  for (const m of [model, ...others]) {
    try {
      res = await call<Res>(key, `${m}:generateContent`, body);
      break;
    } catch (e) {
      if (!(e instanceof AiBusy)) throw e;
    }
  }
  if (!res) throw new Error("Gemini est occupé pour l'instant : réessaie dans une minute.");
  const out = res.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    return JSON.parse(out.replace(/^```(json)?|```$/g, '').trim()) as T;
  } catch {
    throw new Error('Gemini a renvoyé une réponse illisible : réessaie.');
  }
}

/** Résumé en quelques points d'une conversation Gmail (fait par Gemini avec la clé de l'app). */
export async function summarizeMail(mail: MailForSummary): Promise<string[]> {
  if (!aiKey()) throw new Error('Ajoute ta clé Gemini dans Réglages pour résumer les emails.');
  const input = { objet: mail.subject, messages: mail.messages.map((m) => ({ de: m.from, date: m.date, texte: m.text, pieces_jointes: m.files })) };
  const out = await askJson<{ points?: unknown }>(`${SUMMARY_PROMPT}\n\nConversation :\n${JSON.stringify(input)}`);
  const points = (Array.isArray(out.points) ? out.points : []).filter((p): p is string => typeof p === 'string' && !!p.trim()).slice(0, 6);
  if (!points.length) throw new Error('Gemini a renvoyé une réponse illisible : réessaie.');
  return points;
}

export interface MailTask {
  title: string;
  date?: string;
  time?: string;
  deadline?: string;
  priority: 'haute' | 'moyenne' | 'basse' | null;
  category: string;
  steps: string[];
  points: string[];
}

const TASK_PROMPT = (today: string, categories: string[]) => `Tu transformes une conversation email en tâche pour la liste de tâches d'Elias. Aujourd'hui : ${today}.
Réponds uniquement en JSON avec ces champs :
- "titre" : ce qu'Elias doit faire, verbe à l'infinitif, 3 à 8 mots (ex. « Valider les devis SwissLife ») ;
- "jour" : date AAAA-MM-JJ où il devrait s'en occuper si l'email en donne une (rendez-vous, rappel), sinon null ;
- "heure" : HH:MM si l'email donne une heure pour ce jour, sinon null ;
- "deadline" : date limite AAAA-MM-JJ si l'email en donne une (même « avant vendredi »), sinon null ;
- "priorite" : "haute" (urgent ou important), "moyenne" ou "basse" ;
- "categorie" : une catégorie courte ; reprends si possible une de celles-ci : ${categories.join(', ') || 'Perso, Pro, Maison'} ;
- "etapes" : 0 à 5 étapes concrètes et courtes, seulement si la tâche en a vraiment plusieurs ;
- "resume" : 2 à 5 points courts qui résument l'email (montants, dates, pièces jointes citées par leur nom), en tutoyant Elias.
N'invente rien qui ne soit pas dans l'email.`;

/** Gemini lit une conversation et propose la tâche qui va avec (titre, dates, priorité, étapes) et son résumé. */
export async function taskFromMail(mail: MailForSummary, categories: string[]): Promise<MailTask> {
  const today = new Date().toLocaleDateString('fr-CA') + ' (' + new Date().toLocaleDateString('fr-FR', { weekday: 'long' }) + ')';
  const input = { objet: mail.subject, messages: mail.messages.map((m) => ({ de: m.from, date: m.date, texte: m.text, pieces_jointes: m.files })) };
  const o = await askJson<Record<string, unknown>>(`${TASK_PROMPT(today, categories)}\n\nConversation :\n${JSON.stringify(input)}`);
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const day = (v: unknown) => (str(v) && /^\d{4}-\d{2}-\d{2}$/.test(str(v)!) ? str(v) : undefined);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
  const pr = str(o.priorite);
  return {
    title: str(o.titre) || mail.subject || 'Traiter l\'email',
    date: day(o.jour),
    time: str(o.heure) && /^\d{2}:\d{2}$/.test(str(o.heure)!) ? str(o.heure) : undefined,
    deadline: day(o.deadline),
    priority: pr === 'haute' || pr === 'moyenne' || pr === 'basse' ? pr : null,
    category: str(o.categorie) || '',
    steps: list(o.etapes).slice(0, 6),
    points: list(o.resume).slice(0, 6),
  };
}

/** Vérifie la clé en listant les modèles. */
export async function testKey(key: string): Promise<string> {
  localStorage.removeItem(MODEL_KEY);
  const name = await pickModel(key);
  return name.replace('models/', '');
}
