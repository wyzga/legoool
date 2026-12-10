// Offensive nicknames (hate speech, slurs, heavy vulgarity): the server refuses them, so the rival, the
// online ranking and the status page never show them, and the online screen tells the player why.
// Shared by the game and the server (server/room.js imports it).
//
// The check runs on a squashed form of the name: lower case, Polish letters without their marks,
// look-alike digits and signs read as letters (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s), everything that
// is not a letter dropped ("j e b a ć", "J.E.B.A.C" and "jebać" are the same), and once more with
// repeated letters folded ("kuuurwa"). A root anywhere in that string marks the name. A few short roots
// that two harmless words can spell together ("Krzychu Jr" → "krzychujr") count only inside one word.

const ROOTS = [
  // hate: antisemitic, racist, nazi, homophobic and ethnic slurs
  'zyd', 'hitler', 'nazis', 'naziz', 'siegheil', 'swastyk', 'auschwitz', 'holocaust', 'kkk',
  'nigg', 'czarnuch', 'ciapat', 'ukrop', 'pedal', 'ciota', 'cwel', 'faggot',
  // heavy vulgarity (Polish and English)
  'jeb', 'jbc', 'kurw', 'qrw', 'kurew', 'pierdol', 'pierdal', 'pizd', 'kutas', 'cipa', 'cipk',
  'dziwk', 'szmat', 'hwdp', 'fuck', 'cunt', 'whore', 'slut', 'retard',
];
const WORD_ROOTS = ['huj'];
// digit codes read as they are, before look-alikes become letters
const CODES = ['1488', '14 88'];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i' };

const squash = (s) =>
  s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[0134578@$!|]/g, (c) => LEET[c])
    .replace(/[^a-z]/g, '');

/** True when the name holds hate speech, a slur or heavy vulgarity (any spelling trick above). */
export function isOffensiveName(name) {
  if (typeof name !== 'string' || !name.trim()) return false;
  const raw = name.toLowerCase();
  if (CODES.some((c) => raw.includes(c))) return true;
  const hit = (s, roots) => {
    const a = squash(s);
    const b = a.replace(/(.)\1+/g, '$1');
    return roots.some((r) => a.includes(r) || b.includes(r));
  };
  return hit(name, ROOTS) || name.split(/[\s._\-]+/).some((w) => hit(w, WORD_ROOTS));
}
