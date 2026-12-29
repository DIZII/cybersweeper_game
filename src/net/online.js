const TIMEOUT_MS = 8000;
const PLAYER_KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function parsePlayerKey(text) {
  const key = String(text).trim().toLowerCase();
  return PLAYER_KEY.test(key) ? key : null;
}

export function createOnlineClient(baseUrl, getPlayer) {
  async function request(path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, player: getPlayer() })
      })
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error ?? `http_${response.status}`);
    }

    return result;
  }

  return {
    createRun: (mode) => request("/api/runs", { mode }),
    startRun: (id) => request("/api/runs/start", { id }),
    finishRun: (id, name, log) => request("/api/runs/finish", { id, name, log }),
    getBoard: (mode) =>
      request(`/api/leaderboard?${new URLSearchParams({ mode, player: getPlayer() })}`).then(
        ({ entries }) => entries
      )
  };
}
