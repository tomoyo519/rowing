import { describe, expect, it } from 'vitest'
import {
  GAUGE_FAST_MAX, GAUGE_FAST_SPAN, GAUGE_SLOW_MAX, GAUGE_SLOW_SPAN, GAUGE_TOLERANCE,
  paceGaugeBar, paceGaugeLabels, paceGaugeReach, paceGaugeState, paceGaugeTicks, paceGaugeTolerance,
} from './paceGauge'

describe('목표 페이스 게이지', () => {
  it('목표보다 느리면 뒤처짐, 빠르면 앞섬이고 차이는 스플릿의 차이다', () => {
    const slow = paceGaugeState(145, 135)
    expect(slow.state).toBe('behind')
    expect(slow.delta).toBe(10)

    const fast = paceGaugeState(128, 135)
    expect(fast.state).toBe('ahead')
    expect(fast.delta).toBe(-7)
  })

  it('2초 이내는 유지 중으로 보고, 속도가 없으면 대기 상태다', () => {
    expect(paceGaugeState(136.5, 135).state).toBe('ok')
    expect(paceGaugeState(133.5, 135).state).toBe('ok')
    expect(paceGaugeState(Infinity, 135).state).toBe('idle')
    expect(paceGaugeState(Infinity, 135).delta).toBe(Infinity)
    expect(paceGaugeState(0, 135).state).toBe('idle')
  })
})

