import { totalDistance, type SessionRecord } from './history'
import { addDays, dateKeyOf } from './journal'
import { isRealPace, PERSONAL_PACE_MIN_SECONDS, PERSONAL_PACE_SESSIONS, PERSONAL_PACE_SPLIT_MAX, PERSONAL_PACE_SPLIT_MIN } from './personalPace'
import { recordScale, sameScale } from './paceScale'
import { weekStart } from './progress'

/**
 * 과거의 나와 지금의 나 — 기록 화면의 성장 비교.
 *
 * 하루 기록은 컨디션에 흔들리므로 한 번과 한 번을 견주지 않고 몇 번의 평균끼리 견준다.
 * '지금의 나'는 맞춤 페이스(personalPace.ts)와 같은 기준이다: 5분 이상 탔고 페이스로 볼 수 있는(1:00~5:00/500m) 최근 세 번의 평균.
 * 값은 화면에 적히는 평균 스플릿(avgSplit)이다 — 아래 목록의 숫자와 같은 숫자를 평균 낸다.
 * 페이스는 눈금이 같은 기록끼리만 견준다 (paceScale.ts): 가장 최근 기록과 배율이 다른 기록(화면 페이스를 거리로 내던 예전 기록 등)은
 * 페이스 비교에서만 빠지고 거리·파워 비교에는 그대로 들어간다.
 * 코스마다 강도가 달라 '전체'는 대략의 흐름이고, 코스를 고르면 같은 코스 완주끼리 같은 자로 잰다.
 *
 * 순수 함수다 (DOM·저장소 없음). 화면은 ui/growthPanel.ts.
 */

/** 평균을 내는 최대 횟수 */
export const WINDOW = PERSONAL_PACE_SESSIONS
/** 이보다 짧게 끊은 기록은 견주지 않는다 (초) */
export const MIN_SECONDS = PERSONAL_PACE_MIN_SECONDS
/** 페이스로 볼 수 있는 범위 (초/500m). 벗어난 기록(거의 멈춰 있었거나 값이 튄 것)은 견주지 않는다 — 평균과 최고를 흐린다 */
export const SPLIT_RANGE = [PERSONAL_PACE_SPLIT_MIN, PERSONAL_PACE_SPLIT_MAX] as const
/** 한 구간의 주 수 — '최근 4주'와 '그 전 4주' */
export const BLOCK_WEEKS = 4

export type MetricId = 'pace' | 'power' | 'stroke' | 'distance'

export interface Metric {
  id: MetricId
  label: string
  unit: string
  /** 작을수록 좋다 (페이스) */
  lowerIsBetter: boolean
  /** 화면에 적는 소수 자릿수. 견줄 때도 이 자리로 반올림한 값끼리 견준다 — 적힌 두 값과 적힌 차이가 어긋나지 않게 */
  digits: number
  /** 이보다 작은 차이는 '비슷'으로 본다 — 적었을 때의 한 눈금 (페이스는 비교 칩과 같은 0.5초) */
  epsilon: number
  /** @param scale 견주는 기록들의 기준 배율 (comparableScale). 페이스만 쓴다 */
  value(r: SessionRecord, scale?: number): number | null
}

const positive = (v: number): number | null => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null)
const paceOf = (r: SessionRecord, scale?: number): number | null =>
  positive(r.avgSplit) !== null && isRealPace(r) && (scale === undefined || sameScale(recordScale(r), scale)) ? r.avgSplit : null

/** 견줄 기록들의 기준 배율 — 가장 최근 기록의 것. 기록이 없으면 1 */
export function comparableScale(rows: readonly SessionRecord[]): number {
  const last = rows[rows.length - 1]
  return last ? recordScale(last) : 1
}

export const METRICS: readonly Metric[] = [
  { id: 'pace', label: '페이스', unit: '/500m', lowerIsBetter: true, digits: 1, epsilon: 0.5, value: paceOf },
  { id: 'power', label: '평균 파워', unit: 'W', lowerIsBetter: false, digits: 0, epsilon: 1, value: r => positive(r.avgPower) },
  { id: 'stroke', label: '스트로크당 거리', unit: 'm', lowerIsBetter: false, digits: 1, epsilon: 0.1, value: r => positive(r.distance / r.strokeCount) },
  { id: 'distance', label: '세션당 거리', unit: 'km', lowerIsBetter: false, digits: 2, epsilon: 0.01, value: r => positive(totalDistance(r) / 1000) },
]

export function metricOf(id: MetricId): Metric {
  return METRICS.find(m => m.id === id)!
}

// ── 고르기 ──────────────────────────────────────────────────

export interface CourseOption {
  key: string
  label: string
  /** 완주 횟수 */
  count: number
}

