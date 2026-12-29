import { describe, it, expect } from 'vitest'
import {
  Session, PACE_DISTRUST_AFTER_MS, PACE_RETRUST_AFTER_MS, BASE_SPLIT_MIN, BASE_SPLIT_MAX,
} from './state'
import { COURSES, projectedDistance } from './courses'
import { speedToSplit } from './physics'
import type { RowerSample } from '../types'

const steady = COURSES.find(c => c.id === 'henley-steady-30')!
const interval = COURSES.find(c => c.id === 'henley-interval-30')!

function run(s: Session, seconds: number, dt = 1 / 60) {
  for (let i = 0; i < Math.round(seconds / dt); i++) s.update(dt)
}

interface Clock { at: number; dist: number; count: number }

/**
 * 2Hz로 seconds초 동안 젓는다. 실제 속도 speed(t)는 거리로 드러나고, 기기가 보고하는 페이스 필드는
 * paceField(실제 스플릿)로 왜곡할 수 있다 (undefined면 필드 자체를 싣지 않는다). 스트로크는 2.5초마다 하나.
 */
function row(
  s: Session, clock: Clock, seconds: number,
  speed: number | ((t: number) => number),
  paceField: (trueSplit: number) => number | undefined = split => Math.round(split),
) {
  for (let t = 0; t < seconds - 1e-9; t += 0.5) {
    const v = typeof speed === 'function' ? speed(t) : speed
    clock.at += 500
    clock.dist += v * 0.5
    if (Math.round(t * 2) % 5 === 0) clock.count += 1
    const sample: RowerSample = {
      at: clock.at, strokeRate: 24, strokeCount: clock.count, totalDistance: Math.round(clock.dist),
    }
    const pace = v > 0.05 ? paceField(speedToSplit(v)) : 0
    if (pace !== undefined) sample.instantaneousPace = pace
    s.onSample(sample)
    run(s, 0.5)
  }
}

function started(course = steady, baseSplit = 135) {
  const s = new Session(course, baseSplit)
  s.start()
  return { s, clock: { at: 0, dist: 100, count: 10 } as Clock }
}

