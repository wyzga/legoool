// Authoritative 1v1 Match Room for HEJ WISŁA GOOOL! Online (Node.js):
//   - Fixed 60 Hz MatchEngine + ServerSuperDirector simulation
//   - 25 Hz compact state snapshots + immediate event broadcasts
//   - Supports Wisła vs Wisła (home/away) AND Wisła vs any Twierdza club
//   - 40 s reconnect grace window if a player temporarily drops connection (phones lose the line more often)
//   - onResult({ room, quit }) after every match: quit = the team that walked out (reputation.js), or null
//   - ROZWAŁKA online (settings.mayhem; src/game/mayhem.js): 4 na 4 in the glass cage, 2 x 2 min, golden goal,
//     no penalties, no super shots / scuffle / VAR / duels of the normal match (the mode has its own powers).
//     A quick match keeps the mode of its queue; in a private room the host switches it. Only pages that know
//     the mode (the socket said mh: 1) may sit in or watch such a room.
import crypto from 'node:crypto';
import { MatchEngine } from '../src/game/matchEngine.js';
import { RemoteInput } from '../src/game/remoteInput.js';
import { setSidesSwapped } from '../src/game/sides.js';
import { MatchStats } from '../src/game/matchStats.js';
import { CAPTAIN_TUNING, captainRating } from '../src/game/captain.js';
import { pickAutoSquads, MATE_DIFFICULTY } from '../src/game/constants.js';
import { MAYHEM } from '../src/game/mayhem.js';
import { ServerSuperDirector } from './superDirector.js';
import { ServerScuffleDirector } from './scuffleDirector.js';
import { ServerVarDirector } from './varDirector.js';
import { ServerDuelDirector } from './duelDirector.js';
import { trackSequences } from '../src/game/sequenceGap.js';
import { CLUBS } from '../src/fortress/clubs.js';
import { ONLINE_WEATHER_CHOICES, DAYTIME_KINDS, rollWeatherPlan } from '../src/game/weatherRules.js';
import { isOffensiveName } from '../src/net/nameFilter.js';
import { EMOTE_IDS, EMOTE_COOLDOWN_MS } from '../src/ui/onlineEmotes.js';

// what a watching screen (STREFA on TV) gets: the match, not the lobby, rematch votes or seat messages
const SPECTATOR_TYPES = new Set(['match_start', 'state', 'match_forfeit', 'countdown', 'peer_disconnected', 'peer_reconnected']);
// OGLĄDANIE: a watcher who came in with the room's code also follows the lobby, the rematch votes and its own count
// (not the Strefa's TV: it has the venue's board for that)
const WATCHER_TYPES = new Set(['lobby', 'rematch_status', 'peer_left', 'watchers']);
const CLUB_BY_ID = new Map(CLUBS.map((c) => [c.id, c]));

const SIM_HZ = 60;
const SIM_DT = 1 / SIM_HZ;
const SNAPSHOT_INTERVAL_MS = 40; // 25 Hz snapshots
const RECONNECT_GRACE_MS = Math.max(1000, Number(process.env.HWG_RECONNECT_GRACE_MS) || 40000); // env: tests only
const COUNTDOWN_SEC = 2.4;
// A quick match's lobby: each player has PICK_SEC to choose a six (from both seated); then the match starts
// with what they have, the places nobody chose drawn at random (_fillUnpicked: also at any ready-up)
const PICK_SEC = Math.max(1, Number(process.env.HWG_PICK_SEC) || 60); // env: tests only
// Nobody at the controls (AFK): a player still connected but without a move or a button for AFK_IDLE_SEC
// of live play (kick-off, open play, set pieces; not goals, replays, half time or the slow-motion
// sequences) is warned, with the rival told too; AFK_WARN_SEC later without a move the match ends as a
// walkover, like walking out (no records, a strike and the loss in the RANKING for a quick match).
// A hidden tab or a phone screen gone dark (the 'away' message) warns on the first live moment.
const AFK_IDLE_SEC = Math.max(1, Number(process.env.HWG_AFK_IDLE_SEC) || 20); // env: tests only
const AFK_WARN_SEC = Math.max(1, Number(process.env.HWG_AFK_WARN_SEC) || 15);
const AFK_LIVE_PHASES = new Set(['kickoff', 'playing', 'set_piece']);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Symmetrical balanced difficulty for fair PvP (both keepers equal, no AI rubber-banding). Both sides' AI mates:
 * Normalny as it was (MATE_DIFFICULTY: the stronger 0.142 computer is for the rival in matches against it).
 */
const PVP_DIFFICULTY = Object.freeze({
  ...MATE_DIFFICULTY.normal,
  id: 'normal',
  gkSkillBonus: 0,
  redGkSkillBonus: 0,
  gkReactionMult: 1.0,
  aiSpeedMult: 1.0,
  gkLongShotAssist: 0.5, // both humans shoot from range all match: keepers read long shots (ai.js)
});

// Network values: only plain strings / finite numbers are read (String() / Number() on a crafted
// object with a non-function toString / valueOf would throw and take the whole process down).
const txt = (...vals) => {
  for (const v of vals) {
    if (typeof v === 'string' && v) return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return '';
};
// A player's name from the wire: no control characters, no bidi overrides / zero-width marks (they
// reorder or hide the text around the name on the rival's screen), one space between words; cut by
// code points, so never half a surrogate pair. An offensive name (src/net/nameFilter.js) comes back empty,
// so the rival, the ranking and the status page see the default name instead.
const NAME_JUNK = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
export const cleanName = (v, max = 18) => {
  const s = typeof v === 'string' ? Array.from(v.replace(NAME_JUNK, '').replace(/\s+/g, ' ').trim()).slice(0, max).join('').trim() : '';
  return isOffensiveName(s) ? '' : s;
};
// A socket that stopped reading (or a very slow line) must not make the server hold its snapshots
// forever: 25 snapshots a second pile up in memory. Past this it is dropped (it may reconnect).
const MAX_BUFFERED = 1.5 * 1024 * 1024;
const numOr = (v, d) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return d;
};
/** A plain JSON object of at most `max` characters (look / portrait / kit), else undefined. */
const smallObject = (v, max = 4096) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  try {
    return JSON.stringify(v).length <= max ? v : undefined;
  } catch {
    return undefined;
  }
};

function sanitizePlayer(p, fallback) {
  if (!p || typeof p !== 'object') return fallback;
  const fst = fallback?.stats || {};
  const st = p.stats && typeof p.stats === 'object' ? p.stats : fst;
  const look = smallObject(p.look);
  const portrait = smallObject(p.portrait);
  let kit = smallObject(p.kit, 16384);
  if (kit) {
    // a kit's crest is a generated SVG data URL: anything else would make the rival's browser
    // fetch an address of this player's choosing
    kit = { ...kit, id: txt(kit.id, 'kit').slice(0, 48) };
    if (typeof kit.crestUrl !== 'string' || !kit.crestUrl.startsWith('data:image/')) delete kit.crestUrl;
  }
  return {
    id: txt(p.id, fallback?.id, 'p').slice(0, 48),
    name: txt(p.name, fallback?.name, 'Zawodnik').slice(0, 32),
    display: txt(p.display, p.name, fallback?.display, 'Zawodnik').slice(0, 28),
    surname: txt(p.surname, fallback?.surname, 'WISŁA').slice(0, 20),
    number: clamp(numOr(p.number, numOr(fallback?.number, 9)) || 9, 1, 99),
    position: txt(p.position, fallback?.position, 'Pomocnicy').slice(0, 24),
    rating: clamp(numOr(p.rating, numOr(fallback?.rating, 80)) || 80, 55, 92),
    stats: {
      pac: clamp(numOr(st.pac, 76) || 76, 50, 92),
      sho: clamp(numOr(st.sho, 76) || 76, 50, 92),
      pas: clamp(numOr(st.pas, 76) || 76, 50, 92),
      def: clamp(numOr(st.def, 76) || 76, 50, 92),
      gk: clamp(numOr(st.gk, 78) || 78, 50, 92),
    },
    ...(look ? { look } : {}),
    ...(portrait ? { portrait } : {}),
    ...(kit ? { kit } : {}),
  };
}

