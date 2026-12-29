import { describe, it, expect } from 'vitest'
import { isScaled, paceUnit, recordScale, sameScale, secondsText } from './paceScale'
import { paceGaugeBar, paceGaugeLabels, paceGaugeState } from './paceGauge'
import { toneOf } from './feedback'
import { formatSplit, formatSplitShort } from './physics'

describe('페이스 눈금 배율', () => {
  it('1.6배 안이면 같은 자로 본다', () => {
    expect([1, 1.5, 0.7, 1.61, 0.6, 4.8].map(isScaled)).toEqual([false, false, false, true, true, true])
    expect(sameScale(4.8, 4.2)).toBe(true)
    expect(sameScale(4.8, 1)).toBe(false)
  })

  it('기록의 배율 = 화면 페이스 ÷ 거리로 낸 페이스. 같은 자면 정확히 1', () => {
    // 30분에 9130m (거리로 1:38.6)인데 화면 페이스 평균은 8:00
    expect(recordScale({ elapsed: 1800, distance: 9130, avgSplit: 480 })).toBeCloseTo(4.87, 2)
    expect(recordScale({ elapsed: 1800, distance: 9130, avgSplit: 98.6, paceSplit: 480 })).toBeCloseTo(4.87, 2)
    expect(recordScale({ elapsed: 1800, distance: 9130, avgSplit: 98.6, paceSplit: 104 })).toBe(1)
    expect(recordScale({ elapsed: 0, distance: 0, avgSplit: Infinity })).toBe(1)
  })
})

describe('초 단위 문턱의 눈금 (paceUnit)', () => {
  it('목표 4:00까지는 1, 그 뒤로 2·4·8', () => {
    expect([105, 135, 240, 241, 380, 381, 480, 760, 761, 900].map(paceUnit)).toEqual([1, 1, 1, 2, 2, 4, 4, 4, 8, 8])
  })

  it('게이지: 목표 8:00이면 ±8초가 유지, 막대도 4배 넓게 움직인다', () => {
    expect(paceGaugeState(487, 480, 4).state).toBe('ok')
    expect(paceGaugeState(487, 480).state).toBe('behind')
    expect(paceGaugeState(470, 480, 4).state).toBe('ahead')
    expect(paceGaugeBar(40, 4)).toEqual(paceGaugeBar(10))
    expect(paceGaugeLabels(4).map(l => l.text)).toEqual(['8분 느림', '2분', '목표', '40초', '4분 빠름'])
    expect(paceGaugeLabels().map(l => l.text)).toEqual(['2분 느림', '30초', '목표', '10초', '1분 빠름'])
  })

  it('게이지는 10:00을 넘는 페이스도 값으로 본다 (30:00까지)', () => {
    expect(paceGaugeState(620, 480, 4).state).toBe('behind')
    expect(paceGaugeState(1900, 480, 4).state).toBe('idle')
  })

  it('구간 평가의 톤도 같은 눈금으로 잰다', () => {
    expect(toneOf(4, 4)).toBe(toneOf(1))
    expect(toneOf(-30, 4)).toBe(toneOf(-7.5))
  })

  it('초를 말로 적는다', () => {
    expect([8.4, 45, 60, 155, 240].map(secondsText)).toEqual(['8초', '45초', '60초', '2분 35초', '4분'])
  })
})

describe('스플릿 표기', () => {
  it('10:00을 넘어도 적는다 — 30:00 밖은 빈칸', () => {
    expect(formatSplit(620)).toBe('10:20.0')
    expect(formatSplitShort(487.6)).toBe('8:08')
    expect(formatSplitShort(119.6)).toBe('2:00')
    expect(formatSplit(1801)).toBe('--:--')
  })
})
