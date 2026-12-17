/** Pastille de la boîte mail d'où vient un email (« Karma », « Ouiliving », « Elias »). */
export interface Box {
  name: string;
  email: string;
  /** Couleur : 0 pour le compte principal, puis une par boîte */
  tone: number;
}

export function BoxPill({ box }: { box: Box | null }) {
  if (!box) return null;
  return (
    <span className={`mail-account tone-${box.tone % 4}`} title={box.email}>
      {box.name}
    </span>
  );
}
