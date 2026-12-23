# Gamoria

A multiplayer game platform. Visitors play games in the browser on desktop or mobile, climb leaderboards, follow each other, chat, and challenge online players to live matches. It runs entirely on Firebase: Hosting serves the site, and the browser talks directly to Authentication and Firestore. There is no server to run.

Games listed now:

- **YODDHA – Rise of Legends**: 3D fighting game (from the Yodhha repository) with online 1v1 battles and Rann Bhoomi, a battle royale for up to 24 warriors on a real-world map (offline against CPU warriors, or online rooms with friends).
- **GLASS BREAKER – Neon Runner**: neon 3D endless runner (a web port of the ShadowPlay Android game): smash glass by tapping, swipe to dodge. Single player.
- **ORBIX – Shatter Everything**: arcade glass brick-breaker with a 90-second live Versus race.

## Features

- Home page with a featured-games carousel, live stats (online now, registered players, games played, total points, games today), **Player of the Day** and **Player of the Month**, top players and a live activity feed.
- Leaderboards per game or overall, for today, this week, this month or all time.
- Accounts: sign up with a username and password, or play as a guest (a guest can later pick a username and password and keep everything). Profiles with avatar, colour, bio, best scores and recent games.
- Social: follow and unfollow players, follower and following lists, and a list of who is online and what they are playing.
- Chat: a public lobby plus private messages, with unread counts.
- Challenges: invite an online player to a multiplayer game. They get 60 seconds to accept, then both are taken into the match.
  - Yoddha: the challenger's game opens an online room and the site passes the room code to the other player, who joins it automatically.
  - ORBIX: both players get the same levels and see each other's score live. Highest score after 90 seconds wins.

## How it is built

| Part | Firebase service |
| --- | --- |
| Site and games | Hosting (`public/`, no build step) |
| Accounts and guests | Authentication: Email/Password (usernames map to `<name>@players.gamoria.invalid`, which never receives mail) and Anonymous |
| Profiles, scores, leaderboards, follows, site counters | Firestore |
| Who is online, lobby and private chat, challenges, live match data | Firestore, with live listeners |

`public/js/backend.js` is the data layer. The security rules are what keep data honest, since browsers write directly:

- `firestore.rules`: a score is saved in one transaction with the player's totals, every leaderboard entry and the site counters, and each write is only accepted if its numbers add up to exactly that new score. Scores have a per-game limit and at most one every 4 seconds. Usernames are unique.
- The same rules cover the live features: players can only write their own presence, messages and invites, with their real name and avatar; chat is limited to one message every 0.7 s; private conversations and invites are readable only by their two players.

Who is online works by heartbeat: each open tab rewrites `presence/{uid}` (or `presence/v_…` for a visitor who hasn't signed in) every 25 seconds, and a player counts as online while that is under 100 seconds old. Closing the tab removes it at once when the browser allows. Live match progress is bundled to about one write a second.

"Today", "this week" (from Monday) and "this month" follow India time (UTC+5:30), set in `backend.js` (`TIME_ZONE`) and `firestore.rules` (`local()`); change both together.

## Firebase project setup (once)

In the Firebase console for the project:

1. Authentication → Sign-in method: turn on **Email/Password** and **Anonymous**.
2. Firestore Database: create the database.
3. Project settings → Your apps: register a web app (Hosting reads its config from `/__/firebase/init.json`).

## Deploy

```bash
npm install -g firebase-tools
```

```bash
firebase login
```

```bash
firebase deploy --only hosting,firestore:rules
```

The project is set in `.firebaserc` (`gamoria-in`). The site is then at https://gamoria-in.web.app.

### Automatic deploys (GitHub Actions)

`.github/workflows/firebase-deploy.yml` deploys Hosting on every push to the main branch, posts a preview link (expires after 7 days) on every pull request from this repository, and can be run by hand from *Actions → Firebase deploy → Run workflow*. Tick *Also deploy Firestore rules* there when `firestore.rules` changed; pushes deploy Hosting only.

It needs one repository secret, set once in *Settings → Secrets and variables → Actions*: `FIREBASE_SERVICE_ACCOUNT`, the whole JSON key of a service account that may deploy to `gamoria-in`.

## Run locally

Uses the Firebase emulators (needs Java 11+). Nothing touches the real project.

```bash
firebase emulators:start --project demo-gamoria
```

Open http://localhost:5000.

## Project layout

```
public/              the website (served as-is)
  js/app.js          single-page app: pages, chat, invites, game embedding
  js/backend.js      Firebase data layer
  js/games.js        the game catalogue: add an entry here to list a new game
  css/app.css        styles (desktop and mobile)
  vendor/firebase.js Firebase JS SDK bundle (rebuild with: npm install && npm run build:vendor)
  games/yoddha/      YODDHA (copied from the Yodhha repository), plus src/gamoria.js, the platform bridge
                     (scores for fights and Rann Bhoomi, challenge rooms) and the full-screen handover in src/main.js
  games/glassbreaker/ ORBIX
  games/glassrunner/ GLASS BREAKER, ported from the Android app: src/ mirrors the Kotlin packages,
                     src/gfx.js stands in for android.graphics, src/gamoria.js reports scores
firestore.rules      Firestore security rules
firebase.json        Hosting, rules and emulator settings
```

## Updating YODDHA from its repository

`public/games/yoddha/` is a copy of the Yodhha repository's `index.html`, `manifest.webmanifest`, `icons/` and `src/`. To update it, copy those over and keep the three Gamoria changes:

- `src/gamoria.js` (only here): scores, challenge rooms and the player's name. A fight scores up to 19,000 points; a Rann Bhoomi battle scores 300 + 350 per defeat + 60 per warrior outlasted + 2,500 for a win (×1.2 in online rooms, at most 19,000), and a battle you leave early is not scored.
- `index.html`: one extra line, `<script type="module" src="./src/gamoria.js"></script>`, after the `main.js` script.
- `src/main.js`: the full-screen handover to the site (`inGamoria`, `siteFs`, and the `{ gamoria: 'fs' }` listener).
- `vendor/peerjs/` is a local copy of PeerJS for online play.

## Adding a game

1. Put the game under `public/games/<id>/`.
2. Add an entry to `public/js/games.js` (name, cover, accent colour, `maxScore`) and the same score limit to `caps()` in `firestore.rules`.
3. To have scores recorded, post a message to the parent page when a round ends:

```js
parent.postMessage({ gamoria: 'score', score: 1234, mode: 'solo', won: true }, location.origin);
```

For live matches the page loads the game with `?match=<id>&seed=<n>&opp=<name>`. It forwards `{ gamoria: 'progress', score, done }` from the game to the opponent and delivers the opponent's progress back as `{ gamoria: 'opponent', score, done }` and `{ gamoria: 'opponent-left' }`.
