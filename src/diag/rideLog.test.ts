import { describe, it, expect } from 'vitest'
import { RideLog, RIDE_LOG_EVENTS, RIDE_LOG_KEEP, RIDE_LOG_KEY, loadRideLogs, rideLogStep, storeRideLog, type RideTick } from './rideLog'

const tick = (wall: number, over: Partial<RideTick> = {}): RideTick => ({
  wall, t: wall, phase: 'running',
  raw: { instantaneousPace: 480, averagePace: 500, instantaneousPower: 60, averagePower: 55, totalDistance: wall * 5, avgStrokeRate: 30, resistanceLevel: 4 },
  split: 480, target: 478, avg: 500.4, distance: wall * 5, gap: -3.2, spm: 30, power: 60, hr: null, source: 'pace', scale: 4.87,
  ...over,
})

const memory = (limit = Infinity) => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('quota'); m.set(k, v) },
  }
}

describe('운동 로그', () => {
  it('처음 1분은 1초, 5분까지 5초, 그 뒤 10초마다 한 줄', () => {
    expect([0, 59, 60, 299, 300, 1800].map(rideLogStep)).toEqual([1, 1, 5, 5, 10, 10])
    const log = new RideLog()
    log.start('a', {})
    // 초당 10프레임으로 30분
    for (let i = 0; i <= 18000; i++) log.tick(tick(i / 10))
    const rows = log.text().split('\n').filter(l => /^\d+\t\d+\trun/.test(l))
    expect(rows.length).toBe(60 + 48 + 151)
    expect(log.text().length).toBeLessThan(35_000)
  })

  it('한 줄에 기기가 보낸 값과 화면의 값이 나란히 있다', () => {
    const log = new RideLog()
    log.start('a', { build: 'x', device: 'EXCIDER ER' })
    log.tick(tick(0))
    const text = log.text()
    expect(text).toContain('device=EXCIDER ER')
    expect(text).toContain('0\t0\trun\t480\t500\t60\t55\t0\t30.0\t-\t4\t480\t480\t|\t480.0\t478.0\t500.4\t0\t-3\t30.0\t60\t-\tpace\t4.87')
  })

  it('줄 사이에 지나간 기기 페이스는 가장 빠른·느린 값으로 남는다', () => {
    const log = new RideLog()
    log.start('a', {})
    log.tick(tick(100))
    log.tick(tick(101, { raw: { instantaneousPace: 328 } }))
    log.tick(tick(103, { raw: { instantaneousPace: 610 } }))
    log.tick(tick(105, { raw: { instantaneousPace: 470 } }))
    const last = log.text().split('\n').filter(l => l.startsWith('105\t'))[0]!.split('\t')
    expect(last.slice(11, 13)).toEqual(['328', '610'])
  })

  it('기기가 아직 아무것도 안 보냈으면 빈칸으로 적는다', () => {
    const log = new RideLog()
    log.start('a', {})
    log.tick(tick(0, { raw: null, split: Infinity, phase: 'armed' }))
    expect(log.text()).toContain('0\t0\tarm\t-\t-\t-\t-\t-\t-\t-\t-\t-\t-\t|\t-\t478.0')
  })

  it(`사건은 ${RIDE_LOG_EVENTS}줄까지 — 넘으면 버린 수를 적는다`, () => {
    const log = new RideLog()
    log.start('a', {})
    for (let i = 0; i < RIDE_LOG_EVENTS + 5; i++) log.event(i, 'pace.sync', 'base=478s\nmeasured=480')
    expect(log.text()).toContain(`--- events (${RIDE_LOG_EVENTS} +5 버림) ---`)
    expect(log.text()).toContain('0\tpace.sync\tbase=478s measured=480')
  })

  it('시작 전에는 아무것도 적지 않는다', () => {
    const log = new RideLog()
    log.tick(tick(0))
    log.event(0, 'x')
    expect(log.text()).toBe('(운동 로그 없음)')
  })
})

describe('운동 로그 보관', () => {
  it(`최근 ${RIDE_LOG_KEEP}개만 남기고 같은 운동은 덮어쓴다`, () => {
    const s = memory()
    for (const id of ['a', 'b', 'c', 'd']) expect(storeRideLog(s, { id, text: id })).toBe(true)
    storeRideLog(s, { id: 'd', text: 'd2' })
    expect(loadRideLogs(s)).toEqual([{ id: 'd', text: 'd2' }, { id: 'c', text: 'c' }, { id: 'b', text: 'b' }])
  })

  it('저장소가 차면 오래된 것부터 버린다', () => {
    const s = memory(60)
    storeRideLog(s, { id: 'a', text: 'x'.repeat(20) })
    expect(storeRideLog(s, { id: 'b', text: 'y'.repeat(20) })).toBe(true)
    expect(loadRideLogs(s).map(x => x.id)).toEqual(['b'])
  })

  it('망가진 값은 빈 목록으로 읽는다', () => {
    const s = memory()
    s.setItem(RIDE_LOG_KEY, '{oops')
    expect(loadRideLogs(s)).toEqual([])
  })
})