describe('기기 페이스와 거리가 어긋날 때', () => {
  it('페이스가 거리와 4배 어긋나는 기기: 화면 페이스는 기기 값 그대로고, 거리 비교만 배율로 맞춘다', () => {
    const { s, clock } = started()
    // 거리로는 2:05/500m인데 기기는 8:20을 보낸다 — 로잉머신 화면에 적힌 숫자가 이것이다
    row(s, clock, 3, 4.0, split => Math.round(split * 4))
    expect(s.metrics().paceScaled).toBe(false)
    expect(s.metrics().split).toBeCloseTo(500, 0)

    row(s, clock, PACE_DISTRUST_AFTER_MS / 1000 + 3, 4.0, split => Math.round(split * 4))
    const m = s.metrics()
    expect(m.paceScaled).toBe(true)
    expect(m.paceDistrusted).toBe(false)
    expect(m.speedSource).toBe('pace')
    expect(m.split).toBeCloseTo(500, 0)
    expect(m.paceScale).toBeGreaterThan(3.6)
    expect(m.paceScale).toBeLessThan(4.4)
    // 물 위의 보트는 거리로 잰 속도로 간다 (화면 페이스로 가면 1m/s로 기어간다)
    expect(m.worldSpeed).toBeGreaterThan(3.5)
    expect(m.speed).toBeCloseTo(1, 1)
  })

  it('페이스를 1km 기준으로 보내는 기기(2배)도 기기 값 그대로 보인다', () => {
    const { s, clock } = started()
    row(s, clock, PACE_DISTRUST_AFTER_MS / 1000 + 6, 4.0, split => Math.round(split * 2))
    const m = s.metrics()
    expect(m.paceScaled).toBe(true)
    expect(m.split).toBeCloseTo(250, 0)
    expect(m.paceScale).toBeGreaterThan(1.8)
    expect(m.paceScale).toBeLessThan(2.2)
  })

  it('파워로 환산한 속도가 거리와 몇 배 어긋나는 기기도 거리를 쓴다', () => {
    const { s, clock } = started()
    for (let t = 0; t < 14; t += 0.5) {
      clock.at += 500
      clock.dist += 4.0 * 0.5
      // 자석식 콘솔이 '파워'라며 보내는 값이 실제(약 180W)의 1/9 — 속도는 파워의 세제곱근이라 절반쯤으로 환산된다. 페이스 필드는 없다
      s.onSample({ at: clock.at, strokeRate: 24, strokeCount: 10 + Math.floor(t / 2.5), totalDistance: Math.round(clock.dist), instantaneousPower: 20 })
      run(s, 0.5)
    }
    const m = s.metrics()
    expect(m.paceDistrusted).toBe(true)
    expect(m.split).toBeGreaterThan(115)
    expect(m.split).toBeLessThan(135)
  })

  it('정상 기기는 페이스를 계속 믿는다 — 스트로크 안의 흔들림은 불일치가 아니다', () => {
    const { s, clock } = started()
    let i = 0
    row(s, clock, 40, 3.8, split => Math.round(split + (i++ % 2 ? 9 : -9)))
    const m = s.metrics()
    expect(m.paceDistrusted).toBe(false)
    expect(m.speedSource).toBe('pace')
  })

  it('출발 가속으로는 불신하지 않는다 — 페이스는 첫 스트로크부터 빠른데 거리 창은 천천히 따라온다', () => {
    const { s, clock } = started()
    // 3초 동안 0→4m/s로 가속, 기기는 처음부터 2:05를 보고한다
    row(s, clock, 3, t => 4.0 * Math.min(1, (t + 0.5) / 3), () => 125)
    row(s, clock, 12, 4.0, () => 125)
    expect(s.metrics().paceDistrusted).toBe(false)
  })

  it('PM5처럼 값을 붙들고 보내는 콘솔에서 멈췄다 다시 저어도 불신하지 않는다', () => {
    const { s, clock } = started()
    row(s, clock, 10, 4.0, () => 125)
    // 노를 놓았다. 거리는 멈추는데 콘솔은 마지막 페이스 125를 계속 보낸다
    for (let t = 0; t < 7; t += 0.5) {
      clock.at += 500
      s.onSample({ at: clock.at, strokeRate: 24, strokeCount: clock.count, totalDistance: Math.round(clock.dist), instantaneousPace: 125 })
      run(s, 0.5)
    }
    row(s, clock, 12, 4.0, () => 125)
    expect(s.metrics().paceDistrusted).toBe(false)
  })

  it('눈금이 다르다고 본 뒤에는 페이스가 거리와 1분 동안 딱 붙어 있어야 되돌린다 — 잠깐 맞는 것으로는 안 된다', () => {
    const { s, clock } = started()
    row(s, clock, PACE_DISTRUST_AFTER_MS / 1000 + 6, 4.0, split => Math.round(split * 4))
    expect(s.metrics().paceScaled).toBe(true)
    row(s, clock, PACE_DISTRUST_AFTER_MS / 1000 + 6, 4.0)
    expect(s.metrics().paceScaled).toBe(true)
    row(s, clock, PACE_RETRUST_AFTER_MS / 1000, 4.0)
    expect(s.metrics().paceScaled).toBe(false)
    expect(s.metrics().paceScale).toBe(1)
    expect(s.metrics().speedSource).toBe('pace')
  })

  it('페이스가 거리와 15% 어긋난 채로는 아무리 오래 가도 되돌리지 않는다', () => {
    const { s, clock } = started()
    row(s, clock, PACE_DISTRUST_AFTER_MS / 1000 + 6, 4.0, split => Math.round(split * 4))
    expect(s.metrics().paceScaled).toBe(true)
    row(s, clock, 3 * PACE_RETRUST_AFTER_MS / 1000, 4.0, split => Math.round(split * 1.15))
    expect(s.metrics().paceScaled).toBe(true)
    expect(s.metrics().speedSource).toBe('pace')
  })

  it('페이스도 파워도 안 주는 기기는 거리로 잰 속도를 쓰고 그렇게 표시한다', () => {
    const { s, clock } = started()
    row(s, clock, 12, 4.0, () => undefined)
    const m = s.metrics()
    expect(m.speedSource).toBe('distance')
    expect(m.paceDistrusted).toBe(false)
    expect(m.split).toBeGreaterThan(115)
    expect(m.split).toBeLessThan(135)
  })
})

