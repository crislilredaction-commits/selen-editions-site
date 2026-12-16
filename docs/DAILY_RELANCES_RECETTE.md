# Recette et mise en service des relances d’émargement

Le trajet a deux passes indépendantes : la préparation des aperçus et la remise
des seuls messages approuvés. Aucune planification ni valeur de production
n’est installée par ce lot.

- **Préparation** : configuration serveur explicite (`SELEN_ATTENDANCE_PREVIEW_WORKER_ENABLED`,
  secret dédié d’au moins 32 caractères, `RESEND_FROM_EMAIL` Selen). Le POST
  interne prépare les aperçus privés et purge par lots ceux qui ont expiré.
  Les doublons d’aperçu sont refusés en base.
- **Validation** : ouvrir la fiche de la session dans Studio. Le propriétaire
  relit l’expéditeur, le destinataire, l’objet et le corps au lien masqué,
  puis approuve cet aperçu précis. Studio n’envoie rien. Les droits et
  conditions de production restent désactivés tant que la recette ne passe pas.
- **Remise** : le POST de remise dispose d’un autre secret et d’un autre flag,
  fermés par défaut. Il reconstruit le message et revalide l’identité, la pause
  des notifications, les preuves, le créneau du jour et le périmètre de
  l’activation. Il ne soumet à Resend qu’après approbation exacte et
  réservation atomique. Un résultat incertain reste réservé et n’est pas
  retenté. Un identifiant Resend signifie prise en charge, pas réception.
- **Avant la production** : appliquer les migrations aux deux surfaces sur un
  projet de recette isolé, faire la suite inter-dépôts et un test avec une
  adresse de recette autorisée, confirmer la provenance Selen, vérifier les
  affectations et désactiver tout chevauchement avec un ancien automate de
  fin de créneau. Vérifier la concurrence sur plusieurs connexions. Les routes
  manuelles et les corrections d’émargement restent distinctes.
- **Activation** : date absolue d’activation unique. Seules les sessions qui
  commencent un jour civil Paris ultérieur sont éligibles, sans rattrapage.
  Ne créer aucun marqueur ou déclencheur avec ces migrations ; activer
  séparément seulement après recette et accord. Dès que le marqueur est posé,
  la base bloque l’ancien automate de fin de créneau qui n’exigeait pas d’accord ;
  les demandes de début, relances manuelles et corrections restent inchangées.
  Ne jamais utiliser Gmail
  comme expéditeur de secours.
