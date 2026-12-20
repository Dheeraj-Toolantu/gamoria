// Gamoria platform bridge for Glass Breaker.
// Inside the Gamoria site (in an iframe) each finished run's score is sent to
// the site, which saves it to the player's profile and the leaderboards.
// Outside an iframe it does nothing, so the game also runs on its own.
const embedded = window.parent !== window;

/** Called by RunScreen once a run has ended and been recorded. */
export function reportRun(record) {
  if (!embedded || !record) return;
  const s = record.stats;
  const score = Math.max(0, Math.floor(s.score || 0));
  window.parent.postMessage({ gamoria: 'score', score, mode: 'solo' }, location.origin);
}

export const inGamoria = embedded;