describe('레이스 중 목표 페이스 변경', () => {
  it('기준 스플릿을 바꾸면 목표·다음 목표·페이스 보트 속도가 따라간다', () => {
    const { s } = started(steady, 135)
    expect(s.metrics().targetSplit).toBe(135)
    expect(s.setBaseSplit(140)).toBe(140)
    expect(s.metrics().targetSplit).toBe(140)
    run(s, 5)
    // 페이스 보트는 관성으로 새 속도(500/140)에 붙는다
    expect(s.metrics().paceSpeed).toBeCloseTo(500 / 140, 2)
  })

  it('구간 강도는 그대로 곱해진다', () => {
    const { s } = started(interval, 135)
    const before = s.metrics()
    s.setBaseSplit(150)
    const after = s.metrics()
    expect(after.targetSplit).toBeCloseTo(before.targetSplit * 150 / 135, 6)
    expect(after.nextTargetSplit!).toBeCloseTo(before.nextTargetSplit! * 150 / 135, 6)
  })

  it('범위를 벗어나면 잘라낸다', () => {
    const { s } = started()
    expect(s.setBaseSplit(10)).toBe(BASE_SPLIT_MIN)
    expect(s.setBaseSplit(9999)).toBe(BASE_SPLIT_MAX)
    expect(s.baseSplit).toBe(BASE_SPLIT_MAX)
  })

  it('예상 완주 거리: 출발 전엔 코스 선택 화면과 같고, 중간에 바꾸면 남은 시간만 새 페이스로 계산한다', () => {
    const { s, clock } = started(steady, 135)
    expect(s.projectedTotal()).toBeCloseTo(projectedDistance(steady, 135), 3)
    row(s, clock, 60, 500 / 135)
    const gone = s.paceDistance
    expect(gone).toBeGreaterThan(200)
    s.setBaseSplit(150)
    const left = steady.durationSec - s.elapsed
    expect(s.projectedTotal()).toBeCloseTo(gone + left * 500 / 150, 1)
  })
})

describe('따로 연결한 심박 센서', () => {
  it('센서 값이 로잉머신 심박보다 우선하고, 센서가 10초 넘게 조용하면 로잉머신 값으로 돌아간다', () => {
    const { s } = started()
    s.setExternalHeartRate(150, 1000)
    s.onSample({ at: 1500, instantaneousPace: 130, heartRate: 120 })
    expect(s.metrics().heartRate).toBe(150)
    s.onSample({ at: 12000, instantaneousPace: 130, heartRate: 118 })
    expect(s.metrics().heartRate).toBe(118)
  })

  it('로잉머신이 심박을 아예 안 보내도 센서 값이 나온다', () => {
    const { s } = started()
    s.onSample({ at: 500, instantaneousPace: 130 })
    expect(s.metrics().heartRate).toBeUndefined()
    s.setExternalHeartRate(142, 600)
    expect(s.metrics().heartRate).toBe(142)
  })
})

