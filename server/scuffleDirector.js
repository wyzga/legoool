// ZWARCIE online (server-authoritative). The rules are scuffleCore.js + scuffleRhythm.js (the same as
// offline); here both sides are human and play RYTMICZNA PRZEPYCHANKA against each other in real time:
//   - USPOKÓJ (HOLD pass: S / pad A / touch / the panel; RemoteInput HOLD_PASS): the composure meter;
//   - ODEPCHNIJ (shoot presses: D / Space / pad X / touch) on the beat: the shove meter; full: that
//     player's man shoves a rival — a yellow card for him and +1 SUPER ODBIÓR shield for that side
//     (ServerSuperDirector).
// The beat runs on the server's clock (the core's t, in the snapshot as `bt`; the clients run their pulse
// ahead of the snapshot by their one-way latency). A press is judged at its arrival time minus the
// one-way latency the client reports in its input packets (`lat`, ms; capped) and with a slightly wider
// window (NET_SLACK).
// Online clients play the foul without the slow-mo close-up, so the scuffle starts a short beat after the
// whistle. room.js: handleEvent(evt) for every engine event, preStep(realDt) before engine.update,
// snapshot() into compactState as `scuffle`, events go out with the state.
import { ScuffleCore } from '../src/game/scuffleCore.js';
import { RHYTHM_TUNING } from '../src/game/scuffleRhythm.js';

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
        onBeat: (team, grade) => this._emit({ type: 'scuffle_beat', team, grade }),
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
    const step = Math.min(dt, 0.05);
    let inputs = null;
    if (core.choosing) inputs = {};
    for (const team of TEAMS) {
      const p = this._presses(team);
      if (!inputs) continue;
      const inp = this.engine.getInput?.(team);
      inputs[team] = {
        shove: p.shove,
        // arrived during the last tick (half of it on average), sent one-way latency ago
        lag: this._latency(inp) + step * 0.5,
        slack: RHYTHM_TUNING.NET_SLACK,
        calmEdge: p.calm,
        held: Boolean(inp?.isPassHeld?.()),
      };
    }
    // the duel judges and decides (a full shove meter beats a full composure meter in the same tick)
    core.step(step, inputs);
  }

  /** One-way latency (s) the side's client reports in its packets (`lat`, ms), capped. */
  _latency(inp) {
    const ms = inp?.latMs;
    const s = typeof ms === 'number' && Number.isFinite(ms) ? ms / 1000 : RHYTHM_TUNING.NET_LAT_DEFAULT;
    return Math.max(0, Math.min(RHYTHM_TUNING.NET_LAT_MAX, s));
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
