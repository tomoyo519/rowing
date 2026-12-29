import { describe, it, expect } from 'vitest'
import {
  buildBoost, courseTrend, isNegativeSplit, levelFor, levelStart, levelTitle, weekStart, weekSummary,
  LEVEL_UNIT_M, MAX_BADGES, type BoostInput,
} from './progress'
import { dayMarks } from './journal'
import type { Lifetime, SessionRecord } from './history'

let seq = 0
const rec = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: `r${++seq}`, at: '2026-12-22T11:00:00.000Z', courseId: 'han-steady-30',
  courseName: '한강 스테디', courseType: '스테디', venue: '한강',
  durationSec: 1800, baseSplit: 115, elapsed: 1800, distance: 9000,
  avgSplit: 100, avgSpm: 24, avgPower: 180, strokeCount: 720,
  gap: 40, completed: true, curve: [], ...over,
})
const life = (sessions: number, distance: number): Lifetime => ({ sessions, distance, seconds: sessions * 1800 })

/** 저장된 뒤의 화면을 흉내 낸다: 누적 전·후와 달력 표시를 기록에서 만든다 */
function input(r: SessionRecord, earlier: SessionRecord[] = [], over: Partial<BoostInput> = {}): BoostInput {
  const before = life(earlier.length, earlier.reduce((a, x) => a + x.distance + (x.extra?.distance ?? 0), 0))
  const after = life(before.sessions + 1, before.distance + r.distance + (r.extra?.distance ?? 0))
  return {
    rec: r, history: [r, ...earlier], marks: dayMarks([r, ...earlier], [], {}), today: '2026-12-22',
    lifetimeBefore: before, lifetimeAfter: after, ...over,
  }
}
const ids = (m: ReturnType<typeof buildBoost>) => m.badges.map(b => b.id)

describe('레벨', () => {
  it('레벨이 시작되는 거리는 5·15·30·50km로 5km씩 더 멀어진다', () => {
    expect([1, 2, 3, 4, 5].map(levelStart)).toEqual([0, 5000, 15000, 30000, 50000])
    expect(levelStart(2) - levelStart(1)).toBe(2 * LEVEL_UNIT_M)
  })

  it('누적 거리에서 레벨과 남은 거리를 구한다', () => {
    expect(levelFor(0)).toMatchObject({ level: 1, into: 0, frac: 0, toNext: 5000 })
    expect(levelFor(9130)).toMatchObject({ level: 2, start: 5000, next: 15000, toNext: 5870 })
    expect(levelFor(9130).frac).toBeCloseTo(0.413, 3)
  })

  it('경계에 정확히 닿으면 다음 레벨이다', () => {
    for (let l = 1; l <= 40; l++) {
      expect(levelFor(levelStart(l)).level).toBe(l)
      if (l > 1) expect(levelFor(levelStart(l) - 0.5).level).toBe(l - 1)
    }
  })

  it('이상한 값은 레벨 1로 본다', () => {
    expect(levelFor(-50).level).toBe(1)
    expect(levelFor(NaN).level).toBe(1)
  })

  it('레벨이 오르면 호칭이 바뀐다', () => {
    expect(levelTitle(1)).toBe('새내기 로어')
    expect(levelTitle(4)).toBe('강물 타는 로어')
    expect(levelTitle(5)).toBe('꾸준한 로어')
    expect(levelTitle(25)).toBe('전설의 로어')
  })
})