/**
 * A squad from the lobby: six different real players of the pool (the Wisła roster, or the chosen
 * Twierdza club's squad), picked by slug. Everything about them (names, stats, rating, look, kit)
 * comes from the server's own data, never from the client: no 92-everything squads, and no text of
 * the sender's choosing on the rival's screen. null = refused (the old squad stays).
 */
function sanitizeSquad(squad, fallbackSquad, pool) {
  if (!Array.isArray(squad) || squad.length < 6) return null;
  const seen = new Set();
  const out = [];
  for (let i = 0; i < 6; i++) {
    const p = squad[i];
    const slug = p && typeof p === 'object' && typeof p.slug === 'string' ? p.slug : '';
    const canon = slug ? pool.get(slug) : null;
    if (!canon || seen.has(slug)) return null;
    seen.add(slug);
    // the roster slug stays on the player: the goal event carries it, and WISŁA CARDS (src/cards/catalog.js) find
    // the scorer's card by it (without it no online goal earned a card)
    out.push({
      ...sanitizePlayer(
        { display: canon.display, surname: canon.surname, stats: canon.stats, rating: canon.ovr, look: canon.look, kit: canon.kit },
        fallbackSquad[i]
      ),
      slug: canon.slug,
    });
  }
  return out;
}

/** Reconnect token check without a timing side channel. */
function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !a) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const poolOf = (players) => new Map((players || []).filter((p) => p?.slug).map((p) => [p.slug, p]));
const NONE_PICKED = () => [false, false, false, false, false, false];

/** Numbers of a plain object tree to 2 places (the wire). */
const roundDeep = (v) =>
  typeof v === 'number'
    ? r2(v)
    : Array.isArray(v)
      ? v.map(roundDeep)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundDeep(x)]))
        : v;
const wallBits = (w) => {
  let s = '';
  for (let i = 0; i < w.length; i++) s += w[i] ? '1' : '0';
  return s;
};
/** ROZWAŁKA's snapshot for the wire: each wall as a '1' / '0' string (StateInterpolator.push reads it back). */
function compactMayhem(m) {
  if (!m) return undefined;
  const { walls, ...rest } = m;
  return { ...roundDeep(rest), walls: { red: wallBits(walls.red), blue: wallBits(walls.blue) } };
}

/** What a match is played with: the lobby's settings, or ROZWAŁKA's fixed ones (the same for everybody). */
export const MAYHEM_ONLINE = Object.freeze({ halfDurationSec: 120, goldenGoal: true, shootout: false, weather: 'rain', daytime: 'night' });

function compactState(state, superSnap, tick, scuffleSnap = null, duelSnap = null) {
  return {
    tick,
    phase: state.phase,
    setPieceType: state.setPieceType,
    setPieceTeam: state.setPieceTeam,
    setPiece: state.setPiece,
    spQte: state.spQte, // corner header duel / wall jump QTE (src/game/setPieceQte.js)
    keeperUp: state.keeperUp, // Bramkarz w pole karne: { team, id, ph } | null (src/game/keeperUp.js)
    clockSec: r2(state.clockSec),
    displayClockSec: r2(state.displayClockSec),
    stoppageSec: r2(state.stoppageSec),
    half: state.half,
    halfDurationSec: state.halfDurationSec,
    extraTime: state.extraTime,
    goldenGoal: state.goldenGoal,
    shootout: state.shootout,
    shootoutNext: state.shootoutNext,
    momentum: state.momentum,
    tactics: state.tactics,
    // PRZYWILEJ KORZYŚCI (fouls.js): the HUD's countdown under the scorebug; an older client ignores it
    advantage: state.advantage ? { ...state.advantage, ...(state.advantage.left != null ? { left: r2(state.advantage.left) } : {}) } : null,
    sidesSwapped: state.sidesSwapped,
    attackDir: state.attackDir,
    score: state.score,
    ball: {
      pos: { x: r2(state.ball.pos.x), y: r2(state.ball.pos.y), z: r2(state.ball.pos.z) },
      vel: { x: r2(state.ball.vel.x), y: r2(state.ball.vel.y), z: r2(state.ball.vel.z) },
      radius: state.ball.radius,
      lastTouchTeam: state.ball.lastTouchTeam,
      lastTouchPlayer: state.ball.lastTouchPlayer,
      passTargetId: state.ball.passTargetId,
      curve: r2(state.ball.curve),
      topSpin: r2(state.ball.topSpin),
      shotInFlight: state.ball.shotInFlight,
    },
    players: state.players.map((p) => ({
      id: p.id,
      team: p.team,
      slot: p.slot,
      isGK: p.isGK,
      sentOff: p.sentOff,
      hidden: p.hidden,
      yellowCards: p.yellowCards,
      captain: p.captain || undefined, // OPASKA KAPITANA (only the two with the armband carry it)
      giant: p.giant || undefined, // ROZWAŁKA: OLBRZYM / KLON (only while on)
      scale: p.scale !== 1 ? p.scale : undefined, // ...the „?” crate's big keeper / tiny man
      clone: p.clone || undefined,
      pos: { x: r2(p.pos.x), y: r2(p.pos.y), z: r2(p.pos.z) },
      vel: { x: r2(p.vel.x), y: r2(p.vel.y), z: r2(p.vel.z) },
      yaw: r2(p.yaw),
      speed: r2(p.speed),
      animState: p.animState,
      jockey: p.jockey,
      shield: p.shield || undefined, // ZASTAWIENIE PIŁKI CIAŁEM (shielding.js): the pose (only while on)
      skillMove: p.skillMove, // (also ZAMACH-ZMYŁKA 'fakeshot' and PUŚĆ! 'dummy': same shape, no protocol change)
      aerial: p.aerial,
      animTime: r2(p.animTime),
      kickTimer: r2(p.kickTimer),
      kickKind: p.kickKind ?? null, // which strike (src/game/kickWind.js, playerMesh KICKS)
      kickPower: p.kickPower ?? 0,
      kickContactIn: Math.round((p.kickContactIn || 0) * 1000) / 1000, // wind-up: s until the boot meets it
      kickSeq: p.kickSeq | 0, // his kicks counted: both screens roll the same look of the kick (animLooks.js)
      tackleTimer: r2(p.tackleTimer),
      tackleKind: p.tackleKind,
      stunTimer: r2(p.stunTimer),
      diveDir: p.diveDir,
      diveTimer: r2(p.diveTimer),
      gkPose: p.gkPose,
      gkCalled: p.gkCalled || undefined, // WYJŚCIE BRAMKARZA NA ŻĄDANIE (only while called: "MOJA!" + his ring)
      gkTaunt: p.gkTaunt ? r2(p.gkTaunt.t) : 0,
      croc: p.croc || undefined, // KROKODYL ZA MUREM: { u, s } while he lies behind the wall (only then)
      gkDiveLift: r2(p.gkDiveLift),
      gkDiveTheta: r2(p.gkDiveTheta),
      gkDiveElapsed: r2(p.gkDiveElapsed),
      gkDiveDuration: r2(p.gkDiveDuration),
      gkSave: p.gkSave, // save technique (src/game/gkSaves.js) + its ball height / stretch / last contact
      gkSaveY: r2(p.gkSaveY),
      gkSaveReach: r2(p.gkSaveReach),
      gkSaveSeq: p.gkSaveSeq,
      gkSaveRes: p.gkSaveRes,
      gkSaveSpec: p.gkSaveSpec,
      stamina: r2(p.stamina),
      hasBall: p.hasBall,
      isControlled: p.isControlled,
      isPassTarget: p.isPassTarget,
      oneTwoFor: p.oneTwoFor ?? null, // klepka run for this receiver (playCues.js)
    })),
    controlledIds: state.controlledIds,
    passTargetIds: state.passTargetIds,
    switchHintIds: state.switchHintIds, // PODPOWIEDŹ ZMIANY: whom the switch goes to (playerMesh.js faint ring)
    shotCharges: state.shotCharges,
    shotSweets: state.shotSweets, // IDEALNY MOMENT STRZAŁU window while charging (shotSweetSpot.js)
    passCharges: state.passCharges, // the through ball's power bar (hold W / Y)
    passSweets: state.passSweets,
    scorers: state.scorers,
    cards: state.cards,
    sentOffCount: state.sentOffCount,
    stats: state.stats,
    lastGoal: state.lastGoal,
    paused: state.paused,
    whistleWindDown: r2(state.whistleWindDown),
    fx: state.fx,
    super: superSnap,
    scuffle: scuffleSnap,
    duel: duelSnap, // SAM NA SAM / RATUNEK NA LINII (duelDirector.js)
    mayhem: compactMayhem(state.mayhem), // ROZWAŁKA: walls, meters, crates, the second ball... (absent otherwise)
  };
}

