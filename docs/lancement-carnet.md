# Apaiser mes ruminations — lancement progressif

## Offre proposée (non publiée)
Offre d’appel Black Friday nouvelle sortie : 4,89 € en achat unique pendant 48 heures à compter du lancement officiel. Tarif après promotion à déterminer. Les abonnements antérieurs, les exercices gratuits et les avantages historiques ne changent pas. Aucun engagement récurrent.

**Texte de présentation :**
Quand une pensée revient encore et encore, il est parfois difficile de retrouver du calme. Ce carnet vous propose 21 invitations à réfléchir, à votre rythme, pour mieux comprendre vos préoccupations et faire une place à ce qui vous fait du bien. Quelques minutes par jour, sans pression ni objectif de performance.

**Instagram (prompt à transmettre) :**
Prépare un post Instagram pour Les Courriers du Cœur annonçant le futur carnet Apaiser mes ruminations. Carrousel de 5 slides, ton adulte, chaleureux, simple, sobre et contemporain, couleurs crème, olive et terre cuite. Pas de promesse thérapeutique. Slide 1 : Quand le cerveau tourne en boucle. Slide 2 : 21 jours à votre rythme. Slide 3 : distinguer les faits et les pensées. Slide 4 : un espace personnel. Slide 5 : bientôt dans Les Ressources du Cœur. Annonce : offre de lancement Black Friday, 4,89 € pendant 48 heures. Ne pas annoncer une vente ouverte tant que les tests ne sont pas validés.

## Ce que fait l’aperçu
- Route /carnet, compte Supabase vérifié, stockage chiffré sur cet appareil seulement; aucun texte transmis.
- 21 exercices courts (adaptation du carnet PDF, pas une reproduction intégrale).
- Sauvegarde explicite, verrouillage, export chiffré et suppression locale.
- Le code de paiement REST Stripe rejette les clés live et le déploiement production. Création d'une session, contrôle serveur de la session payée, du compte, de la devise et du montant. Aucun droit commercial persistant ni livraison dans cet aperçu.
- Tests : node --test tests/journal.test.mjs (Node 24).

## Conditions bloquantes avant vente
- Fixer les horaires réels de début et de fin de l’offre et appliquer la limite de 48 heures côté serveur avant toute vente réelle.
- Configurer JOURNAL_STRIPE_TEST_KEY et JOURNAL_TEST_ORIGIN en aperçu uniquement, jamais dans VITE_*.
- Tester carte fictive, refus, annulation, retour, changement de compte, onglets, perte réseau et iPhone physique. Ne pas utiliser de données personnelles.
- Développer droits persistants et webhook signé idempotent, gestion remboursements, restauration des achats, synchronisation chiffrée avec RLS testée entre deux identités, récupération/import de l'export. Ne pas promettre une confidentialité absolue : navigateur compromis, scripts modifiés et phrase faible demeurent des risques.
- Vérifier prix/fiscalité, identité du vendeur, conditions de vente, rétractation et consentement au contenu numérique, politique de confidentialité, conservation et suppression des données, accessibilité. Faire valider les textes avant vente.
- Contrôler que tout fonctionne sans altérer le site actuel ni engager de frais. Puis autorisation explicite de production.
