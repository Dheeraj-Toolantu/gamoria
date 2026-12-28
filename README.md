# Gamoria

A multiplayer game platform. Visitors play games in the browser on desktop or mobile, climb leaderboards, follow each other, chat, and challenge online players to live matches. It runs entirely on Firebase: Hosting serves the site, and the browser talks directly to Authentication and Firestore. There is no server to run.

Games listed now:

- **KiteVerse – Fly · Fight · Catch**: kite fighting with real kite physics (campaign, tournament, Friend Battle rooms), a Sky Map where you travel to wild kites and catch them in camera AR, nearby players, and a realistic kite simulator. Built from the ARGames repository.
- **YODDHA – Rise of Legends**: 3D fighting game (from the Yodhha repository) with online 1v1 battles and Rann Bhoomi, a battle royale for up to 100 warriors on a real-world map (offline against CPU warriors, or online rooms with friends).
- **GLASS BREAKER – Neon Runner**: neon 3D endless runner (a web port of the ShadowPlay Android game): smash glass by tapping, swipe to dodge. Single player.
- **ORBIX – Shatter Everything**: arcade glass brick-breaker with a 90-second live Versus race.

## Features

- Home page with a featured-games carousel, **Player of the Day** and **Player of the Month**, and the games.
- Leaderboards per game or overall, for today, this week, this month or all time.
- Accounts: sign up with a username and password, or play as a guest (a guest can later pick a username and password and keep everything). Profiles with avatar, colour, bio, best scores and recent games.
- Social: follow and unfollow players, follower and following lists, and a list of who is online and what they are playing.
- Chat: a public lobby plus private messages, with unread counts.
- Challenges: invite an online player to a multiplayer game. They get 60 seconds to accept, then both are taken into the match.
  - Yoddha: the challenger's game opens an online room and the site passes the room code to the other player, who joins it automatically.
  - ORBIX: both players get the same levels and see each other's score live. Highest score after 90 seconds wins.
- **AI rivals** (`public/js/rivals.js`): 50 computer players with Indian names that anyone can play at any time. They carry an **AI** badge everywhere and are never counted as players online, put on the real leaderboards or sent invites.
  - Where: an "AI rivals · ready to play" panel beside every page, an **AI rivals** tab on Players, AI rivals in the Challenge window, a **Play an AI rival** button and a "today" panel on the KiteVerse and YODDHA pages, and a separate board on the Leaderboard.
  - Who is ready to play changes every 15 minutes. Their board of scores to beat changes every day (India time). Both are worked out from the time, so every visitor sees the same rivals and nothing is stored.
  - Playing one opens the game against the computer, named after the rival: a KiteVerse kite duel at their skill (`?rival=&rskill=&rav=&rstyle=`), or a YODDHA Quick fight at their difficulty, or Rann Bhoomi with them among the bots (`?ai=quick|br&rival=&diff=`, handled in `games/yoddha/src/gamoria.js`). Your result scores like any game against the computer.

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
  js/rivals.js       AI rivals: the roster, the 15-minute line-up and the daily board
  css/app.css        styles (desktop and mobile)
  vendor/firebase.js Firebase JS SDK bundle (rebuild with: npm install && npm run build:vendor)
  games/yoddha/      YODDHA (copied from the Yodhha repository), plus src/gamoria.js, the platform bridge
                     (scores for fights and Rann Bhoomi, challenge rooms) and the full-screen handover in src/main.js
  games/kiteverse/   KiteVerse: the web build of the ARGames repository (do not edit here, see below)
  games/glassbreaker/ ORBIX
  games/glassrunner/ GLASS BREAKER, ported from the Android app: src/ mirrors the Kotlin packages,
                     src/gfx.js stands in for android.graphics, src/gamoria.js reports scores