let roomCrashes = 0;

export class MatchRoom {
  constructor({ code, roster, isQuickMatch = false, mayhem = false, venue = null, onEmpty = null, onResult = null, onStart = null, book = null }) {
    this.code = code;
    this.book = book; // the status page's counters (statsBook.js): goals, lines lost and back
    this.matchNo = 0; // matches begun in this room (2+ = a rematch)
    this.goalsSoFar = 0;
    this.onResult = onResult;
    this.onStart = onStart; // a match kicked off (index.js counts the matches played)
    this.roster = roster;
    this.isQuickMatch = isQuickMatch;
    // STREFA (venue.js): { kind: 'league' | 'friendly' | 'cup', tie, evening, locked }. locked: the table's and the
    // cup's fixed settings (both Wisła, 2 x 2 min, clear night, penalties when level); a cup match has no rematch
    this.venue = venue && typeof venue === 'object' ? { ...venue } : null;
    // STREFA on TV (venue.js): screens that only watch; they get the match itself, never the lobby or a seat
    this.spectators = new Set();
    this._startPlayers = null;
    this.onEmpty = onEmpty;
    this.createdAt = Date.now();
    this.lastActivity = Date.now();

    const defaults = pickAutoSquads(roster);
    this.defaultSquads = defaults;
    this._wislaPool = poolOf(roster);

    this.settings = {
      halfDurationSec: 120,
      weather: 'clear',
      daytime: 'night', // 'night' | 'day' (late afternoon) | 'sunset': the look only, the same for both players
      goldenGoal: false,
      shootout: true, // level at the end (after the golden-goal period when that is on): penalties
      blueClubId: null, // null = Wisła Niebiescy (away), else club id from Twierdza Reymonta
      mayhem: Boolean(mayhem) && !this.venue, // ROZWAŁKA (a quick match: its queue's mode; a room: the host's switch)
    };
    this.mayhemOn = false; // the match under way (or just played) is ROZWAŁKA

    this.slots = {
      red: null,
      blue: null,
    };

    this.status = 'lobby'; // 'lobby' | 'countdown' | 'playing' | 'fulltime'
    this.countdownLeft = 0;
    this.tick = 0;
    this._loopTimer = null;
    this._lastStepMs = 0;
    this._accum = 0;
    this._lastSnapshotMs = 0;
    this._pendingEvents = [];

    this.engine = null;
    this.superDirector = null;
    this.matchStats = new MatchStats();
    this._forfeitTimer = null;
    this._disconnectedTeam = null;
    this._summarySent = false;
  }

  get playerCount() {
    return (this.slots.red ? 1 : 0) + (this.slots.blue ? 1 : 0);
  }

  get connectedCount() {
    return (this.slots.red?.connected ? 1 : 0) + (this.slots.blue?.connected ? 1 : 0);
  }

  /**
   * The team whose seat this socket holds right now, or null. index.js resolves every message
   * through this, never a remembered team: seats move (the guest becomes the host when the host
   * leaves the lobby) and a socket that left must not steer whoever takes its old seat.
   */
  teamOf(ws) {
    if (!ws) return null;
    if (this.slots.red?.ws === ws) return 'red';
    if (this.slots.blue?.ws === ws) return 'blue';
    return null;
  }

  /** Idle for too long (lobby / after the match): tell whoever is still here, then close. */
  /** STREFA: the room is no longer needed (a cup match given by walkover / played again): the players go back. */
  closeForVenue(reason = 'settled') {
    for (const team of ['red', 'blue']) {
      const slot = this.slots[team];
      if (!slot?.ws) continue;
      this._send(slot, { type: 'room_closed', reason });
      if (slot.ws._ctx?.room === this) slot.ws._ctx = null;
    }
    this.slots.red = null;
    this.slots.blue = null;
    this.dispose();
  }

  expire() {
    for (const team of ['red', 'blue']) {
      const slot = this.slots[team];
      if (!slot?.ws) continue;
      this._send(slot, { type: 'error', code: 'ROOM_EXPIRED', message: 'Pokój wygasł po dłuższej bezczynności.' });
      if (slot.ws._ctx?.room === this) slot.ws._ctx = null;
    }
    this.dispose();
  }

