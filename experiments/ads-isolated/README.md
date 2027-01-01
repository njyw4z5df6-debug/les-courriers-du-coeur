# Expérience de conversion isolée — ne pas déployer

Le module filtre un signal de confirmation avant émission. Il est désactivé par défaut, ne charge aucune balise, et n'est pas importé par l'application membre. Les tests emploient uniquement des valeurs fictives et un transport simulé.

`node --test experiments/ads-isolated/*.test.mjs`

## Reste à implémenter et vérifier avant toute activation

- Vérifier auprès de Google la compatibilité de la mesure standard de l'inscription à une communauté de soutien, et vérifier les obligations de consentement. Pas de conversions améliorées ni de remarketing.
- Choisir une origine dédiée, sans cookie ni session membre, distincte du domaine principal, avec contrôle du référent et CSP restrictive. Ce choix n'est pas encore fait.
- Préserver l'attribution du clic uniquement après consentement publicitaire spécifique sur cette origine. En cas de refus, poursuivre le parcours normal sans suivi.
- Côté serveur, produire un reçu opaque à courte durée de vie exclusivement après validation d'une nouvelle inscription confirmée. L'adaptateur claimReceipt devra vérifier la signature et consommer le reçu atomiquement entre navigateurs, sans renvoyer d'identifiant membre. Le prototype receipt-service.mjs signe et valide ce reçu ; les adaptateurs de vérification authentifiée et de stockage durable atomique ne sont pas encore raccordés. Les tests simulent ces adaptateurs, notamment le refus, la révocation et les doublons.
- Sur la page neutre seulement, configurer la balise standard approuvée avec consentement, sans collecte automatique ni personnalisation. Ne transmettre ni contenu, ni pseudonyme, ni courriel, ni catégorie de témoignage. Vérifier tout le trafic réseau, y compris les valeurs automatiques.
- Tester l'intégralité sur environnement isolé, sans envoyer de fausse conversion au compte réel, puis demander validation explicite avant mise en production. La réception réelle d'une conversion attribuable doit être observée après mise en service.
- Aucun changement des campagnes ou du budget dans ce prototype. En cas d'incompatibilité, conserver la mesure interne de la PR #65.

Le succès du dispatcher indique uniquement que le transport injecté a accepté l'appel ; ce n'est pas un accusé de réception de Google Ads. Les échecs après consommation ne sont pas automatiquement rejoués, afin d'éviter les doublons ; une stratégie de reprise côté serveur devra être étudiée.

## Adaptateur de balise standard
`google-tag.mjs` ajoute le transport à la balise standard, exclusivement sur une
origine distincte, sans autre balise, avec consentement publicitaire explicite,
URL neutre, paramètre de clic autorisé et événement minimal. Il est désactivé
par défaut. Ses tests simulent la file d'attente Google et sa réponse, sans
requête vers Google. Le code de destination sera injecté par configuration
hors dépôt. Le callback de la balise ne prouve ni réception ni attribution.

Il reste à relier le stockage durable, la preuve de consentement et de clic,
le parcours de confirmation, et le déploiement isolé ; aucune balise réelle
n'est encore installée. Les valeurs automatiques émises par le script tiers
doivent être vérifiées sur l'origine de test avant activation. Ne jamais
déployer la balise dans la page compte ou dans les espaces membres.
