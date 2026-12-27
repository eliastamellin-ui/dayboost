import type { IconId } from './icons';

/** attente : la balle n'est plus dans mon camp (réponse, livraison, validation…) */
export type Status = 'a_faire' | 'en_cours' | 'attente' | 'bloque' | 'fait';
export type Priority = 'haute' | 'moyenne' | 'basse' | null;

export interface Step {
  id: string;
  title: string;
  done: boolean;
  date?: string; // YYYY-MM-DD
}

export interface Task {
  id: string;
  title: string;
  status: Status;
  date?: string; // jour prévu, YYYY-MM-DD
  time?: string; // HH:MM
  deadline?: string; // échéance finale, YYYY-MM-DD
  priority: Priority;
  category: string;
  notes: string;
  steps: Step[];
  createdAt: string;
  updatedAt: string;
  source?: { kind: 'gtask'; id: string; listId: string; listTitle: string };
  sample?: boolean;
  /** Email d'origine (tâche créée depuis Gmail). `account` : la boîte, quand ce n'est pas le compte principal */
  mail?: { threadId: string; link: string; from: string; account?: string };
  /** Résumé de l'email lié, fait par Gemini (points courts) */
  mailSummary?: { points: string[]; at: string; threadId: string };
  /** Liens utiles trouvés dans l'email : signer, payer, consulter… (undefined = pas encore cherchés) */
  links?: TaskLink[];
  /** Liens ajoutés à la main (Qonto, énergie…) : ils suivent la tâche à chaque répétition */
  myLinks?: TaskLink[];
  /** Répétition : la tâche suivante est recréée quand celle-ci passe en Terminé */
  repeat?: Repeat;
  /** Programme de la semaine : une séance (étape) par jour. Remplace la répétition et les dates */
  program?: Program;
  /** Seulement à l'affichage : cette ligne est la séance d'un jour, tirée d'un programme (voir lib/program.ts) */
  session?: { day: string; of: string; step: string; when?: SessionWhen };
  /** Id de la tâche suivante déjà créée (évite d'en créer deux) */
  nextId?: string;
  /** Icône choisie à la main (sinon choisie d'après le titre et la catégorie) */
  icon?: IconId;
  /** Jour où la tâche est dans « Mon planning du jour » (YYYY-MM-DD) */
  focus?: string;
  /** Moment où la tâche est passée en Terminé (ISO) */
  doneAt?: string;
  /** Jour où tu as marqué la tâche « fait pour aujourd'hui » (YYYY-MM-DD) */
  dayDone?: string;
}

export type Repeat = 'jour' | 'semaine' | '2semaines' | 'mois' | '3mois' | '6mois' | 'an';

/** Moment d'une séance : une partie de la journée, ou une heure précise (HH:MM) */
export type SessionWhen = 'matin' | 'aprem' | 'soir' | (string & {});

export interface ProgramSlot {
  /** Id de l'étape */
  step: string;
  when?: SessionWhen;
}

export interface Program {
  /** Séances de chaque jour, du lundi au dimanche. Ancien format (une seule par jour) : l'id de l'étape, ou null pour repos */
  days: (ProgramSlot[] | string | null)[];
  /** Séances faites : date (YYYY-MM-DD) → ids des étapes (ancien format : un seul id) */
  done: Record<string, string[] | string>;
  /** Jour où le programme a commencé */
  since: string;
  /** Dates de la tâche avant le programme, rendues si on le quitte */
  before?: { date?: string; deadline?: string };
}

export interface TaskLink {
  url: string;
  label: string;
}

export interface CalEvent {
  id: string;
  title: string;
  start: string; // ISO, ou YYYY-MM-DD pour une journée entière
  end: string;
  allDay: boolean;
  location?: string;
  description?: string;
  link?: string;
  calendar: string;
}

export type View = 'jour' | 'taches' | 'agenda' | 'reglages';