  addPlayer({ ws, name = 'Kibic', preferredTeam = null, rep = null }) {
    let team = preferredTeam;
    if (!team || this.slots[team]) {
      team = !this.slots.red ? 'red' : !this.slots.blue ? 'blue' : null;
    }
    if (!team) return null;

    const token = crypto.randomBytes(12).toString('hex');
    const slot = {
      team,
      token,
      name: cleanName(name) || (team === 'red' ? 'Gospodarz' : 'Gość'),
      ws,
      connected: true,
      ready: false,
      rematchVote: false,
      mh: Boolean(ws?._mh), // the page knows ROZWAŁKA online
      squad: this.defaultSquads[team].slice(0, 6),
      slugs: this.defaultSquads[team].slice(0, 6).map((p) => p?.slug || ''), // the six by roster slug
      picked: NONE_PICKED(), // which places the player chose (the rest are drawn when the match starts)
      captainSlug: null, // OPASKA KAPITANA: the outfielder with the armband (null: Uryga / the best-rated)
      input: new RemoteInput(),
      idleSec: 0, // AFK: live play seconds without a move or a button
      afkLeft: null, // AFK: seconds left of the warning (null: not warned)
      away: false, // AFK: the tab is hidden / the screen is off
      pingMs: 0,
      dev: ws?._dev || null, // reputation.js: the device and address the seat's results count for
      ip: ws?._ip || '',
      // what the rival sees (index.js seatRep): reliability, RANKING (elo, 1..5 stars, rated games), controller
      rep:
        rep && typeof rep === 'object'
          ? {
              played: rep.played | 0,
              rel: rep.rel == null ? null : rep.rel | 0,
              elo: Number.isFinite(rep.elo) ? Math.round(rep.elo) : null,
              stars: Number.isFinite(rep.stars) ? Math.max(1, Math.min(5, rep.stars | 0)) : null,
              games: rep.games | 0,
              ctl: rep.ctl === 'kb' || rep.ctl === 'pad' || rep.ctl === 'touch' ? rep.ctl : null,
            }
          : null,
    };
    this.slots[team] = slot;
    this.lastActivity = Date.now();
    if (this.slots.red && this.slots.blue) this._armPick();
    this.broadcastLobby();
    return slot;
  }

  reconnectPlayer({ ws, token }) {
    for (const team of ['red', 'blue']) {
      const slot = this.slots[team];
      if (slot && sameToken(slot.token, token)) {
        slot.ws = ws;
        slot.connected = true;
        slot.input.reset();
        slot.away = false;
        this._afkActive(slot);
        this.lastActivity = Date.now();
        if (this._disconnectedTeam === team) {
          this._clearDisconnectPause();
        }
        this._send(slot, {
          type: 'reconnected',
          code: this.code,
          team,
          token,
          status: this.status,
          lobby: this.getLobbySnapshot(),
          squads: { red: this.slots.red?.squad || null, blue: this.slots.blue?.squad || null },
        });
        this.broadcast({ type: 'peer_reconnected', team, name: slot.name });
        if (this.status === 'playing') this._note(() => this.book?.drop(true));
        return slot;
      }
    }
    return null;
  }

  handleDisconnect(team) {
    const slot = this.slots[team];
    if (!slot) return;
    slot.connected = false;
    slot.ws = null;
    slot.input.reset();

    if (this.status === 'lobby' || this.status === 'countdown') {
      this.slots[team] = null;
      this._clearPick();
      if (this.status === 'countdown') {
        this.status = 'lobby';
        this._stopLoop();
      }
      // If host leaves lobby and guest remains, promote guest to red so room stays alive
      if (!this.slots.red && this.slots.blue) {
        this.slots.red = this.slots.blue;
        this.slots.red.team = 'red';
        this.slots.red.ready = false;
        this.slots.blue = null;
        this._send(this.slots.red, { type: 'team_assigned', team: 'red' });
      }
      if (this.playerCount === 0) {
        this.dispose();
        this.onEmpty?.(this.code);
        return;
      }
      this.broadcastLobby();
      return;
    }

    if (this.status === 'playing' && this.engine) {
      if (this.connectedCount === 0) {
        this.dispose();
        this.onEmpty?.(this.code);
        return;
      }
      this._disconnectedTeam = team;
      this._note(() => this.book?.drop(false));
      this.engine.paused = true;
      const deadlineMs = Date.now() + RECONNECT_GRACE_MS;
      this.broadcast({
        type: 'peer_disconnected',
        team,
        name: slot.name,
        graceSec: Math.round(RECONNECT_GRACE_MS / 1000),
        deadlineMs,
      });
      clearTimeout(this._forfeitTimer);
      this._forfeitTimer = setTimeout(() => this._guard(() => this._awardForfeit(team)), RECONNECT_GRACE_MS);
      return;
    }

    if (this.status === 'fulltime') {
      this.broadcast({ type: 'peer_left', team, name: slot.name });
      if (this.connectedCount === 0) {
        this.dispose();
        this.onEmpty?.(this.code);
      }
    }
  }

  _clearDisconnectPause() {
    clearTimeout(this._forfeitTimer);
    this._forfeitTimer = null;
    this._disconnectedTeam = null;
    if (this.engine && this.status === 'playing') {
      this.engine.paused = false;
    }
  }

  /** counted: false = nobody walked out on anybody (the rival had dropped first): no strike, no result. */
  _awardForfeit(droppedTeam, { counted = true, reason = 'left' } = {}) {
    if (this.status !== 'playing' || !this.engine) return;
    const winner = droppedTeam === 'red' ? 'blue' : 'red';
    this._clearDisconnectPause();
    this.engine.phase = 'fulltime';
    this.engine.windDown = null;
    this.engine.paused = false;
    if (this.engine.score[winner] <= this.engine.score[droppedTeam]) {
      this.engine.score[winner] = Math.max(3, this.engine.score[droppedTeam] + 3);
    }
    this.status = 'fulltime';
    const state = this.engine.getState();
    this.broadcast({
      type: 'match_forfeit',
      droppedTeam,
      winner,
      reason, // 'left' (walked out / line lost) | 'afk' (nobody at the controls)
      score: state.score,
      summary: this.matchStats.getSummary(state),
    });
    this._stopLoop();
    if (counted) this._result(droppedTeam);
  }

  /** A status-page counter (statsBook.js): never throws into the room. */
  _note(fn) {
    try {
      fn();
    } catch {
      /* counting must not stop the match */
    }
  }

  /** A match is over: tell index.js who finished it (reputation). Never throws into the room. */
  _result(quit) {
    try {
      this.onResult?.({ room: this, quit });
    } catch (err) {
      console.warn('[online] onResult failed:', err?.message || err);
    }
  }

  leavePlayer(team) {
    const slot = this.slots[team];
    if (!slot) return;
    if (this.status === 'playing') {
      const other = team === 'red' ? 'blue' : 'red';
      slot.connected = false;
      slot.ws = null;
      // the rival's line had dropped and this player gave up waiting: the rival is out, but nobody fled
      if (this._disconnectedTeam === other) this._awardForfeit(other, { counted: false });
      else this._awardForfeit(team);
      this.slots[team] = null;
    } else {
      this.handleDisconnect(team);
    }
  }

