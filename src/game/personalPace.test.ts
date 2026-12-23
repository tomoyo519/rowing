import { describe, it, expect } from 'vitest'
import { baseEquivalent, personalBaseSplit, personalPace, PERSONAL_PACE_MIN_SECONDS } from './personalPace'
import { COURSES } from './courses'
import { meanIntensity } from './profile'
import type { SessionRecord } from './history'

const easy20 = COURSES.find(c => c.id === 'thames-easy-20')!
const interval30 = COURSES.find(c => c.id === 'henley-interval-30')!

let seq = 0
const rec = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: `r${++seq}`, at: '2026-12-22T11:00:00.000Z', courseId: easy20.id,
  courseName: easy20.name, courseType: easy20.type, venue: 'x',
  durationSec: 1200, baseSplit: 135, elapsed: 1200, distance: 6000,
  avgSplit: 100, avgSpm: 24, avgPower: 180, strokeCount: 480,
  gap: 0, completed: true, curve: [], ...over,
})

describe('기록 하나의 기준 스플릿 환산', () => {
  it('코스의 평균 강도를 곱해 강도 1.0 기준으로 되돌린다', () => {
    const mean = meanIntensity(easy20.profile, 1200)
    expect(baseEquivalent(rec({ avgSplit: 100 }))!).toBeCloseTo(100 * mean, 1)
    const meanI = meanIntensity(interval30.profile, 1800)
    expect(baseEquivalent(rec({ courseId: interval30.id, elapsed: 1800, avgSplit: 110 }))!).toBeCloseTo(110 * meanI, 1)
  })

  it('화면 페이스 평균(paceSplit)이 있으면 그것을 쓴다', () => {
    const mean = meanIntensity(easy20.profile, 1200)
    expect(baseEquivalent(rec({ avgSplit: 100, paceSplit: 118 }))!).toBeCloseTo(118 * mean, 1)
  })

  it('모르는 코스는 강도 1.0으로 본다', () => {
    expect(baseEquivalent(rec({ courseId: 'gone', avgSplit: 104 }))).toBe(104)
  })

  it(`${PERSONAL_PACE_MIN_SECONDS}초보다 짧거나 페이스가 말이 안 되는 기록은 쓰지 않는다`, () => {
    expect(baseEquivalent(rec({ elapsed: 120 }))).toBeNull()
    expect(baseEquivalent(rec({ avgSplit: Infinity }))).toBeNull()
    expect(baseEquivalent(rec({ avgSplit: 30 }))).toBeNull()
    expect(baseEquivalent(rec({ avgSplit: 500 }))).toBeNull()
    expect(baseEquivalent(rec({ avgSplit: NaN, paceSplit: undefined }))).toBeNull()
  })
})

describe('내 기준 스플릿', () => {
  it('기록이 없으면 null', () => {
    expect(personalBaseSplit([])).toBeNull()
    expect(personalBaseSplit([rec({ elapsed: 60 })])).toBeNull()
  })

  it('최근 세 번의 평균 — 더 오래된 기록은 보지 않는다', () => {
    const history = [
      rec({ at: '2026-12-22T11:00:00.000Z', courseId: 'gone', avgSplit: 98 }),
      rec({ at: '2026-12-21T11:00:00.000Z', courseId: 'gone', avgSplit: 100 }),
      rec({ at: '2026-12-20T11:00:00.000Z', courseId: 'gone', avgSplit: 102 }),
      rec({ at: '2026-12-10T11:00:00.000Z', courseId: 'gone', avgSplit: 150 }),
    ]
    expect(personalBaseSplit(history)).toBe(100)
  })

  it('순서가 섞여 있어도 날짜로 최근을 고르고, 못 쓰는 기록은 건너뛴다', () => {
    const history = [
      rec({ at: '2026-12-10T11:00:00.000Z', courseId: 'gone', avgSplit: 150 }),
      rec({ at: '2026-12-22T11:00:00.000Z', courseId: 'gone', avgSplit: 98, elapsed: 90 }),   // 너무 짧다
      rec({ at: '2026-12-21T11:00:00.000Z', courseId: 'gone', avgSplit: 100 }),
      rec({ at: '2026-12-20T11:00:00.000Z', courseId: 'gone', avgSplit: 104 }),
    ]
    expect(personalBaseSplit(history)).toBe(Math.round((100 + 104 + 150) / 3))
  })

  it('기록이 하나뿐이면 그 하나가 기준이다 (실기기: 30분 평균 1:38.6)', () => {
    expect(personalBaseSplit([rec({ courseId: 'gone', elapsed: 1800, avgSplit: 98.6 })])).toBe(99)
  })
})

describe('내 페이스가 화면 페이스로 잰 값인지 (measured)', () => {
  it('쓴 기록이 모두 화면 페이스 평균을 갖고 있으면 true', () => {
    const p = personalPace([
      rec({ at: '2026-12-22T11:00:00.000Z', courseId: 'gone', avgSplit: 98, paceSplit: 100 }),
      rec({ at: '2026-12-21T11:00:00.000Z', courseId: 'gone', avgSplit: 99, paceSplit: 102 }),
    ])!
    expect(p).toEqual({ split: 101, measured: true })
  })

  it('예전 빌드의 기록(거리로 낸 평균뿐)이 하나라도 섞이면 false — 달리면서 다시 맞춘다', () => {
    const old = rec({ at: '2026-12-20T11:00:00.000Z', courseId: 'gone', avgSplit: 98.6 })
    expect(personalPace([old])).toEqual({ split: 99, measured: false })
    expect(personalPace([rec({ at: '2026-12-22T11:00:00.000Z', courseId: 'gone', avgSplit: 98, paceSplit: 100 }), old])!.measured).toBe(false)
  })

  it('쓰지 않은 기록(짧거나 네 번째부터)은 판정에 넣지 않는다', () => {
    const measured = (at: string) => rec({ at, courseId: 'gone', avgSplit: 100, paceSplit: 100 })
    const p = personalPace([
      measured('2026-12-22T11:00:00.000Z'), measured('2026-12-21T11:00:00.000Z'), measured('2026-12-20T11:00:00.000Z'),
      rec({ at: '2026-12-19T11:00:00.000Z', courseId: 'gone', avgSplit: 100 }),            // 네 번째 — 안 쓴다
      rec({ at: '2026-12-23T11:00:00.000Z', courseId: 'gone', avgSplit: 100, elapsed: 90 }), // 너무 짧다 — 안 쓴다
    ])!
    expect(p.measured).toBe(true)
  })

  it('기록이 없으면 null', () => {
    expect(personalPace([])).toBeNull()
  })

  it('레이스가 받는 범위(1:10~4:00) 안으로 자른다 — 티어에 보이는 숫자로 실제 출발한다', () => {
    expect(personalPace([rec({ courseId: 'gone', avgSplit: 62 })])!.split).toBe(70)
    expect(personalPace([rec({ courseId: 'gone', avgSplit: 290 })])!.split).toBe(240)
  })
})
