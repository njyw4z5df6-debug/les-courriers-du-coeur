# Les Courriers du Cœur

## Projet

- Plateforme francophone de témoignages sous pseudonyme, d’échanges modérés et d’articles publics. Préserver la confidentialité, la bienveillance, la simplicité et l’identité visuelle.
- React, Vite et TypeScript dans `src/`. Fonctions Vercel dans `api/`. SQL suivi dans `supabase/`. Vite génère le HTML public et le sitemap. Le domaine canonique est `https://www.lescourriersducoeur.fr`.
- La fondatrice valide les décisions sensibles. Codex prend en charge le développement et le SEO technique, en complément d’OpenSEO pour la stratégie et l’acquisition.

## Interventions

1. Vérifier l’état de `main` sur GitHub, l’historique récent et les demandes de fusion en cours. Créer une branche dédiée à partir de la révision vérifiée.
2. Examiner les parcours et dépendances concernés. Prioriser P0 (sécurité, confidentialité, disponibilité), P1 (parcours essentiels), P2 (SEO, conversion, performance), puis P3 (confort, esthétique).
3. Préserver les comportements existants et les contenus actuellement publics. Adapter la vérification aux parcours visiteur, membre et administration concernés, sur mobile et ordinateur selon le changement.
4. Installer avec `npm ci`, lancer `npm run build` et `npm run lint`. Si les fonctions Vercel sont concernées, lancer aussi `npx tsc -p api/tsconfig.json`. Indiquer les échecs préexistants et les scénarios réellement testés.
5. Préparer une demande de fusion documentée et vérifier son aperçu Vercel s’il est accessible. Comparer les changements SEO au HTML servi, au sitemap, aux canoniques, à robots.txt, aux données structurées et aux liens entre les 15 thèmes et leurs guides, selon le périmètre.

## Confidentialité et validations

- Demander une validation explicite avant toute fusion vers `main`, mise en production, suppression définitive, modification sensible de Supabase, modification des droits ou des règles de confidentialité, refonte majeure ou dépense.
- Ne jamais réintroduire un contenu retiré, supprimé ou privatisé, ni rendre public un témoignage privé. Vérifier les règles Supabase et les contrôles côté serveur selon le changement. Réserver les secrets au serveur et protéger les données personnelles dans le code, les journaux, les tests et les comptes rendus.
- Tester les écritures et droits avec des données fictives dans un environnement de test. Pour la génération des Éclairages, utiliser la liste des articles actuellement publics fournie par Supabase et vérifier le HTML, les liens et le sitemap. Les anciennes listes locales ne doivent jamais restaurer un article retiré.

## Suivi

- Lors d’une maintenance, relever l’état public, les erreurs, les performances, les parcours prioritaires, le SEO technique, la sécurité, les régressions et les tâches ouvertes. Transformer les constats prioritaires en corrections dans le périmètre autorisé.
- Rapporter en français les travaux effectués, les fichiers modifiés, les problèmes résolus, les tests et leurs résultats, la branche, la demande de fusion, l’aperçu, les blocages, les validations et les prochaines priorités. Indiquer précisément l’état du déploiement.
