import { describe, it, expect, beforeEach } from 'vitest'
import {
  addDays, addExtra, dateKeyOf, dayMarks, dayTitle, dayView, isActive, loadJournal, monthCells, monthTotals, removeExtra,
  saveJournal, setFeel, setNote, shiftMonth, streak, totalsLine,
  EXTRA_MAX, EXTRAS_PER_DAY, JOURNAL_KEY, NOTE_MAX, type Journal,
} from './journal'
import type { SessionRecord } from './history'
import type { PrepLogEntry } from './prep'

function memoryStorage() {
  const map = new Map<string, string>()
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
    clear: () => map.clear(),
    key: () => null,
    get length() { return map.size },
  } as unknown as Storage
  return map
}

const rec = (at: string, distance: number, elapsed: number): SessionRecord => ({
  id: at, at, courseId: 'thames-easy-20', courseName: '템스 이지', courseType: '스테디', venue: '', durationSec: 1200,
  baseSplit: 135, elapsed, distance, avgSplit: (elapsed / distance) * 500, avgSpm: 24, avgPower: 150, strokeCount: 400, gap: 0,
  completed: true, curve: [],
})
const prep = (at: string, squats: number, coreReps = 0, holdSeconds = 0): PrepLogEntry => ({
  at, squats, coreReps, holdSeconds, seconds: 400, completed: true, label: `스쿼트 ${squats}개`,
})
const NOW = '2026-12-22T12:00:00.000Z'

describe('날짜', () => {
  it('ISO 시각을 한국 날짜로 바꾼다 — 자정 직전의 UTC는 다음 날이다', () => {
    expect(dateKeyOf('2026-12-22T10:00:00.000Z')).toBe('2026-12-22')
    expect(dateKeyOf('2026-12-22T15:00:00.000Z')).toBe('2026-12-23')   // KST 00:00
    expect(dateKeyOf('2026-12-22T14:59:59.000Z')).toBe('2026-12-22')
    expect(dateKeyOf('엉터리')).toBe('')
  })

  it('날짜 더하기는 달·해를 넘어간다', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-22', 0)).toBe('2026-12-22')
  })

  it('제목에 요일이 붙는다', () => {
    expect(dayTitle('2026-12-22')).toBe('12월 22일 (화)')
    expect(dayTitle('2026-12-27')).toBe('12월 27일 (일)')
  })

  it('한 달 칸: 일요일부터, 그 달이 아닌 칸은 null', () => {
    const weeks = monthCells(2026, 12)        // 2026-12-01은 화요일
    expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    expect(weeks.every(w => w.length === 7)).toBe(true)
    expect(weeks.flat().filter(Boolean)).toHaveLength(31)
    expect(monthCells(2027, 2).flat().filter(Boolean)).toHaveLength(28)
    expect(monthCells(2028, 2).flat().filter(Boolean)).toHaveLength(29)
  })

  it('달 옮기기는 해를 넘어간다', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 })
    expect(shiftMonth(2026, 6, 0)).toEqual({ year: 2026, month: 6 })
  })
})

