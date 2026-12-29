import { COURSES } from './courses'
import type { SessionRecord } from './history'
import { meanIntensityBetween } from './profile'
import { BASE_SPLIT_MAX, BASE_SPLIT_MIN } from './state'
import { recordScale, sameScale } from './paceScale'

/**
 * 맞춤 페이스 — 페이스 보트의 기준 스플릿을 내 최근 기록에서 잡는다.
 *
 * 고정 티어(2:30~1:45)는 콘솔이 페이스를 어떻게 치는지 모른다. 같은 힘에 1:38을 보이는 콘솔에서는 가장 빠른 티어도 느려서
 * 페이스 보트가 출발 몇 분 만에 뒤로 사라지고, 반대로 박하게 치는 콘솔에서는 따라갈 수 없이 앞서 나간다.
 * 내가 이 기기에서 실제로 낸 페이스가 기준이면 페이스 보트는 늘 보이는 거리에 있다.
 */

/** 최근 몇 번의 기록을 평균하는지 */
export const PERSONAL_PACE_SESSIONS = 3
/** 이보다 짧은(초) 기록은 내 페이스로 보지 않는다 — 시험 삼아 탄 것 */
export const PERSONAL_PACE_MIN_SECONDS = 300
/**
 * 페이스로 볼 수 있는 범위 (초/500m) — 기록 화면의 성장 비교(growth.ts)도 같은 범위의 기록만 견준다.
 * 물 위의 페이스로 본다: 페이스를 5~10분대로 보내는 콘솔의 기록(화면 8:00, 거리로는 1:38)은 배율로 나눈 값이 이 안에 들어야 한다.
 */
export const PERSONAL_PACE_SPLIT_MIN = 60
export const PERSONAL_PACE_SPLIT_MAX = 300

/**
 * 기록 하나를 '기준 스플릿'(강도 1.0일 때의 스플릿)으로 환산한다.
 * 코스마다 평균 강도가 달라 평균 스플릿을 그대로 쓰면 가벼운 코스를 탄 다음 날 목표가 느려진다 — 그 코스의 평균 강도를 곱해 되돌린다.
 * 화면 페이스의 평균(paceSplit)이 있으면 그것을, 없으면(예전 기록) 거리로 낸 평균 스플릿을 쓴다:
 * 페이스 보트는 화면 페이스와 견주므로 화면 페이스 기준이 맞다.
 */
export function baseEquivalent(r: Pick<SessionRecord, 'courseId' | 'elapsed' | 'distance' | 'avgSplit' | 'paceSplit'>): number | null {
  const split = r.paceSplit ?? r.avgSplit
  if (!isRealPace(r) || !(r.elapsed >= PERSONAL_PACE_MIN_SECONDS)) return null
  const course = COURSES.find(c => c.id === r.courseId)
  const mean = course ? meanIntensityBetween(course.profile, 0, r.elapsed) : 1
  return split * mean
}

/**
 * 기록의 페이스가 젓는 페이스인지 — 거의 멈춰 있었거나 값이 튄 기록을 거른다.
 * 화면 페이스를 그 기록의 배율로 나눈 값(물 위의 페이스)이 1:00~5:00 안이어야 한다. 같은 자인 기록은 화면 페이스 그대로 본다.
 */
export function isRealPace(r: Pick<SessionRecord, 'elapsed' | 'distance' | 'avgSplit' | 'paceSplit'>): boolean {
  const split = (r.paceSplit ?? r.avgSplit) / recordScale(r)
  return isFinite(split) && split >= PERSONAL_PACE_SPLIT_MIN && split <= PERSONAL_PACE_SPLIT_MAX
}

export interface PersonalPace {
  /** 내 기준 스플릿 (초/500m, 정수) */
  split: number
  /** 쓴 기록들의 페이스 눈금 배율 (같은 자면 1) — 이 페이스로 갈 물 위의 거리를 낼 때 곱한다 */
  scale: number
  /**
   * 쓴 기록이 모두 화면 페이스의 평균(paceSplit)을 갖고 있는지.
   * 예전 빌드의 기록은 거리로 낸 평균 스플릿뿐이라, 페이스와 거리를 따로 치는 콘솔에서는 화면 페이스와 다를 수 있다 —
   * false면 이 값으로 출발하되 달리면서 한 번 다시 맞춘다 (Session.autoPaceAt).
   */
  measured: boolean
}

/**
 * 최근 기록(최대 PERSONAL_PACE_SESSIONS번)에서 낸 내 페이스. 쓸 기록이 없으면 null.
 * 페이스 눈금이 같은 기록끼리만 평균 낸다 — 화면 페이스가 1:38이던 예전 기록과 8:00인 새 기록을 섞으면 어느 쪽도 아닌 목표가 나온다.
 * @param history 순서는 상관없다 (날짜로 다시 줄 세운다)
 * @param scale 지금 연결된 기기의 배율을 알면 그 값 (같은 자면 1). 모르면(null) 가장 최근 기록의 배율을 따른다
 */
export function personalPace(history: readonly SessionRecord[], sessions = PERSONAL_PACE_SESSIONS, scale: number | null = null): PersonalPace | null {
  const recent: number[] = []
  const scales: number[] = []
  let measured = true
  let ref = scale
  for (const r of [...history].sort((a, b) => b.at.localeCompare(a.at))) {
    const base = baseEquivalent(r)
    if (base === null) continue
    const k = recordScale(r)
    ref ??= k
    if (!sameScale(k, ref)) continue
    recent.push(base)
    scales.push(k)
    if (r.paceSplit === undefined) measured = false
    if (recent.length >= sessions) break
  }
  if (!recent.length) return null
  // 레이스가 받는 기준 스플릿의 범위 안으로 — 티어에 보이는 숫자와 실제 출발하는 숫자가 같아야 한다
  const mean = recent.reduce((a, b) => a + b, 0) / recent.length
  return {
    split: Math.min(BASE_SPLIT_MAX, Math.max(BASE_SPLIT_MIN, Math.round(mean))),
    scale: scales.reduce((a, b) => a + b, 0) / scales.length,
    measured,
  }
}

/** 최근 기록에서 낸 내 기준 스플릿 (초/500m, 정수). 쓸 기록이 없으면 null. */
export function personalBaseSplit(history: readonly SessionRecord[], sessions = PERSONAL_PACE_SESSIONS): number | null {
  return personalPace(history, sessions)?.split ?? null
}
