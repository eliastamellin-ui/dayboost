# Serveur de notifications de DayBoost

DayBoost n'a pas de serveur : ce petit programme, hébergé gratuitement sur Cloudflare Workers, garde la liste des
prochains rappels de chaque appareil abonné et envoie la notification push à la bonne heure (alarme d'un Durable Object).
Les clés de signature (VAPID) sont créées toutes seules au premier appel : rien à configurer.

## Mise en ligne (une seule fois)

1. Crée un compte gratuit sur https://dash.cloudflare.com/sign-up.
2. Ouvre **Workers & Pages** une fois et choisis ton sous-domaine `workers.dev`.
3. **My Profile > API Tokens > Create Token**, modèle **Edit Cloudflare Workers**, puis copie le jeton.
4. Copie ton **Account ID** (page d'accueil du compte, colonne de droite).
5. Dans GitHub : **Settings > Secrets and variables > Actions > New repository secret**
   - `CLOUDFLARE_API_TOKEN` : le jeton
   - `CLOUDFLARE_ACCOUNT_ID` : l'identifiant du compte
6. Lance l'action **Mettre en ligne le serveur de notifications** (onglet Actions). Le serveur répond ensuite sur
   `https://dayboost-push.<ton-sous-domaine>.workers.dev`.
7. Dans DayBoost : **Réglages > Notifications sur ce téléphone**, colle cette adresse et active.
   Sur iPhone, ajoute d'abord DayBoost à l'écran d'accueil et ouvre-le depuis son icône.

## Routes

- `GET /vapid` : clé publique pour abonner un appareil
- `POST /sync` `{ subscription, items }` : remplace les prochains rappels de cet appareil
- `POST /test` `{ subscription }` : envoie une notification de test
- `POST /unsubscribe` `{ subscription }` : oublie cet appareil

Seules les adresses listées dans `ALLOWED_ORIGINS` (wrangler.toml) peuvent écrire.
