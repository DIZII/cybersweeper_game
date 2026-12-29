import assert from "node:assert/strict";
import test from "node:test";
import { createDailyGame, createGame } from "../src/game/engine.js";
import { applyMove, replayWin } from "../src/game/replay.js";

function playToWin(start) {
  let game = start;
  const log = [];
  const move = (type, index) => {
    const now = 1000 + log.length * 100;
    game = applyMove(game, type, index, now);
    log.push([type, index, game.startedAt == null ? 0 : now - game.startedAt]);
  };

  if (!game.generated) {
    move("r", 40);
  }

  while (game.status !== "won") {
    move("r", game.board.find((cell) => !cell.mine && !cell.revealed).index);
  }

  return { game, log };
}

test("a real won run replays to the same result", () => {
  const { game, log } = playToWin(createGame({ presetId: "scout", seed: "replay" }));
  const replayed = replayWin({ presetId: "scout", seed: "replay" }, log);

  assert.equal(replayed.moves, game.moves);
  assert.equal(replayed.endedAt - replayed.startedAt, game.endedAt - game.startedAt);
});

test("a daily run replays from its date", () => {
  const dailyDate = new Date(2026, 11, 30);
  const { log } = playToWin(createDailyGame("scout", dailyDate));

  assert.equal(replayWin({ presetId: "scout", dailyDate }, log).status, "won");
});

test("faked runs are rejected", () => {
  const run = { presetId: "scout", seed: "replay" };
  const { log } = playToWin(createGame(run));

  assert.equal(replayWin(run, []), null, "empty");
  assert.equal(replayWin(run, log.slice(0, -1)), null, "unfinished");
  assert.equal(replayWin({ ...run, seed: "other" }, log), null, "another board");
  assert.equal(replayWin(run, [log[0], ...log]), null, "repeated move");
  assert.equal(replayWin(run, [...log.slice(0, -1), ["r", log.at(-1)[1], -5]]), null, "time going back");
  assert.equal(replayWin(run, [["r", 9999, 0]]), null, "outside the board");
  assert.equal(replayWin(run, "junk"), null, "not a log");
});

test("a move never changes the state before it", () => {
  const before = applyMove(createGame({ presetId: "scout", seed: "pure" }), "r", 40, 1000);
  const snapshot = structuredClone(before);

  for (const cell of before.board) {
    applyMove(before, "r", cell.index, 2000);
    applyMove(before, "f", cell.index, 2000);
  }
  applyMove(applyMove(before, "s", 0, 2000), "f", 0, 2000);

  assert.deepEqual(before, snapshot);
});