describe('이번 주', () => {
  it('주는 월요일에 시작한다', () => {
    expect(weekStart('2026-12-22')).toBe('2026-12-21')   // 화 → 월
    expect(weekStart('2026-12-21')).toBe('2026-12-21')   // 월
    expect(weekStart('2026-12-27')).toBe('2026-12-21')   // 일
    expect(weekStart('2027-01-01')).toBe('2026-12-28')   // 해를 넘는 주
  })

  it('이번 주와 지난주의 횟수·거리를 따로 센다', () => {
    const history = [
      rec({ at: '2026-12-22T11:00:00.000Z', distance: 9000 }),
      rec({ at: '2026-12-21T11:00:00.000Z', distance: 8000, extra: { seconds: 600, distance: 2500 } }),
      rec({ at: '2026-12-18T11:00:00.000Z', distance: 7000 }),
      rec({ at: '2026-12-14T11:00:00.000Z', distance: 6000 }),   // 지난주 월요일
      rec({ at: '2026-12-13T11:00:00.000Z', distance: 5000 }),   // 그 전 주 일요일
    ]
    const w = weekSummary('2026-12-22', history, dayMarks(history, [], {}))
    expect(w.sessions).toBe(2)
    expect(w.meters).toBe(19500)
    expect(w.activeDays).toBe(2)
    expect(w.lastWeek).toEqual({ sessions: 2, meters: 13000 })
    expect(w.days.map(d => d.label).join('')).toBe('월화수목금토일')
    expect(w.days.map(d => d.rowed)).toEqual([true, true, false, false, false, false, false])
    expect(w.days[1]).toMatchObject({ today: true, future: false, meters: 9000 })
    expect(w.days[2]).toMatchObject({ today: false, future: true })
  })

  it('한국 시간으로 날을 가른다 — 밤 11시(KST)는 그날이다', () => {
    const late = rec({ at: '2026-12-22T14:30:00.000Z' })   // KST 23:30
    const w = weekSummary('2026-12-22', [late], dayMarks([late], [], {}))
    expect(w.days[1]!.rowed).toBe(true)
    const past = rec({ at: '2026-12-22T15:30:00.000Z' })   // KST 다음 날 00:30
    expect(weekSummary('2026-12-23', [past], dayMarks([past], [], {})).days[2]!.rowed).toBe(true)
  })

  it('준비 운동만 한 날도 운동한 날이지만 로잉한 날은 아니다', () => {
    const marks = dayMarks([], [{ at: '2026-12-21T10:00:00.000Z', label: '스쿼트 200개', seconds: 600, squats: 200, coreReps: 0, holdSeconds: 0, completed: true }], {})
    const w = weekSummary('2026-12-22', [], marks)
    expect(w.days[0]).toMatchObject({ active: true, rowed: false })
    expect(w.activeDays).toBe(1)
    expect(w.sessions).toBe(0)
  })
})

describe('같은 코스의 최근 추이', () => {
  const day = (d: number, distance: number, over: Partial<SessionRecord> = {}) =>
    rec({ at: `2026-12-${String(d).padStart(2, '0')}T11:00:00.000Z`, distance, ...over })

  it('이른 순으로 놓고 오늘을 마지막에 둔다', () => {
    const today = day(22, 9130)
    const t = courseTrend(today, [day(20, 9000), day(18, 8900), day(21, 9240), today])!
    expect(t.points.map(p => p.distance)).toEqual([8900, 9000, 9240, 9130])
    expect(t.points.map(p => p.today)).toEqual([false, false, false, true])
    expect(t.points.map(p => p.best)).toEqual([false, false, true, false])
    expect(t.points[0]!.date).toBe('2026-12-18')
  })

  it('바로 앞 기록·최근 평균과의 차이, 순위를 낸다', () => {
    const today = day(22, 9130)
    const t = courseTrend(today, [day(18, 8900), day(20, 9000), day(21, 9240)])!
    expect(t.deltaPrev).toBe(-110)
    expect(t.deltaAvg).toBeCloseTo(9130 - (8900 + 9000 + 9240) / 3, 6)
    expect(t.avgOf).toBe(3)
    expect(t.rank).toBe(2)
    expect(t.count).toBe(4)
  })

  it('평균은 최근 다섯 번까지만, 보이는 점은 여덟 개까지만', () => {
    const earlier = Array.from({ length: 12 }, (_, i) => day(i + 1, 8000 + i * 10))
    const today = day(22, 9000)
    const t = courseTrend(today, earlier)!
    expect(t.points).toHaveLength(8)
    expect(t.avgOf).toBe(5)
    expect(t.deltaAvg).toBeCloseTo(9000 - (8070 + 8080 + 8090 + 8100 + 8110) / 5, 6)
    expect(t.count).toBe(13)
    expect(t.rank).toBe(1)
    expect(t.points[7]).toMatchObject({ today: true, best: true })
  })

  it('다른 코스·길이가 다른 기록·완주하지 못한 기록과는 비교하지 않는다', () => {
    const today = day(22, 9130)
    expect(courseTrend(today, [
      day(20, 9500, { courseId: 'other' }),
      day(19, 9500, { durationSec: 1200 }),
      day(18, 4000, { completed: false }),
    ])).toBeNull()
  })

  it('오늘 완주하지 못했으면 추이를 그리지 않는다', () => {
    expect(courseTrend(day(22, 4000, { completed: false }), [day(20, 9000)])).toBeNull()
  })

  it('오늘과 같은 거리의 지난 기록이 있으면 오늘이 최고 표시를 받는다', () => {
    const today = day(22, 9000)
    const t = courseTrend(today, [day(20, 9000)])!
    expect(t.points.map(p => p.best)).toEqual([false, true])
  })
})

