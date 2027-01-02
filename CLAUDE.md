# Whaazz, API (guide pour Claude)

Whaazz donne aux commerçants du Cameroun un agent IA qui répond à leurs clients sur WhatsApp, prend les commandes et les rendez-vous, et encaisse par Mobile Money.
Ce fichier est la référence du projet entier. Le site a son propre `CLAUDE.md`, plus court.

**Ce dépôt est public : n'y écris jamais de secret, d'adresse IP de serveur, d'identifiant d'infrastructure ni de donnée de commerçant ou de client.**

## Comment travailler
- Le propriétaire du projet parle français et n'est pas toujours technique : réponds en français, simplement, sans jargon.
- Tous les textes visibles sont en français, avec les accents, au vouvoiement, courts et sans promesse fausse.
- Fais le plus petit changement qui marche, teste-le, puis dis franchement ce qui n'a pas été testé.
- `main` est la production : un push déploie. Dans une session cloud, travaille sur une branche et ouvre une pull request, sauf si on te demande de pousser sur `main`.
- Ne touche pas aux autres projets hébergés sur les mêmes serveurs (Invity, Deygo).
- Demande avant toute action irréversible : suppression de données, vrai paiement, vrai retrait, message à un vrai client.

## Vue d'ensemble
| Partie | Où | Déploiement |
|---|---|---|
| Site et espace commerçant | dépôt `KOMI18/mywhaazz`, Next.js 16, https://whaazz.invity.site | Vercel, à chaque push sur `main` |
| API (ce dépôt) | `KOMI18/whaazz`, Express 5, Prisma 7, PostgreSQL, TypeScript ESM, https://back.invity.site | Dokploy, à chaque push sur `main` ; `prisma migrate deploy` au démarrage |
| Agent IA | n8n, workflow « WHAAZZ V1 », https://n8n.deygo.africa | à publier dans n8n |
| WhatsApp | Evolution API, https://evo.deygo.africa | géré à part |
| IA | Gemini `gemini-3.5-flash-lite` (n8n et aide à la rédaction) | |
| Paiements | Genuka Pay, https://pay.genuka.com/en/docs | |

Trajet d'un message : WhatsApp → Evolution → webhook n8n → `POST /api/webhook` (renvoie l'agent, ou `{}` s'il ne doit pas répondre) → tri → `Master` → `assistant_boutique` ou `assistant_reservation` → outils HTTP vers cette API → réponse par Evolution.

## Commandes
```bash
npm ci               # génère aussi le client Prisma
npm test             # tests unitaires (tests/*.test.ts)
npx tsc              # vérifie et compile dans dist/
npx prisma migrate deploy
npm run dev
```
Les imports locaux finissent par `.js` (ESM). Le client Prisma généré (`src/generated/prisma`) n'est pas dans git.
Pour tester sans risque : une base PostgreSQL jetable, un faux Evolution et un faux Genuka Pay (`GENUKA_PAY_BASE_URL`). Jamais la base ni les clés de production.