  updateLobby(team, msg) {
    const slot = this.slots[team];
    if (!slot || (this.status !== 'lobby' && this.status !== 'countdown')) return;
    this.lastActivity = Date.now();

    const name = cleanName(msg.name);
    if (name) slot.name = name;
    // Guest (blue) can choose Wisła Niebiescy (null) OR any Twierdza club id (before the squad: they come together)
    const locked = Boolean(this.venue?.locked);
    if (team === 'blue' && 'blueClubId' in msg && !locked) {
      this.settings.blueClubId = typeof msg.blueClubId === 'string' && CLUB_BY_ID.has(msg.blueClubId) ? msg.blueClubId : null;
    }
    if (Array.isArray(msg.squad) && msg.squad.length >= 6) {
      const club = team === 'blue' && this.settings.blueClubId ? CLUB_BY_ID.get(this.settings.blueClubId) : null;
      const pool = club ? (club._pool ||= poolOf(club.squad)) : this._wislaPool;
      const squad = sanitizeSquad(msg.squad, this.defaultSquads[team], pool);
      if (squad) {
        slot.squad = squad;
        slot.slugs = msg.squad.slice(0, 6).map((p) => p.slug);
        // (an older client sends no 'picked': its six is a whole choice, a shuffle or a club)
        slot.picked = Array.isArray(msg.picked) ? NONE_PICKED().map((_, i) => Boolean(msg.picked[i])) : NONE_PICKED().map(() => true);
      }
    }
    // OPASKA KAPITANA: a slug of one of my outfielders (or null: the default)
    if ('captain' in msg) {
      const c = msg.captain;
      slot.captainSlug = typeof c === 'string' && slot.slugs.indexOf(c) >= 1 ? c : null;
    }
    // Host (red) controls match settings (duration, weather, goldenGoal, shootout)
    if (team === 'red' && !locked) {
      if ([60, 120, 180].includes(Number(msg.halfDurationSec))) {
        this.settings.halfDurationSec = Number(msg.halfDurationSec);
      }
      if (ONLINE_WEATHER_CHOICES.includes(msg.weather)) {
        this.settings.weather = msg.weather;
      }
      if (DAYTIME_KINDS.includes(msg.daytime)) {
        this.settings.daytime = msg.daytime;
      }
      if (typeof msg.goldenGoal === 'boolean') {
        this.settings.goldenGoal = msg.goldenGoal;
      }
      if (typeof msg.shootout === 'boolean') {
        this.settings.shootout = msg.shootout;
      }
      // ROZWAŁKA: the host's switch in a private room (a quick match keeps the mode of its queue)
      if (typeof msg.mayhem === 'boolean' && !this.isQuickMatch && !this.venue && msg.mayhem !== this.settings.mayhem) {
        if (!msg.mayhem || [this.slots.red, this.slots.blue].every((s) => !s || s.mh)) {
          this.settings.mayhem = msg.mayhem;
          for (const s of [this.slots.red, this.slots.blue]) if (s) s.ready = false; // a new mode: both say "ready" again
        } else {
          this._send(slot, { type: 'error', code: 'RIVAL_OLD', message: 'Rywal ma starszą wersję gry. Rozwałka online ruszy, gdy odświeży stronę.' });
        }
      }
    }
    if (typeof msg.ready === 'boolean') {
      slot.ready = msg.ready;
    }

    this._readyCheck();
    this.broadcastLobby();
  }

  /** Both ready: the places nobody chose are drawn, the countdown runs; one backs out: the lobby again. */
  _readyCheck() {
    if (this.slots.red?.ready && this.slots.blue?.ready) {
      if (this.status !== 'countdown') {
        this._fillUnpicked('red');
        this._fillUnpicked('blue');
        this._clearPick();
        this.status = 'countdown';
        this.countdownLeft = COUNTDOWN_SEC;
        this._startCountdown();
      }
    } else if (this.status === 'countdown') {
      this.status = 'lobby';
      this._stopLoop();
    }
  }

  /** OPASKA KAPITANA: is this slug a keeper (the six on the server carries no position). */
  _isKeeperSlug(team, slug) {
    const club = team === 'blue' && this.settings.blueClubId ? CLUB_BY_ID.get(this.settings.blueClubId) : null;
    const c = (club ? (club._pool ||= poolOf(club.squad)) : this._wislaPool)?.get(slug);
    return Boolean(c?.isGK) || c?.pos === 'Bramkarze';
  }

  /**
   * OPASKA KAPITANA: the slot (1..5) of a seat's captain — the one chosen when he is still in the six (a place
   * the player chose), else Uryga's, else the best-rated outfielder the player chose; null: no place chosen yet
   * (the engine takes the best-rated outfielder of the drawn six, captain.js).
   */
  _captainSlot(team) {
    const slot = this.slots[team];
    if (!slot || !Array.isArray(slot.slugs)) return null;
    // (ROZWAŁKA: one of the four who play, not one of the two who sit out)
    const ok = (i) => i >= 1 && i < 6 && (!this.settings.mayhem || MAYHEM.SLOTS.includes(i)) && (!Array.isArray(slot.picked) || slot.picked[i]);
    const chosen = slot.captainSlug ? slot.slugs.indexOf(slot.captainSlug) : -1;
    if (ok(chosen) && !this._isKeeperSlug(team, slot.captainSlug)) return chosen;
    const ury = slot.slugs.indexOf(CAPTAIN_TUNING.DEFAULT_SLUG);
    if (ok(ury)) return ury;
    const isGk = (i) => this._isKeeperSlug(team, slot.slugs[i]);
    let best = null;
    for (let i = 1; i < 6; i++) {
      const d = slot.squad?.[i];
      if (!ok(i) || !d || isGk(i)) continue;
      if (best == null || captainRating(d) > captainRating(slot.squad[best])) best = i;
    }
    return best;
  }

  /**
   * The places a player did not choose: random players of the pool (a keeper in goal), none twice.
   * (ROZWAŁKA: the lobby offers the four places that play; the two who sit out are always drawn here,
   * unless the whole six came at once: a shuffle or a club's squad.)
   */
  _fillUnpicked(team) {
    const slot = this.slots[team];
    if (!slot || !Array.isArray(slot.picked) || slot.picked.every(Boolean)) return;
    const club = team === 'blue' && this.settings.blueClubId ? CLUB_BY_ID.get(this.settings.blueClubId) : null;
    const pool = club ? (club._pool ||= poolOf(club.squad)) : this._wislaPool;
    const taken = new Set(slot.slugs.filter((s, i) => slot.picked[i] && s));
    const slugs = slot.slugs.slice(0, 6);
    for (let i = 0; i < 6; i++) {
      if (slot.picked[i] && pool.has(slugs[i])) continue;
      const free = [...pool.values()].filter((p) => !taken.has(p.slug));
      const fit = free.filter((p) => Boolean(p.isGK) === (i === 0));
      const from = fit.length ? fit : free;
      if (!from.length) continue;
      const p = from[Math.floor(Math.random() * from.length)];
      slugs[i] = p.slug;
      taken.add(p.slug);
    }
    const squad = sanitizeSquad(slugs.map((slug) => ({ slug })), this.defaultSquads[team], pool);
    if (!squad) return;
    slot.squad = squad;
    slot.slugs = slugs;
    slot.picked = NONE_PICKED().map(() => true);
  }

  /** A quick match with both seated: PICK_SEC to choose, then both are ready (venue rooms keep their rules). */
  _armPick() {
    if (!this.isQuickMatch || this.venue || this.status !== 'lobby' || this._pickTimer) return;
    this.pickDeadline = Date.now() + PICK_SEC * 1000;
    this._pickTimer = setTimeout(() => this._guard(() => this._pickTimeUp()), PICK_SEC * 1000);
  }

  _pickTimeUp() {
    this._pickTimer = null;
    if (this.status !== 'lobby' || !this.slots.red || !this.slots.blue) return;
    this.slots.red.ready = true;
    this.slots.blue.ready = true;
    this._readyCheck();
    this.broadcastLobby();
  }

  _clearPick() {
    clearTimeout(this._pickTimer);
    this._pickTimer = null;
    this.pickDeadline = null;
  }