describe('후반 가속', () => {
  const track = (speedAt: (t: number) => number, seconds = 1200) => {
    const rows = [{ t: 0, d: 0 }]
    for (let t = 5; t <= seconds; t += 5) rows.push({ t, d: rows[rows.length - 1]!.d + speedAt(t) * 5 })
    return rows
  }
  it('후반 절반에 1% 넘게 더 갔으면 후반 가속이다', () => {
    expect(isNegativeSplit(track(t => (t <= 600 ? 4.0 : 4.2)))).toBe(true)
    expect(isNegativeSplit(track(() => 4.0))).toBe(false)
    expect(isNegativeSplit(track(t => (t <= 600 ? 4.2 : 4.0)))).toBe(false)
  })
  it('너무 짧은 궤적은 판단하지 않는다', () => {
    expect(isNegativeSplit(track(t => (t <= 60 ? 3 : 5), 120))).toBe(false)
    expect(isNegativeSplit([])).toBe(false)
  })
})

describe('배지', () => {
  it('첫 로잉: 첫 로잉·첫 완주·레벨 업·페이스 보트 승리·완주를 한꺼번에 받는다', () => {
    const m = buildBoost(input(rec({ distance: 9130 })))
    expect(ids(m)).toEqual(['first-row', 'first-finish', 'level', 'pace', 'finish'])
    expect(m.level.after.level).toBe(2)
    expect(m.level.leveledUp).toBe(true)
    expect(m.firstCompletion).toBe(true)
    expect(m.celebrate).toBe(true)
  })

  it('이전 최고를 넘으면 새 최고 기록 배지에 넘은 만큼을 적는다', () => {
    const earlier = [rec({ at: '2026-12-20T11:00:00.000Z', distance: 9023 })]
    const m = buildBoost(input(rec({ distance: 9130 }), earlier))
    expect(m.badges[0]).toEqual({ id: 'pb', label: '새 최고 기록', detail: '+107 m', tone: 'gold' })
    expect(m.newRecord).toBe(true)
    expect(m.firstCompletion).toBe(false)
  })

  it('최고에 못 미친 날에는 기록 배지 없이 해낸 것만 적는다 — 깎아내리는 배지는 없다', () => {
    const earlier = [rec({ at: '2026-12-20T11:00:00.000Z', distance: 9500, avgSplit: 94 })]
    // 레벨(30~50km)도 누적 돌파 지점도 넘지 않는 날
    const m = buildBoost(input(rec({ distance: 9130, gap: -80 }), earlier, { lifetimeBefore: life(4, 31000), lifetimeAfter: life(5, 40130) }))
    expect(ids(m)).not.toContain('pb')
    expect(ids(m)).not.toContain('pace')
    expect(ids(m)).toContain('finish')
    expect(m.newRecord).toBe(false)
    expect(m.celebrate).toBe(false)
  })

  it('누적 거리가 돌파 지점을 넘으면 그 지점을 적는다', () => {
    const earlier = Array.from({ length: 5 }, (_, i) => rec({ at: `2026-12-1${i}T11:00:00.000Z`, distance: 9100 }))
    const m = buildBoost(input(rec({ distance: 9000 }), earlier))   // 45.5km → 54.5km
    expect(m.badges.find(b => b.id === 'milestone')).toMatchObject({ detail: '50 km', tone: 'gold' })
    expect(m.celebrate).toBe(true)
  })

  it('한 번에 두 지점을 넘으면 먼 쪽을 적는다', () => {
    const m = buildBoost(input(rec({ distance: 9000 }), [], { lifetimeBefore: life(3, 9000), lifetimeAfter: life(4, 26000) }))
    expect(m.badges.find(b => b.id === 'milestone')!.detail).toBe('25 km')
  })

  it('연장까지 합쳐 가장 멀리 간 날은 역대 최장 거리', () => {
    const earlier = [rec({ at: '2026-12-20T11:00:00.000Z', distance: 9500 })]
    const m = buildBoost(input(rec({ distance: 9130, extra: { seconds: 600, distance: 3000 } }), earlier))
    expect(m.badges.find(b => b.id === 'longest')).toMatchObject({ detail: '12.13 km' })
    expect(m.badges.find(b => b.id === 'extend')).toMatchObject({ detail: '+10분' })
  })

  it('최고 페이스는 10분 넘게 탄 기록끼리만 겨룬다', () => {
    const sprint = rec({ at: '2026-12-19T11:00:00.000Z', elapsed: 120, distance: 700, avgSplit: 85, completed: false })
    const steady = rec({ at: '2026-12-20T11:00:00.000Z', avgSplit: 101 })
    expect(ids(buildBoost(input(rec({ avgSplit: 99 }), [sprint, steady])))).toContain('fastest')
    expect(ids(buildBoost(input(rec({ avgSplit: 102 }), [sprint, steady])))).not.toContain('fastest')
    expect(ids(buildBoost(input(rec({ elapsed: 300, avgSplit: 80, completed: false }), [steady])))).not.toContain('fastest')
  })

  it("페이스 보트와 나란히(반올림해 0m) 들어온 날에는 승리 배지가 없다 — '승리 +0 m'라고 하지 않는다", () => {
    expect(ids(buildBoost(input(rec({ gap: 0 }))))).not.toContain('pace')
    expect(ids(buildBoost(input(rec({ gap: 0.4 }))))).not.toContain('pace')
    expect(ids(buildBoost(input(rec({ gap: -0.4 }))))).not.toContain('pace')
    expect(buildBoost(input(rec({ gap: 0.6 }))).badges.find(b => b.id === 'pace')!.detail).toBe('+1 m')
  })

  it('상어·추월 모드는 모드 점수로 배지를 준다', () => {
    expect(ids(buildBoost(input(rec({ mode: 'shark', modeScore: 0 }))))).toContain('shark')
    expect(ids(buildBoost(input(rec({ mode: 'shark', modeScore: 2 }))))).not.toContain('shark')
    expect(buildBoost(input(rec({ mode: 'chase', modeScore: 3 }))).badges.find(b => b.id === 'chase')!.detail).toBe('3명')
    expect(ids(buildBoost(input(rec({ mode: 'shark', modeScore: 0, gap: 50 }))))).not.toContain('pace')
  })

  it('레가타는 완주해서 1위일 때만, 결투는 한 번이라도 이기면 배지를 준다', () => {
    expect(ids(buildBoost(input(rec({ mode: 'regatta', modeScore: 1 }))))).toContain('regatta')
    expect(buildBoost(input(rec({ mode: 'regatta', modeScore: 1 }))).badges.find(b => b.id === 'regatta')!.label).toBe('레가타 우승')
    expect(ids(buildBoost(input(rec({ mode: 'regatta', modeScore: 2 }))))).not.toContain('regatta')
    // 중간에 그만둔 순간 1위였던 것은 우승이 아니다
    expect(ids(buildBoost(input(rec({ mode: 'regatta', modeScore: 1, completed: false }))))).not.toContain('regatta')
    expect(buildBoost(input(rec({ mode: 'duel', modeScore: 4 }))).badges.find(b => b.id === 'duel')!.detail).toBe('4승')
    expect(ids(buildBoost(input(rec({ mode: 'duel', modeScore: 0 }))))).not.toContain('duel')
    // 페이스 보트가 없는 모드라 '페이스 보트 승리'는 주지 않는다
    expect(ids(buildBoost(input(rec({ mode: 'regatta', modeScore: 3, gap: 50 }))))).not.toContain('pace')
    expect(ids(buildBoost(input(rec({ mode: 'duel', modeScore: 0, gap: 50 }))))).not.toContain('pace')
  })

  it('연속 운동과 이번 주 횟수', () => {
    const earlier = [
      rec({ at: '2026-12-21T11:00:00.000Z' }),
      rec({ at: '2026-12-20T11:00:00.000Z' }),
    ]
    const m = buildBoost(input(rec({ distance: 8000 }), earlier))
    expect(m.streak).toBe(3)
    expect(m.badges.find(b => b.id === 'streak')!.detail).toBe('3일')
    expect(m.badges.find(b => b.id === 'week')!.detail).toBe('2번째')   // 20일은 지난주 일요일
  })

  it('N번째 로잉', () => {
    const m = buildBoost(input(rec({ distance: 100, completed: false, elapsed: 90 }), [], { lifetimeBefore: life(9, 400000), lifetimeAfter: life(10, 400100) }))
    expect(m.badges.find(b => b.id === 'count')!.label).toBe('10번째 로잉')
  })

  it('준비 운동·콤보·후반 가속', () => {
    const track = Array.from({ length: 361 }, (_, i) => ({ t: i * 5, d: i <= 180 ? i * 20 : 3600 + (i - 180) * 22 }))
    const m = buildBoost(input(rec({ prep: { label: '스쿼트 200개', seconds: 600, squats: 200 }, comboBest: 40 }), [
      rec({ at: '2026-12-10T11:00:00.000Z', distance: 9900, avgSplit: 90 }),
    ], { track }))
    expect(m.badges.find(b => b.id === 'negative')).toBeTruthy()
    expect(m.badges.find(b => b.id === 'prep')!.detail).toBe('스쿼트 200개')
    expect(m.badges.find(b => b.id === 'combo')!.detail).toBe('40')
  })

  it('완주하지 못한 날에도 빈손은 아니다', () => {
    const earlier = [rec({ at: '2026-12-10T11:00:00.000Z' })]
    const m = buildBoost(input(rec({ completed: false, elapsed: 720, distance: 3000, avgSplit: 120, gap: -200 }), earlier, {
      lifetimeBefore: life(5, 31000), lifetimeAfter: life(6, 34000),
    }))
    expect(m.badges).toEqual([{ id: 'showed-up', label: '오늘도 출석', detail: '12분', tone: 'plain' }])
  })

  it(`배지는 ${MAX_BADGES}개까지만 — 드문 것이 앞에 온다`, () => {
    const earlier = [
      rec({ at: '2026-12-21T11:00:00.000Z', distance: 8000, avgSplit: 112 }),
      rec({ at: '2026-12-20T11:00:00.000Z', distance: 8000, avgSplit: 112 }),
    ]
    const m = buildBoost(input(rec({
      distance: 9130, avgSplit: 98, extra: { seconds: 600, distance: 3000 }, comboBest: 60,
      prep: { label: '스쿼트 200개', seconds: 600, squats: 200 },
    }), earlier))
    expect(m.badges).toHaveLength(MAX_BADGES)
    expect(m.badges[0]!.id).toBe('pb')
    // 드문 순서: gold → teal → plain
    const rank = m.badges.map(b => ['gold', 'teal', 'plain'].indexOf(b.tone))
    expect(rank).toEqual([...rank].sort((a, b) => a - b))
  })
})