describe('느낀 점·컨디션·직접 추가', () => {
  it('느낀 점을 적으면 그 날짜가 생기고, 다 지우면 날짜도 사라진다', () => {
    let j: Journal = {}
    j = setNote(j, '2026-12-22', '다리가 무거웠지만 끝까지 했다', NOW)
    expect(j['2026-12-22']).toEqual({ note: '다리가 무거웠지만 끝까지 했다', feel: null, extras: [], updatedAt: NOW })
    j = setNote(j, '2026-12-22', '   ', NOW)
    expect(j['2026-12-22']).toBeUndefined()
  })

  it('원본 일지는 바꾸지 않는다', () => {
    const j: Journal = {}
    const next = setNote(j, '2026-12-22', '메모', NOW)
    expect(j).toEqual({})
    expect(next).not.toBe(j)
  })

  it('느낀 점은 길이를 자르고, 날짜 형식이 아니면 무시한다', () => {
    const j = setNote({}, '2026-12-22', 'a'.repeat(NOTE_MAX + 50), NOW)
    expect(j['2026-12-22']!.note).toHaveLength(NOTE_MAX)
    expect(setNote({}, '12/22', 'x', NOW)).toEqual({})
  })

  it('컨디션: 고르면 저장되고 같은 값을 다시 고르면 풀린다', () => {
    let j = setFeel({}, '2026-12-22', 4, NOW)
    expect(j['2026-12-22']!.feel).toBe(4)
    j = setFeel(j, '2026-12-22', 2, NOW)
    expect(j['2026-12-22']!.feel).toBe(2)
    j = setFeel(j, '2026-12-22', 2, NOW)
    expect(j['2026-12-22']).toBeUndefined()
  })

  it('직접 추가: 한 줄씩 쌓이고 지울 수 있다', () => {
    let j = addExtra({}, '2026-12-22', '  달리기 3km  ', 'a', NOW)
    j = addExtra(j, '2026-12-22', '스쿼트 100개', 'b', NOW)
    expect(j['2026-12-22']!.extras).toEqual([{ id: 'a', text: '달리기 3km' }, { id: 'b', text: '스쿼트 100개' }])
    j = removeExtra(j, '2026-12-22', 'a', NOW)
    expect(j['2026-12-22']!.extras).toEqual([{ id: 'b', text: '스쿼트 100개' }])
    j = removeExtra(j, '2026-12-22', 'b', NOW)
    expect(j['2026-12-22']).toBeUndefined()
    expect(removeExtra({}, '2026-12-22', 'zz', NOW)).toEqual({})
  })

  it('직접 추가: 빈 줄은 무시하고, 길이와 하루 개수에 한도가 있다', () => {
    expect(addExtra({}, '2026-12-22', '   ', 'a', NOW)).toEqual({})
    const long = addExtra({}, '2026-12-22', 'x'.repeat(EXTRA_MAX + 20), 'a', NOW)
    expect(long['2026-12-22']!.extras[0]!.text).toHaveLength(EXTRA_MAX)
    let j: Journal = {}
    for (let i = 0; i < EXTRAS_PER_DAY + 5; i++) j = addExtra(j, '2026-12-22', `운동 ${i}`, `id${i}`, NOW)
    expect(j['2026-12-22']!.extras).toHaveLength(EXTRAS_PER_DAY)
  })

  it('느낀 점을 고쳐도 컨디션과 직접 추가는 남는다', () => {
    let j = addExtra({}, '2026-12-22', '달리기 3km', 'a', NOW)
    j = setFeel(j, '2026-12-22', 5, NOW)
    j = setNote(j, '2026-12-22', '좋았다', NOW)
    expect(j['2026-12-22']).toMatchObject({ note: '좋았다', feel: 5, extras: [{ id: 'a', text: '달리기 3km' }] })
  })
})

describe('저장', () => {
  beforeEach(() => { memoryStorage() })

  it('저장한 일지를 그대로 읽는다', () => {
    const j = setFeel(setNote({}, '2026-12-22', '메모', NOW), '2026-12-22', 3, NOW)
    expect(saveJournal(j)).toBe(true)
    expect(loadJournal()).toEqual(j)
  })

  it('손상된 데이터·엉뚱한 키·빈 날은 걸러 낸다', () => {
    expect(loadJournal()).toEqual({})
    localStorage.setItem(JOURNAL_KEY, 'not json')
    expect(loadJournal()).toEqual({})
    localStorage.setItem(JOURNAL_KEY, JSON.stringify({
      '2026-12-22': { note: '남는다', feel: 9, extras: [{ id: 'a', text: 'ok' }, { id: 1 }, null] },
      '2026-12-23': { note: '', feel: null, extras: [] },
      'bogus': { note: 'x' },
      '2026-12-24': 'string',
    }))
    expect(loadJournal()).toEqual({
      '2026-12-22': { note: '남는다', feel: null, extras: [{ id: 'a', text: 'ok' }], updatedAt: '' },
    })
  })
})