  voteRematch(team) {
    const slot = this.slots[team];
    if (!slot || this.status !== 'fulltime') return;
    if (this.venue?.kind === 'cup') return; // a cup match is played once
    slot.rematchVote = true;
    this.broadcast({
      type: 'rematch_status',
      votes: {
        red: Boolean(this.slots.red?.rematchVote),
        blue: Boolean(this.slots.blue?.rematchVote),
      },
    });
    if (this.slots.red?.rematchVote && this.slots.blue?.rematchVote) {
      this.slots.red.rematchVote = false;
      this.slots.blue.rematchVote = false;
      this._beginMatch();
    }
  }

  /**
   * SZYBKIE REAKCJE (src/ui/onlineEmotes.js): { type: 'emote', id } from a seat, in the lobby, the match or
   * after it. Only the four fixed ids, one per EMOTE_COOLDOWN_MS per seat (faster ones are dropped quietly,
   * never a disconnect), then to both players. No free text, no effect on the match (nor on AFK: it is not
   * playing). Returns true when it went out.
   */
  sendEmote(team, id, now = Date.now()) {
    const slot = this.slots[team];
    if (!slot || typeof id !== 'string' || !EMOTE_IDS.includes(id)) return false;
    if (Number.isFinite(slot.lastEmoteAt) && now - slot.lastEmoteAt < EMOTE_COOLDOWN_MS) return false;
    slot.lastEmoteAt = now;
    this.broadcast({ type: 'emote', id, team, name: slot.name || '' });
    return true;
  }

  applyInput(team, pkt) {
    const slot = this.slots[team];
    if (!slot) return;
    slot.input.applyPacket(pkt);
    this.lastActivity = Date.now();
    // a move or any button (held or pressed since the last packet): somebody is at the controls
    const p = pkt && typeof pkt === 'object' ? pkt : {};
    if (slot.input.move.active || (Number(p.hold) | 0) !== 0 || (Number(p.edge) | 0) !== 0) this._afkActive(slot);
  }

  /** The tab went hidden (or the phone screen off) / came back: { type: 'away', on }. */
  setAway(team, on) {
    const slot = this.slots[team];
    if (!slot) return;
    slot.away = Boolean(on);
    if (!slot.away) this._afkActive(slot);
  }

  /** The player at these controls did something: the idle clock restarts and a warning is called off. */
  _afkActive(slot) {
    slot.idleSec = 0;
    if (slot.afkLeft == null) return;
    slot.afkLeft = null;
    if (this.status !== 'playing') return;
    this._send(slot, { type: 'afk_clear' });
    const other = this.slots[slot.team === 'red' ? 'blue' : 'red'];
    if (other) this._send(other, { type: 'peer_afk_clear', team: slot.team });
  }

  /** AFK clocks, once per simulation step (real time: slow motion does not stretch them). */
  _afkStep(dt) {
    const eng = this.engine;
    if (!eng || this.status !== 'playing' || eng.paused) return;
    const busy = Boolean(this.superDirector?.active || this.scuffleDirector?.active || this.varDirector?.active || this.duelDirector?.active);
    const live = AFK_LIVE_PHASES.has(eng.phase) && !busy;
    for (const team of ['red', 'blue']) {
      const slot = this.slots[team];
      if (!slot || !slot.connected) continue;
      if (slot.afkLeft != null) {
        // warned: the countdown runs whatever the phase (a goal in the meantime does not stop it)
        slot.afkLeft -= dt;
        if (slot.afkLeft <= 0) {
          const other = this.slots[team === 'red' ? 'blue' : 'red'];
          // both gone: nobody wins, nothing counted
          this._awardForfeit(team, { counted: !(other && other.afkLeft != null), reason: 'afk' });
          return;
        }
        continue;
      }
      if (!live) continue;
      slot.idleSec += dt;
      if (slot.idleSec >= AFK_IDLE_SEC || slot.away) {
        slot.afkLeft = AFK_WARN_SEC;
        const deadlineMs = Date.now() + AFK_WARN_SEC * 1000;
        this._send(slot, { type: 'afk_warn', sec: AFK_WARN_SEC, deadlineMs });
        const other = this.slots[team === 'red' ? 'blue' : 'red'];
        if (other) this._send(other, { type: 'peer_afk', team, name: slot.name, sec: AFK_WARN_SEC, deadlineMs });
      }
    }
  }

  _startCountdown() {
    this._stopLoop();
    this.broadcast({ type: 'countdown', sec: Math.ceil(this.countdownLeft) });
    this._loopTimer = setInterval(
      () =>
        this._guard(() => {
          this.countdownLeft -= 0.2;
          if (this.countdownLeft <= 0) {
            this._stopLoop();
            this._beginMatch();
          }
        }),
      200
    );
  }

