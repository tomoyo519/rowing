import { describe, it, expect } from 'vitest'
import { Session, AUTO_PACE_AT_SEC, BASE_SPLIT_MIN, PACE_FOLLOW_GAP_M } from './state'
import { COURSES } from './courses'
import { meanIntensityBetween } from './profile'
import type { RowerSample } from '../types'

const easy20 = COURSES.find(c => c.id === 'thames-easy-20')!
const interval30 = COURSES.find(c => c.id === 'henley-interval-30')!

interface Clock { at: number; dist: number; count: number }

/** 2Hz로 seconds초 동안 speed(m/s)로 젓는다. 화면 페이스는 기기 페이스 필드를 그대로 따른다 */
function row(s: Session, clock: Clock, seconds: number, speed: number) {
  for (let t = 0; t < seconds - 1e-9; t += 0.5) {
    clock.at += 500
    clock.dist += speed * 0.5
    if (speed > 0 && Math.round(t * 2) % 5 === 0) clock.count += 1
    const sample: RowerSample = {
      at: clock.at, strokeRate: speed > 0 ? 24 : 0, strokeCount: clock.count, totalDistance: Math.round(clock.dist),
      instantaneousPace: speed > 0 ? Math.round(500 / speed) : 0,
    }
    s.onSample(sample)
    for (let k = 0; k < 5; k++) s.update(0.1)
  }
}

function started(course = easy20, base = 135) {
  const s = new Session(course, base)
  s.start()
  return { s, clock: { at: 0, dist: 100, count: 10 } as Clock }
}

describe('페이스 보트를 내 페이스에 맞추기 (syncPace)', () => {
  it('목표보다 훨씬 빠르게 저으면 페이스 보트는 뒤로 사라진다 — 맞추면 내 옆으로 오고 기준이 내 페이스가 된다', () => {
    const { s, clock } = started(easy20, 135)
    const speed = 500 / 100   // 1:40
    row(s, clock, 240, speed)
    expect(s.metrics().gap).toBeGreaterThan(200)   // 4분 만에 200m 넘게 앞섰다: 페이스 보트는 화면 밖
    const r = s.syncPace()!
    expect(r.kind).toBe('manual')
    expect(r.split).toBeGreaterThan(99)
    expect(r.split).toBeLessThan(101)
    // 기준은 강도 1.0 기준이라 돌아본 구간의 강도를 곱한 값이다
    const mean = meanIntensityBetween(easy20.profile, 180, 240)
    expect(Math.abs(r.base - 100 * mean)).toBeLessThanOrEqual(1)
    expect(s.baseSplit).toBe(r.base)
    expect(s.metrics().gap).toBeCloseTo(0, 6)
  })

  it('맞춘 뒤 같은 페이스로 저으면 페이스 보트는 옆에 머문다', () => {
    const { s, clock } = started(easy20, 135)
    const speed = 500 / 98.6   // 실기기(EXCIDER)의 30분 평균
    row(s, clock, 120, speed)
    s.syncPace()
    let worst = 0
    for (let i = 0; i < 60; i++) {
      row(s, clock, 10, speed)
      worst = Math.max(worst, Math.abs(s.metrics().gap))
    }
    // 10분 동안: 목표는 구간 강도에 따라 조금 오르내리지만 페이스 보트는 보이는 거리(뒤 160m·앞 320m) 안에 있다
    expect(worst).toBeLessThan(100)
  })

  it('젓고 있지 않았으면 아무것도 바꾸지 않는다', () => {
    const { s, clock } = started(easy20, 135)
    row(s, clock, 60, 500 / 120)
    row(s, clock, 90, 0)   // 멈춤 — 시계도 선다
    const before = { base: s.baseSplit, gap: s.metrics().gap }
    row(s, clock, 30, 0.4)   // 아주 천천히
    expect(s.syncPace(25)).toBeNull()
    expect(s.baseSplit).toBe(before.base)
  })

  it('출발 직후처럼 기록이 20초도 안 되면 맞추지 않는다', () => {
    const { s, clock } = started()
    row(s, clock, 12, 500 / 110)
    expect(s.syncPace()).toBeNull()
    expect(s.baseSplit).toBe(135)
  })

  it('달리는 중이 아니면 맞추지 않는다', () => {
    const s = new Session(easy20, 135)
    expect(s.syncPace()).toBeNull()
  })

  it('기준 스플릿은 허용 범위 안으로 잘린다', () => {
    const { s, clock } = started(easy20, 135)
    row(s, clock, 90, 500 / 60)   // 1:00 — 범위(1:10) 밖
    expect(s.syncPace()!.base).toBe(BASE_SPLIT_MIN)
  })

  it('인터벌의 쉬는 구간에서 맞춰도 기준은 강도 1.0으로 환산된다', () => {
    const { s, clock } = started(interval30, 135)
    // 처음 3분을 그 구간의 목표 페이스 그대로 젓는다
    for (let t = 0; t < 180; t += 5) row(s, clock, 5, (500 / 120) * meanIntensityBetween(interval30.profile, t, t + 5))
    const r = s.syncPace()!
    expect(Math.abs(r.base - 120)).toBeLessThanOrEqual(2)
  })
})

