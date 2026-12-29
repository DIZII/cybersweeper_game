import { PRESETS, normalizeCustomConfig } from "./game/board.js";
import {
  createDailyGame,
  createGame,
  getElapsedMs,
  getElapsedSeconds,
  revealAround,
  revealCell,
  scanSafeCell,
  toggleFlag
} from "./game/engine.js";
import { createSeed } from "./game/rng.js";
import {
  addLeaderboardEntry,
  createLeaderboardEntry,
  getGameModeKey,
  getGameModeLabel,
  normalizeRunnerName
} from "./game/leaderboard.js";
import { getStats, recordResult } from "./game/stats.js";
import { mountGame } from "./ui/gameView.js";

const PRESET_STORAGE_KEY = "cipher-sweeper-preset";
const FIELD_MODE_STORAGE_KEY = "cipher-sweeper-field-mode";
const CUSTOM_CONFIG_STORAGE_KEY = "cipher-sweeper-custom-config";
const BOARD_SCALE_STORAGE_KEY = "cipher-sweeper-board-scale";
const LEADERBOARD_STORAGE_KEY = "cipher-sweeper-leaderboards";
const STATS_STORAGE_KEY = "cipher-sweeper-stats";
const DAILY_ATTEMPTS_STORAGE_KEY = "cipher-sweeper-daily-attempts";
const RUNNER_NAME_STORAGE_KEY = "cipher-sweeper-runner-name";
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
  getStats: (currentGame) => getStats(stats, getGameModeKey(currentGame)),
  getModeLabel: getGameModeLabel,
  getLastResult: () => lastResult,
  onRunnerNameChange(name) {
    save(RUNNER_NAME_STORAGE_KEY, name);
  },
  onReveal(index) {
    play((current) => revealCell(current, index));
  },
  onChord(index) {
    play((current) => revealAround(current, index));
  },
  onFlag(index) {
    game = toggleFlag(game, index);
    view.render();
  },
  onScan() {
    game = scanSafeCell(game);
    view.render();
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

view.render();

function startGame(create) {
  if (!view.requireRunnerName()) {
    return;
  }

  game = create();
  lastResult = null;
  view.render();
}

function play(move) {
  const previousGame = game;
  const nextGame = move(previousGame);

  if (nextGame === previousGame || !view.requireRunnerName()) {
    return;
  }

  game = nextGame;

  if (previousGame.status === "ready" && game.daily) {
    game = { ...game, ranked: claimDailyAttempt(game) };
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
