import { createDailyGame, createGame, revealAround, revealCell, scanSafeCell, toggleFlag } from "./engine.js";

export const MOVES = Object.freeze({
  reveal: "r",
  chord: "c",
  flag: "f",
  scan: "s"
});

const MAX_LOG_LENGTH = 5000;

export function applyMove(game, type, index, now) {
  switch (type) {
    case MOVES.reveal:
      return revealCell(game, index, now);
    case MOVES.chord:
      return revealAround(game, index, now);
    case MOVES.flag:
      return toggleFlag(game, index);
    case MOVES.scan:
      return scanSafeCell(game);
    default:
      return game;
  }
}

// Plays a log of [type, cell index, milliseconds since the first move] and
// returns the finished game, or null when the log is not a real, won run.
export function replayWin({ presetId, seed, dailyDate }, log) {
  if (!Array.isArray(log) || log.length === 0 || log.length > MAX_LOG_LENGTH) {
    return null;
  }

  let game = dailyDate ? createDailyGame(presetId, dailyDate) : createGame({ presetId, seed });
  let previousTime = 0;

  for (const entry of log) {
    if (!Array.isArray(entry)) {
      return null;
    }

    const [type, index, time] = entry;

    if (!Number.isInteger(index) || !Number.isInteger(time) || time < previousTime) {
      return null;
    }

    const next = applyMove(game, type, index, time);

    // The client logs only moves that changed something.
    if (next === game) {
      return null;
    }

    game = next;
    previousTime = time;
  }

  return game.status === "won" ? game : null;
}