/** 같은 코스라도 시간이 다르면 다른 코스로 친다 (progress.courseTrend와 같은 기준) */
export function courseKey(r: Pick<SessionRecord, 'courseId' | 'durationSec'>): string {
  return `${r.courseId}|${r.durationSec}`
}

/** 코스를 골랐으면 그 코스의 기록만 (이른 순). 끊은 기록·짧은 기록도 들어 있다 — 저은 거리를 셀 때 쓴다 */
export function inCourse(history: readonly SessionRecord[], course: string | null = null): SessionRecord[] {
  return history
    .filter(r => dateKeyOf(r.at) !== '' && (course === null || courseKey(r) === course))
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** 견줄 수 있는 기록 (이른 순). 코스를 골랐으면 완주한 것만 — 중간에 그만둔 기록은 같은 자로 잴 수 없다 */
export function comparable(history: readonly SessionRecord[], course: string | null = null): SessionRecord[] {
  return inCourse(history, course)
    .filter(r => r.elapsed >= MIN_SECONDS && METRICS[0]!.value(r) !== null && (course === null || r.completed))
}

/** 두 번 이상 완주한 코스 — 많이 탄 순, 같으면 최근에 탄 순 */
export function courseOptions(history: readonly SessionRecord[]): CourseOption[] {
  const by = new Map<string, CourseOption & { last: string }>()
  for (const r of comparable(history)) {
    if (!r.completed) continue
    const key = courseKey(r)
    const o = by.get(key) ?? { key, label: '', count: 0, last: '' }
    o.count++
    o.last = r.at
    o.label = `${r.courseName} ${Math.round(r.durationSec / 60)}분`   // 이름이 바뀌었으면 최근 이름
    by.set(key, o)
  }
  return [...by.values()]
    .filter(o => o.count >= 2)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .map(({ key, label, count }) => ({ key, label, count }))
}

// ── 과거의 나 vs 지금의 나 ──────────────────────────────────

/** first = 처음 탔을 때, month = 4주 전 */
export type Basis = 'first' | 'month'

export interface MetricChange {
  id: MetricId
  /** 화면에 적는 자리로 반올림한 평균 */
  past: number
  now: number
  /** 좋아진 만큼 — 언제나 +가 좋은 쪽 (페이스는 줄어든 초). 반올림한 두 값의 차이다 */
  gain: number
  state: 'better' | 'same' | 'lower'
}

export interface Comparison {
  basis: Basis
  /** 평균을 낸 기록들 (이른 순). 두 묶음은 겹치지 않는다 */
  past: SessionRecord[]
  now: SessionRecord[]
  /** 페이스를 견준 눈금의 배율 — 그 페이스로 갈 물 위의 거리를 낼 때 곱한다 (같은 자면 1) */
  scale: number
  changes: MetricChange[]
}

/** '최근 4주'가 시작되는 월요일 — 이번 주까지 네 주 */
export function recentStart(today: string): string {
  return addDays(weekStart(today), -(BLOCK_WEEKS - 1) * 7)
}

const roundTo = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

function mean(rs: readonly SessionRecord[], m: Metric, scale: number): number | null {
  // 값이 없는 기록(파워를 안 보내는 기기, 페이스 눈금이 다른 기록 등)은 빼고 평균 낸다
  const vs = rs.map(r => m.value(r, scale)).filter((v): v is number => v !== null)
  return vs.length ? roundTo(vs.reduce((a, b) => a + b, 0) / vs.length, m.digits) : null
}

/**
 * 과거의 나와 지금의 나를 평균끼리 견준다. 견줄 만큼 기록이 없으면 null.
 *  - first: 처음 k번과 최근 k번 (k는 최대 WINDOW, 서로 겹치지 않게 기록 수의 절반까지)
 *  - month: 최근 4주에 탄 것 가운데 최근 k번과, 그 전 4주에 탄 것 가운데 마지막 k번.
 *    더 오래전 기록은 '4주 전의 나'가 아니므로 쓰지 않는다 — 주마다 저은 거리의 두 구간과 같은 구간이다
 * @param rows comparable()의 결과 (이른 순)
 */
export function compare(rows: readonly SessionRecord[], basis: Basis, today: string): Comparison | null {
  let past: SessionRecord[], now: SessionRecord[]
  if (basis === 'first') {
    const k = Math.min(WINDOW, Math.floor(rows.length / 2))
    if (k < 1) return null
    past = rows.slice(0, k)
    now = rows.slice(-k)
  } else {
    const cut = recentStart(today), from = addDays(cut, -BLOCK_WEEKS * 7)
    const older = rows.filter(r => dateKeyOf(r.at) >= from && dateKeyOf(r.at) < cut)
    const newer = rows.filter(r => dateKeyOf(r.at) >= cut)
    const k = Math.min(WINDOW, older.length, newer.length)
    if (k < 1) return null
    past = older.slice(-k)
    now = newer.slice(-k)
  }
  const scale = comparableScale(rows)
  const changes: MetricChange[] = []
  for (const m of METRICS) {
    const a = mean(past, m, scale), b = mean(now, m, scale)
    if (a === null || b === null) continue
    const gain = roundTo(m.lowerIsBetter ? a - b : b - a, m.digits)
    changes.push({ id: m.id, past: a, now: b, gain, state: gain >= m.epsilon ? 'better' : gain <= -m.epsilon ? 'lower' : 'same' })
  }
  return { basis, past, now, scale, changes }
}

/** 이 페이스(초/500m)로 seconds초를 타면 가는 거리 (m) */
export function distanceAt(split: number, seconds: number): number {
  return (500 * seconds) / split
}

// ── 기록마다의 흐름 ─────────────────────────────────────────

export interface GrowthPoint {
  id: string
  /** YYYY-MM-DD (KST) */
  date: string
  courseName: string
  value: number
  /** 이 기록까지 최근 WINDOW번의 평균 */
  avg: number
  /** 가장 좋은 기록 (같은 값이 둘이면 나중 것) */
  best: boolean
  /** 비교에서 '지금의 나'로 평균 낸 기록 */
  now: boolean
}

export function growthSeries(rows: readonly SessionRecord[], id: MetricId, cmp: Comparison | null = null): GrowthPoint[] {
  const m = metricOf(id)
  const scale = comparableScale(rows)
  const vs = rows.flatMap(r => { const v = m.value(r, scale); return v === null ? [] : [{ r, v }] })
  if (!vs.length) return []
  const all = vs.map(x => x.v)
  const bestAt = all.lastIndexOf(m.lowerIsBetter ? Math.min(...all) : Math.max(...all))
  const now = new Set(cmp?.now.map(r => r.id))
  return vs.map(({ r, v }, i) => {
    const w = all.slice(Math.max(0, i - WINDOW + 1), i + 1)
    return {
      id: r.id, date: dateKeyOf(r.at), courseName: r.courseName, value: v,
      avg: w.reduce((a, b) => a + b, 0) / w.length,
      best: i === bestAt,
      now: now.has(r.id),
    }
  })
}

// ── 주마다 저은 거리 ────────────────────────────────────────

export interface WeekBar {
  /** 그 주의 월요일 */
  monday: string
  meters: number
  sessions: number
  /** 이번 주 */
  current: boolean
  /** now = 최근 4주, past = 그 전 4주 */
  block: 'past' | 'now'
}

export interface WeeklyVolume {
  /** 여덟 주, 이른 순. 마지막이 이번 주 */
  weeks: WeekBar[]
  /** 최근 4주와 그 전 4주에 저은 거리 (m) — 막대의 합과 같다 */
  recent: number
  before: number
}

/**
 * 최근 4주와 그 전 4주를 주마다 나눠 센다. 연장한 만큼도 저은 거리다.
 * @param rows inCourse()의 결과 — 끊은 기록·짧은 기록도 센다
 */
export function weeklyVolume(rows: readonly SessionRecord[], today: string): WeeklyVolume {
  const monday = weekStart(today)
  const count = BLOCK_WEEKS * 2
  const weeks: WeekBar[] = Array.from({ length: count }, (_, i) => {
    const m = addDays(monday, (i - count + 1) * 7)
    return { monday: m, meters: 0, sessions: 0, current: m === monday, block: i < BLOCK_WEEKS ? 'past' : 'now' }
  })
  const at = new Map(weeks.map(w => [w.monday, w]))
  for (const r of rows) {
    const day = dateKeyOf(r.at)
    const w = day && day <= today ? at.get(weekStart(day)) : undefined
    if (!w) continue
    w.meters += totalDistance(r)
    w.sessions++
  }
  const sum = (block: WeekBar['block']) => weeks.filter(w => w.block === block).reduce((a, w) => a + w.meters, 0)
  return { weeks, recent: sum('now'), before: sum('past') }
}

/** 이 기록 바로 앞에 같은 코스를 완주한 기록 — 기록 하나를 펼쳤을 때 겹쳐 보는 '지난번의 나' */
export function previousSame(rec: SessionRecord, history: readonly SessionRecord[]): SessionRecord | null {
  if (!rec.completed) return null
  let prev: SessionRecord | null = null
  for (const r of history) {
    if (r.id === rec.id || !r.completed || courseKey(r) !== courseKey(rec) || r.at >= rec.at) continue
    if (!prev || r.at > prev.at) prev = r
  }
  return prev
}
