import { isAliasAllowed } from "../game/aliasFilter.js";
import { CUSTOM_LIMITS, getMaxMines, normalizeCustomConfig } from "../game/board.js";
import { PING_PENALTY_SECONDS } from "../game/leaderboard.js";
import { getNextMusicTrack } from "../game/music.js";

const RUNNER_NAME_HINT = "Saved on this device for the leaderboard.";
const LONG_PRESS_MS = 350;
const LONG_PRESS_MOVE_PX = 10;
const RESTART_CONFIRM_MS = 2500;
const ARROW_STEPS = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1]
};

export function mountGame(options) {
  const boardElement = document.querySelector("#board");
  const boardFrame = document.querySelector("#boardFrame");
  const newGameButton = document.querySelector("#newGameButton");
  const dailyButton = document.querySelector("#dailyButton");
  const customDetails = document.querySelector("#customDetails");
  const resultCloseButton = document.querySelector("#resultCloseButton");
  const modalNewGameButton = document.querySelector("#modalNewGameButton");
  const boardTabs = document.querySelector("#boardTabs");
  const playerKeyDetails = document.querySelector("#playerKeyDetails");
  const playerKeyForm = document.querySelector("#playerKeyForm");
  const playerKeyInput = document.querySelector("#playerKey");
  const playerKeyShow = document.querySelector("#playerKeyShow");
  const playerKeyValue = document.querySelector("#playerKeyValue");
  const playerKeyCopy = document.querySelector("#playerKeyCopy");
  const playerKeyHint = document.querySelector("#playerKeyHint");
  const resultOnline = document.querySelector("#resultOnline");
  const statsLine = document.querySelector("#statsLine");
  const runnerNameInput = document.querySelector("#runnerName");
  const runnerNameHint = document.querySelector("#runnerNameHint");
  const statusText = document.querySelector("#statusText");
  const mineCounter = document.querySelector("#mineCounter");
  const timeCounter = document.querySelector("#timeCounter");
  const safeCounter = document.querySelector("#safeCounter");
  const scanCounter = document.querySelector("#scanCounter");
  const presetControls = document.querySelector("#presetControls");
  const customFieldForm = document.querySelector("#customFieldForm");
  const customRowsInput = document.querySelector("#customRows");
  const customColsInput = document.querySelector("#customCols");
  const customMinesInput = document.querySelector("#customMines");
  const customMineLimit = document.querySelector("#customMineLimit");
  const customFieldButton = document.querySelector("#customFieldButton");
  const scaleControls = document.querySelector("#scaleControls");
  const scanButton = document.querySelector("#scanButton");
  const markModeButton = document.querySelector("#markModeButton");
  const resultModal = document.querySelector("#resultModal");
  const resultTitle = document.querySelector("#resultTitle");
  const resultText = document.querySelector("#resultText");
  const resultKicker = document.querySelector("#resultKicker");
  const helpButton = document.querySelector("#helpButton");
  const helpModal = document.querySelector("#helpModal");
  const helpCloseButton = document.querySelector("#helpCloseButton");
  const leaderboardMode = document.querySelector("#leaderboardMode");
  const leaderboardList = document.querySelector("#leaderboardList");
  const musicPlayer = document.querySelector("#musicPlayer");
  const musicToggleButton = document.querySelector("#musicToggleButton");
  const musicTrackSelect = document.querySelector("#musicTrackSelect");
  const musicVolume = document.querySelector("#musicVolume");
  const musicVolumeValue = document.querySelector("#musicVolumeValue");

  const musicTracks = options.musicTracks ?? [];
  let markMode = false;
  let musicPlaying = false;
  let timer = null;
  let renderedCells = [];
  let renderedSize = "";
  let shownResult = null;
  let focusIndex = 0;
  let longPress = null;
  let longPressFired = false;
  let pendingRestart = null;
  let showOnline = options.hasOnline;

  boardTabs.hidden = !options.hasOnline;
  playerKeyDetails.hidden = !options.hasOnline;
  runnerNameInput.value = options.initialRunnerName ?? "";
  runnerNameHint.textContent = RUNNER_NAME_HINT;
  customDetails.open = Boolean(options.getGame().config.custom);
  setCustomInputs(options.initialCustomConfig ?? normalizeCustomConfig());
  setMusicControls();

  presetControls.replaceChildren(
    ...Object.values(options.presets).map((preset) => {
      const button = document.createElement("button");
      button.className = "segment";
      button.type = "button";
      button.dataset.preset = preset.id;
      button.textContent = preset.label;
      return button;
    })
  );

  bindEvents();
  startTimer();

  function render() {
    const game = options.getGame();
    const safeTotal = game.config.rows * game.config.cols - game.config.mines;

    boardElement.style.setProperty("--rows", game.config.rows);
    boardElement.style.setProperty("--cols", game.config.cols);
    boardElement.setAttribute("aria-rowcount", String(game.config.rows));
    boardElement.setAttribute("aria-colcount", String(game.config.cols));
    boardElement.dataset.status = game.status;

    mineCounter.textContent = formatCounter(game.config.mines - game.flags);
    timeCounter.textContent = formatCounter(options.getElapsedSeconds(game));
    safeCounter.textContent = formatCounter(safeTotal - game.revealed);
    scanCounter.textContent = formatCounter(game.scansLeft);

    statusText.textContent = getStatusText(game);
    scanButton.disabled = game.status !== "playing" || game.scansLeft <= 0;
    markModeButton.setAttribute("aria-pressed", String(markMode));
    markModeButton.classList.toggle("active", markMode);
    customFieldButton.classList.toggle("active", Boolean(game.config.custom));
    customFieldButton.textContent = game.config.custom ? "Rebuild field" : "Build field";

    renderSegments(presetControls, "[data-preset]", game.config.id);
    renderSegments(scaleControls, "[data-scale]", document.body.dataset.boardScale ?? "standard");
    syncMineLimit();
    fitControlLabels();
    renderBoard(game);
    fitBoard();
    renderLeaderboard();
    renderResult(game);
  }

  function renderBoard(game) {
    const size = `${game.config.rows}x${game.config.cols}`;

    if (size !== renderedSize) {
      const cells = game.board.map((cell) => createCellButton(cell, game.config.cols));
      boardElement.replaceChildren(...cells);
      renderedCells = [];
      renderedSize = size;
      focusIndex = 0;
      cells[0].tabIndex = 0;
    }

    const finished = game.status === "won" || game.status === "lost";

    for (const cell of game.board) {
      const button = boardElement.children[cell.index];
      const className = getCellClass(cell);
      const tile = getCellTile(cell, game.status);
      const signature = `${className}|${tile}|${finished}`;

      if (renderedCells[cell.index] === signature) {
        continue;
      }

      renderedCells[cell.index] = signature;
      button.className = className;
      button.disabled = finished;
      button.textContent = getCellText(cell);
      button.setAttribute("aria-label", getCellLabel(cell, tile));
      button.setAttribute("aria-pressed", String(cell.flagged));
      button.dataset.tile = tile;
    }
  }

  // Auto scale picks the largest cell that fits the frame; the fixed scales live in CSS.
  function fitBoard() {
    if (document.body.dataset.boardScale !== "auto") {
      boardElement.style.removeProperty("--cell-size");
      return;
    }

    const { rows, cols } = options.getGame().config;
    const frameStyle = window.getComputedStyle(boardFrame);
    const boardStyle = window.getComputedStyle(boardElement);
    const edges = (style, sides) =>
      sides.reduce((sum, side) => sum + Number.parseFloat(style[side]), 0);
    const horizontal = ["paddingLeft", "paddingRight"];
    const vertical = ["paddingTop", "paddingBottom"];
    const stacked = window.matchMedia("(max-width: 920px)").matches;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const width =
      boardFrame.clientWidth - edges(frameStyle, horizontal) - edges(boardStyle, horizontal) - 2;
    const height = stacked
      ? Infinity
      : window.innerHeight -
        (boardFrame.getBoundingClientRect().top + window.scrollY) -
        28 -
        edges(frameStyle, vertical) -
        edges(boardStyle, vertical) -
        3;
    const fit = Math.floor(Math.min((width - cols + 1) / cols, (height - rows + 1) / rows));
    // Fingers need more room, so a board that cannot fit scrolls at a tappable size.
    const smallest = touch && fit < 22 ? 28 : 18;

    boardElement.style.setProperty("--cell-size", `${Math.min(48, Math.max(smallest, fit))}px`);
  }

  // On narrow screens the field settings sit below the board they rebuild.
  function showBoard() {
    if (getRunnerName() && window.matchMedia("(max-width: 920px)").matches) {
      window.scrollTo({ top: 0 });
    }
  }

  function focusCell(index) {
    boardElement.children[focusIndex]?.setAttribute("tabindex", "-1");
    focusIndex = index;
    boardElement.children[index].tabIndex = 0;
    boardElement.children[index].focus();
  }

  // Shortcuts sit next to F and the arrows, so a slip must not throw a run away.
  function restartFromKeyboard(start) {
    if (options.getGame().status !== "playing" || pendingRestart?.start === start) {
      clearPendingRestart();
      start();
      return;
    }

    clearPendingRestart();
    statusText.textContent = "Press again to abandon run";
    pendingRestart = {
      start,
      timeout: window.setTimeout(() => {
        pendingRestart = null;
        statusText.textContent = getStatusText(options.getGame());
      }, RESTART_CONFIRM_MS)
    };
  }

  function clearPendingRestart() {
    window.clearTimeout(pendingRestart?.timeout);
    pendingRestart = null;
  }

  function handleShortcut(event) {
    if (
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      !helpModal.hidden ||
      event.target.closest("input, select, textarea")
    ) {
      return;
    }

    // Physical key codes keep the shortcuts working on non-Latin layouts.
    const shortcuts = {
      KeyN: () => restartFromKeyboard(options.onNewGame),
      KeyD: () => restartFromKeyboard(options.onDailyGame),
      KeyS: () => scanButton.click(),
      KeyM: () => markModeButton.click(),
      KeyP: () => musicToggleButton.click()
    };

    if (Object.hasOwn(shortcuts, event.code)) {
      event.preventDefault();
      shortcuts[event.code]();
    }
  }

  function startLongPress(event) {
    cancelLongPress();
    longPressFired = false;
    const cell = event.target.closest(".cell");

    if (event.pointerType === "mouse" || !cell) {
      return;
    }

    longPress = {
      x: event.clientX,
      y: event.clientY,
      timeout: window.setTimeout(() => {
        longPress = null;
        longPressFired = true;
        navigator.vibrate?.(25);
        options.onFlag(Number(cell.dataset.index));
      }, LONG_PRESS_MS)
    };
  }

  function cancelLongPress() {
    window.clearTimeout(longPress?.timeout);
    longPress = null;
  }

  function closeResult() {
    resultModal.hidden = true;
    newGameButton.focus({ preventScroll: true });
  }

  function renderResult(game) {
    if (game.status !== "won" && game.status !== "lost") {
      resultModal.hidden = true;
      shownResult = null;
      return;
    }

    resultOnline.textContent = getOnlineText(options.getLastResult()?.online);

    // Rendering again must not reopen a result the player closed to study the board.
    if (shownResult === game.endedAt) {
      return;
    }

    shownResult = game.endedAt;
    resultModal.hidden = false;
    resultModal.dataset.state = game.status;
    resultKicker.textContent = game.status === "won" ? "Cipher cracked" : "Trace detected";
    resultTitle.textContent = game.status === "won" ? "Access granted" : "Network errors exposed";
    resultText.textContent =
      game.status === "won"
        ? getWinText(game, options.getLastResult(), options.getElapsedSeconds(game))
        : `The run failed after ${plural(game.moves, "probe")}. Error nodes are now visible on the grid.`;
    modalNewGameButton.focus({ preventScroll: true });
  }

  function bindEvents() {
    boardElement.addEventListener("pointerdown", startLongPress);
    boardElement.addEventListener("pointerup", cancelLongPress);
    boardElement.addEventListener("pointercancel", cancelLongPress);
    boardElement.addEventListener("pointermove", (event) => {
      if (
        longPress &&
        Math.hypot(event.clientX - longPress.x, event.clientY - longPress.y) > LONG_PRESS_MOVE_PX
      ) {
        cancelLongPress();
      }
    });

    boardElement.addEventListener("click", (event) => {
      const cell = event.target.closest(".cell");

      // The click that ends a long press has already placed its flag.
      if (!cell || longPressFired) {
        longPressFired = false;
        return;
      }

      const index = Number(cell.dataset.index);

      if (markMode) {
        options.onFlag(index);
        return;
      }

      const currentCell = options.getGame().board[index];

      if (currentCell?.revealed) {
        options.onChord(index);
        return;
      }

      options.onReveal(index);
    });

    boardElement.addEventListener("contextmenu", (event) => {
      const cell = event.target.closest(".cell");

      if (!cell) {
        return;
      }

      event.preventDefault();

      // Android also sends contextmenu for a long press.
      if (longPressFired) {
        return;
      }

      cancelLongPress();
      options.onFlag(Number(cell.dataset.index));
    });

    boardElement.addEventListener("focusin", (event) => {
      const index = Number(event.target.dataset.index);

      if (index !== focusIndex) {
        focusCell(index);
      }
    });

    boardElement.addEventListener("keydown", (event) => {
      const cell = event.target.closest(".cell");

      if (!cell) {
        return;
      }

      longPressFired = false;

      if (event.code === "KeyF" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        options.onFlag(Number(cell.dataset.index));
        return;
      }

      const step = ARROW_STEPS[event.key];

      if (step) {
        event.preventDefault();
        const { rows, cols } = options.getGame().config;
        const row = Math.floor(focusIndex / cols) + step[0];
        const col = (focusIndex % cols) + step[1];

        if (row >= 0 && row < rows && col >= 0 && col < cols) {
          focusCell(row * cols + col);
        }
      }
    });

    newGameButton.addEventListener("click", options.onNewGame);
    modalNewGameButton.addEventListener("click", options.onNewGame);
    dailyButton.addEventListener("click", options.onDailyGame);
    resultCloseButton.addEventListener("click", closeResult);
    playerKeyShow.addEventListener("click", () => showPlayerKey(playerKeyValue.hidden));
    playerKeyCopy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(options.getPlayerKey());
        playerKeyHint.textContent = "Key copied. Keep it private: whoever has it plays as you.";
      } catch {
        showPlayerKey(true);
        playerKeyHint.textContent = "Select and copy the key above. Keep it private.";
      }
    });
    playerKeyForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const accepted = options.onPlayerKeyChange(playerKeyInput.value);
      playerKeyInput.classList.toggle("input-error", !accepted);
      playerKeyHint.textContent = accepted
        ? "Key accepted. New online runs count for that player."
        : "That is not a valid key.";

      if (accepted) {
        playerKeyInput.value = "";
        showPlayerKey(false);
      }
    });
    playerKeyDetails.addEventListener("toggle", fitControlLabels);
    boardTabs.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-board]");

      if (tab) {
        showOnline = tab.dataset.board === "online";
        renderLeaderboard();
      }
    });
    customDetails.addEventListener("toggle", fitControlLabels);
    scanButton.addEventListener("click", options.onScan);
    musicToggleButton.addEventListener("click", toggleMusic);
    musicTrackSelect.addEventListener("change", () => {
      const selectedTrack = setMusicTrack(musicTrackSelect.value, musicPlaying);
      options.onMusicTrackChange?.(selectedTrack.id);
    });
    musicVolume.addEventListener("input", () => {
      const volume = setMusicVolume(musicVolume.value);
      options.onMusicVolumeChange?.(volume);
    });
    musicPlayer.addEventListener("play", () => {
      musicPlaying = true;
      renderMusicControls();
    });
    musicPlayer.addEventListener("pause", () => {
      musicPlaying = false;
      renderMusicControls();
    });
    musicPlayer.addEventListener("ended", playNextMusicTrack);
    helpButton.addEventListener("click", openHelp);
    helpCloseButton.addEventListener("click", closeHelp);
    helpModal.addEventListener("click", (event) => {
      if (event.target === helpModal) {
        closeHelp();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!helpModal.hidden) {
          closeHelp();
        } else if (!resultModal.hidden) {
          closeResult();
        }
        return;
      }

      handleShortcut(event);
    });

    markModeButton.addEventListener("click", () => {
      markMode = !markMode;
      render();
    });

    runnerNameInput.addEventListener("input", () => {
      runnerNameInput.classList.remove("input-error");
      runnerNameHint.textContent = RUNNER_NAME_HINT;
      options.onRunnerNameChange?.(getRunnerName());
    });

    presetControls.addEventListener("click", (event) => {
      const button = event.target.closest("[data-preset]");

      if (button) {
        options.onPresetChange(button.dataset.preset);
        showBoard();
      }
    });

    customFieldForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const config = normalizeCustomConfig(getCustomInputConfig());
      setCustomInputs(config);
      options.onCustomField(config);
      showBoard();
    });

    for (const input of [customRowsInput, customColsInput, customMinesInput]) {
      input.addEventListener("input", syncMineLimit);
    }

    scaleControls.addEventListener("click", (event) => {
      const button = event.target.closest("[data-scale]");

      if (button) {
        options.onScaleChange(button.dataset.scale);
      }
    });

    window.addEventListener("resize", () => {
      fitControlLabels();
      fitBoard();
    });
    document.fonts?.ready.then(fitControlLabels);
    document.fonts?.ready.then(fitBoard);
  }

  function showPlayerKey(visible) {
    playerKeyValue.hidden = !visible;
    playerKeyValue.textContent = visible ? options.getPlayerKey() : "";
    playerKeyShow.textContent = visible ? "Hide my key" : "Show my key";
    playerKeyShow.setAttribute("aria-pressed", String(visible));
  }

  function openHelp() {
    helpModal.hidden = false;
    helpCloseButton.focus();
  }

  function closeHelp() {
    helpModal.hidden = true;
    helpButton.focus();
  }

  function startTimer() {
    window.clearInterval(timer);
    timer = window.setInterval(() => {
      const game = options.getGame();

      if (game.status === "playing") {
        timeCounter.textContent = formatCounter(options.getElapsedSeconds(game));
      }
    }, 500);
  }

  function setMusicControls() {
    if (musicTracks.length === 0) {
      musicToggleButton.disabled = true;
      musicTrackSelect.disabled = true;
      musicVolume.disabled = true;
      return;
    }

    musicTrackSelect.replaceChildren(
      ...musicTracks.map((track) => {
        const option = document.createElement("option");
        option.value = track.id;
        option.textContent = track.label;
        return option;
      })
    );

    const selectedTrack = setMusicTrack(options.initialMusicTrackId, false);
    musicTrackSelect.value = selectedTrack.id;
    setMusicVolume(options.initialMusicVolume ?? 20);
    renderMusicControls();
  }

  function setMusicTrack(trackId, shouldResume) {
    const track = getMusicTrack(trackId);
    const wasPlaying = shouldResume && !musicPlayer.paused;

    musicTrackSelect.value = track.id;
    musicPlayer.src = track.src;
    musicPlayer.load();

    if (wasPlaying) {
      void playMusic();
    }

    return track;
  }

  function setMusicVolume(value) {
    const volume = clampVolume(value);
    musicVolume.value = String(volume);
    musicVolumeValue.textContent = `${volume}%`;
    musicPlayer.volume = volume / 100;
    return volume;
  }

  async function toggleMusic() {
    if (musicPlaying) {
      musicPlayer.pause();
      return;
    }

    await playMusic();
  }

  async function playMusic() {
    if (musicTracks.length === 0) {
      return;
    }

    try {
      await musicPlayer.play();
      musicPlaying = true;
    } catch {
      musicPlaying = false;
    }

    renderMusicControls();
  }

  function playNextMusicTrack() {
    const nextTrack = getNextMusicTrack(musicTracks, musicTrackSelect.value);

    if (!nextTrack) {
      return;
    }

    setMusicTrack(nextTrack.id, false);
    options.onMusicTrackChange?.(nextTrack.id);
    void playMusic();
  }

  function renderMusicControls() {
    musicToggleButton.classList.toggle("active", musicPlaying);
    musicToggleButton.dataset.icon = musicPlaying ? "II" : "P";
    musicToggleButton.textContent = musicPlaying ? "Pause music" : "Play music";
    musicToggleButton.setAttribute("aria-pressed", String(musicPlaying));
    musicToggleButton.setAttribute(
      "aria-label",
      musicPlaying ? "Pause cyberpunk soundtrack" : "Start cyberpunk soundtrack"
    );
    fitControlLabels();
  }

  function getMusicTrack(trackId) {
    return musicTracks.find((track) => track.id === trackId) ?? musicTracks[0];
  }

  return {
    getRunnerName,
    render,
    requireRunnerName
  };

  function getRunnerName() {
    return runnerNameInput.value.trim().replace(/\s+/g, " ").slice(0, 18);
  }

  function requireRunnerName() {
    const name = getRunnerName();

    const allowed = isAliasAllowed(name);

    if (name && allowed) {
      runnerNameInput.value = name;
      runnerNameInput.classList.remove("input-error");
      runnerNameHint.textContent = RUNNER_NAME_HINT;
      return name;
    }

    runnerNameInput.classList.add("input-error");
    runnerNameHint.textContent = allowed
      ? "Enter a runner alias before starting."
      : "This alias is not allowed. Choose another one.";
    statusText.textContent = allowed ? "Enter alias first" : "Choose another alias";
    runnerNameInput.focus();
    return "";
  }

  function renderLeaderboard() {
    const game = options.getGame();
    const online = showOnline && options.canRankOnline(game);
    const onlineBoard = options.getOnlineBoard();
    const entries = online
      ? onlineBoard.entries.map((entry) => ({ ...entry, seconds: Math.round(entry.ms / 100) / 10 }))
      : options.getLeaderboard(game);
    const stats = options.getStats(game);
    const latest = options.getLastResult()?.entry;
    leaderboardMode.textContent = options.getModeLabel(game);
    statsLine.textContent = `${plural(stats.played, "run")} / ${plural(stats.won, "win")} / best streak ${stats.bestStreak}`;

    renderSegments(boardTabs, "[data-board]", online ? "online" : "local");
    boardTabs.querySelector('[data-board="online"]').disabled = !options.canRankOnline(game);

    if (online && onlineBoard.state === "failed") {
      const item = document.createElement("li");
      const retry = document.createElement("button");
      item.className = "leaderboard-empty";
      retry.className = "link-button";
      retry.type = "button";
      retry.textContent = "Retry";
      retry.addEventListener("click", options.onOnlineRetry);
      item.append("Leaderboard is unreachable. ", retry);
      leaderboardList.replaceChildren(item);
      return;
    }

    if (entries.length === 0) {
      const item = document.createElement("li");
      item.className = "leaderboard-empty";
      item.textContent =
        online && onlineBoard.state === "loading" ? "Loading..." : "No clean runs yet";
      leaderboardList.replaceChildren(item);
      return;
    }

    leaderboardList.replaceChildren(
      ...entries.map((entry) => {
        const item = document.createElement("li");
        const name = document.createElement("span");
        const result = document.createElement("strong");
        const moves = document.createElement("span");

        item.classList.toggle("latest", entry === latest || Boolean(entry.mine));
        name.textContent = entry.name;
        result.textContent = `${entry.seconds}s`;
        moves.textContent = entry.pings
          ? `${plural(entry.moves, "probe")}, ${plural(entry.pings, "ping")} (+${entry.pings * PING_PENALTY_SECONDS}s)`
          : `${plural(entry.moves, "probe")}`;

        item.append(name, result, moves);
        return item;
      })
    );
  }

  function setCustomInputs(config) {
    customRowsInput.min = String(CUSTOM_LIMITS.minRows);
    customRowsInput.max = String(CUSTOM_LIMITS.maxRows);
    customColsInput.min = String(CUSTOM_LIMITS.minCols);
    customColsInput.max = String(CUSTOM_LIMITS.maxCols);
    customMinesInput.min = String(CUSTOM_LIMITS.minMines);
    customRowsInput.value = String(config.rows);
    customColsInput.value = String(config.cols);
    customMinesInput.value = String(config.mines);
    syncMineLimit();
  }

  function getCustomInputConfig() {
    return {
      rows: customRowsInput.value,
      cols: customColsInput.value,
      mines: customMinesInput.value
    };
  }

  function syncMineLimit() {
    const rows = clampInputValue(customRowsInput, CUSTOM_LIMITS.minRows, CUSTOM_LIMITS.maxRows);
    const cols = clampInputValue(customColsInput, CUSTOM_LIMITS.minCols, CUSTOM_LIMITS.maxCols);
    const maxMines = getMaxMines(rows, cols);
    const currentMines = Number.parseInt(customMinesInput.value, 10);

    customMinesInput.max = String(maxMines);
    customMineLimit.textContent = `Max errors: ${maxMines} (70%)`;

    if (Number.isFinite(currentMines) && currentMines > maxMines) {
      customMinesInput.value = String(maxMines);
    }
  }
}

