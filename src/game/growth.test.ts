import { describe, it, expect } from 'vitest'
import {
  BLOCK_WEEKS, SPLIT_RANGE, WINDOW, comparable, compare, courseKey, courseOptions, distanceAt, growthSeries, inCourse, previousSame, recentStart, weeklyVolume,
} from './growth'
import type { SessionRecord } from './history'
import { buildGrowthChart, buildWeeksChart, gainText, headline, niceDomain, sparkSvg, valueText } from '../ui/growthPanel'

let seq = 0
const rec = (date: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: `g${++seq}`, at: `${date}T03:00:00.000Z`, courseId: 'a', courseName: '한강', courseType: '스테디', venue: '',
  durationSec: 1800, baseSplit: 130, elapsed: 1800, distance: 6000, avgSplit: 150, avgSpm: 24, avgPower: 100,
  strokeCount: 750, gap: 0, completed: true, curve: [], ...over,
})
/** 2026-12-28은 월요일 — 이번 주는 그날 하루뿐이고 최근 4주는 12-07(월)부터다 */
const today = '2026-12-28'
/** 일곱 번, 갈수록 빨라진다 (11-10 ~ 12-16) */
const rising = [160, 158, 156, 150, 146, 144, 142].map((s, i) =>
  rec(`2026-${i < 4 ? '11' : '12'}-${String(10 + i).padStart(2, '0')}`, { avgSplit: s, distance: distanceAt(s, 1800), avgPower: 100 + i * 5 }))
const total = { sessions: 7, meters: 43210 }

