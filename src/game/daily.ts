import { COURSES, PACE_TIERS } from './courses'
import { GAME_MODES, type GameModeId } from './modes'
import { seededRandom } from './random'
import { apiUrl } from '../apiBase'

/**
 * 오늘의 도전 — 날짜가 seed인 코스·모드·페이스를 모두가 같은 조건으로 탄다.
 *
 * 상어의 덮치는 시각, 파워 구간, 백조, 날씨까지 같은 seed에서 나오므로 정말 같은 레이스다.
 * 결과는 서버(/api/daily → Vercel Blob)에 올라가 하루치 순위표가 된다. 올리는 건 선택이고 별명만 보인다.
 */
export const NICKNAME_KEY = 'makeRowing.nickname.v1'
export const DEVICE_KEY = 'makeRowing.device.v1'
export const NICKNAME_MAX = 12

export interface DailyChallenge {
  /** YYYY-MM-DD (KST) */
  date: string
  courseId: string
  mode: GameModeId
  tierId: string
  /** Session의 weatherSeed 꼬리 — `${courseId}:${seed}`로 쓴다 */
  seed: string
  /** '11월 10일' */
  label: string
}

/**
 * 이 날짜(KST)부터 오늘의 도전에 레가타·스프린트 결투가 섞인다. 그 전 날짜는 예전 세 모드 그대로다 —
 * 두 모드를 배포한 날(2026-12-29)의 도전이 하루 중간에 바뀌지 않고, 지난 순위표의 조건도 그대로 다시 나온다.
 */
export const DAILY_FIVE_MODES_FROM = '2026-12-30'

/** 날짜 seed의 난수 하나(0~1)를 그날의 모드로 바꾼다 */
export function dailyMode(r: number, dateKey: string): GameModeId {
  if (dateKey < DAILY_FIVE_MODES_FROM) return r < 0.4 ? 'classic' : r < 0.7 ? 'shark' : 'chase'
  return r < 0.28 ? 'classic' : r < 0.46 ? 'shark' : r < 0.64 ? 'chase' : r < 0.82 ? 'regatta' : 'duel'
}

/** KST(UTC+9, 서머타임 없음) 기준 YYYY-MM-DD */
export function kstDateKey(nowMs = Date.now()): string {
  return new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10)
}

export function dateLabel(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number)
  return `${m}월 ${d}일`
}

export function dailyChallenge(dateKey = kstDateKey()): DailyChallenge {
  const random = seededRandom(`daily:${dateKey}`)
  const course = COURSES[Math.floor(random() * COURSES.length)]!
  const mode = dailyMode(random(), dateKey)
  // 가볍게·전력은 빼고 스테디·강하게·레이스 중에서 — 순위표는 비슷한 페이스에서 재밌다
  const tiers = PACE_TIERS.filter(t => t.id === 'steady' || t.id === 'strong' || t.id === 'race')
  const tier = tiers[Math.floor(random() * tiers.length)] ?? PACE_TIERS[1]!
  return { date: dateKey, courseId: course.id, mode, tierId: tier.id, seed: `daily-${dateKey}`, label: dateLabel(dateKey) }
}

export function modeLabel(mode: GameModeId): string {
  return GAME_MODES.find(m => m.id === mode)?.label ?? '클래식'
}

export interface LeaderboardEntry {
  name: string
  distance: number
  courseId: string
  mode: GameModeId
  /** 상어: 잡힌 횟수, 추월: 추월 수, 레가타: 순위, 결투: 이긴 횟수 */
  modeScore: number
  /** 평균 스플릿 (초/500m) */
  avgSplit: number
  at: string
  /** 내 기기에서 올린 항목인지 — 서버가 deviceId로 표시 */
  mine?: boolean
}

/**
 * 별명과 기기 id는 한 번 정하면 이 기기에서 계속 같아야 한다. localStorage에 두고 쿠키에도 같은 값을 적어 둔다 —
 * 브라우저가 한쪽 저장소만 비웠을 때 다른 쪽에서 되살린다. 쿠키는 이 사이트에만 가고(SameSite=Lax) 400일 뒤에 끝나며,
 * 앱을 열 때마다 다시 적어 기한을 늘린다. 둘 다 지워지면(사이트 데이터 삭제·다른 브라우저·다른 주소) 되살릴 수 없다.
 */