  _beginMatch() {
    this._stopLoop();
    this._clearDisconnectPause();
    if (!this.slots.red || !this.slots.blue) {
      this.status = 'lobby';
      this.broadcastLobby();
      return;
    }

    this.status = 'playing';
    const mayhem = Boolean(this.settings.mayhem) && !this.venue;
    this.mayhemOn = mayhem;
    // a watcher on a page that does not know ROZWAŁKA would see a match without walls: out of the stands
    if (mayhem) {
      for (const ws of [...this.spectators]) {
        if (ws._mh) continue;
        this._sendRaw(ws, JSON.stringify({ type: 'spectate_end', code: this.code }));
        this.removeSpectator(ws);
      }
    }
    this.matchNo++;
    this.goalsSoFar = 0;
    try {
      this.onStart?.(this);
    } catch {
      /* counting must not stop the match */
    }
    this.tick = 0;
    this._pendingEvents = [];
    this._summarySent = false;
    for (const slot of [this.slots.red, this.slots.blue]) {
      slot.input.reset();
      slot.idleSec = 0;
      slot.afkLeft = null;
    }
    this.matchStats.reset();

    this.engine = new MatchEngine({
      inputs: { red: this.slots.red.input, blue: this.slots.blue.input },
      humanTeams: ['red', 'blue'],
      onEvent: (evt) => {
        this.matchStats.handleEvent(evt);
        if (!this.mayhemOn) this.superDirector?.handleEvent(evt);
        this.varDirector?.handleEvent(evt); // before the scuffle: a reviewed penalty gets none
        this.scuffleDirector?.handleEvent(evt);
        this._pendingEvents.push(evt);
      },
      onGoal: (goalInfo) => {
        this._pendingEvents.push({ type: 'goal_scored', ...goalInfo });
        this.goalsSoFar++;
        this._note(() => this.book?.onlineGoal(this, goalInfo.team, goalInfo.minute));
      },
    });

    this.superDirector = new ServerSuperDirector({
      engine: this.engine,
      onEvent: (evt) => {
        this.matchStats.handleEvent(evt);
        this._pendingEvents.push(evt);
      },
    });

    // ROZWAŁKA: its own powers run in the engine (mayhem.js). The super director stays for its (idle) snapshot,
    // off the engine's hooks and never stepped; no scuffle, VAR or duels.
    if (mayhem) {
      this.engine.onFullCharge = null;
      this.engine.onSuperTackle = null;
      this.engine.onSuperFreeKick = null;
    }

    // ZWARCIE after a hard foul: both players get USPOKÓJ / ODEPCHNIJ (HWG_SCUFFLE_ALWAYS=1: every foul)
    this.scuffleDirector = mayhem ? null : new ServerScuffleDirector({
      engine: this.engine,
      superDirector: this.superDirector,
      always: process.env.HWG_SCUFFLE_ALWAYS === '1',
      onEvent: (evt) => this._pendingEvents.push(evt),
    });

    // KLOCKOWY VAR: the server reviews some penalties (HWG_VAR_ALWAYS=1: every one)
    this.varDirector = mayhem ? null : new ServerVarDirector({
      engine: this.engine,
      superDirector: this.superDirector,
      chance: process.env.HWG_VAR_ALWAYS === '1' ? 1 : undefined,
    });

    // SAM NA SAM (through on goal: finish vs keeper pick) + RATUNEK NA LINII (ring for the defender)
    this.duelDirector = mayhem ? null : new ServerDuelDirector({
      engine: this.engine,
      onEvent: (evt) => this._pendingEvents.push(evt),
    });

    this.engine.startMatch({
      redSquad: this.slots.red.squad,
      blueSquad: this.slots.blue.squad,
      difficulty: PVP_DIFFICULTY,
      halfDurationSec: mayhem ? MAYHEM_ONLINE.halfDurationSec : this.settings.halfDurationSec,
      goldenGoal: mayhem ? MAYHEM_ONLINE.goldenGoal : this.settings.goldenGoal,
      shootout: mayhem ? MAYHEM_ONLINE.shootout : this.settings.shootout !== false,
      captains: { red: this._captainSlot('red'), blue: this._captainSlot('blue') }, // OPASKA KAPITANA
      mayhem, // ROZWAŁKA (src/game/mayhem.js)
    });

    // Zmienna pogoda: the server rolls when the weather turns (match clock), so both clients change
    // together; a rematch rolls a new evening. The simulation itself plays every weather alike.
    this.weatherPlan = !mayhem && this.settings.weather === 'variable' ? rollWeatherPlan(this.settings.halfDurationSec) : null;

    this._startPlayers = {
      red: { name: this.slots.red.name, squad: this.slots.red.squad },
      blue: { name: this.slots.blue.name, squad: this.slots.blue.squad },
    };
    this.broadcast({
      type: 'match_start',
      code: this.code,
      settings: this._matchSettings(),
      weatherPlan: this.weatherPlan,
      players: this._startPlayers,
      state: compactState(this.engine.getState(), this.superDirector.getSnapshot(), 0),
    });

    this._lastStepMs = Date.now();
    this._lastSnapshotMs = this._lastStepMs;
    this._accum = 0;
    this._loopTimer = setInterval(() => this._guard(() => this._tickLoop()), 16);
  }

  /** The settings the match under way is played with (ROZWAŁKA: its fixed ones over the lobby's). */
  _matchSettings() {
    return this.mayhemOn ? { ...this.settings, ...MAYHEM_ONLINE, mayhem: true } : { ...this.settings, mayhem: false };
  }

  /**
   * Runs a timer callback of this room. Timers fire outside index.js's per-message try / catch: an
   * exception there would be uncaught and stop the whole process, i.e. every match on the server.
   * This room alone is closed instead.
   */
  _guard(fn) {
    try {
      fn();
    } catch (err) {
      this._crash(err);
    }
  }

  /** This room hit an error it cannot recover from: tell both players, drop them, free the room. */
  _crash(err) {
    roomCrashes++;
    if (roomCrashes <= 20 || roomCrashes % 100 === 0) {
      console.warn(`[online] room ${this.code} closed after an error (${roomCrashes}):`, err?.stack || err);
    }
    for (const team of ['red', 'blue']) {
      const slot = this.slots[team];
      const ws = slot?.ws;
      if (!ws) continue;
      this._send(slot, { type: 'error', code: 'ROOM_ERROR', message: 'Błąd serwera w tym meczu. Pokój został zamknięty.' });
      if (ws._ctx?.room === this) ws._ctx = null;
      slot.ws = null;
      slot.connected = false;
      try {
        ws.close(1011, 'room error'); // the client's own "connection lost" path takes it out of the match
      } catch {
        /* already closing */
      }
    }
    this.slots = { red: null, blue: null };
    try {
      this.dispose();
    } catch {
      this._stopLoop();
      this.engine = null;
    }
    this.onEmpty?.(this.code);
  }

  _tickLoop() {
    if (!this.engine || this.status !== 'playing') return;
    const now = Date.now();
    const elapsed = Math.min((now - this._lastStepMs) / 1000, 0.08);
    this._lastStepMs = now;
    this._accum += elapsed;

    let stepped = false;
    let urgent = false;

    while (this._accum >= SIM_DT) {
      this._accum -= SIM_DT;
      stepped = true;
      this.tick += 1;

      this._afkStep(SIM_DT);
      if (this.status !== 'playing') return; // a walkover for nobody at the controls (sent, loop stopped)
      if (!this.engine.paused) {
        // the ends of THIS match (one value for the whole process, sides.js) before the directors act: they run ahead
        // of engine.update, and the last match run may be in its other half (the VAR's free kick at one's own goal)
        setSidesSwapped(this.engine.sidesSwapped);
        this.scuffleDirector?.preStep(SIM_DT); // places the scuffling players before the engine step
        this.varDirector?.preStep(SIM_DT); // the VAR review's clock (holds the penalty meanwhile)
        const busy = Boolean(this.superDirector.active || this.scuffleDirector?.active || this.varDirector?.active);
        // (ROZWAŁKA: no slow-motion sequences, the super director is not stepped)
        const scale = this.mayhemOn ? 1 : this.superDirector.preUpdate() * (this.duelDirector ? this.duelDirector.preStep(SIM_DT, busy) : 1);
        const simDt = SIM_DT * scale;
        this.engine.update(simDt);
        if (!this.mayhemOn) this.superDirector.update(SIM_DT);
        this.duelDirector?.postStep(SIM_DT, simDt);
        // the gap between slow-motion sequences (sequenceGap.js; the SUPER ODBIÓR lunge is not one)
        const sseq = this.superDirector.seq;
        trackSequences(
          this.engine,
          Boolean((sseq && sseq.kind !== 'super_tackle') || this.duelDirector?.active || this.scuffleDirector?.active || this.varDirector?.active)
        );
        const st = this.engine.getState();
        this.matchStats.update(st, simDt);
        if (st.phase === 'fulltime' && !(st.whistleWindDown > 0) && !this._summarySent) {
          this._summarySent = true;
          this.status = 'fulltime';
          urgent = true;
          this._pendingEvents.push({
            type: 'match_complete',
            score: st.score,
            summary: this.matchStats.getSummary(st),
          });
          this._result(null);
          break;
        }
      }
    }

    if (!stepped) return;
    if (this._pendingEvents.length > 0) {
      for (const ev of this._pendingEvents) {
        if (
          ev.type === 'goal_scored' ||
          ev.type === 'goal' ||
          ev.type === 'super_shot_start' ||
          ev.type === 'super_save_qte_start' ||
          ev.type === 'super_fk_wall' || // SUPER RZUT WOLNY: the wall smash and the net, on the frame they happen
          ev.type === 'super_fk_net' ||
          ev.type === 'super_tackle_impact' ||
          ev.type === 'hyper_qte_start' ||
          ev.type === 'duel_start' ||
          ev.type === 'duel_reveal' ||
          ev.type === 'line_clear_start' ||
          ev.type === 'line_clear_grade' ||
          ev.type === 'match_complete'
        ) {
          urgent = true;
          break;
        }
      }
    }

    if (urgent || now - this._lastSnapshotMs >= SNAPSHOT_INTERVAL_MS) {
      this._lastSnapshotMs = now;
      const state = compactState(
        this.engine.getState(),
        this.superDirector.getSnapshot(),
        this.tick,
        this.scuffleDirector?.snapshot() ?? null,
        this.duelDirector?.snapshot() ?? null
      );
      const events = this._pendingEvents.length ? this._pendingEvents.splice(0) : undefined;
      this.broadcast({
        type: 'state',
        t: now,
        s: state,
        ...(events ? { e: events } : {}),
      });
      if (this.status === 'fulltime') {
        this._stopLoop();
      }
    }
  }

