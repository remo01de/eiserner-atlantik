// REST-Client für das Backend (PRD 7). Fehlt der Server, arbeitet das Spiel lokal weiter.
const BASE = '/api'

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.status = status
  }
}

async function call(path, { method = 'GET', body, timeoutMs = 5000 } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    })
    const isJson = res.headers.get('content-type')?.includes('application/json')
    const data = isJson ? await res.json() : null
    if (!res.ok) throw new ApiError(data?.error ?? `HTTP ${res.status}`, res.status)
    if (!isJson) throw new ApiError('Kein Backend erreichbar', res.status)
    return data
  } catch (err) {
    if (err instanceof ApiError) throw err
    throw new ApiError(err.name === 'AbortError' ? 'Zeitüberschreitung' : 'Kein Backend erreichbar')
  } finally {
    clearTimeout(timer)
  }
}

export const api = {
  health: () => call('/health', { timeoutMs: 2500 }),
  saveGame: ({ captainName, patrolNumber, marineGrid, stateJson }) =>
    call('/saves', { method: 'POST', body: { captainName, patrolNumber, marineGrid, stateJson }, timeoutMs: 8000 }),
  loadGame: (captainName) => call(`/saves/${encodeURIComponent(captainName)}`),
  completePatrol: ({ captainName, sunkShips }) => call('/patrol/complete', { method: 'POST', body: { captainName, sunkShips } }),
  leaderboard: () => call('/leaderboard'),
}
