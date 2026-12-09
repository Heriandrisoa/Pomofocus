# Pomofocus (clone personnel)

Clone de [pomofocus.io](https://pomofocus.io) pour usage personnel, fonctions premium comprises
(projets, rapport annuel, export CSV, modèles illimités, masquage de tâches, webhook, import Todoist).
Un seul utilisateur, sans comptes : toutes les données vivent dans `data/pomofocus.db` (SQLite).

| Dossier    | Contenu                                                                    |
|------------|----------------------------------------------------------------------------|
| `server/`  | API Node 24 (TypeScript natif) + Fastify + `node:sqlite`, sert aussi le web |
| `web/`     | Client React 19 + Vite                                                      |
| `desktop/` | Application Windows WPF (.NET 10) avec widgets flottants                    |
| `android/` | Application Kotlin + Compose (en pause, jamais compilée)                    |
| `scripts/` | Démarrage automatique du serveur, installation de l'app de bureau           |

Le minuteur est tenu par le serveur : tous les clients (navigateur, bureau, mobile) affichent le
même état, synchronisé en temps réel par SSE (`/api/events`).

## Serveur et client web

```powershell
cd web;    npm install; npm run build   # produit web/dist, servi par le serveur
cd server; npm install; npm start       # http://localhost:47615
```

- Port : `47615` par défaut (`PORT` pour le changer). Écoute sur `0.0.0.0`, donc joignable sur le réseau local.
- `LOG_FILE=chemin` écrit le journal dans un fichier.
- Développement : `npm run dev` dans `server/` et dans `web/` (Vite redirige `/api` vers le port 47615).
- Tests : `npm test` dans `server/`.

### Démarrage automatique (Windows)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1    # installe et démarre
powershell -ExecutionPolicy Bypass -File scripts\uninstall-autostart.ps1  # retire
```

Une tâche planifiée « Pomofocus Server » lance le serveur à l'ouverture de session, sans fenêtre,
et le relance s'il s'arrête. Journal : `data/server.log`.

## Application de bureau (Windows)

Prérequis : runtime .NET 10 Desktop (ou le SDK pour compiler).

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-desktop.ps1
```

Le script publie l'app dans `%LOCALAPPDATA%\Programs\Pomofocus` et ajoute un raccourci au menu Démarrer.
Pour développer : `dotnet run --project desktop\Pomofocus.Desktop`.

Mêmes fonctions que le web : minuteur, tâches, modèles, projets, réglages, rapport, raccourcis clavier.
L'app ajoute :

- **Zone de notification** : la fermeture réduit dans la zone de notification (réglable). Le menu donne
  démarrer/pause, les widgets et quitter. Une seule instance tourne à la fois.
- **Raccourcis globaux** (actifs même quand l'app n'a pas le focus) :
  - `Ctrl+Alt+Espace` : démarrer / pause
  - `Ctrl+Alt+W` : afficher / masquer les widgets
  - `Ctrl+Alt+P` : ouvrir la fenêtre principale
- **Widgets de bureau** : posés sur le bureau, sous les fenêtres (visibles bureau dégagé ou après `Win+D`),
  déplaçables, aimantés aux bords de l'écran, position mémorisée :
  - *Mini timer* : étape, temps restant, boutons au survol
  - *Progress ring* : anneau de progression ; un clic démarre ou met en pause
  - *Tasks* : tâches à cocher, tâche active
  - *Today's stats* : temps et pomodoros du jour, série de jours, 7 derniers jours
  - *Focus bar* : fine barre de progression en haut de l'écran, que les clics traversent

  Un clic droit sur un widget ouvre son menu : opacité, verrouiller la position, « Keep above windows »
  (pour le garder au-dessus des fenêtres), fermer.
- **Mini tomato** : petite tomate avec le temps restant, rouge pendant le focus, verte pendant les pauses,
  qui « mûrit » à mesure que le round avance. Toujours visible au-dessus des fenêtres,
  masquée quand une app est en plein écran. Clic : démarrer / pause ; double-clic : ouvrir Pomofocus.
- **Rétablir un widget fermé** : clic droit sur l'icône de la zone de notification > Widgets, bouton
  « Widgets » de la fenêtre principale, ou Réglages > Bureau > Widgets. `Show all` les rouvre tous,
  `Reset positions` les replace.
- **Lancement avec Windows** et **adresse du serveur** : Réglages > section Bureau.

Fichiers locaux : préférences dans `%APPDATA%\Pomofocus\desktop.json`, sons et journal dans `%LOCALAPPDATA%\Pomofocus\`.

## MCP (assistants IA locaux)

Le serveur expose un serveur MCP sur `http://localhost:47615/mcp`, réservé à cet ordinateur :
ajouter, lister, modifier et cocher des tâches, poser des rappels, piloter le minuteur.
Pour les clients qui lancent une commande : `node server/src/mcp-stdio.ts`.
Guide destiné aux agents : [docs/MCP.md](docs/MCP.md), aussi servi par `GET http://localhost:47615/mcp/guide`.

## Android

Projet dans `android/` (AGP 9, Compose, compileSdk 37.2). Il n'est pas encore compilé : Gradle a manqué
de mémoire sur cette machine. L'adresse du serveur se règle dans l'app (par défaut `http://192.168.1.10:47615`).

```powershell
cd android; .\gradlew assembleDebug
```
