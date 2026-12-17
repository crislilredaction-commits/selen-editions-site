# Émargement en présentiel sur l’appareil du formateur

Dans la fiche « Mes sessions », rubrique « Signer ma présence / émargement »,
ouvrir la feuille partagée pour le créneau présentiel en cours.
Le formateur reste connecté et supervise l’appareil : il vérifie l’identité,
sélectionne l’apprenant confirmé et lui passe l’appareil pour qu’il trace sa
propre signature. La fenêtre ne présente que son nom et le créneau,
puis efface le tracé quand elle se ferme. Il ne faut pas laisser le compte du
formateur connecté sans surveillance.

L’espace personnel reste accessible. Les deux modes convergent vers
l’émargement de la même inscription et du même créneau : aucune preuve
existante ne peut être écrasée par une seconde signature de présence.
L’horodatage réel et le canal supervisé sont conservés dans le registre.
Pas d’e-mail, de code demandé ni de changement des règles de régularisation.
Le distanciel et les créneaux futurs, clos ou passés ne sont pas signables ici.

## Recette et activation

Le mode est fermé par défaut : `SELEN_DAILY_SHARED_ATTENDANCE_ENABLED`.
Sur une base isolée, installer la fonction SQL et activer le mode uniquement
pour la recette. Utiliser une session et des signatures fictives : vérifier
le parcours tactile, deux personnes successives, puis une signature
personnelle et une capture partagée concurrentes. Vérifier la feuille PDF,
la coupure à l’heure de Paris, le rejet hors affectation et l’absence de
preuve brute des autres participants sur l’écran prêté. En production,
ne pas utiliser de dossier client pour la recette ; conserver le mode
désactivé tant que ces vérifications ne sont pas terminées.
