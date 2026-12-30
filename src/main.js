import { ONLINE_API_URL } from "./config.js";
import { PRESETS, normalizeCustomConfig } from "./game/board.js";
import {
  createDailyGame,
  createGame,
  getElapsedMs,
  getElapsedSeconds
} from "./game/engine.js";
import { createSeed } from "./game/rng.js";
import {
  addLeaderboardEntry,
  createLeaderboardEntry,
  getGameModeKey,
  getGameModeLabel,
  normalizeRunnerName
} from "./game/leaderboard.js";
import { applyMove, MOVES } from "./game/replay.js";
import { getStats, recordResult } from "./game/stats.js";
import { createOnlineClient, parsePlayerKey } from "./net/online.js";
import { mountGame } from "./ui/gameView.js";

const PRESET_STORAGE_KEY = "cipher-sweeper-preset";
const FIELD_MODE_STORAGE_KEY = "cipher-sweeper-field-mode";
const CUSTOM_CONFIG_STORAGE_KEY = "cipher-sweeper-custom-config";
const BOARD_SCALE_STORAGE_KEY = "cipher-sweeper-board-scale";
const LEADERBOARD_STORAGE_KEY = "cipher-sweeper-leaderboards";
const STATS_STORAGE_KEY = "cipher-sweeper-stats";
const DAILY_ATTEMPTS_STORAGE_KEY = "cipher-sweeper-daily-attempts";
const RUNNER_NAME_STORAGE_KEY = "cipher-sweeper-runner-name";
const PLAYER_KEY_STORAGE_KEY = "cipher-sweeper-player-key";
const MUSIC_TRACK_STORAGE_KEY = "cipher-sweeper-music-track";
const MUSIC_VOLUME_STORAGE_KEY = "cipher-sweeper-music-volume";
const DEFAULT_MUSIC_VOLUME = 20;
const BOARD_SCALES = new Set(["auto", "compact", "standard", "large"]);
const MUSIC_TRACKS = [
  {
    id: "glory",
    label: "GLORY",
    src: "assets/music/glory.mp3"
  },
  {
    id: "extreme",
    label: "EXTREME",
    src: "assets/music/extreme.mp3"
  },
  {
    id: "endgame",
    label: "ENDGAME",
    src: "assets/music/endgame.mp3"
  },
  {
    id: "moonlight-sonata",
    label: "MOONLIGHT SONATA",
    src: "assets/music/moonlight-sonata.mp3"
  },
  {
    id: "midnight-drive",
    label: "MIDNIGHT DRIVE",
    src: "assets/music/midnight-drive.mp3"
  },
  {
    id: "space-city",
    label: "SPACE CITY",
    src: "assets/music/space-city.mp3"
  },
  {
    id: "electric-city",
    label: "ELECTRIC CITY",
    src: "assets/music/electric-city.mp3"
  },
  {
    id: "night-club-chill",
    label: "NIGHT CLUB CHILL",
    src: "assets/music/night-club-chill.mp3"
  },
  {
    id: "savage-ambush",
    label: "SAVAGE AMBUSH",
    src: "assets/music/savage-ambush.mp3"
  }
];

const savedScale = localStorage.getItem(BOARD_SCALE_STORAGE_KEY);
const savedMusicTrack = getSavedMusicTrack();
const customConfig = loadCustomConfig();
document.body.dataset.theme = "cyber";
document.body.dataset.boardScale = BOARD_SCALES.has(savedScale) ? savedScale : "auto";

let game = createGame(getInitialGameOptions());
let leaderboards = loadLeaderboards();
let stats = loadObject(STATS_STORAGE_KEY);
let lastResult = null;
let moveLog = [];
// The server's record of the current game: { id, started } once it is known.
let onlineRun = null;
let onlineBoard = { mode: null, state: "loading", entries: [] };
let playerKey = getPlayerKey();
const online = ONLINE_API_URL ? createOnlineClient(ONLINE_API_URL, () => playerKey) : null;

