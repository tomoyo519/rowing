import { describe, expect, it } from 'vitest'
import { COURSES, courseById } from '../game/courses'
import { profileSections } from '../game/profile'
import {
  buildSplitChart, buildTrendChart, deltaChipHtml, niceDistanceDomain, niceSplitDomain, profileStripSvg, signedSeconds, sparklineSvg, timeTickLabels,
} from './charts'
import type { CourseTrend } from '../game/progress'

const sprint = courseById('thames-sprint-20')
const steady = courseById('henley-steady-30')

describe('코스 강도 띠 (레이스 HUD)', () => {
  it('구간 경계마다 2px 틈을 두고 5분마다 눈금을 긋는다', () => {
    const svg = profileStripSvg(sprint, 800)
    const gaps = (svg.match(/width="2" height="24" fill="var\(--hud-ring/g) ?? []).length
    expect(gaps).toBe(profileSections(sprint.profile, sprint.durationSec).length - 1)
    const ticks = (svg.match(/stroke="rgba\(255,255,255,\.55\)"/g) ?? []).length
    expect(ticks).toBe(Math.floor(sprint.durationSec / 300) - (sprint.durationSec % 300 === 0 ? 1 : 0))
    expect(svg).toContain('id="prof-done-r"')
    expect(svg).toContain('id="s-prog"')
    expect(svg).toContain('id="s-prog-ring"')
    // 스크린리더용 구간 목록
    expect(svg).toContain('id="race-profile-alt"')
  })

  it('폭을 재서 그리므로 viewBox 폭이 주어진 폭과 같다 (늘리지 않는다)', () => {
    expect(profileStripSvg(steady, 640)).toContain('viewBox="0 0 640 24"')
    expect(profileStripSvg(steady, 10)).toContain('viewBox="0 0 120 24"')
  })

  it('스프린트 코스는 기준선(1.0) 위로 솟는 구간이 있다', () => {
    const svg = profileStripSvg(sprint, 400)
    const baseline = Number(svg.match(/<line x1="0" x2="400" y1="([\d.]+)"/)![1])
    const ys = [...svg.matchAll(/L[\d.]+,([\d.]+)/g)].map(m => Number(m[1]))
    expect(Math.min(...ys)).toBeLessThan(baseline - 3)
  })
})

describe('코스 카드 스파크라인', () => {
  it('기준선을 긋고, 기준보다 5% 넘게 센 코스에만 최고 배율을 적는다', () => {
    expect(sparklineSvg(sprint)).toContain('class="spark-peak num"')
    expect(sparklineSvg(sprint)).toContain('×1.28')
    expect(sparklineSvg(steady)).not.toContain('spark-peak')
    expect(sparklineSvg(steady)).toContain('class="spark-base"')
  })

  it('카드마다 그라데이션 id가 다르다', () => {
    const ids = COURSES.map(c => sparklineSvg(c).match(/id="(sp-[^"]+)"/)![1])
    expect(new Set(ids).size).toBe(COURSES.length)
  })
})

describe('스플릿 추이 차트', () => {
  const curve = Array.from({ length: 30 }, (_, k) => ({ t: k * 60, split: 136 + Math.sin(k / 4) * 6 }))

  it('점이 둘 미만이면 그리지 않는다', () => {
    expect(buildSplitChart({ id: 'a', curve: [], baseSplit: 135, course: steady, durationSec: 1800, width: 600 })).toBeNull()
    expect(buildSplitChart({ id: 'a', curve: [{ t: 0, split: Infinity }, { t: 60, split: 0 }], baseSplit: 135, course: steady, durationSec: 1800, width: 600 })).toBeNull()
  })

  it('y축은 뒤집혀 빠른 스플릿이 위에 온다', () => {
    const m = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600 })!
    const fast = m.points.reduce((a, b) => (b.split < a.split ? b : a))
    const slow = m.points.reduce((a, b) => (b.split > a.split ? b : a))
    expect(fast.y).toBeLessThan(slow.y)
  })

  it('코스를 알면 목표선과 목표 대비 띠(빠름·느림)를, 모르면 옅은 면만 그린다', () => {
    const withTarget = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600 })!
    expect(withTarget.html).toContain('class="hcurve-target"')
    expect(withTarget.html).toContain('class="hband fast"')
    expect(withTarget.html).toContain('class="hband slow"')
    expect(withTarget.points.every(p => p.target !== null)).toBe(true)
    const noTarget = buildSplitChart({ id: 'b', curve, baseSplit: NaN, course: null, durationSec: 1800, width: 600 })!
    expect(noTarget.html).not.toContain('hcurve-target')
    expect(noTarget.html).toContain('class="hband wash"')
    expect(noTarget.points.every(p => p.target === null)).toBe(true)
  })

  it('눈금은 5초 또는 10초 단위이고 자료와 목표를 모두 품는다', () => {
    const m = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: sprint, durationSec: 1200, width: 600 })!
    expect([5, 10]).toContain(m.step)
    expect(m.lo % m.step).toBe(0)
    expect(m.hi % m.step).toBe(0)
    for (const p of m.points) {
      expect(p.split).toBeGreaterThanOrEqual(m.lo)
      expect(p.split).toBeLessThanOrEqual(m.hi)
      expect(p.target!).toBeGreaterThanOrEqual(m.lo)
      expect(p.target!).toBeLessThanOrEqual(m.hi)
    }
    expect(niceSplitDomain(131, 142)).toEqual({ lo: 130, hi: 145, step: 5 })
    expect(niceSplitDomain(120, 199)).toEqual({ lo: 120, hi: 200, step: 10 })
    expect(niceSplitDomain(135, 136)).toEqual({ lo: 135, hi: 145, step: 5 })
  })

  it('직접 표기는 가장 빠른 지점 하나뿐이고, 표 쌍둥이와 범례가 있다', () => {
    const m = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600 })!
    expect((m.html.match(/class="hlabel num"/g) ?? []).length).toBe(1)
    expect((m.html.match(/<tr><td>/g) ?? []).length).toBe(curve.length)
    expect(m.html).toContain('class="hlegend"')
    expect(m.html).toContain('내 스플릿')
    expect(m.html).toContain('목표')
  })

  it('지난 기록을 겹치면 점선 하나와 범례·표의 한 칸이 늘고, 세로축이 그 값까지 담는다', () => {
    const past = { label: '지난번 12/14', curve: curve.map(p => ({ t: p.t, split: p.split + 30 })) }
    const base = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600 })!
    const m = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600, past })!
    expect(base.html).not.toContain('hcurve-past')
    expect(base.points.every(p => p.past === null)).toBe(true)
    expect((m.html.match(/class="hcurve-past"/g) ?? []).length).toBe(1)
    expect(m.html).toContain('<i class="pv"></i>지난번 12/14')
    expect(m.html).toContain('<th>지난번 12/14</th>')
    expect(m.points.every(p => p.past === p.split + 30)).toBe(true)
    expect(m.hi).toBeGreaterThanOrEqual(Math.max(...past.curve.map(p => p.split)))
    expect(m.hi).toBeGreaterThan(base.hi)
    // 직접 표기는 그대로 하나 — 지난 기록의 값은 누르면 나오는 값과 표가 맡는다
    expect((m.html.match(/class="hlabel num"/g) ?? []).length).toBe(1)
  })

  it('지난 기록이 점 하나뿐이거나 읽을 수 없는 값이면 겹치지 않는다', () => {
    for (const bad of [[], [{ t: 0, split: 140 }], [{ t: 0, split: NaN }, { t: 60, split: 0 }, { t: 120, split: 900 }]]) {
      const m = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600, past: { label: '지난번', curve: bad } })!
      expect(m.html).not.toContain('hcurve-past')
      expect(m.html).not.toContain('지난번')
    }
  })

  it('지난 기록이 더 짧게 끝났으면 그 뒤의 시각에는 값이 없다', () => {
    const past = { label: '지난번', curve: curve.filter(p => p.t <= 600).map(p => ({ t: p.t, split: p.split + 5 })) }
    const m = buildSplitChart({ id: 'a', curve, baseSplit: 135, course: steady, durationSec: 1800, width: 600, past })!
    expect(m.points.filter(p => p.t <= 600).every(p => p.past !== null)).toBe(true)
    expect(m.points.filter(p => p.t > 660).every(p => p.past === null)).toBe(true)
    expect(m.html).toContain('<td>—</td></tr>')
  })
})

