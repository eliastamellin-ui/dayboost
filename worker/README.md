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

- `POST /google/code` `{ code, key? }` : échange le code de la fenêtre Google, garde l'accès permanent, renvoie un jeton et une clé
- `POST /google/token` `{ key }` : nouveau jeton Google sans fenêtre
- `POST /google/forget` `{ key, revoke? }` : oublie cet accès, et le révoque chez Google sauf si `revoke` vaut `false`

## Reconnexion Google sans fenêtre (facultatif)

Sans serveur, Google ne donne qu'un accès d'une heure : l'app rouvre brièvement sa fenêtre pour le renouveler.
Avec le secret du client OAuth, ce serveur garde un accès permanent et l'app se reconnecte sans rien afficher.

1. Google Cloud Console > **API et services > Identifiants**, ouvre le client OAuth de DayBoost et copie son
   **Code secret du client** (ou crée-en un avec **Ajouter un code secret**).
2. Dans GitHub : nouveau secret de dépôt `GOOGLE_CLIENT_SECRET` avec cette valeur.
3. Relance l'action **Mettre en ligne le serveur de notifications**.
4. Rien à faire dans DayBoost : la prochaine fois que la fenêtre Google s'ouvre (au plus une heure après), elle donne
   l'accès permanent, et ce sera la dernière.

Tant que l'app Google est en mode « Test » dans l'écran de consentement, Google limite cet accès à 7 jours :
la fenêtre réapparaît alors une fois par semaine.

Seules les adresses listées dans `ALLOWED_ORIGINS` (wrangler.toml) peuvent écrire.
