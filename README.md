# Gamoria

A multiplayer game platform. Visitors play games in the browser on desktop or mobile, climb leaderboards, follow each other, chat, and challenge online players to live matches.

Games listed now:

- **YODDHA – Rise of Legends**: 3D fighting game (from the Yodhha repository) with online 1v1 battles.
- **GLASSBREAKER – Shatter Everything**: arcade glass brick-breaker with a 90-second live Versus race.

## Features

- Home page with a featured-games carousel, live stats (online now, registered players, games played, total points, games today), **Player of the Day** and **Player of the Month**, top players and a live activity feed.
- Leaderboards per game or overall, for today, this week, this month or all time.
- Accounts: sign up, sign in, or play as a guest (a guest can later pick a username and password and keep everything). Profiles with avatar, colour, bio, best scores and recent games.
- Social: follow and unfollow players, follower and following lists, and a list of who is online and what they are playing.
- Chat: a public lobby plus private messages, with unread counts.
- Challenges: invite an online player to a game. They get 60 seconds to accept, then both are taken into the match.
  - Yoddha: the challenger's game opens an online room and the site passes the room code to the other player, who joins it automatically.
  - Glassbreaker: both players get the same levels and see each other's score live. Highest score after 90 seconds wins.

## Run it

Requires Node.js 22.13 or newer (it uses the built-in `node:sqlite`, so there is nothing native to compile).

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000.

Settings (environment variables):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DB_FILE` | `data/gamoria.db` | SQLite database file |
| `TZ` | server zone | Time zone that decides when "today" and "this month" start, e.g. `TZ=Asia/Kolkata` |

## Deploying

The app is a single Node process (Express + Socket.IO) serving both the API and the site, so it needs a host that runs Node with WebSockets and a persistent disk for the database: a VPS, Render, Railway, Fly.io and similar all work. Static-only hosting (GitHub Pages, Firebase Hosting) is not enough, because presence, chat and invites need the server. Run one instance (online status and invites are kept in memory).

## Project layout

```
server/index.js     API routes, Socket.IO (presence, chat, invites, match relay)
server/db.js        SQLite schema
server/games.js     the game catalogue: add an entry here to list a new game
public/             the website (no build step)
  js/app.js         single-page app: pages, chat, invites, game embedding
  css/app.css       styles (desktop and mobile)
  games/yoddha/     YODDHA, plus src/gamoria.js, the platform bridge
  games/glassbreaker/
```

## Adding a game

1. Put the game under `public/games/<id>/`.
2. Add an entry to `server/games.js` (name, cover, accent colour, `maxScore` sanity limit).
3. To have scores recorded, post a message to the parent page when a round ends:

```js
parent.postMessage({ gamoria: 'score', score: 1234, mode: 'solo', won: true }, location.origin);
```

For live matches the page loads the game with `?match=<id>&seed=<n>&opp=<name>`. It forwards `{ gamoria: 'progress', score, done }` from the game to the opponent and delivers the opponent's progress back as `{ gamoria: 'opponent', score, done }` and `{ gamoria: 'opponent-left' }`.