## Variables d'environnement (noms seulement, valeurs dans Dokploy)
`DATABASE_URL`, `JWT_SECRET`, `N8N_INTERNAL_KEY`, `PORT`, `ORIGIN`, `SITE_URL`, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE_TOKEN`, `WEBHOOK_URL`, `GEMINI_API_KEY`, `GENUKA_PAY_BASE_URL`, `GENUKA_PAY_PUBLIC_KEY`, `GENUKA_PAY_SECRET_KEY`, `GENUKA_PAY_WEBHOOK_SECRET`, `PAYOUT_HOLD_DAYS` (14 par défaut), `RESEND_API_KEY`, `EMAIL_FROM`, `R2_*` (photos).
Changer une variable dans Dokploy ne suffit pas : il faut redéployer.

## Règles métier
- **Accès** : cookie de session (utilisateur) ou en-tête `x-n8n-api-key` (n8n). Les routes publiques sont avant `router.use(authenticate)` dans `src/routes/index.ts`. Toute requête d'un utilisateur filtre sur son `userId`.
- **Offres** (`src/utils/plans.ts`) : nombre d'agents et de clients servis par mois. Prix, durées (1, 3, 6, 12 mois) et remises (0, 10, 15, 20 %) sont recopiés dans `lib/plans.ts` du site : garder les deux identiques. À la fin de la période, `currentPlan` ramène à Découverte, sans tâche planifiée.
- **À qui l'agent répond** (`src/utils/reply-rules.ts`) : `ALL`, `ONLY`, `EXCEPT`, `PAUSED`. Les groupes sont ignorés.
- **Commandes** : le stock baisse à la création et revient à l'annulation. États : PENDING, PAID, SHIPPED, CANCELLED.
- **Administration** (`/api/admin/*`, `src/services/admin.service.ts`) : statistiques, fiche et clients de chaque commerçant, suspension, offre, note, lien de mot de passe. Réservée aux comptes `is_admin`, vérifiés en base à chaque appel. Le droit se donne seulement dans le terminal du serveur : `node dist/src/scripts/set-admin.js <email> [oui|non]`, puis se reconnecter. Ne jamais le déduire de l'email : les adresses ne sont pas vérifiées à l'inscription. Toute action passe par `act`, qui la note dans `admin_actions`. Les noms et numéros des clients y sont visibles (décision du propriétaire, annoncée dans la page Confidentialité), pas les conversations.
- **Suspension** (`users.suspended_at`) : connexion et sessions refusées, agents muets (`POST /api/webhook` renvoie `{}`), liens de paiement bloqués. Données et solde gardés. Le motif n'est jamais montré au commerçant.
- **Visites** : `trackVisit` note la dernière visite et les jours de visite (`active_days`, heure de Douala).
- **Migrations** : écrire un nouveau dossier dans `prisma/migrations`, ne jamais modifier une migration déjà déployée.

## Argent : à lire avant de toucher aux paiements
Trois circuits, tous avec les clés Genuka Pay de Whaazz :
1. **Offre du commerçant** (`payment.service.ts`) : paiement direct ; prolonge l'offre de la durée payée. Passer à une offre plus grande convertit la valeur du temps restant en jours (`extendedUntil`). Maximum 500 000 FCFA par paiement : Business 12 mois se règle à part, puis se donne dans l'administration.
2. **Lien de paiement du client** (`order-payment.service.ts`) : `create_order_draft` renvoie `paymentLink` (`/payer/<code>` sur le site). Au clic, une page Genuka Pay est créée ou réutilisée. L'argent arrive chez Whaazz et le montant net s'ajoute au solde du commerçant (`orders.net_amount`).
3. **Retrait** (`wallet.service.ts`) : le commerçant retire son solde vers Orange Money ou MTN MoMo. Genuka Pay valide chaque retrait à la main.

Règles à garder :
- Seule la réponse de l'API Genuka Pay confirme un paiement. Ni l'adresse de retour, ni le contenu du webhook, ni l'agent.
- Solde = somme des `net_amount` payés en ligne − retraits non `FAILED`/`CANCELLED`. Il est calculé, jamais stocké.
- Réserver un retrait verrouille la ligne du commerçant (`FOR UPDATE`) : deux demandes simultanées ne passent pas.
- `external_id` = identifiant du retrait = clé d'idempotence. Réponse perdue : on renvoie la même demande, on ne rend pas la somme.
- Ne jamais relancer (« retry ») dans Genuka Pay un retrait `FAILED` : la somme est déjà revenue dans le solde, le commerçant serait payé deux fois. Il refait une demande.
- L'argent des commerçants et les revenus de Whaazz sont sur le même compte Genuka Pay : ne pas retirer plus que les revenus de Whaazz.
- Genuka Pay n'envoie pas de webhook pour les retraits : `src/index.ts` relit tout chaque minute.
- La signature porte sur `timestamp + méthode + chemin + ?paramètres + corps` : oublier les paramètres donne un 401.
- Délai avant retrait et plafond sur 7 jours, selon l'offre Genuka Pay : Free 14 jours et 200 000 FCFA, Pro 7 jours et 1 000 000, Enterprise 1 jour et 5 000 000. Le plafond est commun à tous les commerçants. Après un changement d'offre, ajuster `PAYOUT_HOLD_DAYS`.
- Plafonds d'encaissement selon la vérification du compte (KYC) : niveau 1, 100 000 par paiement et 300 000 par mois ; niveau 2, 500 000 et 1 500 000 ; niveau 3, 500 000 et 10 000 000.

## n8n, « WHAAZZ V1 »
- `Webhook1` reçoit Evolution ; `HTTP Request2` appelle l'API ; `Switch1` sépare texte, image et vocal ; les classificateurs écartent le hors-sujet ; `Master` parle au client.
- Seul `Master` a une mémoire (`Master agent Memory`, par instance et numéro). Les deux assistants ne voient pas la conversation : `Master` leur transmet tout, et eux ne saluent jamais. C'est ce qui évite un « Bonjour » à chaque message.
- Outils boutique : `get_inventory` (`*` = tout le catalogue), `create_order_draft`, `check_payment_status`. Outils réservation : `search_booking_catalog`, `check_availability`, `confirm_booking`.
- Les prix, stocks, dates et liens viennent toujours des outils.
- Pour tester : épingler une réponse sur `Envoyer la réponse WhatsApp` afin de ne rien envoyer, lancer en manuel avec un faux numéro, puis retirer l'épingle et publier.
- Offre gratuite de Gemini : 15 requêtes par minute, et un message en consomme plusieurs. Au-delà, le client ne reçoit pas de réponse.
- Ne pas activer « Retry on fail » sur `Master` : une commande pourrait être créée deux fois.

## Accès depuis une session cloud
Le code et les tests suffisent pour ce dépôt et pour le site. Pour agir sur n8n ou Dokploy, il faut que leurs connecteurs MCP soient ajoutés à la session ; sinon, prépare le changement et explique quoi faire. Ne demande jamais une clé dans la conversation.

## Déjà fait
- Production : API, base, n8n, site, sauvegardes, DNS.
- Refonte du site public, inscription, accueil guidé, espace commerçant, SEO, pages légales.
- Connexion WhatsApp par QR code ou par code, mot de passe oublié, filtres du catalogue.
- Offres avec limites, paiement des offres par Mobile Money.
- Choix des contacts auxquels l'agent répond ; aide IA à la rédaction, au texte ou à la voix (consignes de l'agent, description des produits).
- Passage d'OpenAI à Gemini ; l'agent consulte le catalogue avant de répondre et ne salue qu'une fois.
- Lien de paiement pour les clients, solde et retrait pour les commerçants.
- Administration : statistiques, fiche, clients et activité de chaque commerçant, suspension, offre, note interne.
- Offres payables pour 1, 3, 6 ou 12 mois avec remise.

## Reste à faire
1. Passer Gemini en offre payante avant d'avoir de vrais clients.
2. Faire un vrai paiement de bout en bout : une offre, une commande par lien, puis un retrait. Vérifier le webhook et le montant net.
3. Vérifier avec Genuka Pay que Whaazz peut encaisser pour d'autres commerçants, et choisir l'offre Genuka Pay et le niveau KYC adaptés. Alternative : « Pay Connect for platforms ».
4. Tester sur un vrai téléphone : photo, vocal, commande complète.
5. Compléter les mentions légales (adresse, numéro d'enregistrement).
6. Idées : lien de paiement pour les rendez-vous, alerte au commerçant à chaque commande payée, rappel au commerçant avant la fin de son offre, remboursement.
