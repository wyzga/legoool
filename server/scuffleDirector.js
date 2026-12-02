// ZWARCIE online (server-authoritative). The rules are scuffleCore.js (the same as offline); here both
// sides are human and both get the choice:
//   - USPOKÓJ (pass: S / pad A / touch): every press of either player cools the heat;
//   - ODEPCHNIJ (shoot: D / Space / pad X / touch): that player's man shoves a rival — a yellow card for
//     him and +1 SUPER ODBIÓR shield for that side (ServerSuperDirector). The first shove ends the choice.
// Online clients play the foul without the slow-mo close-up, so the scuffle starts a short beat after the
// whistle. room.js: handleEvent(evt) for every engine event, preStep(realDt) before engine.update,
// snapshot() into compactState as `scuffle`, events go out with the state.
import { ScuffleCore } from '../src/game/scuffleCore.js';

export const SCUFFLE_NET_TUNING = Object.freeze({
  START_DELAY: 1.1, // real s after the foul (the whistle and the referee's run)
});

const TEAMS = ['red', 'blue'];

export class ServerScuffleDirector {
  /**
   * @param {{ engine: import('../src/game/matchEngine.js').MatchEngine, superDirector?: any,
   *   onEvent?: (evt: any) => void, always?: boolean }} opts
   */
  constructor({ engine, superDirector = null, onEvent = null, always = false }) {
    this.engine = engine;
    this.superDirector = superDirector;
    this.onEvent = onEvent;
    this.core = new ScuffleCore({
      engine,
      humans: TEAMS,
      always,
      hooks: {
        onStart: () => {
          // presses from before the scuffle don't count
          for (const team of TEAMS) this._presses(team);
          this._emit({ type: 'scuffle_start', center: { ...this.core.center } });
        },
        onCalm: (team) => this._emit({ type: 'scuffle_calm', team }),
        onShove: (team) => this._emit({ type: 'scuffle_shove', team }),
        onShoveHit: (team) => this._emit({ type: 'scuffle_hit', team }),
        onEnd: (info) => this._onEnd(info),
      },
    });
  }

  get active() {
    return this.core.active;
  }

  _emit(evt) {
    this.onEvent?.(evt);
  }

  /** Both latches of a side's RemoteInput: what was pressed since the last call. */
  _presses(team) {
    const inp = this.engine.getInput?.(team);
    if (!inp) return {};
    const a = inp.consumeActions?.() || {};
    const b = inp.consumeSuperActions?.() || {};
    return {
      calm: Boolean(a.passPressed || b.passPressed),
      shove: Boolean(a.shootPressed || b.shootPressed),
    };
  }

  handleEvent(evt) {
    if (evt?.type === 'foul') this.core.handleEvent(evt);
  }

  /** Real seconds, before engine.update (places the players for this step). */
  preStep(dt) {
    const core = this.core;
    if (core.phase === 'idle') return;
    if (core.phase === 'armed') {
      core.tickArmed(dt, Boolean(this.superDirector?.active), SCUFFLE_NET_TUNING.START_DELAY);
      return;
    }
    // the engine leaves the buttons alone while it holds the restart: read them here, both sides
    const pressed = {};
    for (const team of TEAMS) pressed[team] = this._presses(team);
    if (core.choosing) {
      // a shove beats any calming in the same tick; both shoving in the same tick: a coin toss
      const shovers = TEAMS.filter((t) => pressed[t].shove);
      if (shovers.length) {
        if (shovers.length > 1) shovers.sort(() => Math.random() - 0.5);
        core.shove(shovers[0]);
      } else {
        for (const team of TEAMS) if (pressed[team].calm) core.calm(team);
      }
    }
    core.step(Math.min(dt, 0.05));
  }

  _onEnd(info) {
    if (info.outcome === 'shove' && info.booking && info.team) this.superDirector?._awardShield?.(info.team);
    this._emit({
      type: 'scuffle_end',
      outcome: info.outcome,
      team: info.team,
      card: info.booking?.card || null,
      playerId: info.playerId ?? null,
      booked: info.booked || 0,
    });
  }

  snapshot() {
    return this.core.snapshot();
  }

  cancel() {
    this.core.cancel();
  }
}
