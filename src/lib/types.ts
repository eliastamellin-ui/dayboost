export type Status = 'a_faire' | 'en_cours' | 'bloque' | 'fait';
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
