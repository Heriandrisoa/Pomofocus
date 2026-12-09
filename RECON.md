# Pomofocus — reconnaissance (2026-12-09)

Source : https://pomofocus.io (HTML, bundle `main.834cd9182410ee898940.bundle.js` ~1,1 Mo + 28 chunks lazy).

## Stack observée
- SPA **React** + **styled-components** + **Redux** (slices `global`, modals via `visibleModal`), bundlée par **webpack** (chunks lazy par modale).
- **Chart.js** pour les rapports. Stockage local en **IndexedDB** (store `config`) quand on n'est pas connecté ; API REST `/api/*` quand on est connecté.
- Tiers : Google Sign-In, Stripe (abonnements), AdSense, GA, Todoist OAuth, Web Push.
- PWA : `manifest.json` (start_url `/app`, theme `#222`, background `#efefef`). Apps desktop (Electron probablement) Mac/Win/Linux.
- Le site est en deux parties : `/` = landing + app, `/app` = app seule.

## Config par défaut (`ConfigDomain.DEFAULT_CONFIG`)
```js
{
  darkModeEnabled: false,          // "Dark Mode when running"
  autoStartEnabled: false,         // "Auto Start Breaks"
  autoStartPomodoroEnabled: false, // "Auto Start Pomodoros"
  autoSwitchTasks: true,
  autoCheckTasks: false,           // "Auto Check Tasks"
  stageSeconds: [1500, 300, 900],  // Pomodoro 25 / Short 5 / Long 15 min
  soundVolume: 0.5,
  tickingVolume: 0.5,
  longBreakInterval: 4,            // min 1
  notificationType: NT_LAST,       // NT_LAST | NT_EVERY (rappel "Reminder")
  notificationMinutes: 0,
  tickingSoundType: TICKING_NONE,
  alarmSoundType: ALARM_BELL,
  alarmRepeatTimes: 3,
  hourFormat: HOUR_FORMAT_12,      // 12h / 24h
  weekStart: WEEK_START_MONDAY,
  colorThemes: ["pomodoro", "green", "blue"], // une couleur par étape
  webhookUri: ""
}
```
Validation des durées : pomodoro ≥ 6 s, breaks ≥ 0, longBreakInterval > 0.

## Thèmes de couleur (fond par étape)
| id | couleur |
|---|---|
| pomodoro | `rgb(175 73 73)` (défaut Pomodoro) |
| green | `rgb(41 116 121)` (défaut Short Break) |
| blue | `rgb(47 106 149)` (défaut Long Break) |
| brown | `rgb(166 98 42)` |
| violet | `rgb(108 77 137)` |
| pink | `rgb(159 67 135)` |
| forest_green | `rgb(74 121 80)` |
| dark_gray | `rgb(79 104 120)` |

Couleur appliquée via la variable CSS `--bg-color` sur le conteneur racine. Anciennes couleurs (`rgb(186 73 73)`, `rgb(56 133 138)`, `rgb(57 112 151)`…) migrées par `convertToNewColors`.

## Sons (`/audios/...`)
- Alarmes : `alarms/alarm-{bell,bird,digital,kitchen,wood}.mp3` (répétées `alarmRepeatTimes` fois)
- Tic-tac / bruit de fond ("Focus Sound") : `ticking/ticking-{fast,slow,white,brown}.mp3` (+ none)
- UI : `general/button.wav` (clic Start), `pop/pop04.mp3`, `pop/pop05.mp3`

## Raccourcis clavier
| Catégorie | Action | Touches |
|---|---|---|
| Timer | Start/Pause | Space |
| Timer | Pomodoro / Short Break / Long Break | 1 / 2 / 3 |
| Formulaire de tâche | Focus nom / +estimation / −estimation / note / projet | Ctrl+T / Ctrl+I / Ctrl+D / Ctrl+N / Ctrl+P |
| Général | Ajouter une tâche / Rapport / Réglages / Petite fenêtre | T / R / S / Ctrl+W |

## Tâches
- Formulaire : nom, "Act / Est Pomodoros" (actuels/estimés), note, projet (premium), Save/Cancel/Delete.
- Menu de la liste : clear finished tasks, clear act pomodoros, clear all, templates (save/add, 3 max en gratuit), import Todoist (premium), hide tasks.
- Réglage "Check to Bottom" (tâche cochée envoyée en bas), auto check / auto switch.

## Réglages (modale "Setting")
Timer : Time (minutes) ×3, Auto Start Breaks, Auto Start Pomodoros, Long Break interval ·
Task : Auto Check Tasks, Check to Bottom ·
Sound : Alarm Sound (+volume, répétitions), Focus Sound (+volume) ·
Theme : Color Themes ("Pick a color for …"), Hour Format, Dark Mode when running, Small Window ·
Notification : Reminder (last/every N min), Mobile Alarm (web push) ·
Integration : Todoist, Webhook.

## Rapport (chunk 944)
"Activity Summary" (heures focus, jours accédés, streak), "Focus Hours" (graphique semaine/mois/année), "Focus Time Detail" (table Date / Project / Task / TIME(HH:MM), édition manuelle), classement des utilisateurs, export CSV (premium).

## Webhook (payload documenté)
Événements `start | pause | finish` avec : type, nom de la tâche, projet, timestamp début, timestamp pause/fin, secondes écoulées depuis le précédent start.

## API (connecté) — extrait
`/api/config`, `/api/user`, `/api/todos`, `/api/todo{,/update,/delete,/check-task,/increment-act-pomodoro,/clear-finished-tasks,/clear-all-tasks,/clear-act-pomodoros}`,
`/api/todo-template{,-update}`, `/api/timer-state{,-start,-pause,-finish,-switch-task,-update-stage}`, `/api/daily-work-minutes`,
`/api/upsert-daily-report-item{,-manually}`, `/api/update-pomodoro-cnt`, `/api/webpush-*`, `/api/todoapi/*` (Todoist).

## Premium (hors périmètre d'un clone de base)
Projets, rapport annuel, export CSV, templates illimités, Todoist, webhooks, sans pub.

## Non confirmé par le code (à vérifier dans un navigateur)
Format exact du titre d'onglet (`mm:ss - Time to focus!` d'après l'app connue), compteur `#N` sous le timer, ligne "Est / Act / Finish At" en bas de la liste.