describe('스플릿 축 눈금 — 범위가 넓어도 글자가 겹치지 않는다', () => {
  it('눈금 칸은 여덟을 넘지 않는다', () => {
    for (const [lo, hi] of [[131, 142], [120, 199], [98, 104], [328, 600], [95, 480], [60, 599], [200, 201]] as const) {
      const d = niceSplitDomain(lo, hi)
      expect((d.hi - d.lo) / d.step).toBeLessThanOrEqual(8)
      expect(d.lo).toBeLessThanOrEqual(lo)
      expect(d.hi).toBeGreaterThanOrEqual(hi)
      expect(d.lo % d.step).toBe(0)
    }
  })

  it('기기가 5:28~10:00 같은 페이스를 보낸 세션도 1분 눈금 다섯 칸으로 그린다', () => {
    expect(niceSplitDomain(326, 598)).toEqual({ lo: 300, hi: 600, step: 60 })
    // 30분 동안 5:28에서 9:58까지 흩어진 곡선 (실기기 스크린샷의 범위)
    const wide = Array.from({ length: 30 }, (_, i) => ({ t: i * 60, split: 328 + ((i * 37) % 270) }))
    const m = buildSplitChart({ id: 'w', curve: wide, baseSplit: 115, course: steady, durationSec: 1800, width: 520 })!
    // 세로축 글자: 가로축 시각(0:00 포함)과 가장 빠른 지점 표기를 빼고 센다
    const yLabels = (m.html.match(/class="htick num" x="40"/g) ?? []).length
    expect(yLabels).toBeLessThanOrEqual(9)
    const gap = (140 - 14 - 24) / ((m.hi - m.lo) / m.step)
    expect(gap * (((m.hi - m.lo) / m.step) > 7 ? 2 : 1)).toBeGreaterThanOrEqual(12)   // 글자 사이 12px 이상
  })
})

