import { personalBest, totalDistance, type Lifetime, type SessionRecord } from './history'
import { recordScale, sameScale } from './paceScale'
import { addDays, dateKeyOf, isActive, streak as streakOf, type DayMarks } from './journal'

/**
 * 요약 화면의 동기부여 재료 — 레벨, 이번 주, 같은 코스의 최근 추이, 오늘 얻은 배지, 다음 목표.
 *
 * 혼자 타는 사람에게 결과 화면이 해 줄 일은 셋이다: 오늘 해낸 것을 알아봐 주고(배지),
 * 쌓이고 있음을 보여 주고(레벨·이번 주·추이), 다음에 앉을 이유를 준다(다음 목표).
 * 그래서 모든 문장은 해낸 것과 닿을 수 있는 거리로만 말한다 — 모자란 만큼을 빨갛게 적지 않는다.
 *
 * 전부 저장된 기록에서 계산하는 순수 함수다 (DOM·저장소 없음). 화면은 ui/summaryBoost.ts.
 */

// ── 레벨 ────────────────────────────────────────────────────

/**
 * 레벨 L이 시작되는 누적 거리 = LEVEL_UNIT_M × (L−1) × L.
 * 5 · 15 · 30 · 50 · 75 · 105km … 처럼 레벨마다 필요한 거리가 5km씩 늘어난다 —
 * 처음 몇 번은 탈 때마다 오르고, 뒤로 갈수록 몇 번을 모아야 오른다.
 */
export const LEVEL_UNIT_M = 2500

export function levelStart(level: number): number {
  const l = Math.max(1, Math.floor(level))
  return LEVEL_UNIT_M * (l - 1) * l
}

const LEVEL_TITLES: readonly { from: number; title: string }[] = [
  { from: 1, title: '새내기 로어' },
  { from: 3, title: '강물 타는 로어' },
  { from: 5, title: '꾸준한 로어' },
  { from: 8, title: '단단한 로어' },
  { from: 12, title: '베테랑 로어' },
  { from: 16, title: '마스터 로어' },
  { from: 20, title: '전설의 로어' },
]

export function levelTitle(level: number): string {
  let title = LEVEL_TITLES[0]!.title
  for (const t of LEVEL_TITLES) if (level >= t.from) title = t.title
  return title
}

export interface LevelInfo {
  level: number
  title: string
  /** 이 레벨이 시작된 누적 거리·다음 레벨이 시작되는 누적 거리 (m) */
  start: number
  next: number
  /** 이 레벨 안에서 온 거리 (m)와 0~1 비율 */
  into: number
  frac: number
  /** 다음 레벨까지 남은 거리 (m) */
  toNext: number
}

export function levelFor(meters: number): LevelInfo {
  const m = isFinite(meters) && meters > 0 ? meters : 0
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * m) / LEVEL_UNIT_M)) / 2))
  // 제곱근의 반올림 오차를 바로잡는다
  while (levelStart(level + 1) <= m) level++
  while (level > 1 && levelStart(level) > m) level--
  const start = levelStart(level)
  const next = levelStart(level + 1)
  return { level, title: levelTitle(level), start, next, into: m - start, frac: (m - start) / (next - start), toNext: next - m }
}

// ── 이번 주 ─────────────────────────────────────────────────

/** 그 날짜가 든 주의 월요일 */
export function weekStart(dateKey: string): string {
  const dow = new Date(`${dateKey}T00:00:00Z`).getUTCDay()   // 0 = 일
  return addDays(dateKey, -((dow + 6) % 7))
}

const WEEK_LABELS = ['월', '화', '수', '목', '금', '토', '일'] as const

export interface WeekDay {
  date: string
  label: string
  /** 운동한 날 (로잉·준비 운동·직접 추가) */
  active: boolean
  /** 로잉한 날 */
  rowed: boolean
  today: boolean
  future: boolean
  /** 그날 저은 거리 (m) */
  meters: number
}

