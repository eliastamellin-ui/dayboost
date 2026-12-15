/**
 * Icônes de tâches : trait fin, dessinées pour DayBoost (grille 24 px).
 * L'icône est choisie d'après le titre et la catégorie de la tâche.
 */
export type IconId =
  | 'banque' | 'maison' | 'outil' | 'facture' | 'reunion' | 'papiers' | 'email' | 'appel' | 'voiture'
  | 'courses' | 'sport' | 'sante' | 'cadeau' | 'voyage' | 'idee' | 'lecture' | 'travail' | 'agenda';

export const ICON_PATHS: Record<IconId, string> = {
  banque: 'M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18',
  maison: 'M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5h4v5',
  outil: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  facture: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
  reunion: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.3c2.1.7 3.5 2.6 3.5 5.7',
  papiers: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4',
  email: 'M3 6h18v12H3zM3 7l9 6 9-6',
  appel: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  voiture: 'M5.5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0M14.5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0M5.5 17H3v-5l2-5h14l2 5v5h-2.5M9.5 17h5M3 12h18',
  courses: 'M3 4h2.5l2.2 11h10.8l2-8H6.3M8 20.5a1.2 1.2 0 1 0 2.4 0 1.2 1.2 0 0 0-2.4 0M16 20.5a1.2 1.2 0 1 0 2.4 0 1.2 1.2 0 0 0-2.4 0',
  sport: 'M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11',
  sante: 'M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.4 12 20 12 20z',
  cadeau: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C10.5 4 7 3.5 7 5.8 7 7 12 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 12 7 12 7z',
  voyage: 'M21 3 3 10.5l7 2.5 2.5 7L21 3zM10 13l5-5',
  idee: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  lecture: 'M4 19V5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13',
  travail: 'M4 5h16v10H4zM2 19h20',
  agenda: 'M4 6h16v14H4zM4 10h16M8 4v4M16 4v4',
};


/** Noms affichés dans le choix d'icône */
export const ICON_LABEL: Record<IconId, string> = {
  banque: 'Banque',
  maison: 'Maison',
  outil: 'Bricolage',
  facture: 'Facture',
  reunion: 'Réunion',
  papiers: 'Papiers',
  email: 'Email',
  appel: 'Appel',
  voiture: 'Voiture',
  courses: 'Courses',
  sport: 'Sport',
  sante: 'Santé',
  cadeau: 'Cadeau',
  voyage: 'Voyage',
  idee: 'Idée',
  lecture: 'Lecture',
  travail: 'Travail',
  agenda: 'Rendez-vous',
};

/** Mots-clés (sans accents, en minuscules), du plus précis au plus général. */
const RULES: [IconId, string[]][] = [
  ['facture', ['facture', 'payer', 'paiement', 'electricite', 'edf', 'engie', 'gaz', 'loyer', 'abonnement', 'energie']],
  ['banque', ['banque', 'releve', 'compte', 'virement', 'credit', 'pret', 'epargne', 'qonto', 'rib', 'argent', 'budget']],
  ['papiers', ['impot', 'declaration', 'dossier', 'papier', 'formulaire', 'contrat', 'signer', 'attestation', 'administratif', 'caf', 'urssaf', 'assurance', 'document']],
  ['outil', ['plombier', 'reparer', 'reparation', 'bricol', 'electricien', 'travaux', 'fuite', 'monter', 'peindre', 'artisan']],
  ['voiture', ['garage', 'voiture', 'pneu', 'controle technique', 'vidange', 'auto', 'essence', 'parking']],
  ['appel', ['appeler', 'appel', 'telephon', 'rappeler']],
  ['email', ['email', 'mail', 'repondre', 'relancer', 'ecrire', 'courrier', 'envoyer']],
  ['reunion', ['reunion', 'meeting', 'equipe', 'point avec', 'entretien', 'call', 'visio', 'rdv client']],
  ['sante', ['medecin', 'docteur', 'dentiste', 'sante', 'pharmacie', 'ordonnance', 'kine', 'vaccin', 'hopital', 'mutuelle']],
  ['sport', ['sport', 'salle', 'course a pied', 'courir', 'running', 'yoga', 'velo', 'piscine', 'muscu', 'foot', 'tennis']],
  ['courses', ['courses', 'acheter', 'supermarche', 'commander', 'commande', 'marche', 'achat']],
  ['cadeau', ['cadeau', 'anniversaire', 'anniv', 'fete', 'noel', 'mariage']],
  ['voyage', ['voyage', 'vacances', 'billet', 'train', 'avion', 'vol', 'hotel', 'reserver', 'valise', 'week-end']],
  ['lecture', ['lire', 'livre', 'lecture', 'apprendre', 'cours', 'formation', 'etudier', 'revision']],
  ['idee', ['idee', 'reflechir', 'brainstorm', 'projet', 'creer', 'imaginer']],
  ['agenda', ['rendez-vous', 'rdv', 'planifier', 'organiser', 'prevoir', 'agenda', 'calendrier']],
  ['maison', ['maison', 'menage', 'ranger', 'linge', 'cuisine', 'jardin', 'appartement', 'demenag', 'perso', 'famille']],
  ['travail', ['pro', 'travail', 'boulot', 'client', 'presentation', 'rapport', 'bureau', 'code', 'site']],
];

// Sans accents ni ponctuation. Un mot-clé doit commencer un mot : « pro » ne trouve pas « approuver ».
const norm = (s: string) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, ' ')} `;
const has = (text: string, w: string) => text.includes(' ' + w);

export function iconFor(title: string, category = ''): IconId {
  const t = norm(title);
  for (const [id, words] of RULES) if (words.some((w) => has(t, w))) return id;
  const c = norm(category);
  for (const [id, words] of RULES) if (words.some((w) => has(c, w))) return id;
  return 'idee';
}
