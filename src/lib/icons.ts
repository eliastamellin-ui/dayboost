/**
 * Icônes de tâches : trait fin, dessinées pour DayBoost (grille 24 px).
 * L'icône est choisie d'après le titre et la catégorie de la tâche, et peut être changée dans la fiche.
 */
export type IconId =
  | 'banque' | 'maison' | 'outil' | 'facture' | 'reunion' | 'papiers' | 'email' | 'appel'
  | 'voiture' | 'courses' | 'sport' | 'boxe' | 'eau' | 'sante' | 'cadeau' | 'voyage' | 'idee' | 'lecture'
  | 'travail' | 'agenda' | 'famille' | 'ecole' | 'repas' | 'cafe' | 'animal' | 'jardin'
  | 'linge' | 'menage' | 'colis' | 'cle' | 'paiement' | 'medicaments' | 'transport' | 'message'
  | 'musique' | 'photo' | 'code' | 'dossier' | 'objectif' | 'important' | 'delai' | 'repos';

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
  boxe: 'M8 16v-2.2A5 5 0 0 1 5.5 9.5V8A4.5 4.5 0 0 1 10 3.5h4.5A4.5 4.5 0 0 1 19 8v3.5a5 5 0 0 1-2 4V16M8 16h9v4.5H8zM5.5 10H11a2 2 0 0 0 0-4',
  eau: 'M2 7c2.5 0 2.5 2 5 2s2.5-2 5-2 2.5 2 5 2 2.5-2 5-2M2 12c2.5 0 2.5 2 5 2s2.5-2 5-2 2.5 2 5 2 2.5-2 5-2M2 17c2.5 0 2.5 2 5 2s2.5-2 5-2 2.5 2 5 2 2.5-2 5-2',
  sport: 'M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11',
  sante: 'M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.4 12 20 12 20z',
  cadeau: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C10.5 4 7 3.5 7 5.8 7 7 12 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 12 7 12 7z',
  voyage: 'M21 3 3 10.5l7 2.5 2.5 7L21 3zM10 13l5-5',
  idee: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  lecture: 'M4 19V5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13',
  travail: 'M4 5h16v10H4zM2 19h20',
  agenda: 'M4 6h16v14H4zM4 10h16M8 4v4M16 4v4',
  famille: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 21v-3a5 5 0 0 1 10 0v3M17 11a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM14.5 21v-2.5a3.5 3.5 0 0 1 7 0V21',
  ecole: 'M2 9l10-5 10 5-10 5zM6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 9v5',
  repas: 'M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2 0-3.5 2.5-3.5 6v4H17',
  cafe: 'M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3M12 3v3',
  animal: 'M8.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM15.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5 12.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM19 12.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12 11c-3 0-5.5 4-5.5 6.5 0 1.7 1.3 2.5 2.7 2.5 1.2 0 1.8-.6 2.8-.6s1.6.6 2.8.6c1.4 0 2.7-.8 2.7-2.5C17.5 15 15 11 12 11z',
  jardin: 'M12 21v-9M12 12c0-4 3-7 8-7 0 5-3 7-8 7zM12 15c0-3-2.5-5-7-5 0 4 2.5 5 7 5zM7 21h10',
  linge: 'M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0z',
  menage: 'M11 3l1.8 4.7 4.7 1.8-4.7 1.8L11 16l-1.8-4.7L4.5 9.5l4.7-1.8zM18.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  colis: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9M7.5 5.2l9 4.6',
  cle: 'M14.5 13a5 5 0 1 0-4.6-3.1L3 16.8V21h4v-2h2v-2h2l1.4-1.4A5 5 0 0 0 14.5 13zM16.5 7.5h.01',
  paiement: 'M3 6h18v12H3zM3 10h18M7 15h3',
  medicaments: 'M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7zM8.5 8.5l7 7',
  transport: 'M6 3h12a2 2 0 0 1 2 2v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM4 11h16M8 14.5h.01M16 14.5h.01M8 18l-2 3M16 18l2 3',
  message: 'M4 5h16v11H9l-5 4z',
  musique: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  photo: 'M3 8a2 2 0 0 1 2-2h2.5L9 4h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  dossier: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  objectif: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  important: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  delai: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  repos: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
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
  boxe: 'Boxe',
  eau: 'Surf et natation',
  sport: 'Sport',
  sante: 'Santé',
  cadeau: 'Cadeau',
  voyage: 'Voyage',
  idee: 'Idée',
  lecture: 'Lecture',
  travail: 'Travail',
  agenda: 'Rendez-vous',
  famille: 'Famille',
  ecole: 'École',
  repas: 'Repas',
  cafe: 'Pause café',
  animal: 'Animal',
  jardin: 'Jardin',
  linge: 'Linge',
  menage: 'Ménage',
  colis: 'Colis',
  cle: 'Clés',
  paiement: 'Carte bancaire',
  medicaments: 'Médicaments',
  transport: 'Transport',
  message: 'Message',
  musique: 'Musique',
  photo: 'Photo',
  code: 'Code',
  dossier: 'Dossier',
  objectif: 'Objectif',
  important: 'Important',
  delai: 'Délai',
  repos: 'Repos',
};

