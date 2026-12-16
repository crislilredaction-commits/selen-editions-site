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