describe('시간 축 눈금 — 좁아도 글자가 겹치지 않는다', () => {
  /** 가로축(맨 아랫줄)에 적힌 시간 글자를 왼쪽부터 — 글자와 그 글자가 차지하는 자리(px) */
  const timeLabels = (html: string, H = 140) => {
    const CHAR = 5.7   // 눈금 글자 한 자의 폭 (재 보면 '30:00' 다섯 자가 28.3px)
    return [...html.matchAll(/<text class="htick num" x="([\d.]+)" y="(\d+)" text-anchor="(start|middle|end)">([^<]+)</g)]
      .filter(m => Number(m[2]) === H - 7)
      .map(m => {
        const x = Number(m[1]), w = m[4]!.length * CHAR
        const l = m[3] === 'start' ? x : m[3] === 'end' ? x - w : x - w / 2
        return { text: m[4]!, l, r: l + w }
      })
      .sort((a, b) => a.l - b.l)
  }
  const chartOf = (minutes: number, width: number, durationSec = minutes * 60) => buildSplitChart({
    id: 't', curve: Array.from({ length: minutes + 1 }, (_, k) => ({ t: k * 60, split: 136 + Math.sin(k / 4) * 6 })),
    baseSplit: 135, course: steady, durationSec, width,
  })!

  it('넓으면 시간 눈금마다 글자를 적는다', () => {
    expect(timeLabels(chartOf(30, 668).html).map(l => l.text)).toEqual(['0:00', '05:00', '10:00', '15:00', '20:00', '25:00', '30:00'])
    expect(timeLabels(chartOf(20, 283).html).map(l => l.text)).toEqual(['0:00', '05:00', '10:00', '15:00', '20:00'])
  })

  it('좁으면 시간 글자를 솎는다 — 처음과 끝은 남기고, 끝까지 같은 간격으로', () => {
    // 폰(390px)에서 펼친 기록의 그래프 폭이 298px이다
    expect(timeLabels(chartOf(30, 298).html).map(l => l.text)).toEqual(['0:00', '10:00', '20:00', '30:00'])
    expect(timeLabels(chartOf(40, 298).html).map(l => l.text)).toEqual(['0:00', '10:00', '20:00', '30:00', '40:00'])
    // 더 좁으면(320px 화면 → 228px) 40분은 20분마다 — 15분마다 적으면 끝(40:00)에서 간격이 깨진다
    expect(timeLabels(chartOf(30, 228).html).map(l => l.text)).toEqual(['0:00', '10:00', '20:00', '30:00'])
    expect(timeLabels(chartOf(40, 228).html).map(l => l.text)).toEqual(['0:00', '20:00', '40:00'])
    expect(timeLabels(chartOf(20, 228).html).map(l => l.text)).toEqual(['0:00', '10:00', '20:00'])
  })

  it('글자를 솎아도 눈금 선은 다 긋는다', () => {
    for (const width of [228, 298, 668]) {
      expect((chartOf(30, width).html.match(/class="hgrid v"/g) ?? []).length).toBe(5)
    }
  })

  it('끝 글자에 붙는 눈금은 글자를 적지 않는다 (30분 코스에 7분 더 탄 기록의 35:00)', () => {
    // 넓은 화면에서도 35:00과 37:00은 겹친다
    expect(timeLabels(chartOf(37, 668, 1800).html).map(l => l.text)).toEqual(['0:00', '05:00', '10:00', '15:00', '20:00', '25:00', '30:00', '37:00'])
    // 딱 나뉘지 않으면 솎은 간격대로 적고 끝만 따로 적는다
    expect(timeLabels(chartOf(37, 298, 1800).html).map(l => l.text)).toEqual(['0:00', '10:00', '20:00', '37:00'])
    // 50분(10분 눈금 다섯 칸)은 나눌 수가 없다 — 가운데 글자를 다 지우지 않고 20분마다 적는다
    expect(timeLabels(chartOf(50, 298, 2400).html).map(l => l.text)).toEqual(['0:00', '20:00', '50:00'])
  })

  it('어떤 폭·길이에서도 시간 글자가 서로 8px 넘게 떨어진다', () => {
    for (let width = 200; width <= 760; width += 7) {
      for (const minutes of [12, 20, 25, 30, 33, 37, 40, 45, 50, 60]) {
        const labels = timeLabels(chartOf(minutes, width, Math.min(minutes, 40) * 60).html)
        expect(labels[0]!.text).toBe('0:00')
        expect(labels[labels.length - 1]!.text).toBe(`${minutes}:00`)
        for (let i = 1; i < labels.length; i++) {
          expect(labels[i]!.l - labels[i - 1]!.r, `${minutes}분 · 폭 ${width} · ${labels[i - 1]!.text}–${labels[i]!.text}`).toBeGreaterThan(8)
        }
      }
    }
  })

  it('시간 글자를 적을 눈금: 눈금이 없거나 폭이 없으면 비어 있다', () => {
    expect(timeTickLabels(240, 300, 500)).toEqual([])
    expect(timeTickLabels(1800, 300, 0)).toEqual([])
    expect(timeTickLabels(1800, 300, 604)).toEqual([300, 600, 900, 1200, 1500])
    expect(timeTickLabels(1800, 300, 234)).toEqual([600, 1200])
    expect(timeTickLabels(2400, 300, 164)).toEqual([1200])
  })
})

