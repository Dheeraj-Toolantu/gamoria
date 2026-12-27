// Words that search engines and players read. Edit here, then run: npm run build:pages
// Keep every claim true: features must exist in the games.
export const SITE = 'https://www.gamoria.in';
export const YOUTUBE = 'https://www.youtube.com/channel/UCcjW_zy4D1a2WWfNAWzi_xQ';
const a = (href, text) => `<a href="${href}">${text}</a>`;
const s = (href, text) => `<a href="${href}" target="_self">${text}</a>`; // pages outside the app

export const APP_PAGES = {
  '/': {
    file: 'index.html', h: 'h1', image: '/img/og/home.jpg',
    title: 'Gamoria: Free Online Games & AR Games to Play With Friends',
    description: 'Play free online games in your browser: catch kites in AR, fight in 3D, run through neon glass and race friends live. No download. Phone or computer.',
    heading: 'Free online games and AR games, right in your browser',
    body: `<p>Gamoria is a free gaming site made for phones and computers. Pick a game, tap play and you are in: nothing to download or install. Play on your own, take on computer rivals, or battle friends live.</p>
<div class="info-grid">
<div><h3>${a('/play/kiteverse', 'KiteVerse: AR kite game')}</h3><p>Fly a kite in your real sky through your camera, cut rival strings, and follow a real map to catch 11 kinds of wild kite.</p></div>
<div><h3>${a('/play/yoddha', 'YODDHA: 3D fighting game')}</h3><p>Six Indian-inspired warriors, online 1v1 fights, a story chapter, and a battle royale for up to 100 warriors on a real-world map.</p></div>
<div><h3>${a('/play/glassrunner', 'GLASS BREAKER: endless runner')}</h3><p>Sprint a neon 3D road, smash glass panels and dodge traffic through five worlds.</p></div>
<div><h3>${a('/play/glassbreaker', 'ORBIX: brick breaker')}</h3><p>Shatter walls of glass, chain combos, and race a friend in a live 90-second duel.</p></div>
</div>
<h2>Find your kind of game</h2>
<ul><li>${s('/ar-games', 'AR games you can play in a browser')}: use your camera and your real surroundings.</li><li>${s('/multiplayer-games', 'Online multiplayer games')}: send a room code or a challenge and play a friend.</li><li>${s('/blog', 'Game guides and stories')}: tips to win, and how AR play works.</li></ul>`,
    faq: [
      ['Are the games on Gamoria free?', 'Yes. You can play every game free in your browser.'],
      ['Do I need to download anything?', 'No. The games run in a modern browser on a phone, tablet or computer.'],
      ['Do I need an account?', 'No. You can start playing straight away. Sign up free, or play as a guest, to save scores, join the leaderboards and challenge friends.'],
      ['Can I play with friends?', 'Yes. YODDHA has online 1v1 fights and battle rooms, ORBIX has a live 90-second race, and KiteVerse has Friend Battle rooms that you join with a code.'],
    ],
  },
  '/games': {
    file: 'pages/games.html', image: '/img/og/home.jpg',
    title: 'All Free Online Games: AR, Fighting, Runner, Arcade | Gamoria',
    description: 'Every free game on Gamoria in one place: an AR kite game, a 3D fighting game, an endless runner and a glass brick breaker. Play instantly, no download.',
    heading: 'Which game should you play first?',
    body: `<ul><li><b>Want to go outside?</b> ${a('/play/kiteverse', 'KiteVerse')} puts kites in your real sky with AR.</li><li><b>Want a real fight?</b> ${a('/play/yoddha', 'YODDHA')} has 3D duels and a 100-warrior battle royale.</li><li><b>Only have two minutes?</b> ${a('/play/glassbreaker', 'ORBIX')} is quick arcade glass-smashing.</li><li><b>Chasing a high score?</b> ${a('/play/glassrunner', 'GLASS BREAKER')} gets faster the further you run.</li></ul>
<p>More ways to choose: ${s('/ar-games', 'AR games')} · ${s('/multiplayer-games', 'multiplayer games')} · ${s('/blog', 'guides and tips')}</p>`,
  },
  '/leaderboard': {
    file: 'pages/leaderboard.html', image: '/img/og/home.jpg',
    title: 'Leaderboard: Top Players and High Scores | Gamoria',
    description: 'See the top players on Gamoria today, this week, this month and of all time, for every game. Play free and put your own name on the board.',
    heading: 'How the leaderboards work',
    body: `<p>Overall ranks add up every point you score. Each game's board uses your best score. Boards reset for today, this week and this month on India time, so there is always a new race to win. Computer rivals carry an AI badge and never appear on the real players' board. ${a('/games', 'Choose a game')} and set your first score.</p>`,
  },
  '/players': {
    file: 'pages/players.html', image: '/img/og/home.jpg',
    title: 'Find Players and Challenge Friends Online | Gamoria',
    description: 'Find friends on Gamoria, follow players, chat and challenge whoever is online to a live match. Nobody around? Computer rivals are always ready.',
    heading: 'Play with friends or a computer rival',
    body: `<p>Search for a friend by name, follow them, or send a challenge: they have 60 seconds to accept, then you both go straight into the match. If nobody is free, pick a computer rival, clearly marked AI, at a level that suits you. See all ${s('/multiplayer-games', 'multiplayer games')}.</p>`,
  },
  '/play/kiteverse': {
    genre: ['Augmented reality', 'Kite fighting', 'Action'], image: '/img/og/kiteverse.jpg', modes: ['SinglePlayer', 'MultiPlayer'],
    title: 'KiteVerse: Free AR Kite Flying & Kite Fighting Game | Gamoria',
    description: 'Fly kites in your real sky with AR. Follow a real map, catch wild kites, cut rival strings and battle friends live. Free in your browser, no download.',
    heading: 'KiteVerse: a free AR kite game',
    body: `<figure><img src="/img/seo/kiteverse-ar-catch.jpg" width="540" height="960" loading="lazy" alt="Catching a legendary Golden Makar kite in the sky with KiteVerse AR"><figcaption>Catching a Golden Makar in AR (demo camera view)</figcaption></figure>
<p>KiteVerse brings kite fighting from the rooftop festivals of India to your phone. If you enjoy walking around to find and collect things in AR, this is that idea with patangs. If you grew up shouting "kai po che!", you will feel at home.</p>
<h3>Three ways to play</h3>
<ul><li><b>Catch:</b> wild kites appear on a real map around you. Walk to one, or let your flyer travel there for you, then hook it in AR and reel it in.</li><li><b>Fight:</b> cross strings, saw, dodge and cut. Play the campaign and tournament, or take on AI rivals.</li><li><b>Battle friends:</b> create a room, send the 5-letter code, and duel live. Both of you can play in AR.</li></ul>
<h3>11 kites to collect</h3><p>Common kites such as Patang and Chaand-Tara, uncommon Rocket Dart and Lotus Glider, rare Mor Peacock and Tiger Stripe, epic Fire Phoenix and Thunder Dragon, and the legendary Golden Makar, named for Makar Sankranti.</p>
<h3>How to play</h3><p>Steer the nose, <b>PULL</b> to climb and saw, <b>RELEASE</b> to give line. When a rival's string turns red, turn hard to dodge, then pull for a clean cut. Read the ${s('/blog/kiteverse-tips', '8 kite-fighting tips')} or ${s('/blog/how-to-play-ar-kite-game', 'how to play KiteVerse in AR')}.</p>
<p><b>Play safely:</b> stay clear of roads, rooftop edges and power lines, and stop walking before you look at the screen.</p>`,
    faq: [
      ['Do I need a camera to play KiteVerse?', 'Only for AR. Kite fights and training also work in a 2D sky with no camera. Catching wild kites on the Sky Map needs AR.'],
      ['Do I have to walk outside?', 'No. Choose "Explore Virtually" and move your flyer around the map from home.'],
      ['Can I play KiteVerse with a friend?', 'Yes. Open Friend Battle, tap Create Room and share the code. You can be in the same park or in different cities.'],
      ['Is my camera view uploaded?', 'No. The game analyses the camera picture on your device, and does not upload or save it.'],
    ],
  },
  '/play/yoddha': {
    genre: ['Fighting', 'Battle royale', '3D'], image: '/img/og/yoddha.jpg', modes: ['SinglePlayer', 'MultiPlayer'],
    title: 'YODDHA: Free 3D Fighting Game & Battle Royale Online | Gamoria',
    description: 'Fight in 3D as six Indian-inspired warriors. Play online 1v1, a story chapter, or a 100-warrior battle royale on a real-world map. Free in your browser.',
    heading: 'YODDHA: a free 3D fighting game online',
    body: `<p>YODDHA: Rise of Legends is a 3D fighting game that runs in your browser. Chain light and heavy combos, block, parry, dodge, and finish with a cinematic ultimate.</p>
<h3>Six warriors</h3><ul><li><b>Dhanurdhar</b>, the archer who controls the distance</li><li><b>Vajra</b>, the heavy mace-wielder</li><li><b>Twinblade</b>, fast and always attacking</li><li><b>Suryaveer</b>, the balanced solar spear guardian</li><li><b>Vayurakshak</b>, a wind warrior who rules the air</li><li><b>Chhayaketu</b>, the shadow trickster</li></ul>
<h3>Rann Bhoomi: battle royale on a real map</h3><p>Choose a place on the world map and the game turns it into a fantasy battlefield for up to 100 warriors. Find weapons, enter houses, ride horse and elephant chariots, and outlast everyone as the barrier closes. Play against the computer, or open a room for friends.</p>
<h3>Controls</h3><p>On a keyboard: WASD to move, J light, K heavy, L block, Shift dodge, Space jump, U special, I ultimate. In Rann Bhoomi, hold the right mouse button or V to aim through a scope that marks the enemies you can see. You can change every key in Settings. Touch and gamepad work too, and you can move the touch buttons. On a phone, turn it sideways.</p>
<p>Looking for more to play together? See our ${s('/multiplayer-games', 'online multiplayer games')}.</p>`,
    faq: [
      ['Can I play YODDHA online with a friend?', 'Yes. Choose Online battle, create a room and share the code, or send a challenge to a player on Gamoria.'],
      ['Can two people play on one device?', 'Yes. Versus mode is for two players on the same device.'],
      ['Is there an offline opponent?', 'You can fight the computer in Quick fight, learn in Training, or play the story chapter.'],
    ],
  },
  '/play/glassrunner': {
    genre: ['Endless runner', 'Action', '3D'], image: '/img/og/glassrunner.jpg', modes: ['SinglePlayer'],
    title: 'GLASS BREAKER: Free 3D Endless Runner Game Online | Gamoria',
    description: 'Run a neon road, smash glass with metal balls, and jump, slide and dodge past traffic. A free 3D endless runner in your browser, on phone or computer.',
    heading: 'GLASS BREAKER: a free endless runner with a smash',
    body: `<p>Most endless runners only ask you to dodge. In GLASS BREAKER: Neon Runner you also break things. Tap glass panels to smash them with metal balls while you switch lanes, jump and slide past traffic, gaps, beams and trucks.</p>
<h3>What is in the game</h3><ul><li>A three-lane neon road that speeds up the further you go</li><li>Reinforced, crystal and armoured glass</li><li>A boss wall every 1,000 metres</li><li>Power-ups, upgrades, missions and a shop</li><li>Five worlds to unlock</li></ul>
<h3>Controls</h3><p>On a phone, tap to throw and swipe to move. On a computer, use the arrow keys and Space. It plays best upright on a phone.</p>
<p>Prefer something you can finish in 90 seconds? Try ${a('/play/glassbreaker', 'ORBIX')}.</p>`,
    faq: [['Is GLASS BREAKER multiplayer?', 'It is a single-player game, but your best score goes on the Gamoria leaderboard when you sign in or play as a guest.'], ['Does it work on a phone?', 'Yes. It is made for touch and plays best in portrait.']],
  },
  '/play/glassbreaker': {
    genre: ['Brick breaker', 'Arcade'], image: '/img/og/glassbreaker.jpg', modes: ['SinglePlayer', 'MultiPlayer'],
    title: 'ORBIX: Free Brick Breaker Game With Live Versus | Gamoria',
    description: 'A glass brick breaker with combos up to x5, fireballs and multi-ball. Play free in your browser, or race a friend in a live 90-second Versus duel.',
    heading: 'ORBIX: a free brick breaker made of glass',
    body: `<p>ORBIX takes the classic brick breaker and makes every brick glass. Steer the paddle, keep the ball alive and shatter wall after wall.</p>
<h3>How to play</h3><ul><li>Move the mouse, drag a finger or use the arrow keys to steer. Click, tap or press Space to launch.</li><li>Clear glass breaks in one hit, tinted takes two, reinforced takes three. Steel frames never break.</li><li>Break panes back to back before the ball returns to your paddle to raise the combo, up to x5.</li><li>Catch power-ups: multi-ball, wide paddle, fireball, slow and extra life.</li></ul>
<h3>90-second Versus</h3><p>Challenge a friend who is online. You both get the same levels and see each other's score live. The highest score after 90 seconds wins.</p>
<p>Like breaking glass? ${a('/play/glassrunner', 'GLASS BREAKER')} turns it into a 3D runner.</p>`,
    faq: [['Can I play ORBIX against a friend?', 'Yes. Sign in or play as a guest, then use Challenge to invite someone who is online.'], ['Can I play it on a phone?', 'Yes. Drag your finger to steer and tap to launch.']],
  },
};

