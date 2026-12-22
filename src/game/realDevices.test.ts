import { describe, it, expect } from 'vitest'
import { Session } from './state'
import { COURSES } from './courses'
import { thinCurve } from './history'
import type { RowerSample } from '../types'

/**
 * 실기기 흉내 — 콘솔마다 다른 버릇을 세션 전체(15분)에 걸쳐 흘려 보고, 사용자가 실제로 보는 것을 확인한다:
 * 출발이 되는가, 화면 페이스가 출발 직후부터 끝까지 나오는가(기록이 중간부터 시작하지 않는가), 페이스 보트가 제자리에 있는가.
 *
 * 실기기 로그를 아직 받지 못했으므로(2026-12), 싸구려 콘솔에서 흔한 버릇을 가정으로 돌린다. 여기 없는 버릇이 로그에서 나오면 추가한다.
 */
const steady = COURSES.find(c => c.id === 'henley-steady-30')!
const TARGET = 135                // 2:15
const TRUE_SPEED = 500 / TARGET   // 목표대로 젓는다
const SPM = 24

interface Truth { t: number; speed: number; distance: number; strokes: number; rowing: boolean }
type Console = (truth: Truth, i: number) => Omit<RowerSample, 'at'>

/** 한 스트로크 안에서 드라이브에 빨라지고 리커버리에 처지는 속도 (평균은 mean) */
function strokeSpeed(mean: number, phase: number) {
  return mean * (1 + 0.16 * Math.sin(phase * Math.PI * 2))
}

interface RunResult {
  s: Session
  /** 출발(첫 스트로크) 뒤 세션이 달리기 시작하기까지 (초) */
  launchDelay: number
  truth: Truth
}

/**
 * @param hz      콘솔의 알림 주기
 * @param minutes 젓는 시간 (가운데 20초는 쉰다)
 */
function ride(console_: Console, hz = 2, minutes = 15, pause = true): RunResult {
  const s = new Session(steady, TARGET)
  const dt = 1 / hz
  const frame = 1 / 60
  const step = () => { for (let k = 0; k < Math.round(dt / frame); k++) s.update(frame) }
  const truth: Truth = { t: 0, speed: 0, distance: 1234, strokes: 500, rowing: false }
  let at = 10_000
  let i = 0
  const emit = () => { s.onSample({ at, ...console_(truth, i++) }); at += dt * 1000; step() }

  // 카운트다운 동안과 그 뒤 3초는 가만히 있는다
  for (let k = 0; k < 4 * hz; k++) emit()
  s.arm()
  for (let k = 0; k < 3 * hz; k++) emit()

  let phase = 0
  let launchedAt: number | null = null
  const total = minutes * 60
  const pauseFrom = total / 2, pauseTo = total / 2 + 20
  for (let k = 0; k < total * hz; k++) {
    truth.t = k * dt
    const resting = pause && truth.t >= pauseFrom && truth.t < pauseTo
    truth.rowing = !resting
    if (resting) {
      truth.speed = Math.max(0, truth.speed - 1.2 * dt)      // 플라이휠이 몇 초 돌다 멈춘다
    } else {
      phase += (SPM / 60) * dt
      if (phase >= 1) { phase -= 1; truth.strokes++ }
      truth.speed = strokeSpeed(TRUE_SPEED, phase)
    }
    truth.distance += truth.speed * dt
    emit()
    if (launchedAt === null && s.phase === 'running') launchedAt = truth.t
  }
  return { s, launchDelay: launchedAt ?? Infinity, truth }
}

/** 화면 스플릿이 실제(목표)와 tolerance 안에 든 초의 비율 — from초부터, 쉬는 구간 앞뒤 45초는 뺀다 */
function validShare(s: Session, from: number, tolerance = 0.12, minutes = 15) {
  const mid = (minutes * 60) / 2
  const rows = s.track.filter(r => r.t >= from && (r.t < mid - 5 || r.t > mid + 65))
  const good = rows.filter(r => isFinite(r.split) && Math.abs(r.split - TARGET) / TARGET <= tolerance)
  return { share: rows.length ? good.length / rows.length : 0, rows: rows.length }
}

const base = (truth: Truth) => ({
  strokeRate: truth.rowing ? SPM : 0,
  strokeCount: truth.strokes,
  totalDistance: Math.floor(truth.distance),
})
const paceOf = (speed: number) => speed > 0.3 ? Math.round(500 / speed) : 0

