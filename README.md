# Dayboost

Ma journée sur un seul écran : rendez-vous Google Agenda, tâches (avec étapes et deadlines), emails importants à relancer (Gmail) et documents Drive récents.

- Application web installable (PWA) : React + Vite + TypeScript.
- Compte : l'adresse Google avec laquelle on se connecte. Les tâches et réglages suivent ce compte sur tous les appareils (dossier caché du Google Drive de la personne, copie locale dans le navigateur). Sans compte, tout reste sur l'appareil.
- Mise en ligne automatique sur GitHub Pages à chaque push sur `main`.

## Lancer en local

```bash
npm install
npm run dev
```

## Connexion Google

Renseigner l'identifiant client OAuth dans `public/config.js` (ou dans l'écran Réglages de l'app).