describe('같은 코스 최근 기록 추이', () => {
  const trend = (distances: number[], bestAt: number): CourseTrend => ({
    points: distances.map((distance, i) => ({
      id: `p${i}`, date: `2026-12-${String(10 + i).padStart(2, '0')}`, distance, avgSplit: (500 * 1800) / distance,
      today: i === distances.length - 1, best: i === bestAt,
    })),
    deltaPrev: 0, deltaAvg: 0, avgOf: distances.length - 1, rank: 1, count: distances.length,
  })

  it('점이 하나뿐이면 그리지 않는다', () => {
    expect(buildTrendChart(trend([9000], 0), 520)).toBeNull()
  })

  it('오늘은 원, 지난 최고는 마름모 — 모양으로도 구분된다', () => {
    const m = buildTrendChart(trend([8900, 9240, 9000, 9130], 1), 520)!
    expect((m.html.match(/class="tr-dot today"/g) ?? []).length).toBe(1)
    expect((m.html.match(/<path class="tr-dot best"/g) ?? []).length).toBe(1)
    expect((m.html.match(/<circle class="tr-dot" /g) ?? []).length).toBe(2)
  })

  it('값은 오늘과 지난 최고에만 적고, 나머지는 표가 맡는다', () => {
    const m = buildTrendChart(trend([8900, 9240, 9000, 9130], 1), 520)!
    const labels = [...m.html.matchAll(/class="hlabel num"[^>]*>([^<]+)</g)].map(x => x[1])
    expect(labels).toEqual(['9.24 지난 최고', '9.13'])
    expect((m.html.match(/<tr><td>/g) ?? []).length).toBe(4)
    expect(m.html).toContain('<td>오늘</td><td>9.13 km</td>')
  })

  it('오늘이 최고면 표기는 하나다', () => {
    const m = buildTrendChart(trend([8900, 9000, 9130], 2), 520)!
    const labels = [...m.html.matchAll(/class="hlabel num"[^>]*>([^<]+)</g)].map(x => x[1])
    expect(labels).toEqual(['9.13 최고'])
    expect(m.html).not.toContain('tr-dot best')
  })

  it('모든 점이 그림 안에 있고 세로축은 기록 범위에 맞춘다 (0에서 시작하지 않는다)', () => {
    const m = buildTrendChart(trend([8900, 9240, 9000, 9130], 1), 520)!
    for (const p of m.points) {
      expect(p.x).toBeGreaterThan(m.plot.l)
      expect(p.x).toBeLessThan(m.plot.W - m.plot.r)
      expect(p.y).toBeGreaterThanOrEqual(m.plot.t)
      expect(p.y).toBeLessThanOrEqual(m.plot.H - m.plot.b)
    }
    expect(m.lo).toBeGreaterThan(8000)
    expect(m.lo).toBeLessThanOrEqual(8900)
    expect(m.hi).toBeGreaterThanOrEqual(9240)
    // 멀리 간 날이 위에 있다
    expect(m.points[1]!.y).toBeLessThan(m.points[0]!.y)
  })

  it('거리 축 눈금은 넷을 넘지 않는다', () => {
    for (const [lo, hi] of [[8860, 9280], [8990, 9010], [3000, 9500], [120, 180]] as const) {
      const d = niceDistanceDomain(lo, hi)
      expect((d.hi - d.lo) / d.step).toBeLessThanOrEqual(4)
      expect(d.lo).toBeLessThanOrEqual(lo)
      expect(d.hi).toBeGreaterThanOrEqual(hi)
    }
  })

  it('칸마다 눌러 읽는 자리가 있다', () => {
    const m = buildTrendChart(trend([8900, 9240, 9000, 9130], 1), 520)!
    expect((m.html.match(/class="tr-hit"/g) ?? []).length).toBe(4)
  })

  it('좁으면 날짜는 처음과 오늘만 적는다', () => {
    const narrow = buildTrendChart(trend([8900, 8950, 9000, 9050, 9100, 9150, 9200, 9130], 6), 240)!
    const dates = [...narrow.html.matchAll(/class="htick num( today)?" x="[\d.]+" y="125"[^>]*>([^<]+)</g)].map(x => x[2])
    expect(dates).toEqual(['12/10', '오늘'])
    const wide = buildTrendChart(trend([8900, 9000, 9130], 2), 520)!
    expect([...wide.html.matchAll(/class="htick num( today)?" x="[\d.]+" y="125"[^>]*>([^<]+)</g)].map(x => x[2])).toEqual(['12/10', '12/11', '오늘'])
  })
})

describe('비교 칩', () => {
  it('방향 글리프와 부호를 붙이고, 스플릿은 작을수록 좋은 쪽이다', () => {
    expect(deltaChipHtml(34, 'm', '페이스 보트 대비')).toContain('▲')
    expect(deltaChipHtml(34, 'm', '페이스 보트 대비')).toContain('class="delta good"')
    expect(deltaChipHtml(-12, 'm', '페이스 보트 대비')).toContain('class="delta bad"')
    expect(deltaChipHtml(-3.2, 's', '목표 대비', false)).toContain('class="delta good"')
    expect(deltaChipHtml(-3.2, 's', '목표 대비', false)).toContain('−3.2s')
    expect(deltaChipHtml(0.2, 'm', '같다')).toContain('같음')
    expect(deltaChipHtml(NaN, 'm', 'x')).toBe('')
    expect(signedSeconds(2.04)).toBe('+2.0s')
    expect(signedSeconds(-0.01)).toBe('±0.0s')
  })
})
