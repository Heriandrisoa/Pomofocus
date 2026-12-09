# TODO — clone Pomofocus (usage personnel)

Stack : `server/` Node 24 (TypeScript natif) + Fastify + `node:sqlite` · `web/` Vite + React + TypeScript · `android/` Kotlin + Jetpack Compose.
Pas de comptes : un seul utilisateur, toutes les données dans `data/pomofocus.db`.

## Socle
- [ ] Dépôt git, README, .gitignore, scripts racine
- [ ] Serveur : schéma SQLite + migrations
- [ ] Serveur : API réglages, projets, tâches, modèles
- [ ] Serveur : état du minuteur partagé (start / pause / finish / changement d'étape) + enregistrement des sessions
- [ ] Serveur : rapports (résumé, heures par jour/semaine/mois/année, détail éditable, CSV)
- [ ] Serveur : événements temps réel (SSE) pour synchroniser les clients
- [ ] Serveur : export / import JSON

## Web (fonctions gratuites)
- [ ] Minuteur : 3 étapes, couleurs par étape, barre de progression, compteur #N, titre d'onglet, START/PAUSE, passer
- [ ] Sons : alarme (5 sons, volume, répétitions), son de fond (tic-tac, bruits), clic
- [ ] Tâches : ajout, estimation, note, réel/estimé, cocher, tâche active, glisser-déposer, menu (effacer terminées / compteurs / tout)
- [ ] Pied de liste : Pomos x/y, Finish At, durée restante
- [ ] Modèles (templates) : enregistrer, ajouter, éditer
- [ ] Réglages : minuteur, tâches, sons, thème (couleurs, 12/24 h, mode sombre en marche, petite fenêtre), notifications (rappel)
- [ ] Raccourcis clavier (Space, 1/2/3, T, R, S, Ctrl+…)
- [ ] Rapport : résumé, graphique, détail

## Web (fonctions premium)
- [ ] Projets (couleur, temps par projet)
- [ ] Rapport annuel + par projet
- [ ] Export CSV
- [ ] Modèles illimités
- [ ] Masquer des tâches
- [ ] Webhook (start / pause / finish)
- [ ] Import Todoist (token personnel) + clôture dans Todoist
- [ ] Pas de pub

## Android
- [ ] Projet Gradle Kotlin + Compose
- [ ] Client API + adresse du serveur configurable
- [ ] Écran minuteur synchronisé + notification / alarme
- [ ] Liste des tâches
- [ ] Réglages / rapport simple
- [ ] Compilation de l'APK

## Fin
- [ ] Documentation (README) et vérification de bout en bout
