import {
  buildBoard,
  createEmptyBoard,
  getNeighbors,
  getPreset,
  normalizeCustomConfig,
  toIndex
} from "./board.js";
import { createSeed, dailySeed } from "./rng.js";
import { findSolvableAttempt, getAttemptSeed } from "./solver.js";

export function createGame(options = {}) {
  const config = options.config ? normalizeCustomConfig(options.config) : getPreset(options.presetId);
  const seed = options.seed ?? createSeed(config.id);

  return {
    config,
    seed,
    daily: null,
    // Which variation of the seed made the board; chosen on generation unless given.
    attempt: options.attempt ?? null,
    startIndex: null,
    board: createEmptyBoard(config.rows, config.cols),
    generated: false,
    status: "ready",
    startedAt: null,
    endedAt: null,
    moves: 0,
    flags: 0,
    revealed: 0,
    scansLeft: config.scans,
    lastScanIndex: null
  };
}

// Every player gets the same daily board, so it cannot depend on the first click.
// The centre is opened for them instead, and the clock waits for their first move.
export function createDailyGame(presetId, date = new Date(), attempt = null) {
  const seed = dailySeed(date);
  const game = createGame({ presetId, seed, attempt });
  const { rows, cols } = game.config;
  const startIndex = toIndex(Math.floor(rows / 2), Math.floor(cols / 2), cols);

  return revealSafeRegion({ ...generateBoard(game, startIndex), daily: seed }, startIndex);
}

// Presets never need guessing. Custom fields can be too dense for that, so they stay random.
function generateBoard(game, startIndex) {
  const { rows, cols, mines, custom } = game.config;
  const layout = { rows, cols, mines, safeIndex: startIndex };
  const attempt = custom
    ? 0
    : (game.attempt ?? findSolvableAttempt({ ...layout, seed: game.seed }));

  return {
    ...game,
    attempt,
    startIndex,
    board: buildBoard({ ...layout, seed: getAttemptSeed(game.seed, attempt) }),
    generated: true
  };
}

export function revealCell(game, index, now = Date.now()) {
  if (!canAct(game) || !game.board[index] || game.board[index].flagged) {
    return game;
  }

  let next = cloneGame(game);

  if (!next.generated) {
    next = generateBoard(next, index);
  }

  if (next.board[index].revealed) {
    return game;
  }

  const target = ownCell(next, index);

  if (next.status === "ready") {
    next.status = "playing";
    next.startedAt = now;
  }

  next.moves += 1;
  next.lastScanIndex = null;
  clearScans(next);

  if (target.mine) {
    target.revealed = true;
    target.exploded = true;
    revealAllMines(next);
    next.status = "lost";
    next.endedAt = now;
    return next;
  }

  next = revealSafeRegion(next, index);
  return applyWinIfComplete(next, now);
}

export function toggleFlag(game, index) {
  if (!canAct(game) || !game.board[index] || game.board[index].revealed) {
    return game;
  }

  const next = cloneGame(game);
  const cell = ownCell(next, index);

  if (cell.flagged) {
    cell.flagged = false;
    cell.questioned = true;
    next.flags -= 1;
    next.lastScanIndex = null;
    clearScans(next);
    return next;
  }

  if (cell.questioned) {
    cell.questioned = false;
    next.lastScanIndex = null;
    clearScans(next);
    return next;
  }

  if (next.flags >= next.config.mines) {
    return game;
  }

  cell.flagged = true;
  next.lastScanIndex = null;
  next.flags += 1;
  clearScans(next);
  return next;
}

export function revealAround(game, index, now = Date.now()) {
  if (!canAct(game) || !game.generated) {
    return game;
  }

  const source = game.board[index];

  if (!source?.revealed || source.adjacent === 0) {
    return game;
  }

  const neighbors = getNeighbors(index, game.config.rows, game.config.cols);
  const flags = neighbors.filter((neighborIndex) => game.board[neighborIndex].flagged).length;

  if (flags !== source.adjacent) {
    return game;
  }

  const next = neighbors.reduce((current, neighborIndex) => {
    if (!canAct(current) || current.board[neighborIndex].flagged) {
      return current;
    }

    return revealCell(current, neighborIndex, now);
  }, game);

  // A chord is one click, however many cells it opens.
  return next === game ? game : { ...next, moves: game.moves + 1 };
}

export function scanSafeCell(game) {
  if (game.status !== "playing" || !game.generated || game.scansLeft <= 0) {
    return game;
  }

  const safeCells = game.board.filter(
    (cell) => !cell.mine && !cell.revealed && !cell.flagged && !cell.questioned
  );

  if (safeCells.length === 0) {
    return game;
  }

  const next = cloneGame(game);
  clearScans(next);

  const safest = safeCells
    .map((cell) => ({
      index: cell.index,
      risk: getHiddenNeighborCount(game, cell.index)
    }))
    .sort((left, right) => left.risk - right.risk || left.index - right.index)[0];

  ownCell(next, safest.index).scanned = true;
  next.lastScanIndex = safest.index;
  next.scansLeft -= 1;
  return next;
}

export function getElapsedSeconds(game, now = Date.now()) {
  return Math.floor(getElapsedMs(game, now) / 1000);
}

export function getElapsedMs(game, now = Date.now()) {
  if (game.startedAt == null) {
    return 0;
  }

  return Math.max(0, (game.endedAt ?? now) - game.startedAt);
}

export function getPingsUsed(game) {
  return game.config.scans - game.scansLeft;
}

// Cells are shared between game states, so change one only through ownCell.
// Copying whole boards is too slow for the server, which replays every move.
function cloneGame(game) {
  return { ...game, board: game.board.slice() };
}

function ownCell(game, index) {
  game.board[index] = { ...game.board[index] };
  return game.board[index];
}

function canAct(game) {
  return game.status === "ready" || game.status === "playing";
}

function clearScans(game) {
  for (const cell of game.board) {
    if (cell.scanned) {
      ownCell(game, cell.index).scanned = false;
    }
  }
}

function revealAllMines(game) {
  for (const cell of game.board) {
    if (cell.mine) {
      ownCell(game, cell.index).revealed = true;
    }
  }
}

function revealSafeRegion(game, startIndex) {
  const queue = [startIndex];
  const visited = new Set();

  while (queue.length > 0) {
    const index = queue.shift();

    if (visited.has(index)) {
      continue;
    }

    visited.add(index);

    const cell = game.board[index];

    if (!cell || cell.revealed || cell.flagged || cell.mine) {
      continue;
    }

    ownCell(game, index).revealed = true;
    game.revealed += 1;

    if (cell.adjacent === 0) {
      queue.push(...getNeighbors(index, game.config.rows, game.config.cols));
    }
  }

  return game;
}

function applyWinIfComplete(game, now) {
  const requiredSafeCells = game.config.rows * game.config.cols - game.config.mines;

  if (game.revealed !== requiredSafeCells) {
    return game;
  }

  for (const cell of game.board) {
    if (cell.mine) {
      ownCell(game, cell.index).flagged = true;
    }
  }

  return {
    ...game,
    status: "won",
    endedAt: now,
    flags: game.config.mines
  };
}

function getHiddenNeighborCount(game, index) {
  return getNeighbors(index, game.config.rows, game.config.cols).filter((neighborIndex) => {
    const neighbor = game.board[neighborIndex];
    return !neighbor.revealed && !neighbor.flagged;
  }).length;
}
