import { isAliasAllowed } from "../../src/game/aliasFilter.js";
import { PRESETS } from "../../src/game/board.js";
import { getPingsUsed } from "../../src/game/engine.js";
import { normalizeRunnerName, PING_PENALTY_SECONDS } from "../../src/game/leaderboard.js";
import { replayWin } from "../../src/game/replay.js";

const BOARD_SIZE = 10;
const MAX_BODY_BYTES = 200_000;
const DAY_MS = 86_400_000;
// Network delay the player should not pay for. Beyond it the server's clock wins.
const CLOCK_TOLERANCE_MS = 2000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    try {
      const key = request.headers.get("cf-connecting-ip") ?? "local";

      if (env.LIMITER && !(await env.LIMITER.limit({ key })).success) {
        throw new ApiError(429, "too_many_requests");
      }

      return Response.json(await route(request, env.DB), { headers });
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json({ error: error.message }, { status: error.status, headers });
      }

      console.error(error);
      return Response.json({ error: "internal" }, { status: 500, headers });
    }
  },

  // Started daily runs are kept two days, so a second try is still recognised.
  async scheduled(controller, env) {
    await env.DB.prepare("DELETE FROM runs WHERE finished_at IS NULL AND created_at < ?")
      .bind(Date.now() - 2 * DAY_MS)
      .run();
  }
};

async function route(request, db) {
  const url = new URL(request.url);
  const endpoint = `${request.method} ${url.pathname}`;

  if (endpoint === "GET /api/leaderboard") {
    const mode = url.searchParams.get("mode") ?? "";
    parseMode(mode);
    return { entries: await getBoard(db, mode, url.searchParams.get("player") ?? "") };
  }

  if (endpoint === "POST /api/runs") {
    return createRun(db, await readBody(request));
  }

  if (endpoint === "POST /api/runs/start") {
    return startRun(db, await readBody(request));
  }

  if (endpoint === "POST /api/runs/finish") {
    return finishRun(db, await readBody(request));
  }

  throw new ApiError(404, "not_found");
}

async function createRun(db, { mode, player }) {
  const { daily } = parseMode(mode);
  requireId(player);

  if (daily && Math.abs(Date.parse(daily) + DAY_MS / 2 - Date.now()) > 1.5 * DAY_MS) {
    throw new ApiError(400, "daily_closed");
  }

  const id = crypto.randomUUID();
  const seed = crypto.randomUUID();
  await db
    .prepare("INSERT INTO runs (id, player, mode, seed, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, player, mode, seed, Date.now())
    .run();
  return { id, seed };
}

async function startRun(db, { id, player }) {
  requireId(id);
  requireId(player);

  // Only the first daily run a player starts is ranked.
  const run = await db
    .prepare(
      `UPDATE runs SET started_at = ?1, ranked = mode NOT LIKE 'daily-%' OR NOT EXISTS (
         SELECT 1 FROM runs AS other
         WHERE other.player = runs.player AND other.mode = runs.mode AND other.started_at IS NOT NULL
       )
       WHERE id = ?2 AND player = ?3 AND started_at IS NULL
       RETURNING ranked`
    )
    .bind(Date.now(), id, player)
    .first();

  if (!run) {
    throw new ApiError(409, "run_not_open");
  }

  return { ranked: Boolean(run.ranked) };
}

async function finishRun(db, { id, player, name, log, attempt }) {
  const now = Date.now();
  requireId(id);
  requireId(player);
  const runnerName = normalizeRunnerName(String(name ?? "").replace(/[\p{Cc}\p{Cf}]/gu, ""));

  if (!runnerName) {
    throw new ApiError(400, "name_required");
  }

  if (!isAliasAllowed(runnerName)) {
    throw new ApiError(400, "name_not_allowed");
  }

  const run = await db
    .prepare("SELECT * FROM runs WHERE id = ? AND player = ?")
    .bind(id, player)
    .first();

  if (!run?.started_at || run.finished_at) {
    throw new ApiError(409, "run_not_open");
  }

  if (!run.ranked) {
    throw new ApiError(409, "not_first_try");
  }

  const { presetId, daily } = parseMode(run.mode);
  const game = replayWin(
    { presetId, seed: run.seed, dailyDate: daily && new Date(`${daily}T00:00:00`), attempt },
    log
  );

  if (!game) {
    throw new ApiError(422, "invalid_run");
  }

  const claimed = game.endedAt - game.startedAt;
  const measured = now - run.started_at;
  const elapsed = claimed >= measured - CLOCK_TOLERANCE_MS ? claimed : measured;
  const pings = getPingsUsed(game);
  const rankedMs = elapsed + pings * PING_PENALTY_SECONDS * 1000;

  const saved = await db
    .prepare(
      `UPDATE runs SET finished_at = ?, name = ?, ranked_ms = ?, moves = ?, pings = ?
       WHERE id = ? AND finished_at IS NULL`
    )
    .bind(now, runnerName, rankedMs, game.moves, pings, id)
    .run();

  if (saved.meta.changes !== 1) {
    throw new ApiError(409, "run_not_open");
  }

  const { ahead } = await db
    .prepare(
      `SELECT COUNT(DISTINCT player) AS ahead FROM runs
       WHERE mode = ? AND ranked_ms < ? AND player <> ?`
    )
    .bind(run.mode, rankedMs, player)
    .first();

  return { ms: rankedMs, rank: ahead + 1, entries: await getBoard(db, run.mode, player) };
}

// SQLite fills the bare columns from the row that holds MIN(ranked_ms).
async function getBoard(db, mode, player) {
  const { results } = await db
    .prepare(
      `SELECT name, MIN(ranked_ms) AS ms, moves, pings, finished_at, player = ?2 AS mine
       FROM runs WHERE mode = ?1 AND ranked_ms IS NOT NULL
       GROUP BY player ORDER BY ms, finished_at LIMIT ?3`
    )
    .bind(mode, player, BOARD_SIZE)
    .all();

  return results.map(({ name, ms, moves, pings, mine }) => ({
    name,
    ms,
    moves,
    pings,
    mine: Boolean(mine)
  }));
}

function parseMode(mode) {
  const match = /^(?:preset|daily-(\d{4}-\d{2}-\d{2})):([a-z]+)$/.exec(mode);

  if (
    !match ||
    !Object.hasOwn(PRESETS, match[2]) ||
    (match[1] && Number.isNaN(Date.parse(match[1])))
  ) {
    throw new ApiError(400, "unknown_mode");
  }

  return { daily: match[1] ?? null, presetId: match[2] };
}

function requireId(value) {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new ApiError(400, "bad_id");
  }
}

async function readBody(request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    throw new ApiError(413, "too_large");
  }

  const text = await request.text();

  if (text.length > MAX_BODY_BYTES) {
    throw new ApiError(413, "too_large");
  }

  try {
    const body = JSON.parse(text);

    if (body && typeof body === "object") {
      return body;
    }
  } catch {
    // Reported below.
  }

  throw new ApiError(400, "bad_json");
}

function corsHeaders(request, env) {
  const origin = request.headers.get("origin");
  const headers = { vary: "origin", "cache-control": "no-store" };

  if (origin && env.ALLOWED_ORIGINS.split(",").includes(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-methods"] = "GET, POST";
    headers["access-control-allow-headers"] = "content-type";
    headers["access-control-max-age"] = "86400";
  }

  return headers;
}
