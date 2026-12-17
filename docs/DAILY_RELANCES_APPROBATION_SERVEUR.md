# Approbation d'une relance d'émargement (lot hors production)

Le registre ne contient que le périmètre, l’empreinte du brouillon, l’identifiant
du compte propriétaire et les dates. Il ne contient ni adresse, ni texte,
ni URL, ni jeton d’accès. Sa migration ne l’active pas : elle ne crée aucune
approbation et ne programme aucun envoi.

Le contrôleur Studio devra suivre la route propriétaire du kit formateur
(`src/app/agent/daily/session-dossiers/[id]/kit-secours/accord/route.ts`) :
POST même origine, session authentifiée, contrôle `isOwnerLil` côté serveur.
Le navigateur ne fournit qu’une référence de révision opaque : l’acteur est
dérivé de la session, le périmètre et le brouillon de l’état serveur. Le serveur
doit refuser un brouillon modifié depuis l’aperçu, puis recalculer son empreinte
avec `dailyAttendanceReminderReviewDigest` avant d’enregistrer l’approbation.
Ne jamais accepter une empreinte, un acteur, du HTML ou un destinataire
transmis par le navigateur en lieu et place des valeurs reconstruites.

Le futur appelant serveur reconstruit le message. `has_daily_attendance_reminder_approval`
est indicatif ; `reserve_approved_daily_attendance_reminder` contrôle et verrouille
l’accord exact dans la même transaction que la réservation.
Un retrait ou un délai dépassé bloque. La fenêtre prudente proposée est de
24 h et expire sans relance : ce n’est pas une cadence d’émargement. Le
renouvellement d’une même empreinte expirée/révoquée n’est pas permis par ce
lot ; toute nouvelle approbation devra passer par une nouvelle révision
explicite, pas en réécrivant la trace d’origine.

Le rôle authentifié et l’anonyme ne peuvent ni lire la table ni appeler ses
fonctions ; seul le serveur privilégié peut enregistrer, vérifier ou retirer.
L'autorisation propriétaire Studio est un contrôle distinct, non installé par
ce lot. Pas de garantie si une clé de service est utilisée hors de ce périmètre.
La révocation avant la réservation bloque l’envoi ; après la réservation, elle
ne rappelle pas un message déjà pris en charge. La recette multi-connexions
et le raccord du contrôleur Studio restent à faire.