describe('하루 모아 보기', () => {
  const history = [
    rec('2026-12-22T11:00:00.000Z', 4200, 1200),
    rec('2026-12-22T01:00:00.000Z', 6100, 1800),
    rec('2026-12-21T16:30:00.000Z', 3000, 900),      // KST 12-22 01:30
    rec('2026-12-20T10:00:00.000Z', 5000, 1500),
  ]
  const prepLog = [prep('2026-12-22T10:50:00.000Z', 200, 85, 100), prep('2026-12-20T09:50:00.000Z', 100)]
  const journal = addExtra(setNote({}, '2026-12-22', '오늘은 가벼웠다', NOW), '2026-12-22', '달리기 3km', 'a', NOW)

  it('그날의 로잉·준비 운동·직접 추가·느낀 점을 한국 날짜로 모은다', () => {
    const v = dayView('2026-12-22', history, prepLog, journal)
    expect(v.sessions.map(r => r.at)).toEqual(['2026-12-21T16:30:00.000Z', '2026-12-22T01:00:00.000Z', '2026-12-22T11:00:00.000Z'])
    expect(v.preps).toHaveLength(1)
    expect(v.totals).toEqual({ sessions: 3, rowMeters: 13300, rowSeconds: 3900, squats: 200, coreReps: 85, extraReps: 0, holdSeconds: 100 })
    expect(v.day.note).toBe('오늘은 가벼웠다')
    expect(v.active).toBe(true)
    expect(totalsLine(v.totals)).toBe('로잉 3회 · 13.30 km · 65분 · 스쿼트 200개 · 코어 85회 · 버티기 2분')
  })

  it('아무것도 안 한 날은 비어 있다', () => {
    const v = dayView('2026-12-19', history, prepLog, journal)
    expect(v.active).toBe(false)
    expect(v.sessions).toEqual([])
    expect(v.day).toEqual({ note: '', feel: null, extras: [], updatedAt: '' })
    expect(totalsLine(v.totals)).toBe('')
  })

  it('달력 표시: 로잉·준비 운동·직접 추가·느낀 점을 따로 찍는다', () => {
    const marks = dayMarks(history, prepLog, setNote(journal, '2026-12-18', '쉬는 날', NOW))
    expect(marks.get('2026-12-22')).toEqual({ row: true, prep: true, extra: true, note: true })
    expect(marks.get('2026-12-20')).toEqual({ row: true, prep: true, extra: false, note: false })
    expect(marks.get('2026-12-18')).toEqual({ row: false, prep: false, extra: false, note: true })
    expect(marks.has('2026-12-19')).toBe(false)
    // 느낀 점만 적은 날은 운동한 날이 아니다
    expect(isActive(marks.get('2026-12-18'))).toBe(false)
    expect(isActive(marks.get('2026-12-20'))).toBe(true)
  })

  it('연속 일수: 오늘 했으면 오늘까지, 아직이면 어제까지 센다', () => {
    const marks = dayMarks(history, prepLog, journal)             // 12-20, 12-22 (12-21은 없음)
    expect(streak(marks, '2026-12-22')).toBe(1)
    const filled = dayMarks([...history, rec('2026-12-21T05:00:00.000Z', 3000, 900)], prepLog, journal)
    expect(streak(filled, '2026-12-22')).toBe(3)
    expect(streak(filled, '2026-12-23')).toBe(3)                  // 23일 아침 — 아직 안 했어도 어제까지의 연속이 보인다
    expect(streak(filled, '2026-12-24')).toBe(0)                  // 하루를 건너뛰었다
    expect(streak(new Map(), '2026-12-22')).toBe(0)
  })

  it('한 달 합계', () => {
    expect(monthTotals(2026, 12, history, prepLog, journal)).toEqual({ activeDays: 2, sessions: 4, rowMeters: 18300, squats: 300 })
    expect(monthTotals(2026, 11, history, prepLog, journal)).toEqual({ activeDays: 0, sessions: 0, rowMeters: 0, squats: 0 })
  })
})