const view = mountGame({
  presets: PRESETS,
  initialCustomConfig: customConfig,
  initialRunnerName: normalizeRunnerName(localStorage.getItem(RUNNER_NAME_STORAGE_KEY)),
  musicTracks: MUSIC_TRACKS,
  initialMusicTrackId: savedMusicTrack.id,
  initialMusicVolume: loadMusicVolume(),
  getGame: () => game,
  getElapsedSeconds,
  getLeaderboard: (currentGame) => leaderboards[getGameModeKey(currentGame)] ?? [],
  hasOnline: Boolean(online),
  canRankOnline: (currentGame) => !currentGame.config.custom,
  getOnlineBoard: () => onlineBoard,
  getPlayerKey: () => playerKey,
  // The key is all that ties online results to a player; there are no accounts.
  onPlayerKeyChange(text) {
    const key = parsePlayerKey(text);

    if (!key) {
      return false;
    }

    if (key !== playerKey) {
      playerKey = key;
      save(PLAYER_KEY_STORAGE_KEY, key);
      // The current run belongs to the old key, so it stays on this device.
      onlineRun = null;

      if (game.status === "ready") {
        prepareOnlineGame();
      }

      refreshOnlineBoard();
    }

    return true;
  },
  onOnlineRetry: () => refreshOnlineBoard(),
  getStats: (currentGame) => getStats(stats, getGameModeKey(currentGame)),
  getModeLabel: getGameModeLabel,
  getLastResult: () => lastResult,
  onRunnerNameChange(name) {
    save(RUNNER_NAME_STORAGE_KEY, name);
  },
  onReveal(index) {
    play(MOVES.reveal, index);
  },
  onChord(index) {
    play(MOVES.chord, index);
  },
  onFlag(index) {
    play(MOVES.flag, index);
  },
  onScan() {
    play(MOVES.scan, 0);
  },
  onNewGame() {
    startGame(() => createGame(getCurrentGameOptions(createSeed(game.config.id))));
  },
  onDailyGame() {
    startGame(() =>
      createDailyGame(game.config.custom ? getSavedPresetId() : game.config.id)
    );
  },
  onPresetChange(presetId) {
    startGame(() => {
      save(PRESET_STORAGE_KEY, presetId);
      save(FIELD_MODE_STORAGE_KEY, presetId);
      return createGame({ presetId, seed: createSeed(presetId) });
    });
  },
  onCustomField(config) {
    startGame(() => {
      const normalizedConfig = normalizeCustomConfig(config);
      save(CUSTOM_CONFIG_STORAGE_KEY, JSON.stringify(normalizedConfig));
      save(FIELD_MODE_STORAGE_KEY, "custom");
      return createGame({ config: normalizedConfig, seed: createSeed("custom") });
    });
  },
  onScaleChange(scale) {
    if (!BOARD_SCALES.has(scale)) {
      return;
    }

    document.body.dataset.boardScale = scale;
    save(BOARD_SCALE_STORAGE_KEY, scale);
    view.render();
  },
  onMusicTrackChange(trackId) {
    if (MUSIC_TRACKS.some((track) => track.id === trackId)) {
      save(MUSIC_TRACK_STORAGE_KEY, trackId);
    }
  },
  onMusicVolumeChange(volume) {
    save(MUSIC_VOLUME_STORAGE_KEY, String(clampMusicVolume(volume)));
  }
});

prepareOnlineGame();
view.render();

function startGame(create) {
  if (!view.requireRunnerName()) {
    return;
  }

  game = create();
  lastResult = null;
  moveLog = [];
  prepareOnlineGame();
  view.render();
}

function play(type, index) {
  const previousGame = game;
  const now = Date.now();
  const nextGame = applyMove(previousGame, type, index, now);

  if (nextGame === previousGame || !view.requireRunnerName()) {
    return;
  }

  game = nextGame;
  moveLog.push([type, index, game.startedAt == null ? 0 : now - game.startedAt]);

  if (previousGame.status === "ready" && game.status !== "ready") {
    if (game.daily) {
      game = { ...game, ranked: claimDailyAttempt(game) };
    }

    startOnlineRun();
  }

  if (game.status === "won" || game.status === "lost") {
    recordFinishedGame();
  }

  view.render();
}

// Only the first try at a daily board is ranked: after that its errors are known.
function claimDailyAttempt(currentGame) {
  const key = getGameModeKey(currentGame);
  const attempts = loadObject(DAILY_ATTEMPTS_STORAGE_KEY);

  if (attempts[key]) {
    return false;
  }

  save(DAILY_ATTEMPTS_STORAGE_KEY, JSON.stringify({ ...attempts, [key]: true }));
  return true;
}

function recordFinishedGame() {
  const won = game.status === "won";
  const key = getGameModeKey(game);

  if (game.ranked === false) {
    lastResult = { practice: true };
    return;
  }

  stats = recordResult(stats, key, won);
  save(STATS_STORAGE_KEY, JSON.stringify(stats));

  if (!won) {
    return;
  }

  const entry = createLeaderboardEntry({
    name: view.getRunnerName(),
    game,
    elapsedSeconds: getElapsedMs(game) / 1000,
    completedAt: game.endedAt
  });
  const entries = addLeaderboardEntry(leaderboards[key] ?? [], entry);

  leaderboards = { ...leaderboards, [key]: entries };
  save(LEADERBOARD_STORAGE_KEY, JSON.stringify(leaderboards));
  lastResult = { entry, rank: entries.indexOf(entry) + 1 };
  submitOnlineRun(entry.name);
}