const CONSOLES: Record<string, { make: Console; hz?: number; pace: 'device' | 'distance'; note: string; launchWithin?: number }> = {
  '표준: 페이스·파워·거리·스트로크를 2Hz로': {
    pace: 'device', note: '기준',
    make: t => ({ ...base(t), instantaneousPace: paceOf(t.speed), instantaneousPower: Math.round(2.8 * t.speed ** 3) }),
  },
  '페이스를 0.1초 단위로 보낸다 (10배)': {
    pace: 'distance', note: '단위가 틀린 펌웨어',
    make: t => ({ ...base(t), instantaneousPace: paceOf(t.speed) * 10 }),
  },
  '페이스가 늘 0xFFFF, 파워는 0': {
    pace: 'distance', note: '값 없음 센티널',
    make: t => ({ ...base(t), instantaneousPace: 0xffff, instantaneousPower: 0 }),
  },
  '페이스·파워 필드가 아예 없다': {
    pace: 'distance', note: '거리·스트로크만',
    make: t => base(t),
  },
  '페이스 자리에 남은 시간(초)이 들어온다': {
    pace: 'distance', note: '필드가 밀린 파싱 — 20분에서 줄어든다',
    make: t => ({ ...base(t), instantaneousPace: Math.max(0, Math.round(1200 - t.t)) }),
  },
  '페이스 자리에 경과 시간(초)이 들어온다': {
    pace: 'distance', note: '필드가 밀린 파싱 — 0에서 늘어난다',
    make: t => ({ ...base(t), instantaneousPace: Math.round(t.t) }),
  },
  '거리를 스트로크마다 한 번만 올린다': {
    pace: 'device', note: '계단 거리',
    make: (() => {
      let shown = 0, lastStrokes = -1
      return (t: Truth) => {
        if (t.strokes !== lastStrokes) { lastStrokes = t.strokes; shown = Math.floor(t.distance) }
        return { ...base(t), totalDistance: shown || Math.floor(t.distance), instantaneousPace: paceOf(TRUE_SPEED * (t.rowing ? 1 : 0)) || (t.rowing ? TARGET : 0) }
      }
    })(),
  },
  '알림을 둘로 쪼갠다 (스트로크·거리 / 페이스·파워)': {
    pace: 'device', note: 'More Data 분할', hz: 4,
    make: (t, i) => i % 2 === 0
      ? { strokeRate: t.rowing ? SPM : 0, strokeCount: t.strokes, totalDistance: Math.floor(t.distance) }
      : { instantaneousPace: paceOf(t.speed), instantaneousPower: Math.round(2.8 * t.speed ** 3) },
  },
  '1Hz, 스트로크 수 없이 레이트만': {
    pace: 'device', note: '느린 알림', hz: 1,
    make: t => ({ strokeRate: t.rowing ? SPM : 0, totalDistance: Math.floor(t.distance), instantaneousPace: paceOf(t.speed) }),
  },
  '스트로크 수가 늘 0이고 페이스도 없다': {
    pace: 'distance', note: '세지 않는 카운터 — 거리 25m 안전망으로 출발', launchWithin: 10,
    make: t => ({ strokeRate: t.rowing ? SPM : 0, strokeCount: 0, totalDistance: Math.floor(t.distance) }),
  },
  '스트로크 수가 늘 0이고 페이스는 0.1초 단위': {
    pace: 'distance', note: '세지 않는 카운터 + 틀린 단위', launchWithin: 10,
    make: t => ({ strokeRate: t.rowing ? SPM : 0, strokeCount: 0, totalDistance: Math.floor(t.distance), instantaneousPace: paceOf(t.speed) * 10 }),
  },
  '파워만 보낸다 (Concept2 식과 맞는 파워)': {
    pace: 'device', note: '페이스 필드 없음',
    make: t => ({ ...base(t), instantaneousPower: Math.round(2.8 * (t.rowing ? TRUE_SPEED : 0) ** 3) }),
  },
  '멈춰도 마지막 페이스를 붙든다 (PM5식)': {
    pace: 'device', note: '정지 중 값 유지',
    make: (() => {
      let held = TARGET
      return (t: Truth) => {
        if (t.rowing && t.speed > 0.3) held = paceOf(t.speed)
        return { ...base(t), strokeRate: SPM, instantaneousPace: held }
      }
    })(),
  },
}

describe('실기기 흉내: 콘솔 버릇별 15분', () => {
  for (const [name, spec] of Object.entries(CONSOLES)) {
    describe(name, () => {
      const { s, launchDelay } = ride(spec.make, spec.hz ?? 2)
      const m = s.metrics()

      it('첫 스트로크가 끝나고 몇 초 안에 출발한다', () => {
        expect(launchDelay).toBeLessThan(spec.launchWithin ?? 6)
        expect(s.phase).toBe('running')
      })

      it('화면 페이스가 출발 20초 뒤부터 끝까지 실제 페이스로 나온다', () => {
        const v = validShare(s, 20)
        expect(v.rows).toBeGreaterThan(600)
        expect(v.share).toBeGreaterThan(0.95)
      })

      it('기록 곡선이 첫 1분부터 있다 (중간부터 시작하지 않는다)', () => {
        const curve = thinCurve(s.track)
        expect(curve[0]?.t).toBe(0)
        expect(curve.length).toBeGreaterThanOrEqual(14)
        expect(curve.every(p => Math.abs(p.split - TARGET) / TARGET < 0.12)).toBe(true)
      })

      it('목표대로 저었으니 페이스 보트는 가까이 있다', () => {
        // 15분 동안 20초 쉬었으니 그만큼(약 74m)은 뒤처진다 — 그 밖의 어긋남은 작아야 한다
        const restLoss = 20 * TRUE_SPEED
        expect(m.gap).toBeGreaterThan(-restLoss - 30)
        expect(m.gap).toBeLessThan(15)
      })

      it(`속도 출처: ${spec.pace === 'device' ? '기기 페이스' : '거리'} (${spec.note})`, () => {
        if (spec.pace === 'device') expect(['pace', 'power']).toContain(m.speedSource)
        else expect(m.speedSource).toBe('distance')
      })
    })
  }
})
