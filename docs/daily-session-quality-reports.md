# Signalements de session Daily

L’OF ouvre le parcours depuis le tableau de bord. La fiche de suivi demande de choisir la session si plusieurs sont disponibles ; elle affiche uniquement les signalements de la session et de l’OF vérifiés. Les portails apprenant, entreprise et formateur intègrent le même formulaire ; chacun peut signaler pour la session du lien, sans pouvoir lire le registre privé.

Le registre existant `daily_quality_actions` reçoit le signalement (`source_type = 'session_quality_report'`). Incident → incident, difficulté → difficulty, remarque → improvement. La fiche OF et le tableau qualité utilisent le même enregistrement. Aucun envoi. La migration restrictive garde les nouvelles lignes privées même si une politique historique permet de lire les autres entrées. Elle doit être appliquée en recette avant le déploiement de cette fonctionnalité. Ne pas recopier le texte dans `daily_session_followup_entries`, dont la lecture est accessible aux formateurs affectés.

Testé : Parcours API avec base fictive, isolation de la politique testée sur PostgreSQL local. À faire avant diffusion : recette navigateur de bout en bout avec comptes fictifs, notamment le rendu des remarques dans le tableau qualité. Ne pas rejouer automatiquement une soumission dont le résultat est inconnu : pas de déduplication persistante dans ce lot.

L’apprenant doit être connecté avec le compte correspondant à son portail. Le tableau de bord formateur utilise son affectation authentifiée ; les contenus ne sont pas repris dans son suivi en lecture.
