// Entry point of the web port (replaces MainActivity): loads the fonts, the
// saved profile and the audio, then starts the view on the splash screen.
import { Game, GameView } from './engine/Engine.js';
import { Theme } from './ui/Theme.js';
import { SaveManager } from './data/Save.js';
import { AudioManager } from './audio/Audio.js';
import { SplashScreen } from './screens/Home.js';

async function loadFonts() {
  const faces = [
    new FontFace('Oswald', 'url(fonts/Oswald.ttf)', { weight: '200 700' }),
    new FontFace('Nunito', 'url(fonts/Nunito.ttf)', { weight: '200 1000' }),
  ];
  await Promise.all(faces.map(async (f) => { try { document.fonts.add(await f.load()); } catch (e) { console.warn('font', e); } }));
}

async function start() {
  await loadFonts();
  Theme.init();
  if (!Game.initialised) {
    Game.saves = new SaveManager();
    Game.profile = Game.saves.load();
    Game.audio = new AudioManager();
    Game.initialised = true;
  }
  Game.applySettings();
  const view = new GameView(document.getElementById('game'), new SplashScreen());
  Game.view = view;
  document.getElementById('boot')?.remove();

  // Leaving the tab pauses the run and saves, like onPause on Android.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { view.pause(); Game.audio.pause(); Game.save(); }
    else Game.audio.resume();
  });
  addEventListener('pagehide', () => Game.save());
  // Escape is the back button.
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'p' || e.key === 'P') { e.preventDefault(); view.back(); return; }
    const sc = view.current();
    if (!e.repeat && sc.key && sc.key(e.key)) e.preventDefault();
  });
  window.__glassrunner = Game;
}

start().catch((e) => {
  console.error(e);
  const b = document.getElementById('boot'); if (b) b.textContent = 'Could not start the game. Please reload.';
});