export interface WeekSummary {
  days: WeekDay[]
  /** 이번 주 로잉 횟수·거리 (m)·운동한 날 수 */
  sessions: number
  meters: number
  activeDays: number
  lastWeek: { sessions: number; meters: number }
}

export function weekSummary(today: string, history: readonly SessionRecord[], marks: ReadonlyMap<string, DayMarks>): WeekSummary {
  const monday = weekStart(today)
  const lastMonday = addDays(monday, -7)
  const perDay = new Map<string, { sessions: number; meters: number }>()
  for (const r of history) {
    const key = dateKeyOf(r.at)
    if (!key) continue
    const d = perDay.get(key) ?? { sessions: 0, meters: 0 }
    d.sessions++
    d.meters += totalDistance(r)
    perDay.set(key, d)
  }
  const days: WeekDay[] = WEEK_LABELS.map((label, i) => {
    const date = addDays(monday, i)
    const m = marks.get(date)
    return {
      date, label,
      active: isActive(m), rowed: !!m?.row,
      today: date === today, future: date > today,
      meters: perDay.get(date)?.meters ?? 0,
    }
  })
  const sum = (from: string) => {
    let sessions = 0, meters = 0
    for (let i = 0; i < 7; i++) {
      const d = perDay.get(addDays(from, i))
      if (d) { sessions += d.sessions; meters += d.meters }
    }
    return { sessions, meters }
  }
  return { days, ...sum(monday), activeDays: days.filter(d => d.active).length, lastWeek: sum(lastMonday) }
}

// ── 같은 코스의 최근 추이 ───────────────────────────────────

export interface TrendPoint {
  id: string
  /** YYYY-MM-DD (KST) */
  date: string
  distance: number
  avgSplit: number
  today: boolean
  /** 보이는 점들 가운데 가장 멀리 간 기록 */
  best: boolean
}

export interface CourseTrend {
  /** 이른 순. 마지막이 오늘 */
  points: TrendPoint[]
  /** 바로 앞 기록보다 얼마나 더 갔는지 (m). 앞 기록이 없으면 null */
  deltaPrev: number | null
  /** 앞선 기록(최대 5회) 평균보다 얼마나 더 갔는지 (m)와 그 횟수 */
  deltaAvg: number | null
  avgOf: number
  /** 이 코스 완주 기록 전체에서 오늘의 순위 (1 = 가장 멀리)와 전체 수 */
  rank: number
  count: number
}

/**
 * 오늘 기록을 같은 코스의 지난 완주들과 나란히 놓는다. 완주한 기록끼리만 비교한다 — 중간에 그만둔 거리는
 * 같은 자로 잴 수 없다. 같은 코스 완주가 오늘뿐이면 null.
 */
export function courseTrend(rec: SessionRecord, history: readonly SessionRecord[], max = 8): CourseTrend | null {
  if (!rec.completed) return null
  const same = history
    .filter(r => r.id !== rec.id && r.completed && r.courseId === rec.courseId && r.durationSec === rec.durationSec && r.at <= rec.at)
    .sort((a, b) => a.at.localeCompare(b.at))
  if (same.length === 0) return null
  const shown = [...same.slice(-(max - 1)), rec]
  const top = Math.max(...shown.map(r => r.distance))
  // 같은 거리가 둘이면 나중 것이 최고 표시를 받는다 (오늘 동률이면 오늘)
  const bestId = [...shown].reverse().find(r => r.distance === top)!.id
  const prev = same[same.length - 1]!
  const recent = same.slice(-5)
  const avg = recent.reduce((a, r) => a + r.distance, 0) / recent.length
  return {
    points: shown.map(r => ({
      id: r.id, date: dateKeyOf(r.at), distance: r.distance, avgSplit: r.avgSplit,
      today: r.id === rec.id, best: r.id === bestId,
    })),
    deltaPrev: rec.distance - prev.distance,
    deltaAvg: rec.distance - avg,
    avgOf: recent.length,
    rank: 1 + same.filter(r => r.distance > rec.distance).length,
    count: same.length + 1,
  }
}

// ── 배지 ────────────────────────────────────────────────────

