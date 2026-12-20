// The games listed on the platform. To add a game, put it under public/games/<id>/
// and add an entry here; the site picks it up everywhere (home, library,
// leaderboards, invites).
module.exports = [
  {
    id: 'yoddha',
    name: 'YODDHA',
    subtitle: 'Rise of Legends',
    genre: '3D Fighting',
    tagline: 'Six legendary warriors. One arena. Become the Yoddha.',
    description:
      'A cinematic 3D fighting game with six Indian-inspired warriors: an archer, a mace-wielder, a twin-blade duelist, a solar spear guardian, a wind warrior and a shadow trickster. Chain light and heavy combos, parry, dodge and unleash ultimates across atmospheric arenas. Play the story, practise, fight the computer or battle a friend online.',
    url: '/games/yoddha/index.html',
    cover: '/img/yoddha-cover.svg',
    accent: '#ff8a1f',
    accent2: '#9b1c22',
    tags: ['Fighting', '3D', 'Story', 'Online 1v1'],
    controls: 'Keyboard, touch or gamepad',
    multiplayer: true,
    orientation: 'landscape',
    maxScore: 20000,
  },
  {
    id: 'glassbreaker',
    name: 'GLASSBREAKER',
    subtitle: 'Shatter Everything',
    genre: 'Arcade',
    tagline: 'Smash glass walls, chain combos, chase the high score.',
    description:
      'A fast arcade brick-breaker made of glass. Steer the paddle, keep the steel ball alive and shatter wall after wall of panes. Reinforced glass takes several hits, power-ups split the ball, widen the paddle or turn it into a fireball, and quick chains multiply your points. Race a friend live in a 90-second Versus duel.',
    url: '/games/glassbreaker/index.html',
    cover: '/img/glassbreaker-cover.svg',
    accent: '#4fd8ff',
    accent2: '#7a3cff',
    tags: ['Arcade', 'Casual', 'Versus race'],
    controls: 'Mouse, touch or arrow keys',
    multiplayer: true,
    orientation: 'any',
    maxScore: 2000000,
  },
];
