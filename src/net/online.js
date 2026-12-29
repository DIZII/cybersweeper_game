const TIMEOUT_MS = 8000;

export function createOnlineClient(baseUrl, player) {
  async function request(path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, player })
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
      request(`/api/leaderboard?${new URLSearchParams({ mode, player })}`).then(
        ({ entries }) => entries
      )
  };
}
