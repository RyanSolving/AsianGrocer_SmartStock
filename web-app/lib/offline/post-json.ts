/**
 * POST for saves made from the shop floor and the coolroom, where the signal comes and goes.
 *
 * The phone often still says "online" with one bar, and a failed request then does not always
 * read "Failed to fetch": it can hang, drop mid-answer, or come back as a gateway timeout page
 * instead of data. All of those mean "the connection let us down", so they throw a
 * ConnectionError and the caller keeps the save on the phone instead of showing a save error.
 */

/** How long a save waits for the server before it is kept on the phone instead. */
export const SAVE_REQUEST_TIMEOUT_MS = 25000

/** Answers that come from the network between the phone and the app, not from the app. */
const GATEWAY_STATUSES = new Set([502, 503, 504])

export class ConnectionError extends Error {
  constructor(message: string) {
    // The "Network request failed" prefix keeps older checks (and friendlyError) recognising it.
    super(`Network request failed: ${message}`)
    this.name = 'ConnectionError'
  }
}

/** Messages browsers use when the connection, not the server, failed. */
const CONNECTION_MESSAGE =
  /failed to fetch|networkerror|network request failed|load failed|network connection was lost|internet connection appears to be offline|request timed out|network error/i

export function isConnectionFailure(error: unknown) {
  if (!(error instanceof Error)) return false
  return error.name === 'ConnectionError' || CONNECTION_MESSAGE.test(error.message)
}

export type PostJsonResult = {
  response: Response
  /** The parsed JSON answer, or null when the answer had no JSON. */
  payload: any
}

export async function postJson(
  url: string,
  body: unknown,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<PostJsonResult> {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? SAVE_REQUEST_TIMEOUT_MS
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    let response: Response
    let text: string
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      // Read the answer inside the timer too: a weak signal can stall halfway through it.
      text = await response.text()
    } catch (error) {
      if (timedOut) throw new ConnectionError(`no answer after ${Math.round(timeoutMs / 1000)} seconds`)
      if (isConnectionFailure(error)) throw new ConnectionError(error instanceof Error ? error.message : 'connection lost')
      throw error
    }

    let payload: any = null
    if (text.trim()) {
      try {
        payload = JSON.parse(text)
      } catch {
        if (GATEWAY_STATUSES.has(response.status)) {
          throw new ConnectionError(`the server did not answer in time (${response.status})`)
        }
        payload = null
      }
    } else if (GATEWAY_STATUSES.has(response.status)) {
      throw new ConnectionError(`the server did not answer in time (${response.status})`)
    }

    return { response, payload }
  } finally {
    clearTimeout(timer)
  }
}

/** A random id for a new record, made on the phone so a save sent twice stays one record. */
export function newRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