describe('자동 맞춤 (맞춤 티어, 지난 기록 없음)', () => {
  it(`출발 ${AUTO_PACE_AT_SEC}초에 한 번, 출발 직후를 뺀 내 페이스로 기준을 잡고 알린다`, () => {
    const { s, clock } = started(easy20, 135)
    s.autoPaceAt = AUTO_PACE_AT_SEC
    row(s, clock, 20, 500 / 160)    // 출발 직후엔 느리다 — 이 구간은 보지 않는다
    row(s, clock, 69, 500 / 100)
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(135)
    row(s, clock, 3, 500 / 100)
    const r = s.takePaceSync()!
    expect(r.kind).toBe('calibrate')
    expect(r.split).toBeGreaterThan(98)
    expect(r.split).toBeLessThan(103)
    expect(s.baseSplit).toBe(r.base)
    expect(Math.abs(s.metrics().gap)).toBeLessThan(3)
    expect(s.autoPaceAt).toBeNull()
    // 한 번뿐이다
    expect(s.takePaceSync()).toBeNull()
    row(s, clock, 120, 500 / 90)
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(r.base)
  })

  it('그때 젓고 있지 않았으면 30초 뒤 다시 본다', () => {
    const { s, clock } = started(easy20, 135)
    s.autoPaceAt = AUTO_PACE_AT_SEC
    row(s, clock, 95, 0.5)          // 거의 안 젓는다
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(135)
    expect(s.autoPaceAt).not.toBeNull()
    row(s, clock, 70, 500 / 105)
    const r = s.takePaceSync()!
    expect(r.kind).toBe('calibrate')
    expect(Math.abs(r.split! - 105)).toBeLessThan(6)
  })

  it('5분이 지나도록 못 재면 그만둔다 — 고른 티어 그대로 간다', () => {
    const { s, clock } = started(easy20, 135)
    s.autoPaceAt = AUTO_PACE_AT_SEC
    row(s, clock, 330, 0.5)
    expect(s.autoPaceAt).toBeNull()
    row(s, clock, 120, 500 / 100)
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(135)
  })

  it('켜지 않으면 일어나지 않는다', () => {
    const { s, clock } = started(easy20, 135)
    row(s, clock, 200, 500 / 100)
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(135)
  })
})