// The server picks the seed, so an easy board cannot be chosen in advance. The game
// never waits for it: moving first simply keeps that run on this device.
async function prepareOnlineGame() {
  onlineRun = null;

  if (!online || game.config.custom) {
    return;
  }

  const mode = getGameModeKey(game);
  const localSeed = game.seed;

  if (onlineBoard.mode !== mode) {
    refreshOnlineBoard();
  }

  try {
    const { id, seed } = await online.createRun(mode);

    if (game.seed !== localSeed || getGameModeKey(game) !== mode || game.status !== "ready") {
      return;
    }

    onlineRun = { id, started: null };

    if (!game.daily) {
      game = { ...game, seed };
    }
  } catch (error) {
    console.warn("Online run unavailable", error);
  }
}

function startOnlineRun() {
  if (onlineRun && game.ranked !== false) {
    onlineRun.started = online.startRun(onlineRun.id);
    // A failure is reported when the run is submitted.
    onlineRun.started.catch(() => {});
  }
}

async function submitOnlineRun(name) {
  if (!online || game.config.custom) {
    return;
  }

  const result = lastResult;
  const mode = getGameModeKey(game);
  const { attempt } = game;
  const run = onlineRun;

  if (!run?.started) {
    result.online = { state: "offline" };
    return;
  }

  result.online = { state: "sending" };

  try {
    await run.started;
    const { rank, entries } = await online.finishRun(run.id, {
      name,
      log: moveLog,
      attempt
    });
    result.online = { state: "saved", rank };

    if (onlineBoard.mode === mode) {
      onlineBoard = { mode, state: "ready", entries };
    }
  } catch (error) {
    console.warn("Online result not saved", error);
    result.online = { state: "failed" };
  }

  view.render();
}

async function refreshOnlineBoard() {
  const mode = getGameModeKey(game);
  const board = { mode, state: "loading", entries: [] };
  onlineBoard = board;

  try {
    const entries = await online.getBoard(mode);

    if (onlineBoard === board) {
      onlineBoard = { mode, state: "ready", entries };
    }
  } catch (error) {
    console.warn("Online leaderboard unavailable", error);

    if (onlineBoard === board) {
      onlineBoard = { mode, state: "failed", entries: [] };
    }
  }

  view.render();
}

function getPlayerKey() {
  const saved = parsePlayerKey(localStorage.getItem(PLAYER_KEY_STORAGE_KEY));

  if (saved) {
    return saved;
  }

  const key = crypto.randomUUID();
  save(PLAYER_KEY_STORAGE_KEY, key);
  return key;
}

function getInitialGameOptions() {
  const savedFieldMode = localStorage.getItem(FIELD_MODE_STORAGE_KEY);

  if (savedFieldMode === "custom") {
    return {
      config: customConfig,
      seed: createSeed("custom")
    };
  }

  const presetId = getSavedPresetId();
  return {
    presetId,
    seed: createSeed(presetId)
  };
}

function getCurrentGameOptions(seed) {
  if (game.config.custom) {
    return {
      config: game.config,
      seed
    };
  }

  return {
    presetId: game.config.id,
    seed
  };
}

function loadCustomConfig() {
  try {
    const storedConfig = JSON.parse(localStorage.getItem(CUSTOM_CONFIG_STORAGE_KEY) ?? "null");
    return normalizeCustomConfig(storedConfig ?? {});
  } catch {
    return normalizeCustomConfig();
  }
}

function loadLeaderboards() {
  return Object.fromEntries(
    Object.entries(loadObject(LEADERBOARD_STORAGE_KEY)).filter(([, entries]) =>
      Array.isArray(entries)
    )
  );
}

function loadObject(key) {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "{}");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
}

// Storage can be full or blocked; that must not interrupt a run.
function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Could not save ${key}`, error);
  }
}

function getSavedPresetId() {
  const savedPreset = localStorage.getItem(PRESET_STORAGE_KEY);
  return Object.hasOwn(PRESETS, savedPreset ?? "") ? savedPreset : "relay";
}

function getSavedMusicTrack() {
  const savedTrackId = localStorage.getItem(MUSIC_TRACK_STORAGE_KEY);
  return MUSIC_TRACKS.find((track) => track.id === savedTrackId) ?? MUSIC_TRACKS[0];
}

function loadMusicVolume() {
  return clampMusicVolume(localStorage.getItem(MUSIC_VOLUME_STORAGE_KEY));
}

function clampMusicVolume(value) {
  const volume = Number.parseInt(value, 10);

  if (!Number.isFinite(volume)) {
    return DEFAULT_MUSIC_VOLUME;
  }

  return Math.min(100, Math.max(0, volume));
}