describe('페이스 보트는 화면 페이스를 따른다', () => {
  it('기기 페이스가 거리보다 15% 느리게 나와도 화면 페이스는 기기 값 그대로고, 페이스 보트는 그 페이스대로 벌어진다', () => {
    // 실제(거리)로는 목표 2:15(3.70 m/s)로 젓는데, 콘솔은 순간 페이스를 15% 느리게(2:35) 보낸다.
    // 화면도 2:35다 — 사용자가 타고 있는 콘솔과 같은 숫자여야 "속도대로 가는데"가 성립한다.
    // 페이스 보트는 화면 페이스와 목표의 차이를 적분하므로 거리와 무관하게 2:35 vs 2:15만큼 앞서간다.
    const { s, clock } = started(steady, 135)
    const v = 500 / 135
    row(s, clock, 40, v, split => Math.round(split * 1.15))
    const m = s.metrics()
    expect(m.paceDistrusted).toBe(false)
    expect(m.speedSource).toBe('pace')
    expect(Math.abs(m.split - 155)).toBeLessThan(3)
    const expectedGap = (500 / 155 - 500 / 135) * 40     // ≈ −19m
    expect(Math.abs(m.gap - expectedGap)).toBeLessThan(3)
    // 예전 정의(기기 거리 − 목표×시간)라면 0에 가까웠을 것이다
    expect(Math.abs(m.distance - v * 40)).toBeLessThan(4)
  })

  it('화면 페이스가 목표와 같으면 기기 거리가 20% 더 늘어도 페이스 보트는 옆에 있다', () => {
    // 콘솔이 페이스는 정확히 2:15로 보내면서 거리는 다른 모델로 20% 빨리 쌓는 경우.
    // 예전엔 거리 기준이라 페이스 보트가 뒤로 처졌다 — 화면은 목표대로인데 "그림자"가 사라졌다.
    const { s, clock } = started(steady, 135)
    const v = 500 / 135
    row(s, clock, 60, v * 1.2, () => 135)
    const m = s.metrics()
    expect(Math.abs(m.split - 135)).toBeLessThan(2)
    expect(Math.abs(m.gap)).toBeLessThan(2)
    // 기기 거리는 그대로 기록된다 — 평균 스플릿·거리는 기기 기준
    expect(m.distance).toBeGreaterThan(v * 1.2 * 60 - 10)
    // 차이는 화면 속도 적분과 페이스 보트 속도 적분의 차 — 상어·라이벌도 쓰는 speedDistance 기준
    expect(Math.abs(s.speedDistance - v * 60)).toBeLessThan(4)
  })

  it('가운데 막대의 허용 범위(±2초) 안에서 타면 페이스 보트는 벌어지지 않는다', () => {
    // 목표 2:15인데 2:17로 꾸준히 탄다 — 막대는 "목표 페이스 유지 중"이다. 예전엔 5분에 16m 뒤처졌다.
    const { s, clock } = started(steady, 135)
    row(s, clock, 300, 500 / 137)
    const m = s.metrics()
    expect(Math.abs(m.split - 137)).toBeLessThan(1.5)
    expect(Math.abs(m.gap)).toBeLessThan(2)
  })

  it('허용 범위를 벗어나면 벗어난 만큼만 벌어진다', () => {
    // 목표 2:15, 2:25로 탄다: 범위 끝(2:17)보다 느린 만큼만 뒤처진다
    const { s, clock } = started(steady, 135)
    row(s, clock, 120, 500 / 145)
    const expected = (500 / 145 - 500 / 137) * 120      // ≈ −24m
    expect(Math.abs(s.metrics().gap - expected)).toBeLessThan(3)
  })

  it('목표가 8:00인 기기에서는 허용 범위가 ±8초다 — 8:07로 타도 페이스 보트는 옆에 있다', () => {
    const { s, clock } = started(steady, 480)
    row(s, clock, 300, 500 / 487)
    expect(s.metrics().paceUnit).toBe(4)
    expect(Math.abs(s.metrics().gap)).toBeLessThan(2)
  })

  it('정지 중 값을 붙드는 기기에서 멈췄다 다시 저어도 화면 페이스는 기기 값으로 돌아온다', () => {
    const { s, clock } = started(steady, 135)
    const v = 500 / 135
    row(s, clock, 30, v)
    // 노를 놓았는데 기기는 마지막 페이스를 붙들고 보낸다 — 거리는 멈춘다
    for (let i = 0; i < 20; i++) {
      clock.at += 500
      s.onSample({ at: clock.at, strokeRate: 0, strokeCount: clock.count, totalDistance: Math.round(clock.dist), instantaneousPace: 135 })
      run(s, 0.5)
    }
    row(s, clock, 6, v)
    expect(Math.abs(s.metrics().split - 135)).toBeLessThan(4)
  })
})