firestore.rules      Firestore security rules
firebase.json        Hosting, rules and emulator settings
```

## Updating YODDHA from its repository

`public/games/yoddha/` is a copy of the Yodhha repository's `index.html`, `manifest.webmanifest`, `icons/` and `src/`. To update it, copy those over and keep the Gamoria changes below:

- `src/gamoria.js` (only here): scores, challenge rooms and the player's name. A fight scores up to 19,000 points; a Rann Bhoomi battle scores 300 + 350 per defeat + 60 per warrior outlasted + 2,500 for a win (×1.2 in online rooms, at most 19,000), and a battle you leave early is not scored.
- `index.html`: one extra line, `<script type="module" src="./src/gamoria.js"></script>`, after the `main.js` script.
- `src/main.js`: the full-screen handover to the site (`inGamoria`, `siteFs`, and the `{ gamoria: 'fs' }` listener).
- `vendor/peerjs/` is a local copy of PeerJS for online play.
- **Changes made here first.** Copy these back to the Yodhha repository before the next update, or they will be overwritten:
  - Aiming scope in Rann Bhoomi (`src/br_view.js`, `src/br_sim.js`, `src/br_ui.js`, `index.html`): hold the right mouse button or V (LT on a gamepad, the Aim button on touch) for a zoomed view with a crosshair, the names and distances of enemies you can see, and the path of a throw. The middle mouse button is now the heavy attack.
  - 40 chariots on every map (`CHARIOTS` in `src/br_vehicles.js`), spread evenly over the battlefield along its roads, or on open ground where there are none, at least 110 game units apart (`APART`). Free ones are marked on the minimap (the nearest one at its rim, with the distance), the big map and the battlefield preview.
  - Chariots in place of the bicycles, tricycles, mopeds and cars: one-horse, two-horse and elephant (`src/br_vehicles.js` for speeds and strength, `src/br_vehicle_models.js` for the animated animals, plus riding in `src/br_sim.js`, `src/br_view.js`, `src/anim.js`, `src/combat.js` and sounds in `src/audio.js`).
  - Settings → Change keys and Move touch buttons (`src/keys.js`, `src/controls_ui.js`, `src/input.js`), saved in the browser with the other settings.
  - Players take about a fifth of the damage from CPU warriors and half from other players, and at most two CPU warriors go for one player at a time (`PLAYER_GUARD` in `src/br_rules.js`).
  - A clearer battle screen: small counters, weapons in the top-left corner on touch, no speed or "Get off" box while riding.
  - Up to 100 warriors, with 100 as the default (`src/br_rules.js`, `src/br_view.js` draws only the nearest ones, `src/br_net.js` sends far ones less often).

## Updating KiteVerse from its repository

`public/games/kiteverse/` is the built web app from the ARGames repository (Vite + TypeScript), so don't edit it here. In ARGames, run:

```bash
npm run build:gamoria -- ../gamoria
```

This builds the game and replaces `public/games/kiteverse/` in the Gamoria checkout given (here `../gamoria`).

Inside Gamoria (the page opens it with `?embed=1&name=…`):

- **Scores** go to the site through `src/platform.ts`, up to 20,000 a round, with at most one every 4.5 s:
  - battles and campaign levels: the battle score, mode `story`, or `solo` for Free Flight
  - Sky Arena duels: the score + 1,500 for a win, mode `solo`
  - Friend Battles: the score + 1,000 for a win, mode `online`
  - catching a wild kite: 500, plus up to 4,000 for rarity, 1,000 for a new Dex entry and 200 for a first-throw catch, mode `solo`
  - simulator flights: skill score × 50 + 100 per ring + 500 for a passed lesson, mode `practice`
- The Gamoria player's name fills in KiteVerse's first-run name box.
- The game's offline service worker is not registered.
- The game frame is allowed the camera (AR and fingertip tracking), location (Sky Map) and motion sensors (tilt steering and the 360° sky), through the `allow` field in `games.js`.

KiteVerse keeps its own data in the same Firebase project, through an anonymous sign-in that is separate from the Gamoria account:

- `kiteNearby`: opt-in nearby players
- `kiteInbox`: battle challenges between them
- `kiteCatches`: caught wild kites, so a kite vanishes for everyone

Their rules are the KiteVerse section of `firestore.rules`. Documents carry an `expireAt` field: add a TTL policy on `expireAt` for each of the three collections (Firestore → TTL) so old ones are deleted.

## Search engines (SEO)

Every public address has its own HTML file with its own title, description, share picture, structured data and text. `tools/build-pages.mjs` writes them; `firebase deploy` runs it first, or run it yourself:

```bash
npm run build:pages
```

- Edit the words in `tools/seo-content.mjs`, never in `public/pages/` (generated). In `public/index.html`, the parts between `<!--seo-->`, `<!--start-->` and `<!--page-->` markers are generated too.
- It also writes `sitemap.xml`, `robots.txt`, `404.html`, and the rewrites and canonical `Link` headers in `firebase.json`.
- A new game in `games.js` gets a page from its catalogue entry; add its own text under `/play/<id>` when you can.
- Chat, player profiles and unknown games are marked `noindex`.
- `tools/og-images.cjs` draws the link-preview pictures in `public/img/og/`.

## Adding a game

1. Put the game under `public/games/<id>/`.
2. Add an entry to `public/js/games.js` (name, cover, accent colour, `maxScore`) and the same score limit to `caps()` in `firestore.rules`.
3. To have scores recorded, post a message to the parent page when a round ends:

```js
parent.postMessage({ gamoria: 'score', score: 1234, mode: 'solo', won: true }, location.origin);
```

For live matches the page loads the game with `?match=<id>&seed=<n>&opp=<name>`. It forwards `{ gamoria: 'progress', score, done }` from the game to the opponent and delivers the opponent's progress back as `{ gamoria: 'opponent', score, done }` and `{ gamoria: 'opponent-left' }`.