describe('다음 목표', () => {
  it('최고에 못 미쳤으면 남은 거리와 당겨야 할 스플릿을 말한다', () => {
    const earlier = [rec({ at: '2026-12-20T11:00:00.000Z', distance: 9237 })]
    const m = buildBoost(input(rec({ distance: 9130 }), earlier))
    expect(m.goals[0]!.id).toBe('record')
    expect(m.goals[0]!.title).toBe('최고 기록까지 107 m')
    // 1800초에 9130m = 1:38.6, 9237m = 1:37.4 → 1.1초
    expect(m.goals[0]!.detail).toBe('500m마다 1.1초만 당기면 닿아요')
  })

  it('새 기록 다음엔 오늘보다 조금 먼 깔끔한 숫자를 준다', () => {
    const earlier = [rec({ at: '2026-12-20T11:00:00.000Z', distance: 9000 })]
    const m = buildBoost(input(rec({ distance: 9130 }), earlier))
    expect(m.goals[0]!.title).toBe('다음 목표 9.20 km')
    expect(m.goals[0]!.detail).toMatch(/^오늘보다 70 m · 500m마다 0\.\d초$/)
  })

  it('딱 떨어지는 거리 바로 아래에서는 한 칸 더 먼 숫자를 준다', () => {
    const m = buildBoost(input(rec({ distance: 9180 })))
    expect(m.goals[0]!.title).toBe('다음 목표 9.30 km')   // 9.20은 20m뿐이라 목표가 못 된다
  })

  it('완주하지 못했으면 완주가 다음 목표다', () => {
    const m = buildBoost(input(rec({ completed: false, elapsed: 720, distance: 3000 })))
    expect(m.goals[0]).toEqual({ id: 'finish', title: '다음엔 30분 완주', detail: '오늘 12분까지 왔어요' })
  })

  it('내일 타면 이어질 연속 일수를 말한다', () => {
    const m = buildBoost(input(rec(), [rec({ at: '2026-12-21T11:00:00.000Z' })]))
    expect(m.goals[1]).toEqual({ id: 'streak', title: '내일 타면 연속 3일', detail: '지금 2일째 이어 가는 중' })
    expect(buildBoost(input(rec())).goals[1]).toEqual({ id: 'streak', title: '내일 타면 연속 2일', detail: '오늘이 1일째' })
  })

  it('쌓이는 목표는 가장 가까운 것 하나: 다음 레벨', () => {
    const m = buildBoost(input(rec({ distance: 9130 })))   // 누적 9.13km → Lv.3(15km)까지 5.87km, 누적 10km까지 0.87km
    expect(m.goals).toHaveLength(3)
    expect(m.goals[2]).toEqual({ id: 'milestone', title: '누적 10 km까지 0.9 km', detail: '지금까지 9.1 km' })
    const m2 = buildBoost(input(rec({ distance: 9000 }), [], { lifetimeBefore: life(1, 4500), lifetimeAfter: life(2, 13500) }))
    expect(m2.goals[2]).toEqual({ id: 'level', title: 'Lv.3까지 1.5 km', detail: '다음 로잉에서 레벨 업' })
  })

  it('지난주 기록이 더 가까우면 그걸 말한다', () => {
    const earlier = [rec({ at: '2026-12-16T11:00:00.000Z', distance: 9500 })]   // 지난주 수요일
    const m = buildBoost(input(rec({ distance: 9130 }), earlier))   // 이번 주 9.13km, 지난주 9.5km
    expect(m.goals[2]).toEqual({ id: 'week', title: '지난주 기록까지 0.4 km', detail: '지난주 9.5 km · 이번 주 9.1 km' })
  })

  it('레벨까지 여러 번 남았으면 몇 번인지 말한다', () => {
    const m = buildBoost(input(rec({ distance: 5000 }), [], { lifetimeBefore: life(20, 152000), lifetimeAfter: life(21, 157000) }))
    // Lv.8(140km~180km) → 23km 남음, 누적 200km까지 43km → 레벨이 가깝다
    expect(m.goals[2]).toEqual({ id: 'level', title: 'Lv.9까지 23.0 km', detail: '오늘처럼 5번이면 올라요' })
  })
})

describe('레벨 진행', () => {
  it('세션 전·후의 레벨을 따로 준다 — 막대가 그만큼 자란다', () => {
    const m = buildBoost(input(rec({ distance: 3000 }), [], { lifetimeBefore: life(2, 6000), lifetimeAfter: life(3, 9000) }))
    expect(m.level.before).toMatchObject({ level: 2 })
    expect(m.level.before.frac).toBeCloseTo(0.1, 6)
    expect(m.level.after.frac).toBeCloseTo(0.4, 6)
    expect(m.level.leveledUp).toBe(false)
    expect(m.lifetime.distance).toBe(9000)
  })
})