describe('페이스를 못 믿는 기기와 페이스 보트', () => {
  it('고정 목표(2:15)로 출발했는데 기기 페이스가 9:00대면, 10초쯤에 목표를 기기 페이스로 옮기고 페이스 보트를 옆에 둔다', () => {
    // 거리로는 2:15인데 기기는 9:00을 보낸다. 목표 2:15는 이 화면에서 영영 닿을 수 없는 숫자다 —
    // 그대로 두면 막대는 끝에 붙고 페이스 보트는 수평선 너머로 간다.
    const { s, clock } = started(steady, 135)
    const v = 500 / 135
    row(s, clock, 30, v, split => Math.round(split * 4))
    const m = s.metrics()
    expect(m.paceScaled).toBe(true)
    expect(m.split).toBeCloseTo(540, 0)
    expect(Math.abs(m.baseSplit - 540)).toBeLessThan(12)
    expect(m.paceUnit).toBe(4)
    expect(Math.abs(m.gap)).toBeLessThan(8)
    expect(s.takePaceSync()).toMatchObject({ kind: 'scale' })
    // 한 번만 — 그 뒤로는 내가 느려져도 목표를 따라 옮기지 않는다
    row(s, clock, 30, v * 0.5, split => Math.round(split * 4))
    expect(s.takePaceSync()).toBeNull()
    expect(Math.abs(s.metrics().baseSplit - 540)).toBeLessThan(12)
  })

  it('앞선 레이스에서 잰 배율을 물려받으면 첫 초부터 페이스 보트가 옆에 있고 목표도 그대로다', () => {
    const { s, clock } = started(steady, 540)
    s.presetPaceScale(4)
    const v = 500 / 135
    row(s, clock, 30, v, split => Math.round(split * 4))
    const m = s.metrics()
    expect(m.paceScaled).toBe(true)
    expect(m.baseSplit).toBe(540)
    expect(m.split).toBeCloseTo(540, 0)
    expect(m.gap).toBeGreaterThan(-8)
    expect(m.gap).toBeLessThan(3)
    expect(s.takePaceSync()).toBeNull()
    // 결승선(예상 완주 거리)은 물 위의 거리다 — 화면 페이스 9:00으로 30분이면 1.67km가 아니라 그 4배쯤이다
    expect(s.projectedTotal()).toBeGreaterThan(projectedDistance(steady, 540) * 3.6)
    expect(s.projectedTotal()).toBeLessThan(projectedDistance(steady, 540) * 4.4)
  })

  it('페이스를 보내는 기기는 예전의 불신 판정을 물려받아도 기기 페이스를 그대로 보인다', () => {
    const { s, clock } = started(steady, 135)
    s.presetPaceDistrust(true)
    row(s, clock, 12, 500 / 135, split => Math.round(split * 4))
    expect(s.metrics().speedSource).toBe('pace')
    expect(s.metrics().split).toBeCloseTo(540, 0)
  })

  it('물려받은 불신도 페이스가 거리와 1분 동안 붙어 있으면 되돌린다', () => {
    const { s, clock } = started(steady, 135)
    s.presetPaceDistrust(true)
    row(s, clock, 20, 500 / 135)
    expect(s.metrics().paceDistrusted).toBe(true)
    row(s, clock, PACE_RETRUST_AFTER_MS / 1000, 500 / 135)
    expect(s.metrics().paceDistrusted).toBe(false)
    expect(s.metrics().speedSource).toBe('pace')
  })
})
