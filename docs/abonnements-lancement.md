# Abonnements — lancement prévu le 16 décembre 2026 à 08 h (Paris)

## Offre et périmètre
- 7 jours d’essai ; ensuite 4,99 € par mois ou 50 € par an. Ne jamais déclencher de prélèvement sans choix explicite et information tarifaire préalable.
- Règle validée le 13 décembre : tous les comptes créés avant la bascule effective conservent à vie l’accès gratuit à l’existant, sans carte, sans essai à expiration, sans abonnement ni prélèvement. La date de bascule est la date réelle d’activation (horodatage serveur figé), pas une date prévisionnelle et pas la date de première connexion. Seuls les comptes créés à partir de cette bascule sont concernés par l’essai de sept jours.
- Conserver les extraits, Éclairages/guides publics, l’aide d’urgence et le référencement. Laisser les carnets et ventes unitaires en pause. Ne pas coupler la bascule aux décisions publicitaires.

## État de cette première préparation
- `membershipPolicy.ts` centralise la durée de l'essai, les montants et la date la plus tôt autorisée pour une ouverture du paiement.
- `api/create-checkout.ts` refuse une formule inconnue, une ouverture anticipée ou sans activation explicite serveur, et un tarif Stripe incorrect.
- La date de fin d'essai côté navigateur est informative ; **elle ne doit pas être utilisée comme contrôle d'accès**.
- Aucune permission de production n'a été modifiée et aucun abonnement n'a été créé. Le flag serveur `SUBSCRIPTIONS_ENABLED` doit rester désactivé tant que les étapes ci-dessous ne sont pas terminées.

## Conditions impératives de mise en production (non encore validées)
1. Vérifier compte Stripe, état de production, deux prix récurrents exacts et traitement fiscal permettant d'afficher des prix finaux de 4,99 € / 50 € ; vérifier les variables serveur Vercel sans exposer de secret. Effectuer les tests avec Stripe en mode test, sans débit réel.
2. Finaliser l'écran Compte : état d'essai, prix et périodicité, conditions, consentement à l'abonnement, accès au portail de résiliation ; retour de paiement et échec explicites. Ne pas facturer un essai en cours : définir et tester le comportement si un membre choisit une formule avant sa fin.
3. Finaliser les webhooks signés et la récupération du statut Stripe actuel, association stricte utilisateur/abonnement/prix, idempotence, doublons, expiration, résiliation et échecs de paiement. Ne jamais considérer le retour de Checkout comme une preuve de paiement.
4. Appliquer les droits **côté serveur et base**, pas uniquement dans React : lecture intégrale des courriers/réponses et actions membres dans courriers, Plumes et Café. Donner priorité au droit permanent pour les comptes antérieurs ; ne pas proposer ni ouvrir Stripe Checkout pour eux dans ce parcours. L’appartenance au groupe doit être prouvée à partir des données serveur, jamais d’une valeur fournie par le navigateur. Vérifier toutes les API service-role, politiques RLS, fonctions RPC et droits d'administration séparément. Préserver les droits des visiteurs sur les pages publiques et les extraits ; ne pas exposer les écrits privés. Développer et tester sur des utilisateurs fictifs hors production.
5. Tester dans un environnement isolé un ancien compte avant/après la bascule (accès conservé, aucun appel Stripe), un compte créé à la limite du seuil, puis les deux offres nouvelles (0 € dus à l’entrée, premier débit annoncé, annulation pendant les sept jours sans débit). Vérifier les parcours iPhone et ordinateur : non connecté, essai, expiré, abonnement valide, résilié, paiement échoué, accès direct API, renouvellement, tentative de contournement, retour au courrier après connexion, maintien des écrits personnels et suppression/export selon les droits. Tester la résiliation en ligne et vérifier les informations légales avant ouverture.
6. Prévoir le retour arrière : possibilité de désactiver le paiement et les restrictions membres en cas de problème sans altérer les données ni les droits acquis. Déployer et activer seulement après tests de bout en bout et contrôle en production.
7. Vérifier la page publique et les parcours après bascule. Ne publier les textes publicitaires actualisés qu'une fois l'offre véritablement disponible, sans augmenter le budget Google Ads ni contourner une décision de règlement.

**Décision actuelle :** préparation technique et tests locaux uniquement. Si Stripe, Vercel ou les tests d'accès restent bloquants, garder le site accessible et ne pas activer la facturation ni les restrictions d'accès.
