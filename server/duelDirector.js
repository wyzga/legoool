// SAM NA SAM + RATUNEK NA LINII online (server-authoritative). The rules are the offline ones
// (src/game/oneOnOneCore.js, src/game/lineClearCore.js); here both sides are human:
//   - SAM NA SAM: whichever side is through on goal picks the finish, the other side's player picks for
//     his keeper (S / A / W — pad A / B / Y, touch PODANIE / LOB / PRZEZ or a tap on the panel). The picks
//     stay secret until both are in (or the window is over); the snapshot only says who has locked.
//   - RATUNEK NA LINII: the defending side's player gets the ring (shoot / lob = his tackle buttons).
//     The grade forgives NET_TUNING.PRESS_LAG (the ring he sees is ~ that late, the press arrives late).
// Presses come from RemoteInput.consumeSuperActions() (MatchEngine.update eats the other latch first), read
// only while a side still has to press and flushed when a window opens, so an old press never counts.
//
// room.js: preStep(SIM_DT, busy) -> time scale (x the super director's), engine.update, postStep(SIM_DT,
// simDt), snapshot() into compactState as `duel`, events (duel_* / line_clear_*) go out with the state.
import { OneOnOneCore } from '../src/game/oneOnOneCore.js';
import { LineClearCore } from '../src/game/lineClearCore.js';
import { choicePressed } from '../src/game/superShotPaths.js';

export const NET_TUNING = Object.freeze({
  PRESS_LAG: 0.1, // s: snapshot interpolation (~55 ms) + the press's trip to the server
  EXTRA_CHOOSE: 0.15, // s more for the SAM NA SAM picks online
});

const TEAMS = ['red', 'blue'];

export class ServerDuelDirector {
  /**
   * @param {{ engine: import('../src/game/matchEngine.js').MatchEngine, onEvent?: (evt: any) => void,
   *   pingSec?: (team: string) => number }} opts
   */
  constructor({ engine, onEvent = null, pingSec = null }) {
    this.engine = engine;
    this.onEvent = onEvent;
    this.pingSec = pingSec;
    this.one = new OneOnOneCore({
      engine,
      humans: TEAMS,
      hooks: {
        onStart: (s) => {
          s.extraSec = NET_TUNING.EXTRA_CHOOSE;
          this._flush(s.team);
          this._flush(s.defTeam);
          this._emit({ type: 'duel_start', team: s.team, defTeam: s.defTeam, attackerId: s.attackerId, gkId: s.gkId, id: s.id });
        },
        onPick: (team, role) => this._emit({ type: 'duel_pick', team, role }),
        onReveal: (s) =>
          this._emit({ type: 'duel_reveal', team: s.team, attack: s.attack, keep: s.keep, autoA: s.autoAttack, autoK: s.autoKeep }),
        onResult: (s, result) =>
          this._emit({
            type: 'duel_result',
            result,
            team: s.team,
            defTeam: s.defTeam,
            attack: s.attack,
            keep: s.keep,
            attackerId: s.attackerId,
            gkId: s.gkId,
          }),
      },
    });
    this.line = new LineClearCore({
      engine,
      humans: TEAMS,
      aiClears: false,
      lagSec: (team) => NET_TUNING.PRESS_LAG + (this.pingSec?.(team) || 0),
      hooks: {
        onStart: (s) => {
          this._flush(s.team);
          this._emit({ type: 'line_clear_start', team: s.team, defenderId: s.defenderId, id: s.id });
        },
        onGrade: (s) => this._emit({ type: 'line_clear_grade', team: s.team, grade: s.grade }),
        onResult: (s, result) => this._emit({ type: 'line_clear_result', team: s.team, result, defenderId: s.defenderId }),
      },
    });
  }

  get active() {
    return this.one.active || this.line.active;
  }

  _emit(evt) {
    this.onEvent?.(evt);
  }

  _flush(team) {
    this.engine.getInput?.(team)?.consumeSuperActions?.();
  }

  /** Real dt, before engine.update. Returns the time scale for this step. */
  preStep(realDt, busy = false) {
    for (const team of TEAMS) {
      const oneWait = this.one.waitingFor(team);
      const lineWait = this.line.waitingFor(team);
      if (!oneWait && !lineWait) continue;
      const a = this.engine.getInput?.(team)?.consumeSuperActions?.() || {};
      if (oneWait) {
        const i = choicePressed(a, 3);
        if (i >= 0) this.one.choose(team, i);
      }
      if (lineWait && (a.shootPressed || a.lobPressed)) this.line.press(team);
    }
    const s1 = this.one.preStep(realDt, busy || this.line.active);
    const s2 = this.line.preStep(realDt, busy || this.one.active);
    return s1 * s2;
  }

  /** After engine.update: real dt and the game dt of that step. */
  postStep(realDt, simDt) {
    this.one.postStep(realDt, simDt);
    this.line.postStep(realDt, simDt);
  }

  snapshot() {
    return this.one.snapshot() || this.line.snapshot() || null;
  }

  resetMatch() {
    this.one.resetMatch();
    this.line.resetMatch();
  }

  cancel() {
    this.one.cancel();
    this.line.cancel();
  }
}
