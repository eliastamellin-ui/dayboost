import { useEffect } from 'react';
import { prepareSignIn } from '../lib/google';

/** Écran de connexion : une adresse Google, et les mêmes données sur tous les appareils. */
export function Welcome({
  busy,
  opening,
  error,
  onConnect,
  onSkip,
}: {
  busy: boolean;
  /** Connecté : les données du compte arrivent */
  opening: boolean;
  error: string | null;
  onConnect: () => void;
  onSkip: () => void;
}) {
  useEffect(prepareSignIn, []);
  return (
    <main className="welcome">
      <img src="./logo-mark.png" alt="" width="72" height="72" />
      <h1>DayBoost</h1>
      {opening ? (
        <p role="status">On récupère tes tâches et tes réglages…</p>
      ) : (
        <>
          <p>Connecte-toi pour retrouver tes tâches et tes réglages sur ton téléphone et ton ordinateur.</p>
          <button type="button" className="btn btn-primary" onClick={onConnect} disabled={busy}>
            {busy ? 'Connexion…' : 'Continuer avec Google'}
          </button>
          <button type="button" className="btn btn-quiet" onClick={onSkip} disabled={busy}>
            Utiliser sans compte
          </button>
          {error && <p className="banner banner-error" role="alert">{error}</p>}
          <p className="muted small">Tes données sont gardées dans ton propre Google Drive. Sans compte, elles restent sur cet appareil.</p>
        </>
      )}
    </main>
  );
}