function clampInputValue(input, min, max) {
  const value = Number.parseInt(input.value, 10);

  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function clampVolume(value) {
  const volume = Number.parseInt(value, 10);

  if (!Number.isFinite(volume)) {
    return 20;
  }

  return Math.min(100, Math.max(0, volume));
}

function fitControlLabels() {
  for (const button of document.querySelectorAll(".control-deck button, .toolbar button, .music-group button")) {
    if (button.offsetParent == null) {
      continue;
    }

    button.style.fontSize = "";

    const computed = window.getComputedStyle(button);
    const minimumSize = 10;
    let currentSize = Number.parseFloat(computed.fontSize) || 16;

    while (
      currentSize > minimumSize &&
      (button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight)
    ) {
      currentSize -= 0.5;
      button.style.fontSize = `${currentSize}px`;
    }
  }
}

function createCellButton(cell, cols) {
  const button = document.createElement("button");
  button.className = "cell";
  button.type = "button";
  button.tabIndex = -1;
  button.dataset.index = cell.index;
  button.setAttribute("role", "gridcell");
  button.setAttribute("aria-rowindex", String(cell.row + 1));
  button.setAttribute("aria-colindex", String(cell.col + 1));
  button.style.gridColumn = String((cell.index % cols) + 1);
  return button;
}

function getCellClass(cell) {
  const classes = ["cell"];

  if (cell.revealed) {
    classes.push("revealed");
  }

  if (cell.flagged) {
    classes.push("flagged");
  }

  if (cell.questioned) {
    classes.push("questioned");
  }

  if (cell.mine && cell.revealed) {
    classes.push("mine");
  }

  if (cell.exploded) {
    classes.push("exploded");
  }

  if (cell.scanned) {
    classes.push("scanned");
  }

  return classes.join(" ");
}

function getCellText(cell) {
  if (cell.flagged && !cell.revealed) {
    return "!";
  }

  if (cell.questioned && !cell.revealed) {
    return "?";
  }

  if (cell.mine && cell.revealed) {
    return "x";
  }

  if (cell.revealed && cell.adjacent > 0) {
    return String(cell.adjacent);
  }

  return "";
}

function getCellTile(cell, status) {
  if (cell.flagged && !cell.mine && status === "lost") {
    return "wrong-flag";
  }

  if (cell.flagged && !cell.revealed) {
    return "flag";
  }

  if (cell.questioned && !cell.revealed) {
    return "question";
  }

  if (!cell.revealed) {
    return "hidden";
  }

  if (cell.mine && cell.exploded) {
    return "error-triggered";
  }

  if (cell.mine) {
    return "error";
  }

  if (cell.adjacent > 0) {
    return String(cell.adjacent);
  }

  return "empty";
}

function getCellLabel(cell, tile) {
  if (tile === "wrong-flag") {
    return `Wrong flag at node ${cell.row + 1}, ${cell.col + 1}`;
  }

  if (cell.flagged && !cell.revealed) {
    return `Flagged node ${cell.row + 1}, ${cell.col + 1}`;
  }

  if (cell.questioned && !cell.revealed) {
    return `Question-marked node ${cell.row + 1}, ${cell.col + 1}`;
  }

  if (!cell.revealed) {
    return `Hidden node ${cell.row + 1}, ${cell.col + 1}`;
  }

  if (cell.mine) {
    return `Network error at node ${cell.row + 1}, ${cell.col + 1}`;
  }

  return `Safe node ${cell.row + 1}, ${cell.col + 1}, ${cell.adjacent} adjacent errors`;
}

function renderSegments(container, selector, activeValue) {
  for (const button of container.querySelectorAll(selector)) {
    const value = button.dataset.preset ?? button.dataset.scale ?? button.dataset.board;
    button.classList.toggle("active", value === activeValue);
    button.setAttribute("aria-pressed", String(value === activeValue));
  }
}

function plural(count, word) {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

function getWinText(game, result, elapsedSeconds) {
  if (result?.practice) {
    return `Practice run: ${elapsedSeconds}s with ${plural(game.moves, "probe")}. Only your first try at the daily cipher is ranked.`;
  }

  const { entry, rank } = result;
  const penalty = entry.pings
    ? ` That includes +${entry.pings * PING_PENALTY_SECONDS}s for ${plural(entry.pings, "ping")}.`
    : "";
  const place = rank === 1 ? " New best time!" : rank > 1 ? ` Rank ${rank} on this board.` : "";
  return `Cipher cracked in ${entry.seconds}s with ${plural(entry.moves, "probe")}.${penalty}${place}`;
}

function getOnlineText(online) {
  switch (online?.state) {
    case "sending":
      return "Sending to the online leaderboard...";
    case "saved":
      return `Online rank: ${online.rank}`;
    case "offline":
    case "failed":
      return "Not ranked online: no connection to the leaderboard. Saved on this device.";
    default:
      return "";
  }
}

function getStatusText(game) {
  if (game.status === "won") {
    return "Cipher cracked";
  }

  if (game.status === "lost") {
    return "Trace detected";
  }

  if (game.status === "playing") {
    return "Hack in progress";
  }

  return "Cipher awaiting breach";
}

function formatCounter(value) {
  return String(Math.max(0, value)).padStart(3, "0");
}
