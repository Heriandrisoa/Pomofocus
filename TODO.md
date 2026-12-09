# TODO — clone Pomofocus (usage personnel)

Stack : `server/` Node 24 (TypeScript natif) + Fastify + `node:sqlite` · `web/` Vite + React + TypeScript · `android/` Kotlin + Jetpack Compose.
Pas de comptes : un seul utilisateur, toutes les données dans `data/pomofocus.db`.

## Socle
- [x] Dépôt git, README, .gitignore, scripts racine
- [x] Serveur : schéma SQLite + migrations
- [x] Serveur : API réglages, projets, tâches, modèles
- [x] Serveur : état du minuteur partagé (start / pause / finish / changement d'étape) + enregistrement des sessions
- [x] Serveur : rapports (résumé, heures par jour/semaine/mois/année, détail éditable, CSV)
- [x] Serveur : événements temps réel (SSE) pour synchroniser les clients
- [x] Serveur : export / import JSON

## Web (fonctions gratuites)
- [x] Minuteur : 3 étapes, couleurs par étape, barre de progression, compteur #N, titre d'onglet, START/PAUSE, passer
- [x] Sons : alarme (5 sons, volume, répétitions), son de fond (tic-tac, bruits), clic
- [x] Tâches : ajout, estimation, note, réel/estimé, cocher, tâche active, glisser-déposer, menu (effacer terminées / compteurs / tout)
- [x] Pied de liste : Pomos x/y, Finish At, durée restante
- [x] Modèles (templates) : enregistrer, ajouter, éditer
- [x] Réglages : minuteur, tâches, sons, thème (couleurs, 12/24 h, mode sombre en marche, petite fenêtre), notifications (rappel)
- [x] Raccourcis clavier (Space, 1/2/3, T, R, S, Ctrl+…)
- [x] Rapport : résumé, graphique, détail

## Web (fonctions premium)
- [x] Projets (couleur, temps par projet)
- [x] Rapport annuel + par projet
- [x] Export CSV
- [x] Modèles illimités
- [x] Masquer des tâches
- [x] Webhook (start / pause / finish)
- [x] Import Todoist (token personnel) + clôture dans Todoist
- [x] Pas de pub

## Démarrage automatique
- [x] Tâche planifiée à l'ouverture de session, port 47615, journal dans data/server.log

## Bureau Windows (.NET)
- [x] Projet WPF .NET 10, client API + SSE, sons synthétisés
- [x] Fenêtre principale, tâches, réglages, rapport, dialogues
- [x] Widgets flottants (mini minuteur, anneau, tâches, stats, barre de focus)
- [x] Zone de notification, raccourcis globaux, instance unique, lancement avec Windows
- [x] Script d'installation (scripts/install-desktop.ps1)

## Android (en pause — code écrit, jamais compilé ni testé)
- [x] Projet Gradle Kotlin + Compose
- [x] Client API + adresse du serveur configurable
- [x] Écran minuteur synchronisé + notification / alarme
- [x] Liste des tâches
- [x] Réglages / rapport simple
- [ ] Compilation de l'APK (bloquée : mémoire insuffisante pour Gradle)

## Fin
- [x] Documentation (README) et vérification de bout en bout