const KEEP_DAYS = 400

function readCookie(key: string): string | null {
  try {
    for (const part of document.cookie.split('; ')) {
      const eq = part.indexOf('=')
      if (eq > 0 && part.slice(0, eq) === key) return decodeURIComponent(part.slice(eq + 1))
    }
  } catch { /* 쿠키 미지원·깨진 값 */ }
  return null
}

function writeCookie(key: string, value: string) {
  try {
    const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${key}=${encodeURIComponent(value)}; Max-Age=${value ? KEEP_DAYS * 86400 : 0}; Path=/; SameSite=Lax${secure}`
  } catch { /* 쿠키 미지원 */ }
}

/** localStorage 값, 없으면(null) 쿠키에 남은 값. 읽은 값은 양쪽에 다시 적어 둔다 */
function loadKept(key: string): string | null {
  let stored: string | null = null
  try { stored = localStorage.getItem(key) } catch { /* 저장소 미지원 */ }
  const value = stored ?? readCookie(key)
  if (value === null) return null
  if (stored === null) { try { localStorage.setItem(key, value) } catch { /* 무시 */ } }
  writeCookie(key, value)
  return value
}

function saveKept(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 저장소 미지원 */ }
  writeCookie(key, value)
}

let askedToPersist = false
/** 브라우저에 "이 사이트 저장소를 마음대로 비우지 말라"고 한 번 부탁한다 (지원하는 브라우저만) */
function askToPersist() {
  if (askedToPersist) return
  askedToPersist = true
  try { void navigator.storage?.persist?.().catch(() => { /* 거절돼도 그대로 */ }) } catch { /* 미지원 */ }
}

export function loadNickname(): string {
  return sanitizeNickname(loadKept(NICKNAME_KEY) ?? '')
}

export function saveNickname(name: string) {
  const clean = sanitizeNickname(name)
  saveKept(NICKNAME_KEY, clean)
  if (clean) askToPersist()
}

/** 제어문자·앞뒤 공백 제거, 길이 제한 */
export function sanitizeNickname(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NICKNAME_MAX)
}

/** 이 브라우저를 구분하는 임의 id. 순위표에서 내 항목을 덮어쓰는 데만 쓴다 */
export function deviceId(): string {
  try {
    const saved = loadKept(DEVICE_KEY)
    if (saved && /^[0-9a-f]{16}$/.test(saved)) return saved
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    const id = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
    saveKept(DEVICE_KEY, id)
    // 어디에도 남지 않으면 매번 다른 id가 되므로 고정 이름으로 둔다
    return loadKept(DEVICE_KEY) === id ? id : 'anonymous-device'
  } catch {
    return 'anonymous-device'
  }
}

export interface DailySubmission {
  date: string
  name: string
  distance: number
  courseId: string
  mode: GameModeId
  modeScore: number
  avgSplit: number
}

/** 순위표에 올린다. 같은 기기의 더 좋은 기록만 남는다(서버 판단). 실패하면 false */
export async function submitDaily(s: DailySubmission, build: string): Promise<{ ok: boolean; rank?: number; error?: string }> {
  try {
    const res = await fetch(apiUrl('/api/daily'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-makerowing': '1' },
      body: JSON.stringify({ ...s, deviceId: deviceId(), build }),
    })
    const data = await res.json().catch(() => ({})) as { rank?: number; error?: string }
    return res.ok ? { ok: true, rank: data.rank } : { ok: false, error: data.error ?? String(res.status) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function fetchLeaderboard(date: string): Promise<{ entries: LeaderboardEntry[]; count: number } | null> {
  try {
    const res = await fetch(apiUrl(`/api/daily?date=${encodeURIComponent(date)}&device=${encodeURIComponent(deviceId())}`))
    if (!res.ok) return null
    const data = await res.json() as { entries?: LeaderboardEntry[]; count?: number }
    return { entries: Array.isArray(data.entries) ? data.entries : [], count: data.count ?? 0 }
  } catch {
    return null
  }
}
