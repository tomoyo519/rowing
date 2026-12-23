import { COURSES } from './courses'
import type { SessionRecord } from './history'
import { meanIntensityBetween } from './profile'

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
/** 페이스로 볼 수 있는 범위 (초/500m) */
const SPLIT_MIN = 60
const SPLIT_MAX = 300

/**
 * 기록 하나를 '기준 스플릿'(강도 1.0일 때의 스플릿)으로 환산한다.
 * 코스마다 평균 강도가 달라 평균 스플릿을 그대로 쓰면 가벼운 코스를 탄 다음 날 목표가 느려진다 — 그 코스의 평균 강도를 곱해 되돌린다.
 * 화면 페이스의 평균(paceSplit)이 있으면 그것을, 없으면(예전 기록) 거리로 낸 평균 스플릿을 쓴다:
 * 페이스 보트는 화면 페이스와 견주므로 화면 페이스 기준이 맞다.
 */
export function baseEquivalent(r: Pick<SessionRecord, 'courseId' | 'elapsed' | 'avgSplit' | 'paceSplit'>): number | null {
  const split = r.paceSplit ?? r.avgSplit
  if (!isFinite(split) || split < SPLIT_MIN || split > SPLIT_MAX || !(r.elapsed >= PERSONAL_PACE_MIN_SECONDS)) return null
  const course = COURSES.find(c => c.id === r.courseId)
  const mean = course ? meanIntensityBetween(course.profile, 0, r.elapsed) : 1
  return split * mean
}

/**
 * 최근 기록(최대 PERSONAL_PACE_SESSIONS번)에서 낸 내 기준 스플릿 (초/500m, 정수). 쓸 기록이 없으면 null.
 * @param history 최신순
 */
export function personalBaseSplit(history: readonly SessionRecord[], sessions = PERSONAL_PACE_SESSIONS): number | null {
  const recent: number[] = []
  for (const r of [...history].sort((a, b) => b.at.localeCompare(a.at))) {
    const base = baseEquivalent(r)
    if (base !== null) recent.push(base)
    if (recent.length >= sessions) break
  }
  if (!recent.length) return null
  return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length)
}
