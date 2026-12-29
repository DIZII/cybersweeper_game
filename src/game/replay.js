import { createDailyGame, createGame, revealAround, revealCell, scanSafeCell, toggleFlag } from "./engine.js";
import { isSolvable, MAX_ATTEMPTS } from "./solver.js";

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
// The client says which seed variation it played: checking one is cheap, while
// searching for it again could exceed the server's time limit.
export function replayWin({ presetId, seed, dailyDate, attempt }, log) {
  if (!Number.isInteger(attempt) || attempt < 0 || attempt >= MAX_ATTEMPTS) {
    return null;
  }

  if (!Array.isArray(log) || log.length === 0 || log.length > MAX_LOG_LENGTH) {
    return null;
  }

  let game = dailyDate
    ? createDailyGame(presetId, dailyDate, attempt)
    : createGame({ presetId, seed, attempt });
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

  return game.status === "won" && hasSolvableBoard(game) ? game : null;
}

function hasSolvableBoard({ board, config, startIndex }) {
  return isSolvable({
    rows: config.rows,
    cols: config.cols,
    mines: board.filter((cell) => cell.mine).map((cell) => cell.index),
    startIndex
  });
}
