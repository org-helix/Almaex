# almaex : un seul serveur gratuit pour des étudiants ?

4 décembre 2026. Analyse du code local (modifications non commitées comprises). Aucun test de charge : les chiffres de consommation sont des estimations.

## Verdict

| Question | Réponse |
|---|---|
| Comptes | `/api/setup` crée l’administrateur. Les autres comptes s’inscrivent avec un code d’invitation via `/api/auth/register`. `MAX_USERS` vaut 100 par défaut. |
| Capacité estimée | **Environ 300 étudiants** en usage moyen pour le seul quota de requêtes. Le plafond de comptes, le stockage des images et les autres quotas peuvent réduire ce nombre. |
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

## Synchronisation des notes

Une note ouverte est **retéléchargée en entier toutes les 30 secondes** quand l’application est au premier plan et qu’aucune modification locale n’attend d’être enregistrée. Le retour au premier plan déclenche aussi une vérification sur mobile et desktop.

Cela représente deux requêtes par minute, soit **120 par heure et par note ouverte**, hors retours au premier plan.

## Requêtes disponibles (1 000 000 par mois)

| Répartition | par jour | par heure | par minute | par seconde |
|---|---|---|---|---|
| 24 h/24, 30 jours | 33 300 | 1 390 | 23 | 0,39 |
| 8 h/jour, 30 jours | 33 300 | 4 170 | 69 | 1,16 |
| 8 h/jour, 20 jours | 50 000 | 6 250 | 104 | 1,74 |

Sur la dernière ligne, cela représente en moyenne **52 notes ouvertes en même temps** pour les seules vérifications périodiques.

Ce sont des moyennes à ne pas dépasser sur le mois, pas un débit maximal. Les pics sont permis. Débit instantané supposé : de l'ordre de 100 requêtes/s par instance (non mesuré ; le code ouvre une seule connexion à la base par instance, Vercel ajoute des instances si besoin).

## Nombre d'étudiants

Hypothèses : 20 jours actifs par mois, 100 autres requêtes par heure d'utilisation environ.

| Profil | Note ouverte par jour | Requêtes/mois par étudiant | Étudiants selon le quota de requêtes |
|---|---|---|---|
| Léger | 15 min | ~1 100 | ~900 |
| Moyen | 30 min | ~2 200 | ~450 |
| Intensif | 3 h | ~13 200 | ~75 |

Ces calculs appliquent les 100 autres requêtes par heure au même temps d’utilisation que celui du tableau. Avec 1 heure d’utilisation par jour, dont 30 minutes de note ouverte, on obtient environ 3 200 requêtes par mois et par étudiant, soit environ 300 étudiants.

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

1. **Alléger la vérification** en ne renvoyant que la date de modification, puis télécharger la note si nécessaire.
2. **Stockage des images**. `IMAGE_QUOTA_MB` vaut 8 par compte par défaut.
3. **Même région en Europe** pour Vercel et Neon (les fonctions Vercel sont aux États-Unis par défaut).
4. **Sauvegardes**. L’offre gratuite ne permet de revenir que 6 h en arrière.
5. **Mot de passe oublié** à prévoir.

## Risques non techniques

- Le plan Hobby de Vercel est réservé à un usage personnel et non commercial. Héberger gratuitement des camarades n'est pas explicitement traité par les pages lues : vérifier les conditions d'utilisation. Toute facturation, même symbolique, sort du plan.
- Vous deviendrez responsable des données d'autres personnes (RGPD) : information, suppression de compte, sécurité.
- Chaque étudiant peut aussi héberger son propre serveur pour disposer de quotas indépendants, au prix d’une installation individuelle.

## Sources

- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/functions/limitations
- https://vercel.com/docs/limits/fair-use-guidelines
- https://neon.com/docs/introduction/plans
- https://neon.com/docs/connect/connection-pooling