describe('과거의 나와 지금의 나', () => {
  it('처음 세 번과 최근 세 번의 평균을 견준다 — 페이스는 줄어든 만큼이 좋아진 만큼이다', () => {
    const c = compare(comparable([...rising].reverse()), 'first', today)!
    expect(WINDOW).toBe(3)
    expect(c.past.map(r => r.avgSplit)).toEqual([160, 158, 156])
    expect(c.now.map(r => r.avgSplit)).toEqual([146, 144, 142])
    expect(c.changes[0]).toMatchObject({ id: 'pace', past: 158, now: 144, gain: 14, state: 'better' })
    expect(c.changes.find(x => x.id === 'power')).toMatchObject({ past: 105, now: 125, gain: 20, state: 'better' })
    expect(headline(c, total)).toBe('처음보다 500m 페이스가 14.0초 빨라졌어요')
    expect(gainText(c.changes[0]!)).toBe('14.0초 빠름')
  })

  it('두 묶음은 겹치지 않는다 — 기록이 적으면 묶음이 줄고, 하나뿐이면 견주지 않는다', () => {
    const c = compare(rising.slice(0, 5), 'first', today)!
    expect([c.past.length, c.now.length]).toEqual([2, 2])
    expect(c.past.some(r => c.now.includes(r))).toBe(false)
    expect(compare(rising.slice(0, 3), 'first', today)!.now).toHaveLength(1)
    expect(compare(rising.slice(0, 1), 'first', today)).toBeNull()
    expect(compare([], 'first', today)).toBeNull()
  })

  it('4주 전과 견줄 때는 최근 4주가 시작되는 월요일에서 가른다', () => {
    expect(BLOCK_WEEKS).toBe(4)
    expect(recentStart(today)).toBe('2026-12-07')
    expect(recentStart('2027-01-03')).toBe('2026-12-07')   // 일요일까지 같은 주
    const c = compare(rising, 'month', today)!
    expect(c.past.map(r => r.avgSplit)).toEqual([158, 156, 150])   // 12-07 전의 마지막 세 번
    expect(c.now.map(r => r.avgSplit)).toEqual([146, 144, 142])
    expect(headline(c, total)).toContain('4주 전보다')
    // 최근 4주에 탄 게 없거나, 그 전 4주(11-09 ~ 12-06)에 탄 게 없으면 견주지 않는다
    expect(compare(rising.slice(0, 4), 'month', today)).toBeNull()
    expect(compare(rising.slice(4), 'month', today)).toBeNull()
    const longAgo = rec('2026-11-08', { avgSplit: 170 })   // 그 전 4주가 시작되기 하루 전
    expect(compare([longAgo, ...rising.slice(4)], 'month', today)).toBeNull()
    expect(compare([longAgo, ...rising], 'month', today)!.past.map(r => r.avgSplit)).toEqual([158, 156, 150])
    expect(compare([longAgo, ...rising], 'first', today)!.past[0]).toBe(longAgo)
  })

  it('느려졌으면 빨라졌다고 하지 않고, 지금까지 쌓은 것을 말한다', () => {
    const c = compare([rec('2026-12-01', { avgSplit: 140, distance: 6400, avgPower: 130 }), rec('2026-12-02')], 'first', today)!
    expect(c.changes.map(x => x.state)).toEqual(['lower', 'lower', 'lower', 'lower'])
    expect(headline(c, total)).toBe('지금까지 7번, 43.2km를 저었어요')
    expect(gainText(c.changes[0]!)).toBe('10.0초 느림')
    expect(gainText(c.changes[1]!)).toBe('−30W')
  })

  it('페이스가 그대로여도 다른 값이 좋아졌으면 그것을 말한다', () => {
    const c = compare([rec('2026-12-01'), rec('2026-12-02', { avgSplit: 150.3, avgPower: 112 })], 'first', today)!
    expect(c.changes[0]!.state).toBe('same')   // 0.5초 안쪽은 비슷
    expect(gainText(c.changes[0]!)).toBe('비슷')
    expect(headline(c, total)).toBe('처음보다 12W 더 세게 저어요')
  })

  it('적힌 두 값과 적힌 차이가 어긋나지 않는다 — 반올림한 값끼리 견준다', () => {
    // 평균 157.96 → 2:38.0, 143.14 → 2:23.1. 반올림 전의 차이는 14.82초지만 화면의 두 값은 14.9초 차이다
    const c = compare([rec('2026-12-01', { avgSplit: 157.96, avgPower: 99.6 }), rec('2026-12-02', { avgSplit: 143.14, avgPower: 100.2 })], 'first', today)!
    expect(c.changes[0]).toMatchObject({ past: 158, now: 143.1, gain: 14.9 })
    // 99.6W와 100.2W는 둘 다 100W로 적힌다 — '+1W'도 '+0W'도 아니고 비슷이다
    expect(c.changes[1]).toMatchObject({ past: 100, now: 100, gain: 0, state: 'same' })
    for (const x of c.changes) expect(Math.abs(x.gain)).toBeCloseTo(Math.abs(x.now - x.past), 9)
  })

  it('파워나 스트로크 수가 없는 기록은 그 값만 뺀다', () => {
    const c = compare([rec('2026-12-01', { avgPower: 0, strokeCount: 0 }), rec('2026-12-02')], 'first', today)!
    expect(c.changes.map(x => x.id)).toEqual(['pace', 'distance'])
  })

  it('한 번 탈 때 거리는 연장한 만큼까지 센다', () => {
    const c = compare([rec('2026-12-01'), rec('2026-12-02', { extra: { seconds: 600, distance: 2000 } })], 'first', today)!
    expect(c.changes.find(x => x.id === 'distance')).toMatchObject({ past: 6, now: 8, state: 'better' })
  })

  it('5분이 안 되는 기록은 견주지 않고, 코스를 고르면 그 코스를 완주한 것만 남는다', () => {
    const a = rec('2026-12-01'), b = rec('2026-12-02')
    const short = rec('2026-12-03', { elapsed: 299 })
    const quit = rec('2026-12-04', { elapsed: 900, completed: false })
    const other = rec('2026-12-05', { courseId: 'b', courseName: '템스', durationSec: 1200, elapsed: 1200 })
    const h = [other, quit, short, b, a]
    expect(comparable(h).map(r => r.id)).toEqual([a.id, b.id, quit.id, other.id])
    expect(comparable(h, courseKey(a)).map(r => r.id)).toEqual([a.id, b.id])
    expect(inCourse(h, courseKey(a)).map(r => r.id)).toEqual([a.id, b.id, short.id, quit.id])
    expect(courseOptions(h)).toEqual([{ key: courseKey(a), label: '한강 30분', count: 2 }])
  })

  it('페이스로 볼 수 없는 기록(거의 멈춰 있던 것, 튄 값, 0, NaN)은 견주지 않는다 — 맞춤 페이스와 같은 범위다', () => {
    expect(SPLIT_RANGE).toEqual([60, 300])
    // 거리도 그 페이스로 간 만큼이다 (거리와 몇 배 다르면 페이스 눈금이 다른 기기의 기록으로 본다 — 아래 따로)
    const at = (date: string, avgSplit: number) => rec(date, { avgSplit, ...(avgSplit > 0 && isFinite(avgSplit) ? { distance: distanceAt(avgSplit, 1800) } : {}) })
    const ok = [at('2026-12-01', 60), at('2026-12-02', 300)]
    const h = [...ok, ...[59.9, 300.1, 598, 0, -150, NaN, Infinity].map((avgSplit, i) => at(`2026-12-${10 + i}`, avgSplit))]
    expect(comparable(h).map(r => r.id)).toEqual(ok.map(r => r.id))
    expect(growthSeries(h, 'pace').map(p => p.value)).toEqual([60, 300])
    expect(inCourse(h)).toHaveLength(9)   // 저은 거리는 그대로 센다
  })

  it('지난번은 같은 코스의 바로 앞 완주다', () => {
    const [a, b, c] = [rec('2026-12-01'), rec('2026-12-02'), rec('2026-12-04')]
    const quit = rec('2026-12-03', { completed: false })
    expect(previousSame(c, [c, quit, b, a])?.id).toBe(b.id)
    expect(previousSame(a, [c, b, a])).toBeNull()
    expect(previousSame(quit, [c, quit, b, a])).toBeNull()   // 끊은 기록은 같은 자로 잴 수 없다
    expect(previousSame(c, [c, rec('2026-12-03', { courseId: 'b' })])).toBeNull()
  })
})