const DATE = '2026-12-27';
export const STATIC_PAGES = {
  '/ar-games': {
    file: 'pages/ar-games.html', image: '/img/og/kiteverse.jpg',
    title: 'AR Games Online: Play a Free AR Game in Your Browser | Gamoria',
    description: 'Play a free AR game in your phone browser with no app to install. See how AR games work, what you need, and catch kites in your real sky with KiteVerse.',
    h1: 'AR games you can play in your browser',
    body: `<p class="lead">An AR (augmented reality) game shows game objects on top of your real surroundings through your camera. Many need a large app. Ours opens from a web page.</p>
<p><a class="btn primary" href="/play/kiteverse">Play KiteVerse free</a></p>
<figure><img src="/img/seo/kiteverse-ar-catch.jpg" width="540" height="960" alt="KiteVerse AR game showing a wild kite and the player's kite in the sky"><figcaption>KiteVerse in AR (demo camera view)</figcaption></figure>
<h2>KiteVerse: walk, catch and battle in AR</h2>
<p>Point your phone at open sky and your kite flies in it. Wild kites pop up on a real map; walk to one, swing your hook into its string and reel it in before it breaks free. There are 11 kinds, from the everyday Patang to the legendary Golden Makar. You can also open a room and fight a friend's kite, with both of you in AR.</p>
<h2>Like Pokémon GO, but with kites?</h2>
<p>The walking and collecting will feel familiar if you have played location games such as Pokémon GO. The catching is different: you fly your own kite and win a tug of war on a string. KiteVerse also has full kite fights, a campaign and a kite simulator.</p>
<h2>What you need</h2>
<ul><li>A phone with a camera and an up-to-date browser</li><li>An internet connection</li><li>Permission for the camera, plus location if you want to walk the map</li><li>A safe, open space with a view of the sky</li></ul>
<h2>No space outside? Play anyway</h2>
<p>Kite fights also work in a 2D sky with no camera, and "Explore Virtually" moves you around the map from home.</p>
<h2>Stay safe</h2><p>Look up from the screen when you walk. Keep away from roads, rooftop edges and power lines.</p>
<p>Next: <a href="/blog/how-to-play-ar-kite-game">how to play KiteVerse in AR, step by step</a>.</p>
<p class="fine">Gamoria is not affiliated with Niantic, Nintendo or The Pokémon Company.</p>`,
  },
  '/multiplayer-games': {
    file: 'pages/multiplayer-games.html', image: '/img/og/yoddha.jpg',
    title: 'Online Multiplayer Games to Play With Friends Free | Gamoria',
    description: 'Free online multiplayer games for your browser: 3D 1v1 fights, a 100-warrior battle royale, AR kite duels and a 90-second race. Share a code and play.',
    h1: 'Online multiplayer games to play with friends',
    body: `<p class="lead">Three free games you can play with a friend in minutes. Nobody needs to install anything: open the page on both devices and share a code, or send a challenge.</p>
<table><thead><tr><th>Game</th><th>How you play together</th><th>Match</th></tr></thead><tbody>
<tr><td><a href="/play/yoddha">YODDHA</a></td><td>Online 1v1 fights, two players on one device, or a battle royale room</td><td>1v1, or up to 100 warriors</td></tr>
<tr><td><a href="/play/kiteverse">KiteVerse</a></td><td>Friend Battle room with a 5-letter code, in AR or 2D</td><td>1v1, 90 seconds</td></tr>
<tr><td><a href="/play/glassbreaker">ORBIX</a></td><td>Live score race on the same levels</td><td>1v1, 90 seconds</td></tr></tbody></table>
<h2>How to start a match</h2>
<ol><li><b>With a code:</b> in YODDHA or KiteVerse, create a room and send the code to your friend.</li><li><b>With a challenge:</b> in YODDHA or ORBIX, invite a player who is online. They have 60 seconds to accept, then you both go into the match.</li></ol>
<h2>Friends busy?</h2><p>Computer rivals are always ready in KiteVerse and YODDHA. They carry an AI badge, so you always know who you are playing.</p>
<p><a class="btn primary" href="/games">See all games</a></p>`,
  },
  '/blog': {
    file: 'pages/blog.html', image: '/img/og/home.jpg',
    title: 'Game Guides, Tips and Stories | Gamoria Blog',
    description: 'Kite-fighting tips, AR guides and match stories from Gamoria. Learn how to catch wild kites, dodge a cut and beat the toughest AI rivals.',
    h1: 'Gamoria blog: guides, tips and stories',
    body: `<div class="posts"><a href="/blog/how-to-play-ar-kite-game"><h2>How to play an AR kite game on your phone</h2><p>Set up AR, find a wild kite on the map and land your first catch.</p></a>
<a href="/blog/kiteverse-tips"><h2>How to win at KiteVerse: 8 kite-fighting tips</h2><p>Dodge the red string, punish the miss and stop getting cut in 30 seconds.</p></a>
<a href="/blog/kiteverse-photo-finish"><h2>Both strings snapped at the same instant. I still won.</h2><p>Three duels, one humiliating loss, and a photo finish against Kiara.</p></a></div>`,
  },
  '/blog/how-to-play-ar-kite-game': {
    file: 'pages/blog-how-to-play-ar-kite-game.html', image: '/img/og/kiteverse.jpg', article: DATE,
    title: 'How to Play an AR Kite Game on Your Phone | Gamoria',
    description: 'A step-by-step guide to KiteVerse in AR: open it in your browser, set up the camera, find a wild kite on the map, hook it, reel it in and battle a friend.',
    h1: 'How to play an AR kite game on your phone',
    body: `<p class="lead">You can go from opening the page to catching a kite in your own sky in a few minutes. Here is how it works in KiteVerse.</p>
<h2>1. Find a safe spot</h2><p>Pick an open place where you can see the sky. Keep away from roads, rooftop edges and power lines, and stand still while you play.</p>
<h2>2. Open the game and choose AR</h2><p>Open <a href="/play/kiteverse">KiteVerse</a> in your phone's browser and tap to play. When it asks how you want to play, choose <b>Sky camera (AR)</b>, then allow the camera. The picture is analysed on your device only.</p>
<h2>3. Find a wild kite</h2><p>On the Sky Map, tap <b>Use My Location</b> to walk, or <b>Explore Virtually</b> to move without walking. Tap a kite in the Nearby list and follow the dotted path. Once the kite is inside the circle around you, you can start the catch.</p>
<h2>4. Hook its string</h2><p>Drag on the sky to fly your kite. A hook hangs under it. Swing the hook into the wild kite's string, not into the kite itself.</p>
<h2>5. Reel it in without snapping the line</h2><p>Hold <b>PULL</b>. When a <b>!</b> flashes, let go: the kite is about to yank, and pulling against it strains your line. When it settles, pull again. Rarer kites take longer and yank more often.</p>
<h2>6. Battle a friend</h2><p>Open the menu, tap <b>Friend Battle</b>, then <b>Create Room</b> and send the code. Rounds last 90 seconds. Read <a href="/blog/kiteverse-tips">8 kite-fighting tips</a> before you start bragging.</p>
<h2>If AR does not start</h2><ul><li>Check that the browser is allowed to use the camera.</li><li>Point at open sky in good light until the game says it has found it.</li><li>Still stuck? Fight in the 2D sky, which needs no camera.</li></ul>
<p><a class="btn primary" href="/play/kiteverse">Play KiteVerse free</a></p>`,
  },
  '/blog/kiteverse-tips': {
    file: 'pages/blog-kiteverse-tips.html', image: '/img/og/kiteverse.jpg', article: DATE,
    title: 'KiteVerse Tips: 8 Ways to Win a Kite Fight | Gamoria',
    description: 'Losing your string in 30 seconds? These 8 kite-fighting tips show when to dodge, when to pull, how to save air fuel and which fighting style to choose.',
    h1: 'How to win at KiteVerse: 8 kite-fighting tips that work', md: 'promo/kiteverse/blog-2-how-to-win.md',
  },
  '/blog/kiteverse-photo-finish': {
    file: 'pages/blog-kiteverse-photo-finish.html', image: '/img/og/kiteverse.jpg', article: DATE,
    title: 'A Kite Fight That Ended in a Photo Finish | Gamoria',
    description: 'Cut in 27 seconds, then a rematch, then a final boss with 4% string left. The story of a KiteVerse duel where both strings snapped at once.',
    h1: 'Both strings snapped at the same instant. I still won.', md: 'promo/kiteverse/blog-1-photo-finish.md',
  },
};