/** Mots-clés (sans accents, en minuscules), du plus précis au plus général. */
const RULES: [IconId, string[]][] = [
  ['facture', ['facture', 'payer', 'paiement', 'electricite', 'edf', 'engie', 'gaz', 'loyer', 'abonnement', 'energie']],
  ['paiement', ['carte bancaire', 'paypal', 'rembours', 'cb ']],
  ['banque', ['banque', 'releve', 'compte', 'virement', 'credit', 'pret', 'epargne', 'qonto', 'rib', 'argent', 'budget']],
  ['papiers', ['impot', 'declaration', 'dossier', 'papier', 'formulaire', 'contrat', 'signer', 'attestation', 'administratif', 'caf', 'urssaf', 'assurance', 'document']],
  ['outil', ['plombier', 'reparer', 'reparation', 'bricol', 'electricien', 'travaux', 'fuite', 'monter', 'peindre', 'artisan']],
  ['voiture', ['garage', 'voiture', 'pneu', 'controle technique', 'vidange', 'auto', 'essence', 'parking']],
  ['appel', ['appeler', 'appel', 'telephon', 'rappeler']],
  ['message', ['message', 'sms', 'whatsapp', 'texto', 'slack', 'discord']],
  ['email', ['email', 'mail', 'repondre', 'relancer', 'ecrire', 'courrier', 'envoyer']],
  ['reunion', ['reunion', 'meeting', 'equipe', 'point avec', 'entretien', 'call', 'visio', 'rdv client']],
  ['medicaments', ['pharmacie', 'medicament', 'ordonnance', 'vaccin', 'pilule']],
  ['sante', ['medecin', 'docteur', 'dentiste', 'sante', 'kine', 'hopital', 'mutuelle', 'analyse']],
  ['boxe', ['boxe', 'boxing', 'mma', 'kickboxing']],
  ['eau', ['surf', 'natation', 'nager', 'piscine', 'plongee', 'aquagym']],
  ['sport', ['sport', 'salle', 'course a pied', 'courir', 'running', 'yoga', 'velo', 'muscu', 'foot', 'tennis']],
  ['courses', ['courses', 'acheter', 'supermarche', 'commander', 'commande', 'marche', 'achat']],
  ['cadeau', ['cadeau', 'anniversaire', 'anniv', 'fete', 'noel', 'mariage']],
  ['voyage', ['voyage', 'vacances', 'billet', 'avion', 'vol', 'hotel', 'reserver', 'valise', 'week-end']],
  ['transport', ['train', 'metro', 'bus', 'navigo', 'sncf', 'trajet', 'taxi', 'uber']],
  ['ecole', ['ecole', 'college', 'lycee', 'universite', 'fac', 'inscription', 'devoirs', 'classe', 'creche']],
  ['lecture', ['lire', 'livre', 'lecture', 'apprendre', 'cours', 'formation', 'etudier', 'revision']],
  ['famille', ['famille', 'enfant', 'bebe', 'parents', 'maman', 'papa', 'nounou', 'mamie', 'papi']],
  ['animal', ['chien', 'chat', 'veto', 'veterinaire', 'croquettes', 'animal', 'toilettage']],
  ['repas', ['diner', 'dejeuner', 'repas', 'restaurant', 'resto', 'cuisiner', 'recette', 'manger', 'brunch']],
  ['cafe', ['cafe', 'pause', 'apero', 'verre']],
  ['jardin', ['jardin', 'plante', 'arroser', 'tondre', 'pelouse', 'fleurs', 'potager']],
  ['linge', ['linge', 'lessive', 'repassage', 'vetement', 'pressing', 'machine']],
  ['menage', ['menage', 'nettoyer', 'aspirateur', 'ranger', 'vaisselle', 'poussiere', 'trier']],
  ['colis', ['colis', 'livraison', 'renvoyer', 'retour', 'poste', 'amazon', 'vinted', 'recuperer']],
  ['cle', ['cles', 'serrure', 'proprietaire', 'bail', 'etat des lieux', 'logement']],
  ['musique', ['musique', 'concert', 'guitare', 'piano', 'chanter', 'playlist', 'spotify']],
  ['photo', ['photo', 'album', 'camera', 'video', 'imprimer']],
  ['code', ['code', 'coder', 'dev', 'bug', 'deploy', 'github', 'site', 'appli']],
  ['important', ['important', 'urgent', 'prioritaire']],
  ['delai', ['deadline', 'delai', 'date limite', 'echeance', 'avant le']],
  ['objectif', ['objectif', 'resolution', 'strategie', 'okr']],
  ['repos', ['dormir', 'sieste', 'repos', 'meditation', 'mediter', 'sommeil', 'detente']],
  ['dossier', ['classer', 'archiver']],
  ['idee', ['idee', 'reflechir', 'brainstorm', 'projet', 'creer', 'imaginer']],
  ['agenda', ['rendez-vous', 'rdv', 'planifier', 'organiser', 'prevoir', 'agenda', 'calendrier']],
  ['maison', ['maison', 'cuisine', 'appartement', 'demenag', 'perso', 'salon', 'chambre']],
  ['travail', ['pro', 'travail', 'boulot', 'client', 'presentation', 'rapport', 'bureau']],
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
