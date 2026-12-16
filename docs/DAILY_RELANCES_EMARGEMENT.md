# Relances d’émargement : préparation, pas d’envoi

- Formateur : la relance pointe vers la rubrique d’émargement de la session affectée. Une personne non connectée est renvoyée vers la connexion avec retour à la même session ; une session inaccessible ne fait pas ouvrir une autre session à la place.
- Apprenant : la relance pointe vers « Présences & émargement » dans son espace existant. L’authentification et l’association au compte restent obligatoires. Pas de nouveau jeton d’émargement, d’activation ou de régularisation créé par ce lot.
- La simulation ignore les présences déjà signées, les absences qualifiées, les preuves en cours de validation, les profils non vérifiés, les accès hors périmètre et les organisations ayant suspendu les notifications. En cas de lecture incomplète, ne pas qualifier le rappel.

## Raccordement requis avant activation

1. Lire les affectations et signatures personnelles formateurs depuis les sources canoniques, et les inscriptions éligibles, preuves et accès personnels apprenants depuis les sources canoniques. Vérifier séparément l’affectation, le statut de la session, l’identité et le destinataire effectif ; ne pas créer un accès manquant comme effet de bord.
2. Appliquer la cadence approuvée et confirmer les règles de régularisation. Les J+3/J+6 de candidature ne sont pas une cadence d’émargement. Ne pas remplacer d’un coup les rappels historiques ni en émettre deux pour le même créneau.
3. Réserver atomiquement par organisme/session/créneau/rôle/personne (et phase si cadence à plusieurs étapes) ; relire immédiatement les états avant envoi. Contrôler les adresses partagées, gérer les états inconnus sans renvoyer en double et ne jamais journaliser les URL contenant un accès personnel.
4. Recetter les deux rôles en préproduction avec des comptes et des envois simulés, notamment la perte d’affectation et le retour après connexion. Ne passer en exécution réelle qu’après validation des messages, des destinataires et de l’activation ; expéditeur Selen exclusivement.

Aucune modification de la route d’automatisation existante, de la base ni du planificateur n’est incluse dans ce lot.

## Simulation sur lectures canoniques

`simulateDailyAttendanceFromSnapshot` utilise les formes des lignes de
`daily_sessions`, `daily_attendance_slots`, `daily_session_enrolments`,
`daily_attendance_records` et `daily_documents`. Le lot est testé avec des
instantanés fictifs uniquement : pas de requête à la base, ni de branchement
sur une route ou un planificateur. Le résultat est un booléen, jamais un lien
personnel. Le raccordement futur devra fournir les lectures complètes,
l'identité et l'accès vérifiés, la pause, la cadence et l'état de réservation.

La simulation exige une session prête et un créneau ouvert, une affectation formateur ou une
inscription confirmée et un accès apprenant correspondant à la même
personne. Une preuve existante ou ambiguë bloque la relance ; une lecture
indisponible ne doit jamais être convertie en liste vide.

## Barrière avant activation

Le marqueur SQL reste vide au déploiement. L’activation privilégiée devra
enregistrer une seule fois son heure effective, en conservant le marqueur
même en cas de pause. Seules les sessions commençant après le jour civil
de cette activation à Paris sont éligibles ; on ne déduit pas le début de
la session de l’heure de démarrage d’un créneau. Aucun rattrapage des
sessions antérieures ou déjà en cours.

Le lecteur vérifie les formes canoniques sur un périmètre explicite et ne
sélectionne pas de jeton personnel. Il ne planifie rien et n’envoie rien.
Une absence de trace historique ne constitue pas un verrou : raccorder
la même réservation atomique à l’ancien et au nouveau parcours avant
toute mise en service. Ne pas convertir la préférence de notification
inconnue en autorisation. Tester le fournisseur et les messages depuis
l’adresse Selen après validation, sans utiliser Gmail.
