import { ConnectionError, isConnectionFailure, newRecordId, postJson } from '../../lib/offline/post-json'
import { isNetworkRequestError } from '../../lib/offline/queue'
import { friendlyError } from '../../lib/toast-store'

function answer(status: number, body: string) {
  return async () => new Response(body, { status }) as Response
}

describe('postJson (saves on a weak signal)', () => {
  it('returns the status and JSON answer', async () => {
    const result = await postJson('/api/x', { a: 1 }, { fetchImpl: answer(200, '{"ok":true}') as typeof fetch })
    expect(result.response.status).toBe(200)
    expect(result.payload).toEqual({ ok: true })
  })

  it('keeps a server error with JSON as a normal answer (not a connection problem)', async () => {
    const result = await postJson('/api/x', {}, { fetchImpl: answer(500, '{"error":"Save failed."}') as typeof fetch })
    expect(result.response.status).toBe(500)
    expect(result.payload).toEqual({ error: 'Save failed.' })
  })

  it('treats a gateway timeout page as a connection problem', async () => {
    await expect(postJson('/api/x', {}, { fetchImpl: answer(504, '<html>Gateway Timeout</html>') as typeof fetch }))
      .rejects.toBeInstanceOf(ConnectionError)
    await expect(postJson('/api/x', {}, { fetchImpl: answer(502, '') as typeof fetch }))
      .rejects.toBeInstanceOf(ConnectionError)
  })

  it('gives up after the time limit when the server never answers', async () => {
    const hanging = ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
    })) as typeof fetch
    const error = await postJson('/api/x', {}, { fetchImpl: hanging, timeoutMs: 20 }).catch((caught) => caught)
    expect(error).toBeInstanceOf(ConnectionError)
    expect(isNetworkRequestError(error)).toBe(true)
  })

  it('treats a dropped connection as a connection problem, whatever the browser calls it', async () => {
    for (const message of ['Failed to fetch', 'Load failed', 'The network connection was lost.', 'NetworkError when attempting to fetch resource.']) {
      const failing = (async () => { throw new TypeError(message) }) as typeof fetch
      await expect(postJson('/api/x', {}, { fetchImpl: failing })).rejects.toBeInstanceOf(ConnectionError)
    }
  })

  it('does not hide other errors', async () => {
    const failing = (async () => { throw new Error('Something else') }) as typeof fetch
    const error = await postJson('/api/x', {}, { fetchImpl: failing }).catch((caught) => caught)
    expect(error).not.toBeInstanceOf(ConnectionError)
    expect(isConnectionFailure(error)).toBe(false)
  })

  it('a connection error still reads as "No connection" for staff', () => {
    expect(friendlyError(new ConnectionError('no answer after 25 seconds').message).message).toBe('No connection. Check the internet and try again.')
  })
})

describe('newRecordId', () => {
  it('makes a different uuid each time', () => {
    const a = newRecordId()
    const b = newRecordId()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(a).not.toBe(b)
  })
})
