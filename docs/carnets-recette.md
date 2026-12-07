# Carnets privés — recette intermédiaire du 8 décembre 2026

Branche `carnets-prives`, PR 36 en brouillon. Aucun feu vert de production.

## Résultats vérifiés
- L'installation npm ci, TypeScript application et API, Vite et les étapes de préparation du build ont fonctionné. Le build local ne dispose pas des variables publiques Supabase : le sitemap de secours est généré, aucune comparaison du contenu éditorial en production n'est revendiquée.
- Les sept tests Node passent : programme de 21 jours, cryptographie authentifiée et isolation de contexte, prix Stripe fictif et compte, non-régression des deux abonnements, reprise de l'ancien format, concurrence locale par verrou simulé et invalidation de session, complétude des 21 journées du PDF.
- Une page HTML dédiée est produite, sans métadonnée publicitaire et sans composant de mesure. CSP spécifique préparée dans Vercel. Vérifier les en-têtes HTTP effectivement servis en preview.
- Le projet Supabase de test existant (Café du Cœur - Tests) a reçu uniquement trois nouvelles tables et le catalogue non publié. Aucun changement dans la base de production. La recette SQL `supabase/tests/journal_rls_candidate.sql` a réussi en une transaction annulée : lecture propre, refus lecture/écriture d'autrui, refus création de droits par un client, refus visiteur anonyme, refus modification de version incohérente. Ce n'est pas un test HTTP ni une preuve globale de sécurité.
- Les advisors sécurité du projet de test ne signalent aucun problème sur les trois nouvelles tables. Ils signalent notamment une ancienne politique de cafe_revision fondée sur user_metadata, hors périmètre carnets ; à examiner séparément. [Documentation](https://supabase.com/docs/guides/database/database-linter?lint=0015_rls_references_user_metadata).
- ESLint global signale déjà des erreurs dans d'autres rubriques. Ne pas les corriger dans cette PR sans raison liée au carnet.

## Fonctionnalités locales développées (tests navigateur à compléter)
Bibliothèque depuis le compte, couverture personnalisée, progression explicite chiffrée, champs distincts par journée, auto-enregistrement temporisé, sauvegarde manuelle, verrouillage manuel/inactivité/arrière-plan après sauvegarde, confirmation de phrase, export texte et chiffré, import chiffré lié au compte et à la phrase, effacement d'une journée et recommencement. Les conflits entre onglets ne sont pas écrasés : le brouillon concurrent reste dans l'éditeur et peut être exporté. Ne jamais prétendre que ces tests unitaires valident Safari iPhone, Android ou une fermeture forcée. Une fermeture avant la fin du chiffrement ou une perte du contexte peut perdre les modifications les plus récentes. Une erreur de sauvegarde diffère le verrouillage pour éviter d'abandonner le brouillon ; il faut traiter cette tension avant commercialisation.

## Blocages avant mise en vente
- La migration est candidate, appliquée en test uniquement. Aucun client de synchronisation serveur actuellement raccordé. Restent clés de récupération, format compact, séparation par réponse, versions et tombstones, gestion durable des conflits et des déconnexions, purge, tests HTTP A/B avec véritables sessions de test et deux navigateurs.
- Les 21 questions restent l'adaptation courte ; reproduire les contenus éditoriaux du PDF original une fois le document retrouvé.
- Stripe test toujours désactivé en production ; droit persistant, webhook et remboursements à faire. Le catalogue est non publié, le prix de lancement est 489 centimes, aucune date n'est fixée, aucun compte à rebours démarré.
- Aucun test physique iPhone, aucun PDF export ni clé de récupération, aucune validation juridique, aucun lancement Instagram. Ne pas ouvrir les ventes.
- En production, ne jamais faire confiance à la seule interface ou au pseudonyme. Aucun accès administrateur aux clés ou aux écrits. Le code distribué, les extensions et appareils compromis restent dans le modèle de menace.

## Fondations de synchronisation (non raccordées)
`journalKeys.ts` crée une clé de données aléatoire, une enveloppe chiffrée protégée par la phrase et une seconde enveloppe récupérable avec un code aléatoire de 256 bits. Les enregistrements AES-GCM sont liés au compte/carnet, à l'identifiant et à la version. Tests de récupération et de rejet d'un contexte différent. `journalRemote.ts` transporte exclusivement les enveloppes via une API REST, avec comparaison de version ; les tests utilisent un transport simulé. Le stockage du coffre, la migration V1/V2, la gestion durable des brouillons, la synchronisation de l'éditeur et le parcours de récupération utilisateur restent à connecter et à tester indépendamment. Ne pas activer en production ces modules expérimentaux.