describe('양방향 게이지 막대', () => {
  it('느리면 가운데에서 왼쪽으로, 빠르면 오른쪽으로 자란다', () => {
    expect(paceGaugeBar(Infinity)).toEqual({ left: 50, right: 50 })
    expect(paceGaugeBar(0)).toEqual({ left: 50, right: 50 })
    const slow = paceGaugeBar(10)
    expect(slow.right).toBe(50)
    expect(slow.left).toBeLessThan(50)
    const fast = paceGaugeBar(-10)
    expect(fast.left).toBe(50)
    expect(fast.right).toBeLessThan(50)
    // 같은 10초라도 빠른 쪽이 더 길게 자란다 — 빠른 쪽은 여유가 작아 더 민감하다
    expect(50 - fast.right).toBeGreaterThan(50 - slow.left)
  })

  it('목표 근처에서는 예전의 곧은 눈금과 똑같이 움직인다 (느린 쪽 1초 = 반쪽의 1/25, 빠른 쪽 1/15)', () => {
    expect(paceGaugeReach(0.5) / 0.5).toBeCloseTo(1 / GAUGE_SLOW_SPAN, 3)
    expect(paceGaugeReach(-0.5) / 0.5).toBeCloseTo(1 / GAUGE_FAST_SPAN, 3)
    // 허용 범위 ±2초 띠도 예전 폭(왼쪽 4%, 오른쪽 6.67%)과 거의 같다
    const tol = paceGaugeTolerance()
    expect(tol.left).toBeGreaterThan(3.9)
    expect(tol.left).toBeLessThan(4)
    expect(tol.right).toBeGreaterThan(6.3)
    expect(tol.right).toBeLessThan(6.67)
    expect(tol.left).toBeCloseTo(paceGaugeReach(GAUGE_TOLERANCE) * 50, 9)
  })

  it('예전에 끝이던 25초 느림·15초 빠름에서 멈추지 않는다 — 끝(2분 느림·1분 빠름)까지 1초마다 움직인다', () => {
    // 예전 눈금은 25초에서 100%였다. 숫자는 +40인데 막대는 +25 그대로라는 보고가 여기서 나왔다
    expect(paceGaugeReach(GAUGE_SLOW_SPAN)).toBeLessThan(0.6)
    expect(paceGaugeReach(-GAUGE_FAST_SPAN)).toBeLessThan(0.6)
    expect(paceGaugeBar(40).left).toBeLessThan(paceGaugeBar(25).left)
    expect(paceGaugeBar(-30).right).toBeLessThan(paceGaugeBar(-15).right)

    // 반쪽 막대(iPad에서 약 143px)의 0.2% = 0.29px. 끝 바로 앞에서도 1초에 그만큼은 움직인다
    for (let d = 1; d <= GAUGE_SLOW_MAX; d++) {
      expect(paceGaugeReach(d) - paceGaugeReach(d - 1), `느림 ${d}초`).toBeGreaterThan(0.002)
    }
    for (let d = 1; d <= GAUGE_FAST_MAX; d++) {
      expect(paceGaugeReach(-d) - paceGaugeReach(-(d - 1)), `빠름 ${d}초`).toBeGreaterThan(0.002)
    }
  })

  it('끝에 닿으면 꽉 차고 그 너머는 그대로다', () => {
    expect(paceGaugeReach(GAUGE_SLOW_MAX)).toBeCloseTo(1, 9)
    expect(paceGaugeReach(-GAUGE_FAST_MAX)).toBeCloseTo(1, 9)
    expect(paceGaugeReach(GAUGE_SLOW_MAX - 1)).toBeLessThan(1)
    expect(paceGaugeBar(GAUGE_SLOW_MAX).left).toBeCloseTo(0, 9)
    expect(paceGaugeBar(400)).toEqual(paceGaugeBar(GAUGE_SLOW_MAX))
    expect(paceGaugeBar(-200)).toEqual(paceGaugeBar(-GAUGE_FAST_MAX))
  })

  it('실제로 저으며 닿는 차이에서는 막대가 끝에 붙지 않는다', () => {
    // 거리를 후하게 치는 콘솔(약 1:39)에 2:15 고정 티어: 36초 빠름. 15% 늦춰 1:56(19초 빠름)이 돼도 막대가 줄어든다
    const reach = (d: number) => paceGaugeReach(d)
    expect(reach(-36)).toBeLessThan(0.9)
    expect(reach(-36) - reach(-19)).toBeGreaterThan(0.1)
    // 맞춤 페이스(약 1:39)에서 속도를 60%로 늦추면 66초 느림 — 70%(42초)와도, 50%(99초)와도 눈에 띄게 다르다
    expect(reach(66) - reach(42)).toBeGreaterThan(0.08)
    expect(reach(99) - reach(66)).toBeGreaterThan(0.08)
    expect(reach(99)).toBeLessThan(1)
  })

  it('눈금은 왼쪽(느림)에서 오른쪽(빠름)으로 차례로 서고, 숫자와 같은 부호를 쓴다', () => {
    const ticks = paceGaugeTicks()
    expect(ticks.map(t => t.delta)).toEqual([60, 30, 20, 10, 5, -5, -10, -20, -30])
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]!.pct).toBeGreaterThan(ticks[i - 1]!.pct)
    for (const t of ticks) {
      expect(t.pct).toBeGreaterThan(0)
      expect(t.pct).toBeLessThan(100)
      expect(t.delta > 0 ? t.pct < 50 : t.pct > 50).toBe(true)
      // 눈금은 막대가 그 차이일 때 끝나는 자리에 선다
      const bar = paceGaugeBar(t.delta)
      expect(t.delta > 0 ? bar.left : 100 - bar.right).toBeCloseTo(t.pct, 9)
    }
  })

  it('눈금 글자는 부호 없이 말로 적는다 — 왼쪽 끝이 느림, 오른쪽 끝이 빠름', () => {
    const labels = paceGaugeLabels()
    expect(labels.map(l => l.text)).toEqual(['2분 느림', '30초', '목표', '10초', '1분 빠름'])
    expect(labels.map(l => l.place)).toEqual(['start', 'mid', 'center', 'mid', 'end'])
    expect(labels.every(l => !/[+−-]/.test(l.text))).toBe(true)
    expect(labels[0]!.pct).toBe(0)
    expect(labels[2]!.pct).toBe(50)
    expect(labels[4]!.pct).toBe(100)
    expect(labels[1]!.pct).toBeCloseTo(paceGaugeBar(30).left, 9)
    expect(labels[3]!.pct).toBeCloseTo(100 - paceGaugeBar(-10).right, 9)
  })
})
