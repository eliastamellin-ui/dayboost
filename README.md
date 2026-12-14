# Dayboost

Ma journée sur un seul écran : rendez-vous Google Agenda, tâches (avec étapes et deadlines), emails importants à relancer (Gmail) et documents Drive récents.

- Application web installable (PWA) : React + Vite + TypeScript.
- Les tâches sont enregistrées dans le navigateur (localStorage). La connexion Google se fait dans le navigateur (Google Identity Services), sans serveur.
- Mise en ligne automatique sur GitHub Pages à chaque push sur `main`.

## Lancer en local

```bash
npm install
npm run dev
```

## Connexion Google

Renseigner l'identifiant client OAuth dans `public/config.js` (ou dans l'écran Réglages de l'app).