describe('흐름 그래프', () => {
  it('선은 최근 세 번의 평균이고, 최고는 페이스면 가장 작은 값이다', () => {
    const c = compare(rising, 'first', today)
    const s = growthSeries(rising, 'pace', c)
    expect(s.map(p => p.avg)).toEqual([160, 159, 158, 464 / 3, 452 / 3, 440 / 3, 144])
    expect(s.findIndex(p => p.best)).toBe(6)
    expect(s.map(p => p.now)).toEqual([false, false, false, false, true, true, true])
    expect(growthSeries(rising, 'power').findIndex(p => p.best)).toBe(6)
  })

  it('위가 언제나 좋은 쪽이다 — 페이스는 뒤집고 파워는 그대로', () => {
    const y = (id: 'pace' | 'power') => {
      const html = buildGrowthChart(growthSeries(rising, id), id, null, 600)!.html
      return [...html.matchAll(/<circle class="tr-dot[^"]*" cx="[\d.]+" cy="([\d.]+)"/g)].map(m => Number(m[1]))
    }
    for (const ys of [y('pace'), y('power')]) {
      expect(ys).toHaveLength(6)   // 일곱 번 가운데 최고는 마름모
      expect(ys[5]!).toBeLessThan(ys[0]!)
    }
  })

  it('최고와 기준선에만 값을 적고, 표와 범례가 나머지를 맡는다', () => {
    const c = compare(rising, 'first', today)!
    const html = buildGrowthChart(growthSeries(rising, 'pace', c), 'pace', { label: '처음 평균', value: 158 }, 600)!.html
    expect(html).toContain('최고 2:22.0')
    expect((html.match(/class="hlabel/g) ?? []).length).toBeLessThanOrEqual(2)
    expect((html.match(/처음 평균 2:38\.0/g) ?? []).length).toBeGreaterThanOrEqual(1)   // 범례에는 늘 있다
    expect(html).toContain('gr-ref')
    expect(html).toContain('<details class="htable">')
    expect(html).not.toMatch(/NaN|undefined|--:--/)
  })

  it('기록이 하나면 그리지 않고, 값이 모두 같아도 그린다', () => {
    expect(buildGrowthChart(growthSeries(rising.slice(0, 1), 'pace'), 'pace', null, 600)).toBeNull()
    const flat = [rec('2026-12-01'), rec('2026-12-02')]
    for (const id of ['pace', 'power', 'stroke', 'distance'] as const) {
      expect(buildGrowthChart(growthSeries(flat, id), id, null, 320)!.html).not.toMatch(/NaN|Infinity/)
    }
  })

  it('페이스는 0.1초로 반올림해 적는다 — 1:59.96이 1:60.0이 되지 않는다', () => {
    expect(valueText('pace', 119.96)).toBe('2:00.0')
    expect(valueText('pace', 143.14)).toBe('2:23.1')
    // 가장 느린 기록(5:00)이 있어도 축에 읽을 수 없는 눈금이 없다
    const slow = [rec('2026-12-01', { avgSplit: 300, distance: 3000 }), rec('2026-12-02', { avgSplit: 180, distance: 5000 })]
    expect(buildGrowthChart(growthSeries(slow, 'pace'), 'pace', null, 600)!.html).not.toMatch(/--:--|NaN|:60/)
  })

  it('페이스 눈금이 다른 기록(화면 8:00, 거리로는 2:30)은 페이스만 따로 견준다 — 가장 최근 기록의 눈금을 따른다', () => {
    const plain = [150, 148, 146].map((s, i) => rec(`2026-11-0${i + 1}`, { avgSplit: s }))
    const scaled = [500, 490, 480, 470].map((s, i) => rec(`2026-12-0${i + 1}`, { avgSplit: s, paceSplit: s }))
    const h = comparable([...plain, ...scaled])
    expect(h).toHaveLength(7)
    // 흐름: 눈금이 같은 네 번만
    expect(growthSeries(h, 'pace').map(p => p.value)).toEqual([500, 490, 480, 470])
    expect(growthSeries(h, 'distance')).toHaveLength(7)
    // 비교: 처음 세 번(예전 눈금)에는 견줄 페이스가 없다 — 페이스 줄은 빠지고 거리·파워는 남는다
    const c = compare(h, 'first', today)!
    expect(c.changes.find(x => x.id === 'pace')).toBeUndefined()
    expect(c.changes.find(x => x.id === 'distance')).toBeDefined()
    expect(c.scale).toBeCloseTo(470 / 150, 5)
  })

  it('기록이 많아 점이 붙으면 점을 빼고 선과 최고만 남긴다', () => {
    const many = Array.from({ length: 120 }, (_, i) => rec('2026-12-01', { at: new Date(Date.UTC(2026, 7, 1 + i)).toISOString(), avgSplit: 160 - i * 0.1 }))
    const html = buildGrowthChart(growthSeries(many, 'pace'), 'pace', null, 600)!.html
    expect(html).not.toContain('<circle class="tr-dot')
    expect(html).toContain('tr-dot best')
    expect(html).not.toContain('기록 하나')
  })

  it('작은 흐름 선은 끝부분(지금의 나)만 따로 그린다', () => {
    const svg = sparkSvg([160, 158, 150, 144], true, 3)
    expect((svg.match(/<path/g) ?? []).length).toBe(2)
    expect(svg).toContain('class="now" d="M33.3,')   // 뒤의 세 점
    expect(svg).toMatch(/M0,21 /)                    // 가장 느린 값이 바닥
    expect(sparkSvg([150], true, 1)).toBe('')
    expect(sparkSvg([150, 150], false, 1)).not.toContain('NaN')
  })

  it('축은 값을 모두 담고 눈금 칸은 다섯을 넘지 않는다', () => {
    for (const [a, b] of [[0, 14], [98, 131], [7.8, 8.3], [5.9, 6.7], [0, 0.4], [6, 6]] as const) {
      const d = niceDomain(a, b)
      expect(d.lo).toBeLessThanOrEqual(a)
      expect(d.hi).toBeGreaterThanOrEqual(b)
      expect(d.hi).toBeGreaterThan(d.lo)
      expect(Math.round((d.hi - d.lo) / d.step)).toBeLessThanOrEqual(5)
    }
    expect(niceDomain(7.8, 8.3)).toEqual({ lo: 7.8, hi: 8.4, step: 0.2 })
  })
})

describe('주마다 저은 거리', () => {
  it('여덟 주를 월요일부터 세고, 최근 4주와 그 전 4주의 합이 막대의 합과 같다', () => {
    const v = weeklyVolume([
      rec('2026-12-28', { extra: { seconds: 600, distance: 2000 } }),   // 이번 주 (연장 포함 8km)
      rec('2026-12-27'),                                                // 지난주 일요일
      rec('2026-12-07'),                                                // 최근 4주의 첫날
      rec('2026-12-06'), rec('2026-11-09'),                             // 그 전 4주
      rec('2026-11-08'),                                                // 여덟 주 밖
    ], today)
    expect(v.weeks.map(w => w.monday)).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
    expect(v.weeks.map(w => w.block)).toEqual(['past', 'past', 'past', 'past', 'now', 'now', 'now', 'now'])
    expect(v.weeks.map(w => w.meters)).toEqual([6000, 0, 0, 6000, 6000, 0, 6000, 8000])
    expect(v.weeks.at(-1)).toMatchObject({ current: true, sessions: 1 })
    expect([v.recent, v.before]).toEqual([20000, 12000])
  })

  it('이번 주와 가장 많이 탄 주에만 값을 적고, 탄 적이 없으면 그리지 않는다', () => {
    const v = weeklyVolume([rec('2026-12-28'), rec('2026-12-15'), rec('2026-12-16'), rec('2026-11-10')], today)
    const html = buildWeeksChart(v, 600)!.html
    expect([...html.matchAll(/class="hlabel num"[^>]*>([\d.]+)</g)].map(m => m[1])).toEqual(['12.0', '6.0'])
    expect((html.match(/class="gr-bar now"/g) ?? []).length).toBe(2)
    expect((html.match(/class="gr-bar"/g) ?? []).length).toBe(1)
    expect((html.match(/class="tr-hit"/g) ?? []).length).toBe(8)
    expect(html).toContain('이번 주')
    expect(buildWeeksChart(weeklyVolume([], today), 600)).toBeNull()
  })

  it('미래 날짜로 적힌 기록은 세지 않는다', () => {
    expect(weeklyVolume([rec('2026-12-29')], today).recent).toBe(0)
  })
})
