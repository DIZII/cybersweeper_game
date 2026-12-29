import { getNeighbors, placeMines } from "./board.js";

export const MAX_ATTEMPTS = 1000;

const neighborCache = new Map();

export function getAttemptSeed(seed, attempt) {
  return attempt === 0 ? seed : `${seed}#${attempt}`;
}

// Tries variations of the seed in order, so the same seed and first cell always
// lead to the same board. About one Senior board in seven passes.
export function findSolvableAttempt({ rows, cols, mines, seed, safeIndex }) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const layout = placeMines({ rows, cols, mines, seed: getAttemptSeed(seed, attempt), safeIndex });

    if (isSolvable({ rows, cols, mines: layout, startIndex: safeIndex })) {
      return attempt;
    }
  }

  return 0;
}

// Tells whether a board can be finished from its first cell without guessing.
// It uses only what a person can see at a glance: one clue, two overlapping
// clues, and the count of errors left. Boards needing more count as unsolvable.
export function isSolvable({ rows, cols, mines, startIndex }) {
  const size = rows * cols;
  const neighbors = getAllNeighbors(rows, cols);
  const isMine = new Uint8Array(size);
  const opened = new Uint8Array(size);
  const marked = new Uint8Array(size);
  const adjacent = new Uint8Array(size);
  const clues = new Set();
  let hiddenSafe = size - mines.length;
  let minesLeft = mines.length;

  for (const index of mines) {
    isMine[index] = 1;

    for (const neighbor of neighbors[index]) {
      adjacent[neighbor] += 1;
    }
  }

  const open = (startCell) => {
    const stack = [startCell];

    while (stack.length > 0) {
      const index = stack.pop();

      if (opened[index]) {
        continue;
      }

      opened[index] = 1;
      hiddenSafe -= 1;

      if (adjacent[index] === 0) {
        stack.push(...neighbors[index]);
      } else {
        clues.add(index);
      }
    }
  };
  const mark = (index) => {
    if (!marked[index]) {
      marked[index] = 1;
      minesLeft -= 1;
    }
  };
  const getUnknown = (clue) => neighbors[clue].filter((index) => !opened[index] && !marked[index]);
  const getMissing = (clue) =>
    adjacent[clue] - neighbors[clue].reduce((sum, index) => sum + marked[index], 0);

  const useSingleClues = () => {
    let progress = false;

    for (const clue of clues) {
      const unknown = getUnknown(clue);

      if (unknown.length === 0) {
        clues.delete(clue);
        continue;
      }

      const missing = getMissing(clue);

      if (missing === 0) {
        unknown.forEach(open);
        progress = true;
      } else if (missing === unknown.length) {
        unknown.forEach(mark);
        progress = true;
      }
    }

    return progress;
  };

  // If A needs n more errors than B and has exactly n cells B does not touch,
  // those cells are all errors and the cells only B touches are all safe.
  const useCluePairs = () => {
    for (const clue of clues) {
      const unknown = getUnknown(clue);
      const missing = getMissing(clue);
      const others = new Set(unknown.flatMap((index) => neighbors[index]));

      for (const other of others) {
        if (other === clue || !clues.has(other)) {
          continue;
        }

        const otherUnknown = getUnknown(other);
        const onlyHere = unknown.filter((index) => !otherUnknown.includes(index));

        if (missing - getMissing(other) !== onlyHere.length) {
          continue;
        }

        const onlyThere = otherUnknown.filter((index) => !unknown.includes(index));

        if (onlyHere.length + onlyThere.length > 0) {
          onlyHere.forEach(mark);
          onlyThere.forEach(open);
          return true;
        }
      }
    }

    return false;
  };

  if (isMine[startIndex]) {
    return false;
  }

  open(startIndex);

  while (hiddenSafe > 0 && minesLeft > 0) {
    if (!useSingleClues() && !useCluePairs()) {
      return false;
    }
  }

  return true;
}

function getAllNeighbors(rows, cols) {
  const key = `${rows}x${cols}`;

  if (!neighborCache.has(key)) {
    neighborCache.set(
      key,
      Array.from({ length: rows * cols }, (_, index) => getNeighbors(index, rows, cols))
    );
  }

  return neighborCache.get(key);
}