describe('따라오기 (맞춤 티어) — 페이스 보트가 화면에서 벗어나면 스스로 돌아온다', () => {
  const steady30 = COURSES.find(c => c.id === 'henley-steady-30')!

  /** 1초씩 저으며 그동안 일어난 맞춤을 모은다 */
  function rowCollect(s: Session, clock: Clock, seconds: number, speed: number) {
    const syncs: { at: number; gapBefore: number; r: NonNullable<ReturnType<Session['takePaceSync']>> }[] = []
    let worst = 0
    for (let i = 0; i < seconds; i++) {
      row(s, clock, 1, speed)
      const r = s.takePaceSync()
      if (r) syncs.push({ at: s.elapsed, gapBefore: r.gap, r })
      worst = Math.max(worst, Math.abs(s.metrics().gap))
    }
    return { syncs, worst }
  }

  it(`목표보다 빠르게 저으면 ${PACE_FOLLOW_GAP_M}m 앞섰을 때 내 페이스로 다시 맞춰 옆에 온다 — 30분 내내 그보다 멀어지지 않는다`, () => {
    const { s, clock } = started(steady30, 135)
    s.followPace = true
    const { syncs, worst } = rowCollect(s, clock, 1700, 500 / 98.6)   // 실기기(EXCIDER)의 30분 평균
    expect(syncs.length).toBeGreaterThanOrEqual(1)
    const first = syncs[0]!
    expect(first.r.kind).toBe('follow')
    expect(first.gapBefore).toBeGreaterThanOrEqual(PACE_FOLLOW_GAP_M)
    expect(first.gapBefore).toBeLessThan(PACE_FOLLOW_GAP_M + 5)
    expect(Math.abs(first.r.split! - 98.6)).toBeLessThan(2)
    // 한 번 맞춘 뒤엔 같은 페이스라 다시 벌어지지 않는다
    expect(syncs).toHaveLength(1)
    expect(worst).toBeLessThan(PACE_FOLLOW_GAP_M + 5)
    expect(Math.abs(s.metrics().gap)).toBeLessThan(20)
  })

  it('목표보다 느리게 저어도 마찬가지 — 페이스 보트가 내 페이스로 내려와 옆에 선다', () => {
    const { s, clock } = started(steady30, 105)
    s.followPace = true
    const { syncs, worst } = rowCollect(s, clock, 900, 500 / 140)
    expect(syncs[0]!.r.kind).toBe('follow')
    expect(syncs[0]!.gapBefore).toBeLessThanOrEqual(-PACE_FOLLOW_GAP_M)
    expect(Math.abs(s.baseSplit - 140)).toBeLessThanOrEqual(2)
    expect(syncs).toHaveLength(1)
    expect(worst).toBeLessThan(PACE_FOLLOW_GAP_M + 5)
  })

  it('세션 전체의 차이(gapTotal)는 맞출 때마다 쌓인다 — 화면의 차이는 0으로 돌아가도 요약은 따돌린 만큼을 안다', () => {
    const { s, clock } = started(steady30, 135)
    s.followPace = true
    const { syncs } = rowCollect(s, clock, 600, 500 / 100)
    expect(syncs).toHaveLength(1)
    const m = s.metrics()
    expect(m.gapTotal).toBeCloseTo(syncs[0]!.gapBefore + m.gap, 6)
    expect(m.gapTotal).toBeGreaterThan(PACE_FOLLOW_GAP_M - 20)
  })

  it('켜지 않으면 일어나지 않는다 — 고정 티어의 목표는 그대로다', () => {
    const { s, clock } = started(steady30, 135)
    const { syncs } = rowCollect(s, clock, 600, 500 / 100)
    expect(syncs).toHaveLength(0)
    expect(s.baseSplit).toBe(135)
    expect(s.metrics().gap).toBeGreaterThan(400)
    expect(s.metrics().gapTotal).toBeCloseTo(s.metrics().gap, 6)
  })

  it('첫 자동 맞춤이 걸려 있으면 그게 끝난 뒤부터 본다 — 출발 직후에 두 번 알리지 않는다', () => {
    const { s, clock } = started(steady30, 135)
    s.followPace = true
    s.autoPaceAt = AUTO_PACE_AT_SEC
    const { syncs } = rowCollect(s, clock, 300, 500 / 98.6)
    expect(syncs).toHaveLength(1)
    expect(syncs[0]!.r.kind).toBe('calibrate')
    expect(syncs[0]!.at).toBeGreaterThanOrEqual(AUTO_PACE_AT_SEC)
    expect(syncs[0]!.at).toBeLessThan(AUTO_PACE_AT_SEC + 2)
    // 출발 직후 맞지 않는 기준으로 쌓인 차이는 합계에 넣지 않는다
    expect(Math.abs(s.metrics().gapTotal)).toBeLessThan(20)
  })

  it('쉬는 동안 멀어진 페이스 보트는, 다시 젓기 시작하면 목표는 그대로 두고 옆으로 돌아온다', () => {
    const { s, clock } = started(steady30, 100)
    s.followPace = true
    rowCollect(s, clock, 200, 500 / 100)
    const rest = rowCollect(s, clock, 45, 0.3)   // 물 마시는 중 — 페이스 보트는 200m 넘게 앞서간다
    expect(rest.syncs).toHaveLength(0)
    expect(s.metrics().gap).toBeLessThan(-150)
    expect(s.baseSplit).toBe(100)
    const back = rowCollect(s, clock, 25, 500 / 100)
    expect(back.syncs).toHaveLength(1)
    expect(back.syncs[0]!.r.kind).toBe('follow')
    expect(back.syncs[0]!.r.split).toBeNull()
    expect(s.baseSplit).toBe(100)
    expect(Math.abs(s.metrics().gap)).toBeLessThan(15)
    // 쉰 만큼은 합계에 남는다
    expect(s.metrics().gapTotal).toBeLessThan(-150)
  })

  it('끝나기 30초 전부터는 다시 맞추지 않는다', () => {
    const { s, clock } = started(easy20, 135)
    s.followPace = true
    // 끝 무렵에야 벌어지도록: 목표대로 젓다가 마지막 25초만 전력
    rowCollect(s, clock, 1172, (500 / 135) * 1.0)
    const before = s.baseSplit
    const { syncs } = rowCollect(s, clock, 25, 500 / 70)
    expect(syncs).toHaveLength(0)
    expect(s.baseSplit).toBe(before)
  })

  it('사람이 단추로 부른 것도 합계에 남는다', () => {
    const { s, clock } = started(steady30, 135)
    row(s, clock, 120, 500 / 100)
    const gap = s.metrics().gap
    expect(gap).toBeGreaterThan(100)
    const r = s.syncPace()!
    expect(r.kind).toBe('manual')
    expect(r.gap).toBeCloseTo(gap, 6)
    expect(s.metrics().gap).toBeCloseTo(0, 6)
    expect(s.metrics().gapTotal).toBeCloseTo(gap, 6)
    row(s, clock, 30, 0.2)
    s.recenterPace()
    expect(s.metrics().gap).toBeCloseTo(0, 6)
    expect(s.metrics().gapTotal).toBeLessThan(gap - 50)
  })
})
