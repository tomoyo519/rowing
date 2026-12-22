/**
 * 진단 로그 전송기.
 *
 * 실기기는 집에 있고 원인을 보는 사람은 다른 곳에 있다. "로그를 보내 주세요"에 기대면 로그는 오지 않는다 —
 * 그래서 앱이 알아서 보낸다: 앱을 열 때, 연결할 때, 레이스 중 주기적으로, 끝날 때, 화면이 가려질 때, 오류가 났을 때.
 *
 * 보내기 전에 본문을 보관함(outbox, localStorage)에 넣어 두고 성공하면 지운다. 네트워크가 끊겼거나 탭이 죽어
 * 못 보낸 로그는 다음에 앱을 열 때 먼저 보낸다. 화면이 닫히는 순간에는 fetch가 끊기므로 sendBeacon을 쓴다
 * (헤더를 못 붙여서 서버는 ?m=1 표시도 받는다).
 */
export const OUTBOX_KEY = 'makeRowing.logOutbox.v1'
/** 보관함에 넣는 본문의 최대 길이 (글자). 넘으면 뒤쪽(최근)만 남긴다 */
export const OUTBOX_MAX_CHARS = 180_000
/** fetch keepalive는 64KB까지만 된다 — 그보다 작을 때만 켠다 */
const KEEPALIVE_MAX_CHARS = 20_000

export interface UplinkResult {
  ok: boolean
  status?: number
  error?: string
  hint?: string
  url?: string
}

export interface OutboxEntry {
  /** 본문을 만든 시각 (ms) */
  at: number
  reason: string
  body: string
}

export interface UplinkDeps {
  fetch: typeof fetch
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  sendBeacon: ((url: string, data: Blob) => boolean) | null
  now: () => number
}

function defaultDeps(): UplinkDeps {
  let storage: UplinkDeps['storage'] = null
  try { storage = typeof localStorage === 'undefined' ? null : localStorage } catch { storage = null }
  const nav = typeof navigator === 'undefined' ? null : navigator
  return {
    fetch: (...args) => fetch(...args),
    storage,
    sendBeacon: nav && typeof nav.sendBeacon === 'function' ? (url, data) => nav.sendBeacon(url, data) : null,
    now: () => Date.now(),
  }
}

export class LogUplink {
  private busy = false
  /** 마지막으로 보내기를 시도한 시각 (ms). 한 번도 없으면 -Infinity */
  lastAttemptAt = -Infinity
  private readonly deps: UplinkDeps

  constructor(private readonly endpoint: string, deps: Partial<UplinkDeps> = {}) {
    this.deps = { ...defaultDeps(), ...deps }
  }

  /** 지금 보내는 중인지 */
  get sending() { return this.busy }

  /** 못 보낸 로그가 남아 있는지 */
  peekOutbox(): OutboxEntry | null {
    try {
      const raw = this.deps.storage?.getItem(OUTBOX_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<OutboxEntry>
      if (typeof parsed.body !== 'string' || !parsed.body) return null
      return { at: Number(parsed.at) || 0, reason: String(parsed.reason ?? ''), body: parsed.body }
    } catch {
      return null
    }
  }

  /** 본문을 보관함에 넣어 둔다 (보내지는 않는다). 레이스 중 주기적으로 불러 탭이 죽어도 궤적이 남게 한다 */
  stash(body: string, reason: string): number {
    const at = this.deps.now()
    const trimmed = body.length > OUTBOX_MAX_CHARS ? body.slice(-OUTBOX_MAX_CHARS) : body
    try { this.deps.storage?.setItem(OUTBOX_KEY, JSON.stringify({ at, reason, body: trimmed })) } catch { /* 저장 공간 초과 — 전송은 계속 시도한다 */ }
    return at
  }

  private clearOutbox(at: number) {
    try {
      const current = this.peekOutbox()
      // 그 사이 더 새 본문이 들어왔으면 지우지 않는다
      if (current && current.at === at) this.deps.storage?.removeItem(OUTBOX_KEY)
    } catch { /* 무시 */ }
  }

  /** 본문을 서버에 보낸다. 성공하면 보관함에서 지운다. 동시에 둘은 보내지 않는다 */
  async send(body: string, reason: string): Promise<UplinkResult> {
    if (this.busy) return { ok: false, error: 'busy' }
    this.busy = true
    this.lastAttemptAt = this.deps.now()
    const at = this.stash(body, reason)
    try {
      const res = await this.deps.fetch(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'text/plain; charset=utf-8', 'x-makerowing': '1' },
        body,
        keepalive: body.length <= KEEPALIVE_MAX_CHARS,
      })
      const data = await res.json().catch(() => ({})) as { url?: string; bytes?: number; error?: string; hint?: string }
      // 개발 서버는 모르는 경로에 index.html을 200으로 준다 — 저장 결과(url·bytes)가 있어야 성공이다
      if (!res.ok || (data.url === undefined && data.bytes === undefined)) {
        return { ok: false, status: res.status, error: data.error ?? (res.ok ? 'no-api' : String(res.status)), hint: data.hint }
      }
      this.clearOutbox(at)
      return { ok: true, status: res.status, url: data.url }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    } finally {
      this.busy = false
    }
  }

  /**
   * 화면이 닫히거나 가려지는 순간에 보낸다. 결과를 알 수 없으므로 보관함은 그대로 둔다
   * (다음에 열 때 한 번 더 간다 — 중복이 유실보다 낫다).
   */
  beacon(body: string, reason: string): boolean {
    this.stash(body, reason)
    this.lastAttemptAt = this.deps.now()
    const beacon = this.deps.sendBeacon
    if (!beacon) return false
    try {
      const sep = this.endpoint.includes('?') ? '&' : '?'
      return beacon(`${this.endpoint}${sep}m=1`, new Blob([body], { type: 'text/plain;charset=utf-8' }))
    } catch {
      return false
    }
  }

  /** 지난번에 못 보낸 로그가 있으면 보낸다. 보낼 게 없으면 null */
  async flushOutbox(): Promise<UplinkResult | null> {
    const pending = this.peekOutbox()
    if (!pending) return null
    const header = `(보관함: ${new Date(pending.at).toISOString()}에 만든 '${pending.reason}' 로그를 지금 보냅니다)\n`
    if (this.busy) return { ok: false, error: 'busy' }
    this.busy = true
    this.lastAttemptAt = this.deps.now()
    try {
      const res = await this.deps.fetch(this.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'text/plain; charset=utf-8', 'x-makerowing': '1' },
        body: header + pending.body,
      })
      const data = await res.json().catch(() => ({})) as { url?: string; bytes?: number; error?: string }
      if (!res.ok || (data.url === undefined && data.bytes === undefined)) {
        return { ok: false, status: res.status, error: data.error ?? (res.ok ? 'no-api' : String(res.status)) }
      }
      this.clearOutbox(pending.at)
      return { ok: true, status: res.status, url: data.url }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    } finally {
      this.busy = false
    }
  }
}
