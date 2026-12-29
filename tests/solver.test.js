import assert from "node:assert/strict";
import test from "node:test";
import { getNeighbors, PRESETS } from "../src/game/board.js";
import { createDailyGame, createGame, revealCell } from "../src/game/engine.js";
import { isSolvable } from "../src/game/solver.js";

const getMines = (game) => game.board.filter((cell) => cell.mine).map((cell) => cell.index);

test("a corner that is a coin flip is not solvable", () => {
  // Both clues in column 2 touch both hidden cells of column 1, so nothing tells them apart.
  assert.equal(isSolvable({ rows: 2, cols: 4, mines: [0], startIndex: 3 }), false);
});

test("counting the errors left can finish a board", () => {
  // The error cuts the row in two; only the count shows the far side is safe.
  assert.equal(isSolvable({ rows: 1, cols: 5, mines: [2], startIndex: 0 }), true);
  assert.equal(isSolvable({ rows: 1, cols: 6, mines: [2, 5], startIndex: 0 }), false);
});

test("overlapping clues are used together", () => {
  // The 1-2-1 pattern: errors sit above both ones.
  const mines = [0, 2];
  assert.equal(isSolvable({ rows: 3, cols: 3, mines, startIndex: 7 }), true);
});

// An independent check: only opens cells that hold in every layout matching the clues.
function finishByProof(game) {
  const { rows, cols } = game.config;
  const known = new Set();
  let current = game;

  while (current.status !== "won") {
    const board = current.board;
    const clues = board.filter((cell) => cell.revealed && cell.adjacent > 0);
    const safe = new Set();
    const knownBefore = known.size;

    for (const clue of clues) {
      const area = clues.filter(
        (other) => Math.abs(other.row - clue.row) <= 2 && Math.abs(other.col - clue.col) <= 2
      );
      for (const other of area) {
        const hidden = [clue, other].map((cell) =>
          getNeighbors(cell.index, rows, cols).filter((index) => !board[index].revealed)
        );
        const cells = [...new Set(hidden.flat())];
        const layouts = [];

        for (let bits = 0; bits < 1 << cells.length; bits += 1) {
          const isError = (index) => (bits >> cells.indexOf(index)) & 1;
          const fits =
            cells.every((index, position) => !known.has(index) || (bits >> position) & 1) &&
            [clue, other].every(
              (cell, side) => hidden[side].reduce((sum, i) => sum + isError(i), 0) === cell.adjacent
            );
          if (fits) layouts.push(bits);
        }

        cells.forEach((index, position) => {
          if (layouts.every((bits) => !((bits >> position) & 1))) safe.add(index);
          if (layouts.every((bits) => (bits >> position) & 1)) known.add(index);
        });
      }
    }

    if (known.size === game.config.mines) {
      board.forEach((cell) => !cell.revealed && !known.has(cell.index) && safe.add(cell.index));
    }

    if (safe.size === 0 && known.size === knownBefore) {
      return false;
    }

    for (const index of safe) {
      current = revealCell(current, index, 2000);
      if (current.status === "lost") return false;
    }
  }

  return true;
}

test("generated presets and dailies can be finished without guessing", () => {
  const games = [];

  for (const presetId of Object.keys(PRESETS)) {
    games.push(createDailyGame(presetId, new Date(2026, 11, 30)));
    for (const start of [0, 40]) {
      games.push(revealCell(createGame({ presetId, seed: `proof-${start}` }), start, 1000));
    }
  }

  for (const game of games) {
    assert.equal(getMines(game).length, game.config.mines);
    assert.equal(finishByProof(game), true, `${game.config.id} ${game.seed}`);
  }
});

test("the same seed and first cell give the same board", () => {
  const play = () => revealCell(createGame({ presetId: "core", seed: "same" }), 100, 1000);
  assert.deepEqual(getMines(play()), getMines(play()));
});
