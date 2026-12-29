const EMPTY_STATS = Object.freeze({ played: 0, won: 0, streak: 0, bestStreak: 0 });

export function getStats(allStats, modeKey) {
  const stored = allStats?.[modeKey];

  return Object.fromEntries(
    Object.keys(EMPTY_STATS).map((field) => [
      field,
      Number.isInteger(stored?.[field]) && stored[field] > 0 ? stored[field] : 0
    ])
  );
}

export function recordResult(allStats, modeKey, won) {
  const current = getStats(allStats, modeKey);
  const streak = won ? current.streak + 1 : 0;

  return {
    ...allStats,
    [modeKey]: {
      played: current.played + 1,
      won: current.won + (won ? 1 : 0),
      streak,
      bestStreak: Math.max(current.bestStreak, streak)
    }
  };
}
