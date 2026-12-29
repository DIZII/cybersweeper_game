import assert from "node:assert/strict";
import test from "node:test";
import { getStats, recordResult } from "../src/game/stats.js";

test("stats track runs, wins and streaks per mode", () => {
  let stats = {};

  for (const won of [true, true, false, true]) {
    stats = recordResult(stats, "preset:scout", won);
  }

  assert.deepEqual(getStats(stats, "preset:scout"), {
    played: 4,
    won: 3,
    streak: 1,
    bestStreak: 2
  });
  assert.equal(getStats(stats, "preset:core").played, 0);
});

test("damaged stored stats fall back to zero", () => {
  assert.equal(getStats({ "preset:scout": { played: "x", won: -1 } }, "preset:scout").played, 0);
});
