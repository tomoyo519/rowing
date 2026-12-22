import { describe, it, expect } from 'vitest'
import { LogUplink, OUTBOX_KEY, OUTBOX_MAX_CHARS, type UplinkDeps } from './uplink'

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  }
}

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response
}

function setup(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const storage = memoryStorage()
  const calls: { url: string; init: RequestInit }[] = []
  const beacons: { url: string; size: number }[] = []
  let now = 1_000
  const deps: Partial<UplinkDeps> = {
    fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return respond(url, init) }) as unknown as typeof fetch,
    storage,
    sendBeacon: (url, data) => { beacons.push({ url, size: data.size }); return true },
    now: () => now,
  }
  return { uplink: new LogUplink('/api/log', deps), storage, calls, beacons, tick: (ms: number) => { now += ms } }
}

describe('진단 로그 전송기', () => {
  it('성공하면 보관함을 비우고, 앱 표시 헤더를 붙여 보낸다', async () => {
    const { uplink, storage, calls } = setup(() => jsonResponse(200, { url: 'blob://x', bytes: 5 }))
    const r = await uplink.send('hello', 'manual')
    expect(r.ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect((calls[0]!.init.headers as Record<string, string>)['x-makerowing']).toBe('1')
    expect(calls[0]!.init.keepalive).toBe(true)
    expect(storage.map.has(OUTBOX_KEY)).toBe(false)
  })

  it('실패하면 보관함에 남고, 다음 flush에서 다시 보낸 뒤 비운다', async () => {
    let fail = true
    const { uplink, storage, calls } = setup(() => fail ? jsonResponse(503, { error: 'blob-not-configured' }) : jsonResponse(200, { url: 'u', bytes: 1 }))
    const r = await uplink.send('trace-1', 'race-90s')
    expect(r.ok).toBe(false)
    expect(r.error).toBe('blob-not-configured')
    expect(uplink.peekOutbox()?.body).toBe('trace-1')
    fail = false
    const flushed = await uplink.flushOutbox()
    expect(flushed?.ok).toBe(true)
    expect(String(calls[1]!.init.body)).toContain('trace-1')
    expect(String(calls[1]!.init.body)).toContain('보관함')
    expect(storage.map.has(OUTBOX_KEY)).toBe(false)
  })

  it('네트워크 예외도 실패로 돌려주고 보관함을 지키며, 보낼 게 없으면 flush는 null이다', async () => {
    const { uplink } = setup(() => { throw new Error('offline') })
    expect(await uplink.flushOutbox()).toBeNull()
    const r = await uplink.send('x', 'open')
    expect(r).toMatchObject({ ok: false, error: 'offline' })
    expect(uplink.peekOutbox()?.reason).toBe('open')
  })

  it('개발 서버처럼 200이지만 저장 결과가 없으면 실패로 본다', async () => {
    const { uplink } = setup(() => jsonResponse(200, {}))
    const r = await uplink.send('x', 'manual')
    expect(r.ok).toBe(false)
    expect(r.error).toBe('no-api')
  })

  it('beacon은 ?m=1을 붙여 보내고 보관함은 남겨 둔다', () => {
    const { uplink, beacons } = setup(() => jsonResponse(200, { url: 'u' }))
    expect(uplink.beacon('bye', 'hidden')).toBe(true)
    expect(beacons[0]!.url).toBe('/api/log?m=1')
    expect(uplink.peekOutbox()?.body).toBe('bye')
  })

  it('보내는 동안 더 새 본문이 보관함에 들어오면 성공해도 지우지 않는다', async () => {
    const holder: { uplink?: LogUplink; tick?: (ms: number) => void } = {}
    const s = setup(async () => {
      holder.tick!(50)
      holder.uplink!.stash('newer', 'stash')
      return jsonResponse(200, { url: 'u', bytes: 1 })
    })
    holder.uplink = s.uplink
    holder.tick = s.tick
    const r = await s.uplink.send('older', 'race-90s')
    expect(r.ok).toBe(true)
    expect(s.uplink.peekOutbox()?.body).toBe('newer')
  })

  it('보관함에는 최근 쪽만 남기고, 큰 본문에는 keepalive를 켜지 않는다', async () => {
    const { uplink, calls } = setup(() => jsonResponse(500, {}))
    const big = 'a'.repeat(OUTBOX_MAX_CHARS) + 'TAIL'
    await uplink.send(big, 'finished')
    expect(calls[0]!.init.keepalive).toBe(false)
    const kept = uplink.peekOutbox()!.body
    expect(kept.length).toBe(OUTBOX_MAX_CHARS)
    expect(kept.endsWith('TAIL')).toBe(true)
  })
})
