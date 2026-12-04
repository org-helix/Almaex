# almaex : un seul serveur gratuit pour des étudiants ?

3 décembre 2026. Analyse du code local (modifications non commitées comprises). Aucun test de charge : les chiffres de consommation sont des estimations.

## Verdict

| Question | Réponse |
|---|---|
| Aujourd'hui, tel quel | **1 seul compte.** `/api/setup` ne marche qu'une fois et il n'y a aucune route d'inscription. |
| Après ajout de l'inscription, rien d'autre | **Environ 50 étudiants** (usage moyen), de 10 (intensif) à 100 (léger). |
| Après ajout de l'inscription et d'une vérification des notes moins fréquente | **Environ 250 étudiants** en texte seul, **100 à 150** avec des images. |
| À 0 € | Faisable pour une classe ou une promo pilote, pas pour une école entière. |

## Quotas gratuits

| Ressource | Quota par mois |
|---|---|
| Vercel : invocations de fonctions | 1 000 000 |
| Vercel : requêtes CDN | 1 000 000 |
| Vercel : CPU actif | 4 h |
| Vercel : mémoire provisionnée | 360 Go-h (180 h d'une instance de 2 Go) |
| Vercel : transfert d'origine / transfert rapide | 10 Go / 100 Go |
| Neon : stockage | 1 Go par projet |
| Neon : calcul | 100 CU-h (400 h à 0,25 CU), mise en veille après 5 min |
| Neon : transfert sortant | 5 Go |

Dépassement : Vercel bloque la fonction concernée (en général jusqu'à 30 jours), Neon suspend la base ou refuse les écritures. Rien n'est facturé.

## Le point qui limite tout

Une note ouverte est **retéléchargée en entier toutes les 2 secondes** (`apps/mobile/src/app/note/[id].tsx`, `CHECK_MS` ; même rythme dans `apps/desktop/src/notes.rs`).

Soit 30 requêtes par minute et **1 800 par heure et par étudiant**, même sans rien taper.

## Requêtes disponibles (1 000 000 par mois)

| Répartition | par jour | par heure | par minute | par seconde |
|---|---|---|---|---|
| 24 h/24, 30 jours | 33 300 | 1 390 | 23 | 0,39 |
| 8 h/jour, 30 jours | 33 300 | 4 170 | 69 | 1,16 |
| 8 h/jour, 20 jours | 50 000 | 6 250 | 104 | 1,74 |

Sur la dernière ligne, cela représente en moyenne **3 à 4 notes ouvertes en même temps**.

Ce sont des moyennes à ne pas dépasser sur le mois, pas un débit maximal. Les pics sont permis. Débit instantané supposé : de l'ordre de 100 requêtes/s par instance (non mesuré ; le code ouvre une seule connexion à la base par instance, Vercel ajoute des instances si besoin).

## Nombre d'étudiants

Hypothèses : 20 jours actifs par mois, 100 autres requêtes par heure d'utilisation environ.

| Profil | Note ouverte par jour | Requêtes/mois (actuel) | Étudiants (actuel) | Étudiants (vérification toutes les 30 s) |
|---|---|---|---|---|
| Léger | 15 min | ~10 000 | ~100 | ~500 |
| Moyen | 30 min | ~20 000 | ~50 | ~300 |
| Intensif | 3 h | ~112 000 | ~9 | ~60 |

La dernière colonne ne compte que le quota de requêtes ; les autres quotas ci-dessous peuvent la plafonner.

## Les autres plafonds

- **Transfert Neon (5 Go)** : à environ 5 Ko par vérification, 1 million de vérifications. Avec de gros dessins (50 Ko par note), 10 fois moins : c'est alors la première limite atteinte.
- **Calcul Neon (400 h)** : tient si l'usage se concentre sur 8 à 12 h par jour. Si la base reste éveillée plus de 13 h par jour en moyenne, elle est suspendue avant la fin du mois. Vérifier que la taille est bien fixée à 0,25 CU.
- **Mémoire Vercel (180 h d'instance)** : risque réel avec un trafic continu toute la journée. À surveiller.
- **CPU Vercel (4 h)** : à environ 5 ms par requête, 2,9 millions de requêtes. Pas limitant, sauf avec beaucoup de calendriers iCal lourds.
- **Stockage (1 Go)** :

| Contenu par étudiant | Taille estimée | Étudiants |
|---|---|---|
| Texte seul | ~1 Mo | ~800 |
| Texte et 20 images de 300 Ko | ~7 Mo | ~140 |
| Texte et 10 images de 4 Mo (maximum autorisé) | ~40 Mo | ~25 |

## À faire avant d'ouvrir aux étudiants

1. **Inscription** (indispensable), avec code d'invitation pour que n'importe qui ne puisse pas remplir la base. Les données sont déjà séparées par utilisateur (`userId`).
2. **Ralentir la vérification** : 30 s au lieu de 2 s, sur mobile et desktop. Mieux : ne renvoyer que la date de modification.
3. **Quota d'images par étudiant**. Il n'y en a aucun aujourd'hui : un seul compte peut remplir le Go.
4. **Même région en Europe** pour Vercel et Neon (les fonctions Vercel sont aux États-Unis par défaut).
5. **Sauvegardes** : l'offre gratuite ne permet de revenir que 6 h en arrière.
6. **Mot de passe oublié** : à prévoir.

## Risques non techniques

- Le plan Hobby de Vercel est réservé à un usage personnel et non commercial. Héberger gratuitement des camarades n'est pas explicitement traité par les pages lues : vérifier les conditions d'utilisation. Toute facturation, même symbolique, sort du plan.
- Vous deviendrez responsable des données d'autres personnes (RGPD) : information, suppression de compte, sécurité.
- L'application est conçue pour « un serveur par personne ». Faire déployer son propre serveur gratuit à chaque étudiant (déjà possible) évite tous les plafonds partagés, au prix d'une installation pour chacun.

## Sources

- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/functions/limitations
- https://vercel.com/docs/limits/fair-use-guidelines
- https://neon.com/docs/introduction/plans
- https://neon.com/docs/connect/connection-pooling
