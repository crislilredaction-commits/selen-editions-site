# Deux tâches séparées pour les relances d’émargement

- Préparation privée à :11 et :41 ; remise des seuls messages approuvés à
  :21 et :51. Les passages GitHub Actions sont approximatifs et le code ne
  rattrape pas les créneaux des jours précédents (heure de Paris).
- Les deux tâches sont indépendantes. La remise est fermée par défaut ;
  elle exige le flag serveur `SELEN_ATTENDANCE_DELIVERY_WORKER_ENABLED`,
  une clé dédiée identique sur le serveur et GitHub sous
  `SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET`, ainsi que la variable GitHub
  `SELEN_ATTENDANCE_DELIVERY_SCHEDULE_ENABLED=true`. Générer cette clé
  séparément de celle de préparation. Aucun secret Resend ne va dans CI.
- La remise ne valide aucun message et ne crée aucun brouillon. Studio reste
  le seul point de validation propriétaire. Le serveur compare le message
  à l’accord exact et prend une réservation unique avant le fournisseur.
- Le planning ne couvre que les sessions éligibles à partir du marqueur
  de mise en service. Ce marqueur coupe aussi une partie du flux historique :
  ne jamais le poser si le nouveau parcours n’est pas opérationnel.
- En recette isolée, tester aperçu, accord et même créneau après accord,
  puis vérifier refus sans accord, pause, ancien créneau et rejeu. Ne pas
  lancer de traitement POST en production pour vérifier l’installation.
- Une fois autorisé à mettre en service : confirmer les migrations déjà
  installées sans les rejouer, configurer les secrets, vérifier les deux
  déploiements et le parcours de validation Studio, puis préparer la bascule
  et son arrêt. Garder la remise désactivée tant que ces points ne sont pas
  vérifiés. Ne pas confondre prise en charge Resend et réception.
- Pour mettre en pause la remise, désactiver son planning et son flag
  serveur. Ne pas déplacer ni retirer le marqueur sans analyser l’effet sur
  l’ancien flux. En cas d’incertitude ou d’erreur d’écriture du résultat,
  vérifier le registre et ne pas rejouer le message.