  getLobbySnapshot() {
    return {
      code: this.code,
      status: this.status,
      isQuickMatch: this.isQuickMatch,
      venue: this.venue ? { kind: this.venue.kind, tie: this.venue.tie || null, locked: Boolean(this.venue.locked), tour: Boolean(this.venue.tour) } : null,
      settings: { ...this.settings },
      // the quick match's time to pick (ms left when sent; the client counts down from its own clock)
      pickLeftMs: this.pickDeadline && this.status === 'lobby' ? Math.max(0, this.pickDeadline - Date.now()) : null,
      watchers: this.watcherCount, // OGLĄDANIE: how many watch with the room's code
      red: this.slots.red
        ? {
            name: this.slots.red.name,
            connected: this.slots.red.connected,
            ready: this.slots.red.ready,
            squad: this.slots.red.squad,
            slugs: this.slots.red.slugs,
            picked: this.slots.red.picked,
            captain: this._captainSlot('red'), // OPASKA KAPITANA: the armband's slot (null: the best-rated)
            rep: this.slots.red.rep,
          }
        : null,
      blue: this.slots.blue
        ? {
            name: this.slots.blue.name,
            connected: this.slots.blue.connected,
            ready: this.slots.blue.ready,
            squad: this.slots.blue.squad,
            slugs: this.slots.blue.slugs,
            picked: this.slots.blue.picked,
            captain: this._captainSlot('blue'),
            rep: this.slots.blue.rep,
          }
        : null,
    };
  }

  broadcastLobby() {
    this.broadcast({ type: 'lobby', lobby: this.getLobbySnapshot() });
  }

  _send(slot, payload) {
    if (!slot?.ws || slot.ws.readyState !== 1) return;
    if (slot.ws.bufferedAmount > MAX_BUFFERED) return void slot.ws.terminate();
    try {
      slot.ws.send(JSON.stringify(payload));
    } catch {
      /* socket closing */
    }
  }

  /** Watchers who came in with the room's code (OGLĄDANIE; the Strefa's TV screens are not counted). */
  get watcherCount() {
    let n = 0;
    for (const ws of this.spectators) if (ws._watcher) n++;
    return n;
  }

  /** OGLĄDANIE: everyone in the room (players and watchers) hears how many watch. */
  _watchersChanged() {
    this.broadcast({ type: 'watchers', n: this.watcherCount });
  }

  /**
   * A screen that watches this room's match (joining a match under way: from now on): the Strefa's TV, or
   * (watcher: true) somebody who was given the room's code (OGLĄDANIE): it gets the lobby first and waits there.
   */
  addSpectator(ws, { watcher = false } = {}) {
    if (!ws || this.spectators.has(ws)) return;
    this.spectators.add(ws);
    ws._spectating = this;
    ws._watcher = Boolean(watcher);
    if (watcher) this._sendRaw(ws, JSON.stringify({ type: 'watch_joined', code: this.code, lobby: this.getLobbySnapshot() }));
    if (watcher) this._watchersChanged();
    if (this.engine && this._startPlayers && (this.status === 'playing' || this.status === 'fulltime')) {
      this._sendRaw(ws, JSON.stringify({
        type: 'match_start',
        code: this.code,
        spectate: true,
        settings: this._matchSettings(),
        weatherPlan: this.weatherPlan,
        players: this._startPlayers,
        state: compactState(this.engine.getState(), this.superDirector.getSnapshot(), this.tick, this.scuffleDirector?.snapshot() ?? null, this.duelDirector?.snapshot() ?? null),
      }));
    }
  }

  /**
   * A player whose page was reloaded mid-match is back in the seat (reconnectPlayer): the match under way,
   * as a watcher joining now gets it (but as a player: no spectate).
   */
  resendStart(ws) {
    if (!ws || !this.engine || !this._startPlayers || this.status !== 'playing') return false;
    this._sendRaw(ws, JSON.stringify({
      type: 'match_start',
      code: this.code,
      resumed: true,
      settings: this._matchSettings(),
      weatherPlan: this.weatherPlan,
      players: this._startPlayers,
      state: compactState(this.engine.getState(), this.superDirector.getSnapshot(), this.tick, this.scuffleDirector?.snapshot() ?? null, this.duelDirector?.snapshot() ?? null),
    }));
    return true;
  }

  removeSpectator(ws) {
    if (!this.spectators.delete(ws)) return;
    if (ws._spectating === this) ws._spectating = null;
    if (ws._watcher) {
      ws._watcher = false;
      this._watchersChanged();
    }
  }

  _sendRaw(ws, raw) {
    if (!ws || ws.readyState !== 1) return;
    if (ws.bufferedAmount > MAX_BUFFERED) return; // a slow screen skips frames; the players never wait for it
    try {
      ws.send(raw);
    } catch {
      /* ignore */
    }
  }

  broadcast(payload) {
    const raw = JSON.stringify(payload);
    if (this.spectators.size && (SPECTATOR_TYPES.has(payload.type) || WATCHER_TYPES.has(payload.type))) {
      const all = SPECTATOR_TYPES.has(payload.type);
      for (const ws of this.spectators) if (all || ws._watcher) this._sendRaw(ws, raw);
    }
    for (const team of ['red', 'blue']) {
      const ws = this.slots[team]?.ws;
      if (ws && ws.readyState === 1) {
        if (ws.bufferedAmount > MAX_BUFFERED) {
          ws.terminate(); // 'close' follows: the seat is held for a reconnect like any dropped line
          continue;
        }
        try {
          ws.send(raw);
        } catch {
          /* ignore */
        }
      }
    }
  }

  _stopLoop() {
    if (this._loopTimer) {
      clearInterval(this._loopTimer);
      this._loopTimer = null;
    }
  }

  dispose() {
    for (const ws of this.spectators) {
      this._sendRaw(ws, JSON.stringify({ type: 'spectate_end', code: this.code }));
      if (ws._spectating === this) ws._spectating = null;
      ws._watcher = false;
    }
    this.spectators.clear();
    this._stopLoop();
    this._clearPick();
    clearTimeout(this._forfeitTimer);
    this._forfeitTimer = null;
    this.superDirector?.cancel();
    this.scuffleDirector?.cancel();
    this.varDirector?.cancel();
    this.duelDirector?.cancel();
    this.engine = null;
  }
}