/** gold = 드문 일 (기록·레벨·누적 돌파), teal = 오늘 잘한 일, plain = 꾸준함 */
export type BadgeTone = 'gold' | 'teal' | 'plain'

export interface Badge {
  id: string
  label: string
  /** 숫자 한 조각 ('+107 m', '4일'). 없으면 빈 문자열 */
  detail: string
  tone: BadgeTone
}

/** 누적 거리 돌파 배지를 주는 지점 (km) */
export const DISTANCE_MILESTONES_KM = [10, 25, 50, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000] as const
/** 'N번째 로잉' 배지를 주는 횟수 */
export const SESSION_MILESTONES = [5, 10, 25, 50, 75, 100, 150, 200, 300, 500] as const
/** 한 화면에 보이는 배지 수 — 많으면 하나하나가 가벼워진다 */
export const MAX_BADGES = 6
/** 후반 가속으로 치는 기준: 후반 절반에 전반보다 이만큼(비율) 더 갔을 때 */
const NEGATIVE_SPLIT_RATIO = 1.01
/** 최고 페이스 배지를 겨루는 최소 시간 (초) — 짧게 끊은 전력 질주가 30분짜리를 이기지 않게 */
const FASTEST_MIN_SECONDS = 600

export interface TrackRow { t: number; d: number }

/** 후반 절반에 더 멀리 갔는지 — 시간으로 반을 가른다 */
export function isNegativeSplit(track: readonly TrackRow[]): boolean {
  if (track.length < 20) return false
  const first = track[0]!, last = track[track.length - 1]!
  const span = last.t - first.t
  if (span < 300) return false
  const midT = first.t + span / 2
  let mid = first
  for (const row of track) { if (row.t <= midT) mid = row; else break }
  const front = mid.d - first.d
  const back = last.d - mid.d
  return front > 0 && back >= front * NEGATIVE_SPLIT_RATIO
}

export interface BoostInput {
  /** 방금 끝낸 세션의 기록 */
  rec: SessionRecord
  /** 저장된 전체 기록 (rec이 들어 있어도, 없어도 된다) */
  history: readonly SessionRecord[]
  /** 달력 표시 — 오늘 기록이 반영된 뒤의 것 */
  marks: ReadonlyMap<string, DayMarks>
  /** 오늘 (KST YYYY-MM-DD) */
  today: string
  /** 이 세션을 더하기 전·후의 누적 */
  lifetimeBefore: Lifetime
  lifetimeAfter: Lifetime
  /** 코스 구간의 궤적 — 후반 가속을 본다 */
  track?: readonly TrackRow[]
}

export interface Goal {
  id: string
  title: string
  detail: string
}

export interface BoostModel {
  badges: Badge[]
  level: { before: LevelInfo; after: LevelInfo; leveledUp: boolean }
  lifetime: Lifetime
  week: WeekSummary
  /** 오늘까지 이어진 연속 운동 일수 */
  streak: number
  trend: CourseTrend | null
  goals: Goal[]
  /** 이 코스의 이전 최고를 넘었는지·이 코스 첫 완주인지 */
  newRecord: boolean
  firstCompletion: boolean
  /** 축하할 일(새 기록·레벨 업·첫 완주·누적 돌파)이 있는지 — 색종이를 띄울지 */
  celebrate: boolean
}

const km = (m: number, digits = 2) => (m / 1000).toFixed(digits)
/** 같은 시간에 d1 대신 d2를 가려면 500m 스플릿을 몇 초 당겨야 하는지 */
function splitGain(seconds: number, d1: number, d2: number): number {
  if (d1 <= 0 || d2 <= 0) return 0
  return (500 * seconds) / d1 - (500 * seconds) / d2
}

