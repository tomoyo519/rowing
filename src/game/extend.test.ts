import { describe, it, expect } from 'vitest'
import { Session } from './state'
import { COURSES } from './courses'
import { createPowerZones, PowerZoneTracker } from './powerZones'
import { totalDistance, totalSeconds, totals, type SessionRecord } from './history'
import type { RowerSample } from '../types'

const easy20 = COURSES.find(c => c.id === 'thames-easy-20')!
const interval30 = COURSES.find(c => c.id === 'henley-interval-30')!

/** 2Hz로 seconds초 동안 목표 속도로 젓는다 (큰 걸음으로 빨리 돌린다) */
function row(s: Session, clock: { at: number; dist: number; count: number }, seconds: number, speed = 500 / 135) {
  for (let t = 0; t < seconds - 1e-9; t += 0.5) {
    clock.at += 500
    clock.dist += speed * 0.5
    if (Math.round(t * 2) % 5 === 0) clock.count += 1
    const sample: RowerSample = {
      at: clock.at, strokeRate: 24, strokeCount: clock.count, totalDistance: Math.round(clock.dist), instantaneousPace: Math.round(500 / speed),
    }
    s.onSample(sample)
    for (let k = 0; k < 5; k++) s.update(0.1)
  }
}

function started(course = easy20) {
  const s = new Session(course, 135)
  s.start()
  return { s, clock: { at: 0, dist: 100, count: 10 } }
}

describe('세션 끝에서 "10분 더"', () => {
  it('기본은 코스 길이에서 스스로 끝난다', () => {
    const { s, clock } = started()
    row(s, clock, 20 * 60 + 2)
    expect(s.phase).toBe('finished')
    expect(s.reachedEnd).toBe(false)
    expect(s.elapsed).toBeGreaterThanOrEqual(1200)
    expect(s.elapsed).toBeLessThan(1201)
  })

  it('holdAtEnd면 끝에 닿아도 끝내지 않고 기다리며, 그동안에도 시계와 보트는 간다', () => {
    const { s, clock } = started()
    s.holdAtEnd = true
    row(s, clock, 20 * 60 + 10)
    expect(s.phase).toBe('running')
    expect(s.reachedEnd).toBe(true)
    expect(s.elapsed).toBeGreaterThan(1205)
    const m = s.metrics()
    expect(m.remaining).toBe(0)
    expect(m.progress).toBe(1)
    expect(m.distance).toBeGreaterThan(1205 * (500 / 135) - 15)
  })

  it('extend(600): 길이가 10분 늘고 남은 시간·진행도가 다시 살아난다', () => {
    const { s, clock } = started()
    s.holdAtEnd = true
    row(s, clock, 20 * 60 + 5)
    s.extend(600)
    expect(s.durationSec).toBe(1800)
    expect(s.extensions).toBe(1)
    expect(s.reachedEnd).toBe(false)
    const m = s.metrics()
    expect(m.remaining).toBeGreaterThan(590)
    expect(m.remaining).toBeLessThan(600)
    expect(m.progress).toBeGreaterThan(0.66)
    expect(m.progress).toBeLessThan(0.68)
    // 코스 자체는 바뀌지 않는다 (다른 세션과 공유하는 상수다)
    expect(easy20.durationSec).toBe(1200)
  })

  it('연장한 끝에서 다시 기다리고, holdAtEnd를 끄면 그 끝에서 끝난다', () => {
    const { s, clock } = started()
    s.holdAtEnd = true
    row(s, clock, 20 * 60 + 2)
    s.extend(600)
    row(s, clock, 10 * 60)
    expect(s.reachedEnd).toBe(true)
    expect(s.phase).toBe('running')
    s.extend(600)
    s.holdAtEnd = false
    row(s, clock, 10 * 60 + 2)
    expect(s.phase).toBe('finished')
    expect(s.extensions).toBe(2)
    expect(s.elapsed).toBeGreaterThanOrEqual(2400)
    expect(s.elapsed).toBeLessThan(2401)
  })

  it('끝난 세션은 늘릴 수 없고, 0초·음수는 무시한다', () => {
    const { s, clock } = started()
    row(s, clock, 20 * 60 + 2)
    s.extend(600)
    expect(s.durationSec).toBe(1200)
    const again = started()
    again.s.extend(0)
    again.s.extend(-60)
    expect(again.s.durationSec).toBe(1200)
    expect(again.s.extensions).toBe(0)
  })

  it('다시 시작하면 길이와 연장 횟수가 처음으로 돌아간다', () => {
    const { s, clock } = started()
    s.holdAtEnd = true
    row(s, clock, 20 * 60 + 2)
    s.extend(600)
    s.start()
    expect(s.durationSec).toBe(1200)
    expect(s.extensions).toBe(0)
    expect(s.reachedEnd).toBe(false)
  })

  it('인터벌 코스는 연장 구간에서도 패턴이 이어진다 (3분 푸시 / 2분 회복)', () => {
    const { s, clock } = started(interval30)
    s.holdAtEnd = true
    row(s, clock, 30 * 60 + 1)
    s.extend(600)
    row(s, clock, 60)                      // 연장 1분째 = 패턴의 1분째 → 푸시
    expect(s.metrics().step.label).toBe('푸시')
    expect(s.metrics().intensity).toBeCloseTo(1.10, 2)
    row(s, clock, 180)                     // 연장 4분째 → 회복
    expect(s.metrics().step.label).toBe('회복')
    // 연장 구간에도 다음 구간 예고가 나온다 (코스 끝을 넘었다고 끊기지 않는다)
    expect(s.metrics().nextStep?.label).toBe('푸시')
  })
})

describe('연장과 다른 모듈', () => {
  it('파워 구간: 같은 seed로 더 길게 만들면 앞부분은 그대로고 뒤에 더 붙는다', () => {
    const base = createPowerZones('seed-x', easy20.profile, 1200)
    const longer = createPowerZones('seed-x', easy20.profile, 1800)
    expect(longer.length).toBeGreaterThan(base.length)
    expect(longer.slice(0, base.length)).toEqual(base)
    const tracker = new PowerZoneTracker(base)
    tracker.replaceZones(longer)
    expect(tracker.zones).toBe(longer)
    // 코스 끝 75초 안에는 구간이 없었지만, 늘어난 뒤에는 그 뒤로 구간이 있다
    expect(longer.some(z => z.start > 1200 - 75)).toBe(true)
  })

  it('기록 합계는 연장한 만큼도 센다', () => {
    const rec = (distance: number, elapsed: number, extra?: { seconds: number; distance: number }): SessionRecord => ({
      id: String(distance), at: '2026-12-22T10:00:00.000Z', courseId: 'x', courseName: 'x', courseType: '스테디', venue: '', durationSec: elapsed,
      baseSplit: 135, elapsed, distance, avgSplit: 135, avgSpm: 24, avgPower: 150, strokeCount: 100, gap: 0, completed: true, curve: [],
      ...(extra ? { extra } : {}),
    })
    const plain = rec(6000, 1800)
    const extended = rec(6100, 1800, { seconds: 600, distance: 2050 })
    expect(totalDistance(plain)).toBe(6000)
    expect(totalSeconds(plain)).toBe(1800)
    expect(totalDistance(extended)).toBe(8150)
    expect(totalSeconds(extended)).toBe(2400)
    expect(totals([plain, extended])).toMatchObject({ sessions: 2, distance: 14150, seconds: 4200 })
  })
})
