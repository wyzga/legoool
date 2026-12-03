// KLOCKOWY VAR online (server-authoritative). The review is varCore.js (the same as offline): the server
// decides whether a penalty is reviewed and what the call is, holds the restart, and the core's events
// ('var_check' … 'var_end') go out with the state so both clients play the same review (game/varReview.js
// in online mode: cameras, the VAR feed from their own recording, the call). Nobody can skip it here (it is
// short); a client may only cut its own replay short. Online clients play the foul without the slow-mo
// close-up, so the review starts a short beat after the whistle.
// room.js: handleEvent(evt) for every engine event BEFORE the scuffle director (a reviewed foul gets no
// scuffle: ScuffleCore leaves it alone while engine.varHold is set), preStep(realDt) before engine.update.
import { VarCore, VAR_TUNING } from '../src/game/varCore.js';

const TEAMS = ['red', 'blue'];

export class ServerVarDirector {
  /**
   * @param {{ engine: import('../src/game/matchEngine.js').MatchEngine, superDirector?: any, chance?: number }} opts
   */
  constructor({ engine, superDirector = null, chance = VAR_TUNING.CHANCE }) {
    this.engine = engine;
    this.superDirector = superDirector;
    this.core = new VarCore({ engine, chance });
  }

  get active() {
    return this.core.phase !== 'idle';
  }

  handleEvent(evt) {
    return this.core.handleEvent(evt);
  }

  /** Real seconds, before engine.update. */
  preStep(dt) {
    const core = this.core;
    if (core.phase === 'idle') return;
    // the engine leaves the buttons alone while it holds the restart: presses from the review don't
    // carry over to the penalty
    for (const team of TEAMS) {
      const inp = this.engine.getInput?.(team);
      inp?.consumeActions?.();
      inp?.consumeSuperActions?.();
    }
    if (core.phase === 'armed') {
      core.tickArmed(dt, Boolean(this.superDirector?.active), VAR_TUNING.NET_START_DELAY);
      return;
    }
    core.step(Math.min(dt, 0.05));
  }

  cancel() {
    this.core.cancel();
  }
}