export function buildBoost(input: BoostInput): BoostModel {
  const { rec, today, lifetimeBefore, lifetimeAfter } = input
  const others = input.history.filter(r => r.id !== rec.id)
  const before = levelFor(lifetimeBefore.distance)
  const after = levelFor(lifetimeAfter.distance)
  const leveledUp = after.level > before.level
  const week = weekSummary(today, [rec, ...others], input.marks)
  const streak = streakOf(input.marks, today)
  const trend = courseTrend(rec, others)
  const pb = personalBest(rec.courseId, others.filter(r => r.durationSec === rec.durationSec))
  const newRecord = rec.completed && pb !== null && rec.distance >= pb.distance
  const firstCompletion = rec.completed && pb === null
  const total = totalDistance(rec)

  // ── 배지: 드문 것부터 ──
  const badges: Badge[] = []
  const add = (id: string, label: string, detail: string, tone: BadgeTone) => badges.push({ id, label, detail, tone })
  if (lifetimeBefore.sessions === 0) add('first-row', '첫 로잉', '', 'gold')
  if (newRecord) add('pb', '새 최고 기록', `+${Math.round(rec.distance - pb!.distance)} m`, 'gold')
  else if (firstCompletion) add('first-finish', '이 코스 첫 완주', '', 'gold')
  if (leveledUp) add('level', '레벨 업', `Lv.${after.level}`, 'gold')
  const crossed = DISTANCE_MILESTONES_KM.filter(k => lifetimeBefore.distance < k * 1000 && lifetimeAfter.distance >= k * 1000).pop()
  if (crossed) add('milestone', '누적 거리 돌파', `${crossed} km`, 'gold')
  if (others.length > 0 && total > Math.max(...others.map(totalDistance))) add('longest', '역대 최장 거리', `${km(total)} km`, 'teal')
  // 페이스는 눈금이 같은 기록끼리만 견준다 — 화면 페이스가 8:00인 기기의 기록을 1:40이던 기록과 견주면 영영 못 이기거나 늘 이긴다
  const scale = recordScale(rec)
  const timed = others.filter(r => r.elapsed >= FASTEST_MIN_SECONDS && isFinite(r.avgSplit) && r.avgSplit > 0 && sameScale(recordScale(r), scale))
  if (rec.elapsed >= FASTEST_MIN_SECONDS && isFinite(rec.avgSplit) && rec.avgSplit > 0
    && timed.length > 0 && rec.avgSplit < Math.min(...timed.map(r => r.avgSplit))) {
    add('fastest', '역대 최고 페이스', '', 'teal')
  }
  if (rec.mode === 'shark' && rec.completed && (rec.modeScore ?? 0) === 0) add('shark', '상어 무사 탈출', '', 'teal')
  else if (rec.mode === 'chase' && (rec.modeScore ?? 0) > 0) add('chase', '라이벌 추월', `${rec.modeScore}명`, 'teal')
  else if (rec.mode === 'regatta' && rec.completed && rec.modeScore === 1) add('regatta', '레가타 우승', '', 'teal')
  else if (rec.mode === 'duel' && (rec.modeScore ?? 0) > 0) add('duel', '결투 승리', `${rec.modeScore}승`, 'teal')
  // 반올림해 0m면 이긴 게 아니라 나란히 들어온 것이다 — '승리 +0 m'라고 하지 않는다 (요약의 한 줄 평 "나란히 달렸어요"와 같은 기준)
  else if (!rec.mode && rec.completed && Math.round(rec.gap) >= 1) add('pace', '페이스 보트 승리', `+${Math.round(rec.gap)} m`, 'teal')
  if (input.track && rec.completed && isNegativeSplit(input.track)) add('negative', '후반 가속', '', 'teal')
  if (rec.extra) add('extend', '끝나고 더 탄 날', `+${Math.max(1, Math.round(rec.extra.seconds / 60))}분`, 'teal')
  if (streak >= 2) add('streak', '연속 운동', `${streak}일`, 'plain')
  if (week.sessions >= 2) add('week', '이번 주', `${week.sessions}번째`, 'plain')
  const nth = SESSION_MILESTONES.find(n => lifetimeBefore.sessions < n && lifetimeAfter.sessions >= n)
  if (nth) add('count', `${nth}번째 로잉`, '', 'plain')
  if (rec.prep) add('prep', '준비 운동까지', rec.prep.squats > 0 ? `스쿼트 ${rec.prep.squats}개` : '', 'plain')
  if ((rec.comboBest ?? 0) >= 25) add('combo', '리듬 콤보', `${rec.comboBest}`, 'plain')
  if (rec.completed) add('finish', '완주', `${Math.round(rec.durationSec / 60)}분`, 'plain')
  else if (badges.length === 0) add('showed-up', '오늘도 출석', `${Math.max(1, Math.round(rec.elapsed / 60))}분`, 'plain')

  // ── 다음 목표 셋: 기록 하나, 내일 하나, 쌓이는 것 하나 ──
  const goals: Goal[] = []
  if (rec.completed && pb && !newRecord) {
    const need = pb.distance - rec.distance
    goals.push({
      id: 'record',
      title: `최고 기록까지 ${Math.max(1, Math.round(need))} m`,
      detail: `500m마다 ${Math.max(0.1, splitGain(rec.elapsed, rec.distance, pb.distance) * scale).toFixed(1)}초만 당기면 닿아요`,
    })
  } else if (rec.completed) {
    // 새 기록(또는 첫 완주) 다음엔 오늘보다 조금 먼 깔끔한 숫자 하나
    const target = Math.ceil((rec.distance + 50) / 100) * 100
    goals.push({
      id: 'record',
      title: `다음 목표 ${km(target)} km`,
      detail: `오늘보다 ${Math.round(target - rec.distance)} m · 500m마다 ${Math.max(0.1, splitGain(rec.elapsed, rec.distance, target) * scale).toFixed(1)}초`,
    })
  } else {
    goals.push({
      id: 'finish',
      title: `다음엔 ${Math.round(rec.durationSec / 60)}분 완주`,
      detail: `오늘 ${Math.max(1, Math.round(rec.elapsed / 60))}분까지 왔어요`,
    })
  }
  goals.push({
    id: 'streak',
    title: `내일 타면 연속 ${Math.max(1, streak) + 1}일`,
    detail: streak >= 2 ? `지금 ${streak}일째 이어 가는 중` : '오늘이 1일째',
  })
  // 쌓이는 목표는 셋 중 가장 가까운 것 하나만: 다음 레벨 · 누적 돌파 · 지난주 기록
  const stacking: (Goal & { left: number })[] = []
  const rides = total > 0 ? Math.ceil(after.toNext / total) : 0
  stacking.push({
    id: 'level', left: after.toNext,
    title: `Lv.${after.level + 1}까지 ${km(after.toNext, 1)} km`,
    detail: rides <= 1 ? '다음 로잉에서 레벨 업' : `오늘처럼 ${rides}번이면 올라요`,
  })
  const nextKm = DISTANCE_MILESTONES_KM.find(k => k * 1000 > lifetimeAfter.distance)
  if (nextKm) {
    stacking.push({
      id: 'milestone', left: nextKm * 1000 - lifetimeAfter.distance,
      title: `누적 ${nextKm} km까지 ${km(nextKm * 1000 - lifetimeAfter.distance, 1)} km`,
      detail: `지금까지 ${km(lifetimeAfter.distance, 1)} km`,
    })
  }
  if (week.lastWeek.meters > week.meters) {
    stacking.push({
      id: 'week', left: week.lastWeek.meters - week.meters,
      title: `지난주 기록까지 ${km(week.lastWeek.meters - week.meters, 1)} km`,
      detail: `지난주 ${km(week.lastWeek.meters, 1)} km · 이번 주 ${km(week.meters, 1)} km`,
    })
  }
  stacking.sort((a, b) => a.left - b.left)
  const nearest = stacking[0]!
  goals.push({ id: nearest.id, title: nearest.title, detail: nearest.detail })

  return {
    badges: badges.slice(0, MAX_BADGES),
    level: { before, after, leveledUp },
    lifetime: lifetimeAfter,
    week, streak, trend,
    goals,
    newRecord, firstCompletion,
    celebrate: newRecord || firstCompletion || leveledUp || crossed !== undefined || lifetimeBefore.sessions === 0,
  }
}
