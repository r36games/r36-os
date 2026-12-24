// Checked-against: every ultra-game.json in games/ (names in capitals), the names on r36sgames.com and in the desktop app. 23 Dec 2026.
// A GAME'S NAME AS PEOPLE READ IT, the same everywhere: GLAM TO SLAM is Glam to Slam, BLACKLINE is Blackline, the game with the id duskwing is Paper Wing.
const SMALL = /^(a|an|and|at|in|of|on|or|the|to)$/i, RENAMED = {DUSKWING: 'Paper Wing'};
export const title = n => { n = String(n || ''); if (RENAMED[n.toUpperCase()]) return RENAMED[n.toUpperCase()]; if (n !== n.toUpperCase() || !/[A-Z]{3}/.test(n)) return n;
  return n.split(' ').map((w, i) => /\d/.test(w) || /^(BMX|R36S?|II|III|IV|3D|2D)$/.test(w) ? w : i && SMALL.test(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()).join(' '); };
