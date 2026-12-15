import { ICON_PATHS, iconFor, type IconId } from '../lib/icons';
import type { Task } from '../lib/types';

/** Dégradé du logo, déclaré une seule fois dans la page et réutilisé par toutes les icônes. */
export function IconDefs() {
  return (
    <svg className="icon-defs" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="db-rainbow" gradientUnits="userSpaceOnUse" x1="2" y1="3" x2="22" y2="21">
          <stop offset="0" stopColor="#ff6239" />
          <stop offset="0.3" stopColor="#ffb901" />
          <stop offset="0.55" stopColor="#13c490" />
          <stop offset="0.8" stopColor="#2466fa" />
          <stop offset="1" stopColor="#8936ea" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function IconGlyph({ id, size = 21 }: { id: IconId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="url(#db-rainbow)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[id]} />
    </svg>
  );
}

export const taskIconId = (t: Pick<Task, 'title' | 'category' | 'icon'>): IconId => t.icon || iconFor(t.title, t.category);

export function TaskIcon({ id }: { id: IconId }) {
  return (
    <span className="task-icon">
      <IconGlyph id={id} />
    </span>
  );
}
